"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowClockwise, CaretLeft, Check, Microphone, PaperPlaneTilt, Robot, SpeakerHigh, X,
} from "@phosphor-icons/react";
import { lessonFromApi, type LessonData, type Role } from "../../lib/persistence";
import { apiSpeak, apiTranscribe, fetchWithTimeout } from "../../lib/api";
import { base64ToBlob, playBlob, speakText, stopPlayback, subscribePlayback } from "../../lib/audio";
import { extForMime, useRecorder } from "../../lib/recorder";
import { BorderBand, CartoonAvatar, TranslatingBuds } from "../design/Identity";
import { WordPair } from "../design/BilingualText";

/**
 * AI Ammamma bot mode — for people who don't have a grandmother they can
 * talk to (or who want extra Telugu practice).
 *
 * Honesty rules, enforced in UI copy everywhere:
 * - Always labelled "AI Ammamma · AI, not a real person" (banner + bubble).
 * - Her voice is the app voice (Bulbul via /api/speak, speechSynthesis in
 *   demo), labelled "App voice (AI)". No voice cloning, ever.
 * - Replies come from /api/bot (Sarvam 105B persona, JSON-validated
 *   server-side, demo fallback). Demo/fallback replies are labelled in the
 *   bubble itself; a real network failure keeps the user's optimistic
 *   bubble, marks it failed, and offers Retry instead of inventing a reply.
 * - Language order follows the viewer (the app-wide standard): the
 *   grandchild reads English first with the original Telugu below;
 *   Ammamma (`viewer="ammamma"`) reads Telugu first and biggest, with
 *   English below — header, bubbles, word card, composer and errors
 *   included, and her voice notes are transcribed as Telugu.
 * - The session (turns + unsent draft) persists in localStorage so leaving
 *   the tab or reloading does not lose the conversation. Voice blobs are
 *   never persisted; an interrupted voice turn reloads as failed.
 * - Each reply carries one teachable word card = same lesson loop entry as
 *   a real voice note: pass `onLesson` to open the existing LessonTab.
 *   Without `onLesson`, the card expands into an inline meaning quiz.
 */

export interface BotWord {
  telugu: string;
  transliteration: string;
  english: string;
  options: string[];
}

export interface BotReplyData {
  telugu: string;
  english: string;
  word: BotWord;
  demo?: boolean;
}

export interface AiAmmammaChatProps {
  /**
   * Who is looking. "ammamma" = Telugu primary everywhere, bigger
   * targets, Telugu transcription, English-word lessons. Default
   * "grandchild" = English primary (the original behaviour).
   */
  viewer?: Role;
  /** Open the existing lesson loop for this word (AppShell: setLesson). */
  onLesson?: (lesson: LessonData) => void;
  /** Back button target. Omit to hide the back button. */
  onBack?: () => void;
  /** Show the labelled greeting bubble on mount. Default true. */
  autoGreet?: boolean;
  className?: string;
}

interface Turn {
  id: string;
  from: "user" | "bot";
  text: string; // user text/transcript, or bot Telugu
  english?: string; // bot translation (shown first for the grandchild)
  word?: BotWord;
  demo?: boolean;
  voiceSec?: number; // user spoke this turn
  status?: "sending" | "sent" | "failed"; // user turns only
  error?: string;
  /** Voice turn whose transcript has not landed yet (retry re-transcribes). */
  voicePending?: boolean;
}

const GREETING: BotReplyData = {
  telugu:
    "నమస్కారం నాన్నా! నేను AI అమ్మమ్మను. ఈరోజు ఎలా ఉన్నావు?",
  english:
    "Namaskaram! I am AI Ammamma, not a real person. How are you?",
  word: { telugu: "కథ", transliteration: "katha", english: "story", options: ["Story", "Song", "Food"] },
};

const STORAGE_KEY = "ammamma-katha:ai-ammamma:v1";
// Ammamma gets her own session key so her practice chat never mixes with
// the grandchild's on a shared phone; the grandchild keeps the legacy key.
const storageKeyFor = (viewer: Role) =>
  viewer === "ammamma" ? `${STORAGE_KEY}:ammamma` : STORAGE_KEY;
const MAX_TURNS = 80;
const MAX_TEXT = 1000;

let turnSeq = 0;
const nextId = () =>
  `bot-${Date.now()}-${++turnSeq}-${Math.random().toString(36).slice(2, 8)}`;

function greetingTurn(): Turn {
  return { id: nextId(), from: "bot", text: GREETING.telugu, english: GREETING.english, word: GREETING.word };
}

function sanitizeWord(raw: unknown): BotWord | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const w = raw as Record<string, unknown>;
  const telugu = typeof w.telugu === "string" ? w.telugu.trim().slice(0, 60) : "";
  const english = typeof w.english === "string" ? w.english.trim().slice(0, 60) : "";
  const transliteration =
    typeof w.transliteration === "string" ? w.transliteration.trim().slice(0, 60) : "";
  const options = Array.isArray(w.options)
    ? [...new Map(
        w.options
          .filter((o): o is string => typeof o === "string" && o.trim().length > 0)
          .map((o) => o.trim().slice(0, 60))
          .map((o) => [o.toLowerCase(), o] as const),
      ).values()]
    : [];
  if (!telugu || !english || options.length !== 3) return undefined;
  if (!options.some((o) => o.toLowerCase() === english.toLowerCase())) options[2] = english;
  return { telugu, transliteration, english, options };
}

function sanitizeTurn(raw: unknown): Turn | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (t.from !== "user" && t.from !== "bot") return null;
  const text = typeof t.text === "string" ? t.text.trim().slice(0, MAX_TEXT) : "";
  if (!text) return null;
  const turn: Turn = {
    id: typeof t.id === "string" && t.id ? t.id.slice(0, 80) : nextId(),
    from: t.from,
    text,
    english: typeof t.english === "string" ? t.english.trim().slice(0, MAX_TEXT) || undefined : undefined,
    word: sanitizeWord(t.word),
    demo: t.demo === true || undefined,
    voiceSec:
      typeof t.voiceSec === "number" && Number.isFinite(t.voiceSec)
        ? Math.max(0, Math.min(600, Math.round(t.voiceSec)))
        : undefined,
  };
  if (t.from === "user") {
    // A turn that was mid-flight when the page went away must not reload as
    // stuck "sending": it becomes failed with a working Retry (text) or a
    // clear note that the recording itself was not saved (voice).
    if (t.status === "sending" || t.voicePending === true) {
      turn.status = "failed";
      turn.voicePending = t.voicePending === true || undefined;
      turn.error = turn.voicePending
        ? "Recording was not saved. Record again, or type."
        : "Interrupted. Tap Retry.";
    } else if (t.status === "failed") {
      turn.status = "failed";
      turn.voicePending = t.voicePending === true || undefined;
      turn.error =
        typeof t.error === "string" && t.error.trim()
          ? t.error.trim().slice(0, 240)
          : "Did not go through. Tap Retry.";
    } else {
      turn.status = "sent";
    }
  }
  return turn;
}

function loadSession(viewer: Role): { turns: Turn[]; draft: string } | null {
  try {
    const raw = window.localStorage.getItem(storageKeyFor(viewer));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { turns?: unknown; draft?: unknown };
    const seen = new Set<string>();
    const turns = (Array.isArray(parsed.turns) ? parsed.turns : [])
      .map(sanitizeTurn)
      .filter((t): t is Turn => !!t && !seen.has(t.id) && (seen.add(t.id), true))
      .slice(-MAX_TURNS);
    const draft = typeof parsed.draft === "string" ? parsed.draft.slice(0, MAX_TEXT) : "";
    if (!turns.length && !draft) return null;
    return { turns, draft };
  } catch {
    return null;
  }
}

export function AiAmmammaChat({ viewer = "grandchild", onLesson, onBack, autoGreet = true, className = "" }: AiAmmammaChatProps) {
  const elder = viewer === "ammamma";
  const [turns, setTurns] = useState<Turn[]>(() => (autoGreet ? [greetingTurn()] : []));
  const [draft, setDraft] = useState("");
  const [busyPhase, setBusyPhase] = useState<null | "transcribing" | "thinking">(null);
  // Banners carry both languages so the viewer's language can lead;
  // a bare English string would break Telugu-first for Ammamma.
  const [banner, setBanner] = useState<{ te: string; en: string } | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [hearingId, setHearingId] = useState<string | null>(null);
  const [quizFor, setQuizFor] = useState<string | null>(null);
  const [quizPick, setQuizPick] = useState<string | null>(null);
  // Which viewer's session is loaded; saving is blocked until it matches
  // the current viewer, so a role switch can never write Ammamma's turns
  // into the grandchild's key (or the reverse).
  const [loadedViewer, setLoadedViewer] = useState<Role | null>(null);
  const rec = useRecorder(25);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const hearTokenRef = useRef(0);
  // Failed voice blobs live only in memory (never localStorage) so Retry can
  // re-transcribe the same recording during this session.
  const voiceBlobsRef = useRef(new Map<string, { blob: Blob; dur: number }>());
  const busy = busyPhase !== null;

  // Restore the persisted session after mount (no SSR mismatch), then
  // keep it saved. Restoring replaces the greeting only when a real prior
  // session exists. Runs again if the viewer changes (role switch on a
  // shared phone): each viewer loads only their own session.
  useEffect(() => {
    const saved = loadSession(viewer);
    setTurns(saved?.turns.length ? saved.turns : autoGreet ? [greetingTurn()] : []);
    setDraft(saved?.draft ?? "");
    setBanner(null);
    setQuizFor(null);
    setQuizPick(null);
    setLoadedViewer(viewer);
    // autoGreet is a mount-time choice; viewer is the session identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer]);

  useEffect(() => {
    if (loadedViewer !== viewer) return;
    try {
      window.localStorage.setItem(
        storageKeyFor(viewer),
        JSON.stringify({ turns: turns.slice(-MAX_TURNS), draft: draft.slice(0, MAX_TEXT) }),
      );
    } catch {
      /* storage full/blocked: chat still works for this session */
    }
  }, [turns, draft, viewer, loadedViewer]);

  useEffect(() => subscribePlayback((pb) => setPlayingKey(pb?.playing ? pb.key : null)), []);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      hearTokenRef.current++;
      abortRef.current?.abort();
      stopPlayback();
    };
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busyPhase, banner]);

  function patchTurn(id: string, patch: Partial<Turn>) {
    setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }

  function beginBusy(phase: "transcribing" | "thinking"): boolean {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusyPhase(phase);
    return true;
  }

  function endBusy() {
    busyRef.current = false;
    if (mountedRef.current) setBusyPhase(null);
  }

  function historyBefore(excludeId: string) {
    return turnsRef.current
      .filter((t) => t.id !== excludeId && t.status !== "failed" && t.status !== "sending" && !t.voicePending)
      .slice(-8)
      .map((t) => ({
        role: t.from === "user" ? "user" : "assistant",
        content: t.from === "user" ? t.text : (t.english ?? t.text),
      }));
  }

  /** Deliver one already-visible user bubble to /api/bot. */
  async function deliver(userTurnId: string, clean: string) {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetchWithTimeout("/api/bot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, history: historyBefore(userTurnId) }),
      }, 20000, ctrl.signal);
      const data = (await res.json().catch(() => ({}))) as Partial<BotReplyData> & { error?: string };
      const word = sanitizeWord(data.word);
      if (!data.telugu?.trim() || !data.english?.trim() || !word) {
        throw new Error("No reply just now. Tap Retry.");
      }
      if (!res.ok && res.status !== 402) {
        throw new Error("No reply just now. Tap Retry.");
      }
      if (!mountedRef.current) return;
      if (res.status === 402) {
        setBanner({
          te: "క్రెడిట్లు అయిపోయాయి — ఇది డెమో జవాబు.",
          en: "Credits finished — demo reply.",
        });
      } else if (data.demo) {
        setBanner({
          te: "ఇది డెమో జవాబు.",
          en: "Demo reply — live AI unavailable.",
        });
      }
      patchTurn(userTurnId, { status: "sent", error: undefined, voicePending: undefined });
      setTurns((prev) => [
        ...prev,
        {
          id: nextId(), from: "bot",
          text: data.telugu!.trim().slice(0, MAX_TEXT),
          english: data.english!.trim().slice(0, MAX_TEXT),
          word, demo: data.demo === true || res.status === 402 || undefined,
        },
      ]);
    } catch (e) {
      if (!mountedRef.current || ctrl.signal.aborted) return;
      patchTurn(userTurnId, {
        status: "failed",
        error:
          e instanceof Error && e.message
            ? e.message
            : "Did not go through. Tap Retry.",
      });
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      endBusy();
    }
  }

  /**
   * Start a text send. Returns true only when the optimistic bubble was
   * actually added — the caller clears the draft only then, so typing while
   * busy (or hitting Enter while busy) never deletes the draft.
   */
  function startTextSend(text: string, existingId?: string): boolean {
    const clean = text.trim().slice(0, MAX_TEXT);
    if (!clean || !beginBusy("thinking")) return false;
    const id = existingId ?? nextId();
    if (existingId) {
      patchTurn(id, { text: clean, status: "sending", error: undefined, voicePending: undefined });
    } else {
      setTurns((prev) => [...prev, { id, from: "user", text: clean, status: "sending" }]);
    }
    void deliver(id, clean);
    return true;
  }

  function submitDraft() {
    if (!draft.trim() || busyRef.current) return; // draft stays exactly as typed
    if (startTextSend(draft)) setDraft("");
  }

  async function transcribeAndDeliver(turnId: string, blob: Blob, dur: number) {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      // Ammamma speaks Telugu, the grandchild usually English: transcribe
      // in the viewer's language or her words come back garbled.
      const tr = await apiTranscribe(blob, elder ? "te-IN" : "en-IN", `voice.${extForMime(blob.type)}`, ctrl.signal)
        .catch(() => null);
      if (!mountedRef.current || ctrl.signal.aborted) return;
      if (tr?.creditsFinished) {
        setBanner({
          te: "క్రెడిట్లు అయిపోయాయి — డెమో జవాబులు.",
          en: "Credits finished — demo replies.",
        });
      }
      const transcript = (tr?.data.transcript ?? "").trim().slice(0, MAX_TEXT);
      if (!transcript) {
        patchTurn(turnId, {
          status: "failed", voicePending: true,
          error: "Could not hear that. Retry, or type.",
        });
        endBusy();
        return;
      }
      voiceBlobsRef.current.delete(turnId);
      patchTurn(turnId, {
        text: transcript, voiceSec: dur, demo: tr?.demo || undefined,
        status: "sending", error: undefined, voicePending: undefined,
      });
      setBusyPhase("thinking");
      await deliver(turnId, transcript);
    } catch {
      if (!mountedRef.current || ctrl.signal.aborted) return;
      patchTurn(turnId, {
        status: "failed", voicePending: true,
        error: "Did not go through. Retry, or type.",
      });
      endBusy();
    }
  }

  function startVoiceSend(blob: Blob, dur: number, existingId?: string): boolean {
    const id = existingId ?? nextId();
    voiceBlobsRef.current.set(id, { blob, dur });
    if (!beginBusy("transcribing")) {
      // Never lose a finished recording because a reply was in flight.
      if (!existingId) {
        setTurns((prev) => [...prev, {
          id, from: "user", text: elder ? "గొంతు నోట్" : "Voice note", voiceSec: dur, voicePending: true,
          status: "failed",
          error: "Still replying. Tap Retry to send.",
        }]);
      }
      return false;
    }
    if (existingId) {
      patchTurn(id, {
        text: elder ? "మీ గొంతు వింటున్నాను…" : "Listening to your voice note…", voiceSec: dur, voicePending: true,
        status: "sending", error: undefined, demo: undefined,
      });
    } else {
      // Optimistic voice bubble the moment recording stops.
      setTurns((prev) => [...prev, {
        id, from: "user", text: elder ? "మీ గొంతు వింటున్నాను…" : "Listening to your voice note…", voiceSec: dur,
        voicePending: true, status: "sending",
      }]);
    }
    void transcribeAndDeliver(id, blob, dur);
    return true;
  }

  // Voice turn: recording finished -> optimistic bubble -> transcribe
  // (Saaras via /api/transcribe, English first since the grandchild usually
  // speaks English; demo returns a labelled seeded line) -> bot reply.
  useEffect(() => {
    if (rec.state !== "review" || !rec.review) return;
    const { blob, dur } = rec.review;
    rec.reset();
    startVoiceSend(blob, dur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.state, rec.review]);

  function retryTurn(turn: Turn) {
    if (busyRef.current) return;
    const voice = turn.voicePending ? voiceBlobsRef.current.get(turn.id) : undefined;
    if (voice) { startVoiceSend(voice.blob, voice.dur, turn.id); return; }
    if (!turn.voicePending) startTextSend(turn.text, turn.id);
  }

  useEffect(() => () => stopHearing(), []);
  function stopHearing() {
    hearTokenRef.current++;
    stopPlayback();
    setHearingId(null);
  }

  async function speak(turn: Turn) {
    const key = `ai-ammamma-${turn.id}`;
    // Toggle: tapping Hear again — while the voice is still loading OR while
    // it is playing — stops it, and a late /api/speak response can never
    // start audio after the stop (token check after every await).
    if (hearingId === turn.id || playingKey === key) { stopHearing(); return; }
    const token = ++hearTokenRef.current;
    setHearingId(turn.id);
    stopPlayback();
    try {
      // Bulbul app voice via existing /api/speak; demo falls back to labelled
      // browser speechSynthesis. This is an AI app voice, never a cloned voice.
      const res = await apiSpeak(turn.text, "te-IN").catch(() => null);
      if (hearTokenRef.current !== token || !mountedRef.current) return;
      if (res?.creditsFinished) setBanner({
        te: "క్రెడిట్లు అయిపోయాయి — యాప్ గొంతు (AI).",
        en: "Credits finished — app voice (AI).",
      });
      if (res?.ok && res.data.audioBase64) {
        await playBlob(key, base64ToBlob(res.data.audioBase64));
        return;
      }
      const spoke = await speakText(key, turn.text, "te-IN");
      if (!spoke && hearTokenRef.current === token && mountedRef.current) {
        setBanner({
          te: "గొంతు వినిపించలేదు. మాటలు పైన ఉన్నాయి.",
          en: "Voice could not play. Words are above.",
        });
      }
    } finally {
      if (hearTokenRef.current === token && mountedRef.current) setHearingId(null);
    }
  }

  function learnWord(turn: Turn) {
    if (!turn.word) return;
    if (onLesson) {
      const lesson = lessonFromApi(
        {
          word: turn.word.telugu,
          transliteration: turn.word.transliteration,
          meaning: turn.word.english,
          options: turn.word.options,
        },
        viewer,
      );
      if (lesson) { stopHearing(); onLesson(lesson); return; }
    }
    setQuizFor(quizFor === turn.id ? null : turn.id);
    setQuizPick(null);
  }

  function startAgain() {
    if (busyRef.current || rec.state === "recording") return;
    stopHearing();
    voiceBlobsRef.current.clear();
    setBanner(null);
    setQuizFor(null);
    setQuizPick(null);
    setDraft("");
    setTurns(autoGreet ? [greetingTurn()] : []);
    try { window.localStorage.removeItem(storageKeyFor(viewer)); } catch { /* ignore */ }
  }

  const hasSession = turns.some((t) => t.from === "user") || draft.trim().length > 0;

  return (
    <div className={`flex flex-col flex-1 min-h-0 bg-paper ${className}`}>
      <BorderBand compact />
      {/* Header: AI identity is the headline, not fine print. */}
      <div className="ak-chat-header flex items-center gap-2 px-4 sm:px-5 pt-1.5 pb-2 w-full shrink-0">
        {onBack && (
          <button onClick={() => { stopHearing(); onBack(); }}
            aria-label={elder ? "వెనక్కి · Back" : "Back"}
            className={`${elder ? "w-16 h-16" : "w-12 h-12"} rounded-full bg-white flex items-center justify-center shrink-0`}>
            <CaretLeft size={elder ? 28 : 22} weight="bold" color="#17231d" />
          </button>
        )}
        <span className="relative shrink-0">
          <CartoonAvatar role="ammamma" size={44} smile />
          <span className="absolute -bottom-1 right-0 bg-indigo text-white text-[11px] font-extrabold rounded-full px-1.5 py-px leading-[1.28]">AI</span>
        </span>
        <div className="min-w-0 flex-1">
          {/* AI identity is the headline in the viewer's language first:
              Telugu for Ammamma, English for the grandchild. */}
          <p lang={elder ? "te" : "en"} className={`${elder ? "text-[21px]" : "text-[19px]"} font-extrabold text-maroon leading-[1.3]`}>
            {elder ? "AI అమ్మమ్మ — నిజమైన మనిషి కాదు" : "AI Ammamma — not a real person"}
          </p>
        </div>
        {hasSession && (
          <button onClick={startAgain} disabled={busy}
            aria-label={elder ? "కొత్త మాటలు · New chat" : "New chat"}
            className={`shrink-0 ${elder ? "min-h-[64px]" : "min-h-[56px]"} rounded-full bg-white px-3.5 text-indigo disabled:ring-2 disabled:ring-maroon`}>
            <span lang={elder ? "te" : "en"} className="text-[14px] font-extrabold leading-[1.3]">{elder ? "కొత్త మాటలు" : "New chat"}</span>
          </button>
        )}
      </div>
      {banner && (
        <div className="bg-peach text-maroon px-4 py-2.5 mx-4 sm:mx-5 mb-2 rounded-[16px] shrink-0" role="status">
          <p lang={elder ? "te" : "en"} className={`${elder ? "text-[16px]" : "text-[14px]"} font-bold leading-[1.42] text-center`}>{elder ? banner.te : banner.en}</p>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-2 pb-4 [scroll-padding-bottom:24px]" aria-live="polite">
        <div className="w-full flex flex-col gap-4">
          {turns.map((turn) =>
            turn.from === "user" ? (
              <div key={turn.id} className={`ak-msg-in self-end w-fit max-w-[85%] lg:max-w-[68%] bg-forest text-white rounded-[18px] rounded-br-[6px] px-3.5 py-2.5 ${turn.status === "sending" ? "opacity-80" : ""}`}>
                {turn.voiceSec !== undefined && (
                  <p className="text-[12px] font-bold opacity-80 leading-[1.42]">
                    {elder
                      ? <span lang="te">గొంతు నోట్ · 0:{String(turn.voiceSec).padStart(2, "0")}{turn.demo ? " · డెమో రాత" : ""}</span>
                      : <>Voice note · 0:{String(turn.voiceSec).padStart(2, "0")}{turn.demo ? " · Demo transcript" : ""}</>}
                  </p>
                )}
                <p lang={elder ? "te" : undefined}
                  className={`${elder ? "text-[18px]" : "text-[16px]"} font-semibold leading-[1.4] [overflow-wrap:anywhere]`}>{turn.text}</p>
                {turn.status === "sending" && (
                  <p className="text-[13px] font-bold opacity-85 leading-[1.42] mt-1" role="status">
                    {elder
                      ? <span lang="te">{turn.voicePending ? "వింటున్నాను…" : "పంపుతున్నాను…"}</span>
                      : turn.voicePending ? "Listening…" : "Sending…"}
                  </p>
                )}
                {turn.status === "failed" && (
                  <div className="mt-2 flex flex-col gap-2">
                    <div role="alert">
                      <p lang={elder ? "te" : "en"} className={`${elder ? "text-[16px]" : "text-[14px]"} font-bold leading-[1.42]`}>
                        {elder ? "ఇది వెళ్ళలేదు. మళ్ళీ ప్రయత్నించండి." : turn.error ?? "Did not go through."}
                      </p>
                    </div>
                    {(!turn.voicePending || voiceBlobsRef.current.has(turn.id)) && (
                      <button onClick={() => retryTurn(turn)} disabled={busy}
                        aria-label={elder ? "మళ్ళీ ప్రయత్నించండి · Retry" : "Retry"}
                        className={`inline-flex ${elder ? "min-h-[64px]" : "min-h-[48px]"} items-center justify-center gap-2 self-start rounded-full bg-white px-4 text-forest disabled:ring-2 disabled:ring-maroon`}>
                        <ArrowClockwise size={17} weight="bold" aria-hidden />
                        <span lang={elder ? "te" : "en"} className="text-[15px] font-extrabold leading-[1.3]">{elder ? "మళ్ళీ ప్రయత్నించండి" : "Retry"}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div key={turn.id} className="ak-msg-in self-start w-fit max-w-[90%] lg:max-w-[72%] bg-white rounded-[18px] rounded-bl-[6px] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5 text-indigo">
                  <Robot size={15} weight="bold" aria-hidden />
                  <span lang={elder ? "te" : "en"} className={`${elder ? "text-[14px]" : "text-[12px]"} font-extrabold leading-[1.42]`}>
                    {elder ? "AI అమ్మమ్మ · నిజమైన మనిషి కాదు" : "AI Ammamma · not a real person"}
                  </span>
                  {turn.demo && (
                    <span className="rounded-full bg-peach px-2 py-0.5 text-[11px] font-extrabold text-maroon">
                      {elder ? <span lang="te">డెమో</span> : "Demo"}
                    </span>
                  )}
                </div>
                {/* Viewer standard: Ammamma Telugu primary, grandchild
                    English primary; the other language directly below. */}
                {turn.english ? (
                  <>
                    <p lang={elder ? "te" : "en"}
                      className={`${elder ? "text-[19px]" : "text-[17px]"} font-semibold text-ink leading-[1.42] [overflow-wrap:anywhere] mt-1.5`}>
                      {elder ? turn.text : turn.english}
                    </p>
                    <p lang={elder ? "en" : "te"}
                      className="text-[15px] font-medium text-muted leading-[1.42] [overflow-wrap:anywhere] mt-2">
                      {elder ? turn.english : turn.text}
                    </p>
                  </>
                ) : (
                  <p lang="te" className={`${elder ? "text-[19px]" : "text-[17px]"} font-semibold text-ink leading-[1.42] mt-1`}>{turn.text}</p>
                )}
                <button onClick={() => void speak(turn)}
                  aria-pressed={hearingId === turn.id || playingKey === `ai-ammamma-${turn.id}`}
                  aria-label={hearingId === turn.id || playingKey === `ai-ammamma-${turn.id}`
                    ? elder ? "ఆపండి · Stop AI app voice" : "Stop AI app voice"
                    : elder ? "వినండి · యాప్ గొంతు (AI) · Hear AI Ammamma in the AI app voice" : "Hear AI Ammamma in the AI app voice"}
                  className={`mt-2.5 inline-flex items-center gap-2 bg-appvoice text-indigo rounded-full px-3.5 py-2 ${elder ? "min-h-[64px]" : "min-h-[56px]"}`}>
                  {hearingId === turn.id || playingKey === `ai-ammamma-${turn.id}`
                    ? <X size={17} weight="bold" aria-hidden />
                    : <SpeakerHigh size={17} weight="bold" aria-hidden />}
                  <span lang={elder ? "te" : "en"} className={`${elder ? "text-[16px]" : "text-[14px]"} font-bold leading-[1.3]`}>
                    {playingKey === `ai-ammamma-${turn.id}`
                      ? elder ? "ఆపండి" : "Stop"
                      : hearingId === turn.id
                        ? elder ? "వస్తుంది…" : "Preparing…"
                        : elder ? "వినండి · యాప్ గొంతు (AI)" : "Hear · App voice (AI)"}
                  </span>
                </button>
                {turn.word && (
                  <div className="mt-2.5 bg-paper border border-line/60 rounded-[16px] px-3.5 py-3">
                    <p className="leading-[1.42] text-[24px] font-extrabold text-maroon">
                      <WordPair en={turn.word.english} te={turn.word.telugu} viewer={elder ? "ammamma" : "grandchild"} />
                      {!elder && turn.word.transliteration && <span className="text-[15px] font-semibold text-muted"> · {turn.word.transliteration}</span>}
                    </p>
                    <button onClick={() => learnWord(turn)}
                      aria-label={elder ? "ఈ పదం నేర్చుకోండి · Learn this word" : "Learn this word"}
                      className={`mt-2 w-full bg-maroon text-white rounded-[14px] px-4 py-2.5 ${elder ? "min-h-[64px]" : "min-h-[56px]"}`}>
                      <span lang={elder ? "te" : "en"} className="text-[16px] font-bold leading-[1.3]">{elder ? "ఈ పదం నేర్చుకోండి" : "Learn word"}</span>
                    </button>
                    {quizFor === turn.id && !onLesson && (
                      <div className="mt-3 flex flex-col gap-2">
                        <p lang={elder ? "te" : "en"} className={`${elder ? "text-[17px]" : "text-[15px]"} font-bold text-ink leading-[1.42]`}>
                          {elder ? `${turn.word.telugu} అంటే ఏమిటి?` : `What does ${turn.word.telugu} mean?`}
                        </p>
                        {turn.word.options.map((opt) => {
                          const correct = opt.toLowerCase() === turn.word!.english.toLowerCase();
                          const picked = quizPick === opt;
                          return (
                            <button key={opt} onClick={() => setQuizPick(opt)} aria-pressed={picked}
                              className={`text-left font-bold text-[16px] leading-[1.28] rounded-[14px] px-4 py-2.5 ${elder ? "min-h-[64px]" : "min-h-[56px]"} border-2 ${
                                picked && correct
                                  ? "bg-palegreen border-forest text-forest"
                                  : picked
                                    ? "bg-peach border-maroon text-maroon ak-nudge"
                                    : "bg-white border-line text-ink"
                              }`}>
                              <span className="inline-flex items-center gap-2">
                                {picked && correct && <Check size={18} weight="bold" aria-hidden />}
                                {opt}
                              </span>
                            </button>
                          );
                        })}
                        {quizPick && (
                          <div className="text-forest" role="status">
                            <p lang={elder ? "te" : "en"} className="text-[15px] font-bold leading-[1.42]">
                              {quizPick.toLowerCase() === turn.word.english.toLowerCase()
                                ? elder ? "బాగుంది!" : "Great!"
                                : elder ? `సరైనది “${turn.word.english}”.` : `Close — “${turn.word.english}”.`}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ),
          )}
          {busyPhase && (
            <div className="self-start bg-white rounded-[18px] rounded-bl-[6px] px-4 py-3 text-muted" role="status">
              <TranslatingBuds label={elder
                ? busyPhase === "transcribing" ? "వింటున్నాను…" : "ఆలోచిస్తుంది…"
                : busyPhase === "transcribing" ? "Listening…" : "Thinking…"} />
            </div>
          )}
        </div>
      </div>

      {/* Composer: type, or tap mic -> speak -> tap done. */}
      <div className="px-4 sm:px-5 pb-3 pt-1.5 shrink-0">
        <div className="w-full">
          {rec.state === "recording" ? (
            <div className="flex items-center gap-3 bg-white rounded-[24px] px-4 py-2">
              <span className="relative w-12 h-12 shrink-0 flex items-center justify-center" aria-hidden>
                <span className="ak-rec-ring absolute inset-0 rounded-full border-4 border-maroon/50"
                  style={{ transform: `scale(${1 + (rec.levels[rec.levels.length - 1] ?? 0) * 0.45})` }} />
                <span className="w-9 h-9 rounded-full bg-indigo text-white flex items-center justify-center">
                  <Microphone size={18} weight="fill" />
                </span>
              </span>
              <span className="flex-1 text-maroon font-extrabold text-[17px] leading-[1.28]" aria-live="polite">
                {elder
                  ? <span lang="te">వింటున్నాను… 0:{String(rec.secs).padStart(2, "0")}</span>
                  : <>Listening… 0:{String(rec.secs).padStart(2, "0")}</>}
              </span>
              <button onClick={rec.cancel}
                aria-label={elder ? "వద్దు · Cancel" : "Cancel"}
                className={`text-muted underline ${elder ? "min-h-[64px]" : "min-h-[56px]"} px-1`}>
                <span lang={elder ? "te" : "en"} className="text-[15px] font-bold leading-[1.3]">{elder ? "వద్దు" : "Cancel"}</span>
              </button>
              <button onClick={rec.stop}
                aria-label={elder ? "అయింది · Done" : "Done"}
                className={`bg-maroon text-white rounded-full px-[20px] py-2.5 ${elder ? "min-h-[64px]" : "min-h-[56px]"}`}>
                <span lang={elder ? "te" : "en"} className="text-[16px] font-bold leading-[1.3]">{elder ? "అయింది" : "Done"}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-end gap-2">
                <label className="sr-only" htmlFor="ai-ammamma-input">
                  {elder ? "AI అమ్మమ్మకు రాయండి · Message AI Ammamma" : "Message AI Ammamma"}
                </label>
                <input
                  id="ai-ammamma-input"
                  value={draft}
                  maxLength={MAX_TEXT}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); submitDraft(); }
                  }}
                  lang={elder ? "te" : undefined}
                  placeholder={elder ? "AI అమ్మమ్మతో మాట్లాడండి…" : "Talk to AI Ammamma…"}
                  className={`flex-1 min-w-0 bg-white border-2 border-line rounded-full px-4 py-3 ${elder ? "min-h-[64px] text-[18px]" : "min-h-[56px] text-[16px]"} outline-none font-medium`}
                />
                {draft.trim() ? (
                  <button
                    onClick={submitDraft}
                    disabled={busy}
                    aria-label={busy
                      ? elder ? "AI అమ్మమ్మ జవాబు కోసం ఆగండి — మీ రాత భద్రంగా ఉంది · Wait for AI Ammamma to reply — your draft is saved" : "Wait for AI Ammamma to reply — your draft is saved"
                      : elder ? "పంపండి · Send message to AI Ammamma" : "Send message to AI Ammamma"}
                    title={busy ? "Wait for the reply — your draft is saved" : undefined}
                    className={`${elder ? "w-16 h-16" : "w-[52px] h-[52px]"} rounded-full bg-indigo text-white flex items-center justify-center shrink-0 disabled:ring-2 disabled:ring-maroon`}>
                    <PaperPlaneTilt size={22} weight="fill" aria-hidden />
                  </button>
                ) : (
                  <button
                    onClick={() => void rec.start()}
                    disabled={busy}
                    aria-label={elder ? "మైక్ నొక్కి తెలుగులో మాట్లాడండి · Speak to AI Ammamma by voice" : "Speak to AI Ammamma by voice"}
                    className={`${elder ? "w-16 h-16" : "w-[52px] h-[52px]"} rounded-full bg-indigo text-white flex items-center justify-center shrink-0 disabled:ring-2 disabled:ring-maroon`}>
                    <Microphone size={24} weight="fill" aria-hidden />
                  </button>
                )}
              </div>
              {rec.state === "denied" && (
                <div className="text-maroon mt-2" role="status">
                  <p lang={elder ? "te" : "en"} className={`${elder ? "text-[16px]" : "text-[14px]"} font-bold leading-[1.42]`}>
                    {elder ? "మైక్ అనుమతి లేదు. రాయండి." : "Mic is off — type instead."}
                  </p>
                </div>
              )}
              {rec.state === "tooshort" && (
                <div className="text-maroon mt-2" role="status">
                  <p lang={elder ? "te" : "en"} className={`${elder ? "text-[16px]" : "text-[14px]"} font-bold leading-[1.42]`}>
                    {elder ? "చాలా చిన్నది — మళ్ళీ చెప్పండి." : "Too short — try again."}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
