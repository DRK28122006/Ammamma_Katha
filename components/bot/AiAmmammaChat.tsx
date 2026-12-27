"use client";

import { useEffect, useRef, useState } from "react";
import {
  CaretLeft, Check, Microphone, PaperPlaneTilt, Play, Robot, SpeakerHigh, X,
} from "@phosphor-icons/react";
import { lessonFromApi, type LessonData } from "../../lib/persistence";
import { apiSpeak, apiTranscribe, fetchWithTimeout } from "../../lib/api";
import { base64ToBlob, playBlob, speakText, stopPlayback, subscribePlayback } from "../../lib/audio";
import { extForMime, useRecorder } from "../../lib/recorder";
import { BorderBand, CartoonAvatar, JasmineFlower, TranslatingBuds } from "../design/Identity";

/**
 * AI Ammamma bot mode — for people who don't have a grandmother they can
 * talk to (or who want extra Telugu practice).
 *
 * Honesty rules, enforced in UI copy everywhere:
 * - Always labelled "AI Ammamma · AI, not a real person" (banner + bubble).
 * - Her voice is the app voice (Bulbul via /api/speak, speechSynthesis in
 *   demo), labelled "App voice (AI)". No voice cloning, ever.
 * - Replies come from /api/bot (Sarvam 105B persona, JSON-validated
 *   server-side, demo fallback). 402 shows the credits banner and the
 *   fallback reply still lands.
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
  english?: string; // bot translation
  word?: BotWord;
  demo?: boolean;
  voiceSec?: number; // user spoke this turn
}

const GREETING: BotReplyData = {
  telugu:
    "నమస్కారం నాన్నా! నేను AI అమ్మమ్మను — నిజమైన మనిషిని కాదు, ఒక యాప్ పాత్రను. నీతో తెలుగు మాట్లాడి, చిన్న చిన్న కథలు చెబుతాను. ఈరోజు ఎలా ఉన్నావు?",
  english:
    "Namaskaram, dear! I am AI Ammamma — not a real person, an app character. I will speak Telugu with you and tell you small stories. How are you today?",
  word: { telugu: "కథ", transliteration: "katha", english: "story", options: ["Story", "Song", "Food"] },
};

const LOCAL_FALLBACK: BotReplyData = {
  telugu: "అయ్యో, ఇప్పుడు నా మాటలు నీకు చేరడం లేదు నాన్నా. మళ్లీ ఒకసారి చెప్పు, వింటాను.",
  english: "Oh dear, my words are not reaching you right now. Say it once more, I will listen.",
  word: { telugu: "మాట", transliteration: "maata", english: "word", options: ["Word", "Water", "Tree"] },
  demo: true,
};

let turnSeq = 0;
const nextId = () => `bot-${++turnSeq}-${Date.now()}`;

export function AiAmmammaChat({ onLesson, onBack, autoGreet = true, className = "" }: AiAmmammaChatProps) {
  const [turns, setTurns] = useState<Turn[]>(() =>
    autoGreet
      ? [{ id: nextId(), from: "bot", text: GREETING.telugu, english: GREETING.english, word: GREETING.word }]
      : [],
  );
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState("");
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [quizFor, setQuizFor] = useState<string | null>(null);
  const [quizPick, setQuizPick] = useState<string | null>(null);
  const rec = useRecorder(25);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const busyRef = useRef(false);
  busyRef.current = busy;

  useEffect(() => subscribePlayback((pb) => setPlayingKey(pb?.playing ? pb.key : null)), []);
  useEffect(() => () => stopPlayback(), []);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busy]);

  // Voice turn: recording finished -> transcribe (Saaras via /api/transcribe,
  // English first since the grandchild usually speaks English; demo returns
  // a labelled seeded line) -> send transcript to the bot.
  useEffect(() => {
    if (rec.state !== "review" || !rec.review) return;
    const { blob, dur } = rec.review;
    rec.reset();
    void (async () => {
      setBusy(true);
      const tr = await apiTranscribe(blob, "en-IN", `voice.${extForMime(blob.type)}`).catch(() => null);
      if (tr?.creditsFinished) {
        setBanner("Sarvam credits finished — AI Ammamma is still replying so the chat works.");
      }
      const transcript = (tr?.data.transcript ?? "").trim();
      if (!transcript) {
        setBusy(false);
        setBanner("I could not hear that clearly. Try again, or type instead.");
        return;
      }
      await send(transcript, dur, Boolean(tr?.demo), true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.state, rec.review]);

  async function send(text: string, voiceSec?: number, userDemo?: boolean, force = false) {
    const clean = text.trim();
    if (!clean || (busyRef.current && !force)) return;
    setBusy(true);
    const history = turnsRef.current.slice(-8).map((t) => ({
      role: t.from === "user" ? "user" : "assistant",
      content: t.from === "user" ? t.text : (t.english ?? t.text),
    }));
    setTurns((prev) => [...prev, { id: nextId(), from: "user", text: clean, voiceSec, demo: userDemo }]);
    let reply: BotReplyData = LOCAL_FALLBACK;
    try {
      const res = await fetchWithTimeout("/api/bot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, history }),
      }, 15000);
      const data = (await res.json().catch(() => ({}))) as Partial<BotReplyData> & { error?: string };
      if (res.status === 402) {
        setBanner("Sarvam credits finished — AI Ammamma is still replying so the chat works.");
      }
      if (data.telugu && data.english && data.word?.telugu) {
        reply = data as BotReplyData;
      }
    } catch {
      /* LOCAL_FALLBACK already set; chat never dead-ends */
    }
    setTurns((prev) => [
      ...prev,
      { id: nextId(), from: "bot", text: reply.telugu, english: reply.english, word: reply.word, demo: reply.demo },
    ]);
    setBusy(false);
  }

  async function speak(turn: Turn) {
    const key = `ai-ammamma-${turn.id}`;
    if (playingKey === key) { stopPlayback(); return; }
    // Bulbul app voice via existing /api/speak; demo falls back to labelled
    // browser speechSynthesis. This is an AI app voice, never a cloned voice.
    const res = await apiSpeak(turn.text, "te-IN").catch(() => null);
    if (res?.creditsFinished) {
      setBanner("Sarvam credits finished — using the app voice.");
    }
    if (res?.ok && res.data.audioBase64) {
      await playBlob(key, base64ToBlob(res.data.audioBase64));
      return;
    }
    await speakText(key, turn.text, "te-IN");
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
        "grandchild",
      );
      if (lesson) { onLesson(lesson); return; }
    }
    setQuizFor(quizFor === turn.id ? null : turn.id);
    setQuizPick(null);
  }

  return (
    <div className={`flex flex-col flex-1 min-h-0 bg-paper ${className}`}>
      <BorderBand compact />
      {/* Header: AI identity is the headline, not fine print. */}
      <div className="flex items-center gap-3 px-[20px] pt-2 pb-3 max-w-[430px] mx-auto w-full shrink-0">
        {onBack && (
          <button onClick={onBack} aria-label="Back"
            className="w-12 h-12 rounded-[24px] bg-white flex items-center justify-center shrink-0">
            <CaretLeft size={22} weight="bold" color="#17231d" />
          </button>
        )}
        <span className="relative shrink-0">
          <CartoonAvatar role="ammamma" size={52} smile />
          <span className="absolute -bottom-1 -right-2 bg-indigo text-white text-[11px] font-extrabold rounded-full px-1.5 py-px leading-[1.28]">AI</span>
        </span>
        <div className="min-w-0">
          <p className="text-[20px] font-extrabold text-maroon leading-[1.28]">AI Ammamma</p>
          <p className="text-[14px] font-semibold text-muted leading-[1.42]">
            An AI grandmother character — not a real person
          </p>
        </div>
      </div>
      <div className="mx-[20px] mb-2 max-w-[430px] lg:mx-auto w-auto lg:w-full bg-appvoice text-indigo rounded-[18px] px-4 py-2.5 flex gap-2 items-start shrink-0" role="note">
        <Robot size={20} weight="bold" className="shrink-0 mt-0.5" aria-hidden />
        <p className="text-[14px] font-semibold leading-[1.42]">
          For when there is no Ammamma to talk to. She speaks Telugu, teaches one
          word at a time, and her voice is an AI app voice.
        </p>
      </div>
      {banner && (
        <div className="bg-peach text-maroon font-bold text-[14px] leading-[1.42] px-[20px] py-2.5 text-center mx-[20px] mb-2 rounded-[18px] shrink-0" role="status">
          {banner}
        </div>
      )}

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-[20px] py-2" aria-live="polite">
        <div className="max-w-[430px] mx-auto w-full flex flex-col gap-3">
          {turns.map((turn) =>
            turn.from === "user" ? (
              <div key={turn.id} className="ak-msg-in self-end max-w-[85%] bg-forest text-white rounded-[18px] rounded-br-[6px] px-4 py-3">
                {turn.voiceSec !== undefined && (
                  <p className="text-[12px] font-bold opacity-80 leading-[1.42]">
                    Voice note · 0:{String(turn.voiceSec).padStart(2, "0")}
                  </p>
                )}
                <p className="text-[17px] font-semibold leading-[1.42]">{turn.text}</p>
              </div>
            ) : (
              <div key={turn.id} className="ak-msg-in self-start max-w-[92%] w-full sm:w-auto bg-white rounded-[18px] rounded-bl-[6px] px-4 py-3">
                <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-indigo leading-[1.42]">
                  <Robot size={15} weight="bold" aria-hidden />
                  AI Ammamma · AI, not a real person
                </p>
                <p lang="te" className="text-[19px] font-bold text-ink leading-[1.42] mt-1">{turn.text}</p>
                {turn.english && (
                  <p className="text-[15px] font-medium text-muted leading-[1.42] mt-1">{turn.english}</p>
                )}
                <button onClick={() => void speak(turn)}
                  aria-label={playingKey === `ai-ammamma-${turn.id}` ? "Stop AI app voice" : "Hear AI Ammamma in the AI app voice"}
                  className="mt-2.5 inline-flex items-center gap-2 bg-appvoice text-indigo font-bold text-[14px] leading-[1.28] rounded-full px-3.5 py-2 min-h-[44px]">
                  {playingKey === `ai-ammamma-${turn.id}`
                    ? <X size={17} weight="bold" aria-hidden />
                    : <SpeakerHigh size={17} weight="bold" aria-hidden />}
                  {playingKey === `ai-ammamma-${turn.id}` ? "Stop" : "Hear her · App voice (AI)"}
                </button>
                {turn.word && (
                  <div className="mt-3 bg-paper border-2 border-line rounded-[18px] px-4 py-3">
                    <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-golddeep leading-[1.42]">
                      <JasmineFlower size={16} /> One word from AI Ammamma
                    </p>
                    <p className="mt-1 leading-[1.42]">
                      <span lang="te" className="text-[24px] font-extrabold text-maroon">{turn.word.telugu}</span>
                      {turn.word.transliteration && (
                        <span className="text-[15px] font-semibold text-muted"> · {turn.word.transliteration}</span>
                      )}
                      <span className="text-[16px] font-bold text-ink"> · {turn.word.english}</span>
                    </p>
                    <button onClick={() => learnWord(turn)}
                      className="mt-2 w-full bg-maroon text-white font-bold text-[16px] leading-[1.28] rounded-[14px] px-4 py-2.5 min-h-[48px]">
                      Learn this word
                    </button>
                    {quizFor === turn.id && !onLesson && (
                      <div className="mt-3 flex flex-col gap-2">
                        <p className="text-[15px] font-bold text-ink leading-[1.42]">
                          What does <span lang="te">{turn.word.telugu}</span> mean?
                        </p>
                        {turn.word.options.map((opt) => {
                          const correct = opt.toLowerCase() === turn.word!.english.toLowerCase();
                          const picked = quizPick === opt;
                          return (
                            <button key={opt} onClick={() => setQuizPick(opt)} aria-pressed={picked}
                              className={`text-left font-bold text-[16px] leading-[1.28] rounded-[14px] px-4 py-2.5 min-h-[48px] border-2 ${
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
                          <p className="text-[15px] font-bold leading-[1.42] text-forest" role="status">
                            {quizPick.toLowerCase() === turn.word.english.toLowerCase()
                              ? "బాగుంది! · Great, that is right."
                              : `దగ్గరగా ఉంది · Close — it means “${turn.word.english}”.`}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ),
          )}
          {busy && (
            <p className="self-start bg-white rounded-[18px] rounded-bl-[6px] px-4 py-3 text-[15px] font-semibold text-muted">
              <TranslatingBuds label="AI Ammamma is thinking…" />
            </p>
          )}
        </div>
      </div>

      {/* Composer: type, or tap mic -> speak -> tap done. */}
      <div className="px-[20px] pb-4 pt-2 shrink-0">
        <div className="max-w-[430px] mx-auto w-full">
          {rec.state === "recording" ? (
            <div className="flex items-center gap-3 bg-white rounded-[24px] px-4 py-2">
              <span className="relative w-11 h-11 shrink-0 flex items-center justify-center" aria-hidden>
                <span className="ak-rec-ring absolute inset-0 rounded-full border-4 border-maroon/50"
                  style={{ transform: `scale(${1 + (rec.levels[rec.levels.length - 1] ?? 0) * 0.45})` }} />
                <span className="w-9 h-9 rounded-full bg-maroon text-white flex items-center justify-center">
                  <Microphone size={18} weight="fill" />
                </span>
              </span>
              <span className="flex-1 text-maroon font-extrabold text-[17px] leading-[1.28]" aria-live="polite">
                Listening… 0:{String(rec.secs).padStart(2, "0")}
              </span>
              <button onClick={rec.cancel} className="text-muted font-bold underline min-h-[44px] px-1">Cancel</button>
              <button onClick={rec.stop}
                className="bg-maroon text-white font-bold text-[16px] leading-[1.28] rounded-full px-[20px] py-2.5 min-h-[48px]">
                Done
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-end gap-2">
                <label className="sr-only" htmlFor="ai-ammamma-input">Message AI Ammamma</label>
                <input
                  id="ai-ammamma-input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && draft.trim()) { void send(draft); setDraft(""); }
                  }}
                  placeholder="Talk to AI Ammamma…"
                  className="flex-1 bg-white border-2 border-line rounded-[24px] px-4 py-3 min-h-[52px] outline-none text-[16px] font-medium"
                />
                {draft.trim() ? (
                  <button
                    onClick={() => { void send(draft); setDraft(""); }}
                    disabled={busy}
                    aria-label="Send message to AI Ammamma"
                    className="w-[52px] h-[52px] rounded-full bg-maroon text-white flex items-center justify-center shrink-0 disabled:opacity-50">
                    <PaperPlaneTilt size={22} weight="fill" aria-hidden />
                  </button>
                ) : (
                  <button
                    onClick={() => void rec.start()}
                    disabled={busy}
                    aria-label="Speak to AI Ammamma by voice"
                    className="w-[52px] h-[52px] rounded-full bg-maroon text-white flex items-center justify-center shrink-0 disabled:opacity-50">
                    <Microphone size={24} weight="fill" aria-hidden />
                  </button>
                )}
              </div>
              {rec.state === "denied" && (
                <p className="text-maroon font-bold text-[14px] leading-[1.42] mt-2" role="status">
                  Mic permission is off. Allow it in your browser, or type instead.
                </p>
              )}
              {rec.state === "tooshort" && (
                <p className="text-maroon font-bold text-[14px] leading-[1.42] mt-2" role="status">
                  That was very short — tap the mic and try again.
                </p>
              )}
              <p className="text-center text-[13px] font-semibold text-muted leading-[1.42] mt-2">
                <Play size={12} weight="fill" className="inline -mt-0.5" aria-hidden /> Tap the mic and speak, or type.
                AI Ammamma replies in Telugu with English below.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
