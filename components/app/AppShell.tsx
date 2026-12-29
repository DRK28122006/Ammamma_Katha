"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChatCircle, Leaf, BookOpen, ShieldCheck, SpeakerHigh, Warning, Heart, ArrowsLeftRight, Play } from "@phosphor-icons/react";
import type { Chapter, Conversation, LessonData, Message, Role, SavedState } from "../../lib/persistence";
import {
  DEFAULT_CONVERSATION_ID, PAIR_CODE_NOTE, WORDS, applyFreeze, clearAllLocalData, computeStreak,
  conversationIdOf, dayKey, demoLessonFor, ensureConversations,
  lessonForViewer, lessonFromApi, loadState, saveState, seedState,
} from "../../lib/persistence";
import { putAudio, getAudio, clearAudio, base64ToBlob, playBlob, speakText, stopAllAudio } from "../../lib/audio";
import { apiLesson, apiSpeak, apiStatus, apiTranscribe, apiTranslate, isAbortError } from "../../lib/api";
import { extForMime } from "../../lib/recorder";
import { ChatScreen } from "../chat/ChatScreen";
import type { BubbleHandlers } from "../chat/ChatMessages";
import { ElderChat } from "../elder/ElderChat";
import { LessonTab } from "../learn/LessonTab";
import { LearnTab } from "../learn/LearnTab";
import { KathaTab } from "../katha/KathaTab";
import { SafetyScreen } from "../safety/SafetyScreen";
import { BorderBand, CartoonAvatar, LiveBindi } from "../design/Identity";
import { AiAmmammaChat } from "../bot/AiAmmammaChat";
import { Walkthrough } from "../onboarding/Walkthrough";
import { syncNow, mergeSnapshots, deleteSyncedData, SYNC_META_KEY } from "../../lib/sync";
import { ChangePerson } from "../design/ChangePerson";
import { RelativesList, RelativeAvatar } from "../chat/RelativesList";
import { clearRoleSession, forgetRole, rememberRole, rememberedRole } from "../../lib/role-memory";

type Tab = "chat" | "learn" | "stories" | "safety";
type ElderView = "chat" | "help" | "approve" | "handoff";

const TABS: { id: Tab; label: string; icon: typeof ChatCircle }[] = [
  { id: "chat", label: "Chat", icon: ChatCircle },
  { id: "learn", label: "Learn", icon: Leaf },
  { id: "stories", label: "Stories", icon: BookOpen },
  { id: "safety", label: "Safety", icon: ShieldCheck },
];

export function AppShell({ initialRole, initialMode = "family" }: { initialRole: Role | null; initialMode?: "family" | "ai" }) {
  const router = useRouter();
  const [mode, setMode] = useState<"family" | "ai">(initialMode);
  /* AI mode is a session, not a tab: it overlays either role's shell and
     stays mounted (hidden) in family mode, so its conversation/draft
     survive tab, role and mode switches. The URL mirrors it, so
     /chat?role=ammamma&mode=ai and ?role=grandchild&mode=ai both open
     straight into AI Ammamma, and Back returns to that role's chat. */
  const [state, setState] = useState<SavedState>(() => seedState(initialRole ?? "grandchild"));
  const [role, setRole] = useState<Role>(initialRole ?? "grandchild");
  /* Nobody's screen renders until browser role memory has been checked:
   * a ?role= link must never flash (or adopt) the other person's view
   * before the remembered role is known. */
  const [roleReady, setRoleReady] = useState(false);
  const roleReadyRef = useRef(false);
  /* Double-confirm switch gate. Both a URL role that disagrees with
   * memory (or arrives with no memory) and every in-app switch-view
   * tap land here; only the second Yes adopts the new person. */
  const [pendingSwitch, setPendingSwitch] = useState<
    { next: Role; stage: 1 | 2; source: "url" | "switch" } | null
  >(null);
  const pendingSwitchRef = useRef(pendingSwitch);
  pendingSwitchRef.current = pendingSwitch;
  /* Bumped on leave/delete/reset to remount session-scoped overlays
   * (AI Ammamma, walkthrough) so their in-memory draft/history cannot
   * follow the person who left. */
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const deletingRef = useRef(false);
  const persistenceEnabledRef = useRef(true);

  const clearTransient = useCallback(() => {
    stopAllAudio();
    setLesson(null);
    setApproveChapter(null);
    setToast(null);
    setBanner("");
    setChatListOpen(false);
    setElderView("chat");
    setTab("chat");
    setVisitedTabs(new Set<Tab>(["chat"]));
    setMode("family");
  }, []);

  const applyRoleSwitch = useCallback((next: Role) => {
    clearTransient();
    clearRoleSession();
    setSessionEpoch((e) => e + 1);
    rememberRole(next, { confirmed: true });
    setRole(next);
    roleReadyRef.current = true;
    setRoleReady(true);
    setPendingSwitch(null);
    router.replace(`/chat?role=${next}`, { scroll: false });
  }, [clearTransient, router]);

  /* Every switch-view tap asks twice. (The one exception is returning
   * from the chapter-approval handoff to the remembered owner, below:
   * that is not a person change, it is handing the phone back.) */
  const chooseRole = useCallback((next: Role) => {
    if (next === roleRef.current && roleReadyRef.current) return;
    stopAllAudio();
    setPendingSwitch({ next, stage: 1, source: "switch" });
  }, []);

  const cancelPendingSwitch = useCallback(() => {
    const pending = pendingSwitchRef.current;
    setPendingSwitch(null);
    if (pending?.source !== "url") return;
    const remembered = rememberedRole();
    if (remembered) {
      setRole(remembered);
      roleReadyRef.current = true;
      setRoleReady(true);
      router.replace(`/chat?role=${remembered}`, { scroll: false });
    } else {
      router.replace("/");
    }
  }, [router]);

  /* A half-finished switch confirmation expires like ChangePerson's. */
  useEffect(() => {
    if (!pendingSwitch) return;
    const t = setTimeout(cancelPendingSwitch, 30000);
    return () => clearTimeout(t);
  }, [pendingSwitch, cancelPendingSwitch]);

  const changeMode = useCallback((next: "family" | "ai") => {
    stopAllAudio();
    setMode(next);
    router.replace(`/chat?role=${role}${next === "ai" ? "&mode=ai" : ""}`, { scroll: false });
  }, [role, router]);
  /* ChangePerson already forgot the remembered role (double-confirmed).
     Leaving clears everything session-scoped before routing to the
     welcome doors, which re-ask whose phone this is. */
  const handleChangePerson = useCallback(() => {
    clearTransient();
    clearRoleSession();
    setPendingSwitch(null);
    setSessionEpoch((e) => e + 1);
    router.replace("/");
  }, [clearTransient, router]);
  const [tab, setTab] = useState<Tab>("chat");
  const [tabDir, setTabDir] = useState<"left" | "right">("right");
  /* Keep-alive tabs: a visited tab stays mounted (hidden), so chat
     search/quote/draft, Learn and Stories state survive switching.
     Safety is the one exception across a role switch (see render). */
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(["chat"]));
  /* Directional tab switch: slide in from the side the tab sits on. */
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const selectTab = useCallback((next: Tab) => {
    stopAllAudio();
    setVisitedTabs((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
    const from = TABS.findIndex((t) => t.id === tabRef.current);
    const to = TABS.findIndex((t) => t.id === next);
    if (to !== from) setTabDir(to > from ? "right" : "left");
    setTab(next);
  }, []);
  const [chatListOpen, setChatListOpen] = useState(false);
  const [elderView, setElderView] = useState<ElderView>("chat");
  const changeElderView = useCallback((next: ElderView) => {
    stopAllAudio();
    setElderView(next);
  }, []);
  const [approveChapter, setApproveChapter] = useState<Chapter | null>(null);
  const [lesson, setLesson] = useState<{ data: LessonData; msgId?: string; source?: "family" | "ai" | "practice" } | null>(null);
  const [toast, setToast] = useState<{ text: string; actionLabel?: string; action?: () => void } | null>(null);
  const [dropKey, setDropKey] = useState(0);
  const [live, setLive] = useState<boolean | null>(null);
  const [banner, setBanner] = useState("");
  const [online, setOnline] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const streak = computeStreak(state.learnDays, state.freezeUsedDays);
  const roleRef = useRef(role);
  roleRef.current = role;

  /* One sync round with THIS phone's role, merging (never overwriting)
     so edits made while the round was in flight survive it. Called
     immediately on link (Safety onRequestSync/onLinked), on role
     change, on reconnect, after a message lands, and on an interval. */
  const runSync = useCallback(async (forRole: Role = roleRef.current) => {
    /* Never sync as an unconfirmed person, and never during/after a
     * delete/reset wipe in this mount — that is how deleted data used
     * to sync straight back. */
    if (deletingRef.current || pendingSwitchRef.current || !roleReadyRef.current) return;
    const cur = stateRef.current;
    /* Sync links ONE pair of phones, so only the default Ammamma thread
       crosses. Other relatives' threads stay on this phone until their
       own phone is linked with their own family code — their messages
       must never land on the wrong person's phone. Words are the
       learner's own progress and sync as before. */
    const inDefault = (x: { conversationId?: string }) =>
      conversationIdOf(x) === DEFAULT_CONVERSATION_ID;
    const start = {
      messages: cur.messages.filter(inDefault),
      words: cur.words,
      chapters: cur.chapters.filter(inDefault),
    };
    const r = await syncNow(start, { role: forRole });
    if (!r.merged || r.aborted || deletingRef.current) return;
    const merged = r.merged;
    setState((prev) => {
      /* Protect edits made while the round was in flight (newer than the
         snapshot we sent) without resurrecting remotely deleted items
         that were untouched locally. */
      const stamp = (x: { updatedAt?: number; createdAt?: number; learnedAt?: number }) =>
        x.updatedAt ?? x.createdAt ?? x.learnedAt ?? 0;
      const inFlight = <T extends { id: string; updatedAt?: number; createdAt?: number; learnedAt?: number }>(
        now: T[], then: T[],
      ) => {
        const thenById = new Map(then.map((x) => [x.id, stamp(x)]));
        return now.filter((x) => !thenById.has(x.id) || stamp(x) > (thenById.get(x.id) ?? 0));
      };
      const local = {
        messages: prev.messages.filter(inDefault),
        words: prev.words,
        chapters: prev.chapters.filter(inDefault),
      };
      const settled = mergeSnapshots(merged, {
        messages: inFlight(local.messages, start.messages),
        words: inFlight(local.words, start.words),
        chapters: inFlight(local.chapters, start.chapters),
      }).merged;
      const byCreated = (a: { createdAt: number }, b: { createdAt: number }) => a.createdAt - b.createdAt;
      return {
        ...prev,
        messages: [...prev.messages.filter((m) => !inDefault(m)), ...settled.messages].sort(byCreated),
        words: settled.words,
        chapters: [...prev.chapters.filter((c) => !inDefault(c)), ...settled.chapters].sort(byCreated),
      };
    });
  }, []);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleSync = useCallback(() => {
    if (deletingRef.current) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => void runSync(), 1200);
  }, [runSync]);

  useEffect(() => {
    if (!hydrated) return;
    void runSync(role);
    const iv = setInterval(() => {
      if (!document.hidden) void runSync(roleRef.current);
    }, 30000);
    const onOnlineSync = () => void runSync(roleRef.current);
    window.addEventListener("online", onOnlineSync);
    return () => { clearInterval(iv); window.removeEventListener("online", onOnlineSync); };
  }, [hydrated, role, runSync]);

  /* Playback never follows the person across a tab, role, mode, elder
     view or relative switch — the next screen starts silent. */
  const activeConversationId = state.activeConversationId || DEFAULT_CONVERSATION_ID;
  const audioScope = `${tab}|${role}|${mode}|${elderView}|${activeConversationId}|${chatListOpen}`;
  const prevAudioScope = useRef(audioScope);
  useEffect(() => {
    if (prevAudioScope.current !== audioScope) {
      prevAudioScope.current = audioScope;
      stopAllAudio();
    }
  }, [audioScope]);

  useEffect(() => {
    const saved = loadState();
    const remembered = rememberedRole();
    /* URL role cannot bypass memory or confirmation:
     *  - URL matches memory (the welcome-door path, which remembers
     *    first): open straight away.
     *  - URL disagrees with memory, or no memory exists: double-confirm
     *    gate; nothing renders and nothing syncs until it resolves.
     *  - Bare /chat: memory decides; no memory goes to the doors. */
    let resolvedRole: Role | null = null;
    if (initialRole && initialRole === remembered) {
      resolvedRole = initialRole;
    } else if (initialRole) {
      if (remembered) setRole(remembered);
      setPendingSwitch({ next: initialRole, stage: 1, source: "url" });
    } else if (remembered) {
      resolvedRole = remembered;
    } else {
      router.replace("/");
      return;
    }
    if (resolvedRole) {
      setRole(resolvedRole);
      roleReadyRef.current = true;
      setRoleReady(true);
    }
    if (saved) setState(applyFreeze({ ...saved, role: resolvedRole ?? remembered ?? initialRole ?? "grandchild" }));
    setHydrated(true);
    void apiStatus().then((s) => {
      setLive(s.live);
      if (!deletingRef.current) setState((prev) => ({ ...prev, demo: !s.live }));
    });
    const onOnline = () => { setOnline(true); setBanner(""); };
    const onOffline = () => { setOnline(false); setBanner("You are offline. Voice notes stay safe here and send when you are back."); };
    setOnline(navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    /* No saving before identity resolves, and none after delete/reset
     * starts wiping — otherwise this effect recreates the chat key
     * that was just cleared. */
    if (hydrated && roleReady && persistenceEnabledRef.current) saveState({ ...state, role });
  }, [hydrated, roleReady, state, role]);

  // Mark the other side's messages seen shortly after viewing THAT
  // thread (unread divider + chat-list counts clear). Other relatives'
  // unread counts must survive: only the visible conversation is marked.
  const visibleConversationId = role === "ammamma" ? DEFAULT_CONVERSATION_ID : activeConversationId;
  const chatVisible = roleReady && !pendingSwitch && mode === "family" && (role === "ammamma" ? elderView === "chat" : tab === "chat" && !chatListOpen);
  useEffect(() => {
    if (!chatVisible) return;
    const t = setTimeout(() => {
      setState((s) => {
        const mine = (m: Message) => conversationIdOf(m) === visibleConversationId;
        if (!s.messages.some((m) => mine(m) && m.sender !== role && !m.seen && !m.isSample)) return s;
        const now = Date.now();
        return {
          ...s,
          messages: s.messages.map((m) =>
            mine(m) && m.sender !== role && !m.seen ? { ...m, seen: true, seenAt: now, updatedAt: now } : m),
        };
      });
    }, 2500);
    return () => clearTimeout(t);
  }, [role, chatVisible, visibleConversationId, state.messages.length]);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((text: string, actionLabel?: string, action?: () => void) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, actionLabel, action });
    toastTimer.current = setTimeout(() => setToast(null), actionLabel ? 6000 : 2400);
  }, []);
  /* Toast clears the bottom nav, and the composer too in chat/elder.
     Text wraps (no nowrap clipping on a 390px phone). */
  const toastEl = (variant: "" | "above-composer" | "elder" = "") => toast && (
    <div className={`ak-toast${variant ? ` ak-toast--${variant}` : ""}`} role="status">
      <span>{toast.text}</span>
      {toast.actionLabel && (
        <button onClick={() => { toast.action?.(); setToast(null); }}
          className="bg-peach text-maroon font-bold rounded-[24px] px-[14px] min-h-[56px] shrink-0">
          {toast.actionLabel}
        </button>
      )}
    </div>
  );

  /* Every message mutation stamps updatedAt: sync is last-write-wins on
     it, so an unstamped edit would lose to the other phone's copy. */
  const patchMsg = useCallback((id: string, patch: Partial<Message>) => {
    const now = patch.updatedAt ?? Date.now();
    /* Per-field stamps for sync's field-level merge: pin/reaction/seen/
     * lessonDone each carry their own edit time, so concurrent edits
     * on the two phones merge instead of overwriting each other. */
    const stamped: Partial<Message> = { ...patch, updatedAt: now };
    if ("pinned" in patch) stamped.pinnedAt = patch.pinnedAt ?? now;
    if ("reaction" in patch || "reacted" in patch) stamped.reactionAt = patch.reactionAt ?? now;
    if ("seen" in patch) stamped.seenAt = patch.seenAt ?? now;
    if ("lessonDone" in patch) stamped.lessonDoneAt = patch.lessonDoneAt ?? now;
    setState((s) => ({ ...s, messages: s.messages.map((m) => (m.id === id ? { ...m, ...stamped } : m)) }));
  }, []);

  /* One AbortController per in-flight message pipeline, so Cancel and
     Retry can stop a slow/stuck run. A superseded run must never patch
     the bubble afterwards (that is how an offline text note was once
     overwritten by a canned demo voice bubble on reconnect). */
  const pipelineCtrls = useRef(new Map<string, AbortController>());
  const beginPipeline = useCallback((id: string) => {
    pipelineCtrls.current.get(id)?.abort();
    const ctrl = new AbortController();
    pipelineCtrls.current.set(id, ctrl);
    return ctrl;
  }, []);
  const endPipeline = useCallback((id: string, ctrl: AbortController) => {
    if (pipelineCtrls.current.get(id) === ctrl) pipelineCtrls.current.delete(id);
  }, []);

  const cancelMsg = useCallback((id: string) => {
    pipelineCtrls.current.get(id)?.abort();
    pipelineCtrls.current.delete(id);
    patchMsg(id, {
      status: "failed", pipelineStep: undefined,
      error: "Cancelled. Your message is safe here — tap Retry when ready.",
    });
  }, [patchMsg]);

  /**
   * Shared tail of both pipelines: lesson + app voice in parallel (both
   * only need the transcript/translation), then mark sent. Preserves the
   * user's own transcript/translation exactly; demo fallbacks only fill
   * gaps, never replace real words.
   */
  const finishPipeline = useCallback(async (
    msg: Message, transcript: string, translation: string, demoIn: boolean, signal: AbortSignal,
  ) => {
    const sender = msg.sender;
    const tgtLang = sender === "ammamma" ? "en-IN" : "te-IN";
    const learner: Role = sender === "ammamma" ? "grandchild" : "ammamma";
    let demo = demoIn;
    patchMsg(msg.id, { transcript, translation, pipelineStep: "lesson", demo });
    const [ls, sp] = await Promise.all([
      apiLesson(transcript, learner, signal).catch((e) => {
        if (isAbortError(e)) throw e;
        return null;
      }),
      translation
        ? apiSpeak(translation, tgtLang, "ammamma", signal).catch((e) => {
            if (isAbortError(e) && signal.aborted) throw e;
            return null; // app voice is best-effort; message still sends
          })
        : Promise.resolve(null),
    ]);
    if (signal.aborted) return;
    if (ls?.creditsFinished || sp?.creditsFinished) {
      setBanner("Voice credits finished — the chat still works. Add credits to go live again.");
      demo = true;
    }
    if (ls?.demo || sp?.demo) demo = true;
    const lessonData = (ls ? lessonFromApi(ls.data, learner) : null) ?? demoLessonFor(transcript, learner);
    let appVoiceAudioId = msg.appVoiceAudioId;
    if (sp?.ok && sp.data.audioBase64) {
      appVoiceAudioId = `appvoice-${msg.id}`;
      await putAudio(appVoiceAudioId, base64ToBlob(sp.data.audioBase64));
    }
    if (signal.aborted) return;
    patchMsg(msg.id, {
      transcript, translation, lesson: lessonData, appVoiceAudioId,
      status: "sent", pipelineStep: "done", demo, error: undefined,
    });
    if (demo) setState((st) => ({ ...st, demo: true }));
    scheduleSync(); // landed message crosses to the other phone now, not in 30s
  }, [patchMsg, scheduleSync]);

  /**
   * Voice pipeline: bubble first (playable), then transcribe -> translate
   * -> lesson + app voice, filling the bubble step by step. Any failure
   * keeps the audio and the user's words, and offers Retry; 402 shows
   * credits banner + demo fallback. Each step has a client timeout.
   */
  const runVoicePipeline = useCallback(async (msg: Message) => {
    const ctrl = beginPipeline(msg.id);
    const { signal } = ctrl;
    const sender = msg.sender;
    const srcLang = sender === "ammamma" ? "te-IN" : "en-IN";
    const tgtLang = sender === "ammamma" ? "en-IN" : "te-IN";
    let demo = stateRef.current.demo;
    // A real transcript already on the bubble is never overwritten.
    let transcript = msg.transcript && msg.transcript !== "…" ? msg.transcript : "";
    let translation = msg.translation;
    try {
      patchMsg(msg.id, { status: "sending", pipelineStep: "transcribe", error: undefined });
      if (!transcript) {
        const blob = msg.audioId ? await getAudio(msg.audioId) : null;
        if (signal.aborted) return;
        const tr = await apiTranscribe(blob, srcLang, `voice.${blob ? extForMime(blob.type) : "webm"}`, signal);
        if (signal.aborted) return;
        if (tr.creditsFinished) {
          setBanner("Voice credits finished — the chat still works. Add credits to go live again.");
          demo = true;
        } else if (!tr.ok) throw new Error(tr.data.error ?? "Transcription failed");
        if (tr.demo) demo = true;
        if (tr.data.transcript && tr.data.transcript !== "…") transcript = tr.data.transcript;
      }
      if (!transcript) {
        // Demo/no-recording fallback only: no real words exist to preserve.
        transcript = sender === "ammamma" ? "ఈరోజు పప్పు, అన్నం చేశాను" : "Save some for me, Ammamma!";
        demo = true;
      }
      patchMsg(msg.id, { transcript, pipelineStep: "translate", demo });
      const tl = await apiTranslate(transcript, srcLang, tgtLang, signal);
      if (signal.aborted) return;
      if (tl.creditsFinished) {
        setBanner("Voice credits finished — the chat still works. Add credits to go live again.");
        demo = true;
      } else if (!tl.ok && !tl.data.translatedText) throw new Error(tl.data.error ?? "Translation failed");
      if (tl.demo) demo = true;
      if (tl.data.translatedText) translation = tl.data.translatedText;
      await finishPipeline(msg, transcript, translation, demo, signal);
    } catch (e) {
      if (signal.aborted) return; // Cancel already patched the bubble.
      patchMsg(msg.id, {
        status: "failed", pipelineStep: undefined,
        ...(transcript ? { transcript } : {}),
        error: e instanceof Error ? e.message : "Something failed. Your voice note is safe — tap Retry.",
      });
    } finally {
      endPipeline(msg.id, ctrl);
    }
  }, [beginPipeline, endPipeline, finishPipeline, patchMsg]);

  /** Text pipeline: same bubble, same id, user's exact words preserved. */
  const runTextPipeline = useCallback(async (msg: Message) => {
    const ctrl = beginPipeline(msg.id);
    const { signal } = ctrl;
    const srcLang = msg.sender === "ammamma" ? "te-IN" : "en-IN";
    const tgtLang = msg.sender === "ammamma" ? "en-IN" : "te-IN";
    let demo = stateRef.current.demo;
    try {
      patchMsg(msg.id, { status: "sending", pipelineStep: "translate", error: undefined });
      const tl = await apiTranslate(msg.transcript, srcLang, tgtLang, signal);
      if (signal.aborted) return;
      if (tl.creditsFinished) {
        setBanner("Voice credits finished — the chat still works.");
        demo = true;
      } else if (!tl.ok && !tl.data.translatedText) {
        throw new Error(tl.data.error ?? "Translation failed. Your message is safe — tap Retry.");
      }
      if (tl.demo) demo = true;
      const translation = tl.data.translatedText ?? msg.translation ?? msg.transcript;
      await finishPipeline(msg, msg.transcript, translation, demo, signal);
    } catch (e) {
      if (signal.aborted) return;
      patchMsg(msg.id, {
        status: "failed", pipelineStep: undefined,
        error: e instanceof Error ? e.message : "Translation failed. Your message is safe — tap Retry.",
      });
    } finally {
      endPipeline(msg.id, ctrl);
    }
  }, [beginPipeline, endPipeline, finishPipeline, patchMsg]);

  const sendVoice = useCallback((
    blob: Blob | null, durationSec: number, thread = "Childhood home", quote?: Message | null,
    conversationId?: string,
  ) => {
    const now = Date.now();
    const id = `m${now}-${Math.random().toString(36).slice(2, 7)}`;
    // Elder: her one direct chat. Grandchild: the open relative (or the
    // lesson's own thread for a lesson reply) — but only a conversation
    // that actually exists; an unknown id folds to the default thread.
    const known = ensureConversations(stateRef.current.conversations);
    const targetConversationId = role === "ammamma"
      ? DEFAULT_CONVERSATION_ID
      : known.some((c) => c.id === (conversationId ?? activeConversationId))
        ? (conversationId ?? activeConversationId)
        : DEFAULT_CONVERSATION_ID;
    /* A quote only travels inside its own relative's thread. A stale
     * quote from another thread (kept-alive chat state) is dropped,
     * never carried across. */
    const safeQuote = quote && conversationIdOf(quote) === targetConversationId ? quote : null;
    const msg: Message = {
      id, sender: role, kind: "voice", transcript: "…", translation: "",
      language: role === "ammamma" ? "telugu" : "english",
      durationSec: Math.max(1, durationSec),
      time: new Date(now).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }),
      createdAt: now, updatedAt: now, status: "sending", thread,
      conversationId: targetConversationId,
      audioId: blob ? `audio-${id}` : undefined,
      quotedId: safeQuote?.id, quotedText: safeQuote ? safeQuote.transcript.slice(0, 70) : undefined,
      seen: true, demo: !blob || stateRef.current.demo,
    };
    setState((s) => ({ ...s, messages: [...s.messages, msg] }));
    setDropKey((k) => k + 1);
    if (role === "ammamma") showToast("పంపించారు · Sent");
    void (async () => {
      if (blob && msg.audioId) await putAudio(msg.audioId, blob);
      await runVoicePipeline(msg);
    })();
  }, [role, activeConversationId, runVoicePipeline, showToast]);

  const sendText = useCallback((text: string, thread = "Childhood home", quote?: Message | null) => {
    const now = Date.now();
    const id = `m${now}-${Math.random().toString(36).slice(2, 7)}`;
    const targetConversationId = role === "ammamma" ? DEFAULT_CONVERSATION_ID : activeConversationId;
    const safeQuote = quote && conversationIdOf(quote) === targetConversationId ? quote : null;
    const msg: Message = {
      id, sender: role, kind: "text", transcript: text, translation: "",
      language: role === "ammamma" ? "telugu" : "english",
      durationSec: 0,
      time: new Date(now).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }),
      createdAt: now, updatedAt: now, status: "sending", thread,
      conversationId: targetConversationId,
      quotedId: safeQuote?.id, quotedText: safeQuote ? safeQuote.transcript.slice(0, 70) : undefined,
      seen: true, demo: stateRef.current.demo,
    };
    setState((s) => ({ ...s, messages: [...s.messages, msg] }));
    void runTextPipeline(msg);
  }, [role, activeConversationId, runTextPipeline]);

  /** Retry runs the pipeline matching the message kind, in place:
      same bubble, same words, quote/reaction/pin all preserved. */
  const retryMsg = useCallback((id: string) => {
    const msg = stateRef.current.messages.find((m) => m.id === id);
    if (!msg || msg.status === "sending") return;
    if (msg.kind === "text") void runTextPipeline(msg);
    else void runVoicePipeline(msg);
  }, [runTextPipeline, runVoicePipeline]);

  // Auto-retry failed notes when back online (never ones the user
  // cancelled, and never through the wrong pipeline).
  useEffect(() => {
    if (!online) return;
    stateRef.current.messages
      .filter((m) => m.status === "failed" && !m.error?.startsWith("Cancelled"))
      .forEach((m) => retryMsg(m.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  /* LessonTab awards XP in slices (max 20, same-day ledger) and reports
     only the delta this completion earned. Award exactly that, clamped
     — never a flat +20 — and say so in the toast. */
  const completeLesson = useCallback((reply: { blob: Blob | null; dur: number } | null, xpDelta = 0) => {
    if (!lesson) return;
    stopAllAudio();
    const xp = Number.isFinite(xpDelta) ? Math.min(20, Math.max(0, Math.round(xpDelta))) : 0;
    const now = Date.now();
    const data = lesson.data;
    const known = WORDS.find((w) => w.id === data.id);
    const today = dayKey(new Date());
    setState((s) => {
      if (xp <= 0) return s; // skip-everything finish: no learned word, no streak day
      const existing = s.words.find((w) => w.id === data.id);
      const entry = {
        id: data.id,
        telugu: known?.telugu ?? (data.learnLang === "telugu" ? data.word : data.meaning),
        english: known?.english ?? (data.learnLang === "english" ? data.word : data.meaning),
        transliteration: data.transliteration ?? known?.transliteration ?? "",
        learnedAt: existing?.learnedAt ?? now,
        reviews: (existing?.reviews ?? 0) + 1,
        dueAt: now + 86400000 * Math.min(7, (existing?.reviews ?? 0) + 1),
        sourceMsgId: lesson.msgId,
        updatedAt: now,
      };
      const newStreak = computeStreak(
        s.learnDays.includes(today) ? s.learnDays : [...s.learnDays, today],
        s.freezeUsedDays,
      );
      return {
        ...s,
        // Freeze rule: earn 1 freeze every 3-day streak milestone, max 2 held.
        freeze: newStreak > 0 && newStreak % 3 === 0 && !s.learnDays.includes(today)
          ? Math.min(2, s.freeze + 1) : s.freeze,
        xp: s.xp + xp,
        learnDays: s.learnDays.includes(today) ? s.learnDays : [...s.learnDays, today],
        words: existing ? s.words.map((w) => (w.id === data.id ? entry : w)) : [...s.words, entry],
        messages: lesson.msgId
          ? s.messages.map((m) => (m.id === lesson.msgId ? { ...m, lessonDone: true, lessonDoneAt: now, updatedAt: now } : m))
          : s.messages,
      };
    });
    const sourceMsg = lesson.msgId
      ? stateRef.current.messages.find((m) => m.id === lesson.msgId)
      : undefined;
    const thread = sourceMsg?.thread ?? "Childhood home";
    const source = lesson.source ?? (lesson.msgId ? "family" : "practice");
    setLesson(null);
    scheduleSync();
    const xpText = xp > 0 ? `+${xp} XP · Lesson complete` : "Lesson finished · no XP earned this time";
    if (reply && source === "family") {
      showToast(role === "ammamma" ? "బాగుంది! పాఠం పూర్తయింది" : xpText);
      // Reply lands in the same relative's thread the lesson came from.
      sendVoice(reply.blob, reply.dur, thread, null, sourceMsg ? conversationIdOf(sourceMsg) : undefined);
    } else if (reply) {
      const note = source === "ai"
        ? "Practice reply kept here — not sent to your real Ammamma"
        : "Practice reply — not sent";
      showToast(role === "ammamma" ? `బాగుంది! పాఠం పూర్తయింది · ${note}` : `${xpText} · ${note}`);
    } else {
      showToast(role === "ammamma" ? "బాగుంది! పాఠం పూర్తయింది" : xpText);
    }
  }, [lesson, role, sendVoice, showToast, scheduleSync]);

  const handlers: BubbleHandlers = useMemo(() => ({
    onLesson: (msg) => {
      if (!msg.lesson) return;
      stopAllAudio();
      setLesson({ data: lessonForViewer(msg.lesson, role), msgId: msg.id, source: msg.isSample ? "practice" : "family" });
    },
    onReact: (id, reaction) => { patchMsg(id, { reaction, reacted: !!reaction }); scheduleSync(); },
    onPin: (id) => {
      const target = stateRef.current.messages.find((m) => m.id === id);
      if (!target) return;
      const wasPinned = target.pinned;
      /* Pin cap is per relative: pins in another thread neither block
       * nor leak into this one. Enforced here too, not only in the
       * banner UI, so a stale handler cannot over-pin. */
      if (!wasPinned) {
        const pinnedHere = stateRef.current.messages.filter(
          (m) => m.pinned && conversationIdOf(m) === conversationIdOf(target),
        ).length;
        if (pinnedHere >= 3) {
          showToast("Only 3 messages can be pinned in this chat. Unpin one first.");
          return;
        }
      }
      patchMsg(id, { pinned: !wasPinned });
      scheduleSync();
      showToast(wasPinned ? "Unpinned" : "Pinned", "Undo", () => {
        patchMsg(id, { pinned: !!wasPinned });
        scheduleSync();
      });
    },
    onRetry: retryMsg,
    onCancel: cancelMsg,
    onHeard: (id) => {
      const m = stateRef.current.messages.find((x) => x.id === id);
      if (m?.status === "sent") { patchMsg(id, { status: "heard", seen: true }); scheduleSync(); }
    },
    onAppVoiceReady: (id, audioId) => patchMsg(id, { appVoiceAudioId: audioId }),
  }), [patchMsg, retryMsg, cancelMsg, showToast, role, scheduleSync]);

  /* Many relatives (grandchild chat list). Elder never sees the list:
     her one direct chat is the default conversation. */
  const conversations = useMemo(
    () => ensureConversations(state.conversations),
    [state.conversations],
  );
  const activeConversation: Conversation =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0];
  const activeMessages = useMemo(
    () => state.messages.filter((m) => conversationIdOf(m) === activeConversation.id),
    [state.messages, activeConversation.id],
  );
  const elderMessages = useMemo(
    () => state.messages.filter((m) => conversationIdOf(m) === DEFAULT_CONVERSATION_ID),
    [state.messages],
  );
  const selectConversation = useCallback((id: string) => {
    /* Only a real conversation can become active: an unknown id would
     * otherwise persist and silently fold into the default thread. */
    if (!ensureConversations(stateRef.current.conversations).some((c) => c.id === id)) return;
    stopAllAudio();
    setChatListOpen(false);
    setState((s) => (s.activeConversationId === id ? s : { ...s, activeConversationId: id }));
  }, []);
  const addRelative = useCallback((name: string, relation: string) => {
    /* Same name+relation twice is the same relative, not a second
     * thread splitting their messages: open the existing one. */
    const existing = ensureConversations(stateRef.current.conversations).find(
      (c) => c.name.trim().toLowerCase() === name.trim().toLowerCase() &&
        c.relation.trim().toLowerCase() === (relation.trim() || "Relative").toLowerCase(),
    );
    if (existing) {
      stopAllAudio();
      setChatListOpen(false);
      setState((s) => ({ ...s, activeConversationId: existing.id }));
      showToast(`${existing.name} is already in your chats — opened that thread`);
      return;
    }
    const now = Date.now();
    const conversation: Conversation = {
      id: `rel-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim().slice(0, 60) || "Relative",
      relation: relation.trim().slice(0, 60) || "Relative",
      createdAt: now, updatedAt: now, pairCodeNote: PAIR_CODE_NOTE,
    };
    stopAllAudio();
    setChatListOpen(false);
    setState((s) => ({
      ...s,
      conversations: [...ensureConversations(s.conversations), conversation],
      activeConversationId: conversation.id,
    }));
    showToast(`${conversation.name} added — this thread stays on this phone until their own family code links their phone`);
  }, [showToast]);

  const threadsReady = useMemo(() => {
    const byThread = new Map<string, Message[]>();
    // Chapters grow from the open relative's notes only, never mixed.
    state.messages
      .filter((m) => m.kind === "voice" && !m.isSample && conversationIdOf(m) === activeConversation.id)
      .forEach((m) => {
      byThread.set(m.thread, [...(byThread.get(m.thread) ?? []), m]);
    });
    return [...byThread.entries()]
      .filter(([thread, msgs]) => msgs.length >= 3 && !state.chapters.some(
        // The labelled sample chapter shares the default thread name; it
        // must never block a real chapter from the family's own notes.
        (c) => !c.isSample && c.thread === thread && conversationIdOf(c) === activeConversation.id && c.msgIds.length >= msgs.length))
      .map(([thread, msgs]) => ({ thread, count: msgs.length }));
  }, [state.messages, state.chapters, activeConversation.id]);

  function makeChapter(thread: string) {
    const msgs = state.messages.filter(
      (m) => m.thread === thread && m.kind === "voice" && !m.isSample
        && conversationIdOf(m) === activeConversation.id);
    if (msgs.length < 3) return;
    const now = Date.now();
    const chapter: Chapter = {
      id: `ch-${now}`,
      title: thread,
      titleTelugu: thread === "Today's food" ? "పప్పు అన్నం" : "మన కథ",
      thread,
      conversationId: activeConversation.id,
      msgIds: msgs.map((m) => m.id),
      status: "draft",
      statusAt: now,
      createdAt: now,
      updatedAt: now,
    };
    setState((s) => ({ ...s, chapters: [...s.chapters, chapter] }));
    scheduleSync();
    showToast(`Chapter made from ${msgs.length} voice notes`);
  }

  function askAmmamma(chapter: Chapter) {
    /* Only Ammamma's own (default-thread) chapter goes to Ammamma for
     * approval. Another relative's chapter must never appear on her
     * screen, and she is not its approver. */
    if (conversationIdOf(chapter) !== DEFAULT_CONVERSATION_ID) {
      showToast("This chapter is from another relative's thread — only that relative can approve sharing it, on their own phone.");
      return;
    }
    const now = Date.now();
    setState((s) => ({
      ...s,
      chapters: s.chapters.map((c) => (c.id === chapter.id ? { ...c, status: "pending" as const, statusAt: now, updatedAt: now } : c)),
    }));
    scheduleSync();
    setApproveChapter({ ...chapter, status: "pending", statusAt: now, updatedAt: now });
    stopAllAudio();
    changeElderView("handoff");
    setRole("ammamma");
  }

  function decideChapter(chapter: Chapter, share: boolean) {
    if (conversationIdOf(chapter) !== DEFAULT_CONVERSATION_ID) return;
    const now = Date.now();
    setState((s) => ({
      ...s,
      sharing: share,
      chapters: s.chapters.map((c) => (c.id === chapter.id
        ? { ...c, status: share ? "approved" as const : "private" as const, statusAt: now, updatedAt: now } : c)),
    }));
    scheduleSync();
    showToast(share ? "పంచుకోవచ్చు · Allowed to share with your approval" : "మన మధ్యే ఉంటుంది · Kept private");
    setApproveChapter(null);
    changeElderView("chat");
  }

  /* Shared safety handlers: grandchild Safety tab and ElderChat's
     safety sheet get the same real export/delete/reset. Sharing is
     asymmetric — Ammamma's toggle is real both ways (she is the
     approver); the grandchild can only turn it off, never on. */
  const exportData = {
    exportedAt: new Date().toISOString(),
    messages: state.messages, chapters: state.chapters, words: state.words,
    conversations, activeConversationId: activeConversation.id,
    xp: state.xp, learnDays: state.learnDays, sharing: state.sharing,
  };
  /**
   * Delete-all and reset-to-sample share one complete wipe (Safety
   * double-confirms both before calling):
   *  1. Stop everything that could write back: audio, pipelines, sync
   *     timer, and the save-on-change effect.
   *  2. Tombstone the synced scope (default thread + words) on the
   *     server, including rows only the server has, and unpair. Offline,
   *     tombstones queue as pendingDelete and flush later; only the
   *     sync-meta key is preserved for that, nothing else.
   *  3. Clear audio IndexedDB, then EVERY app store: chat state, sync
   *     meta, AI history, lesson/letters/daily/louder keys, role
   *     memory, walkthrough seen-flag, session storage, Cache Storage.
   *  4. Leave to the welcome doors — role/walkthrough are gone, so the
   *     next person chooses afresh. Reset differs only in that the
   *     labelled sample is what a fresh start will seed.
   */
  const wipeAll = useCallback(async (kind: "delete" | "reset") => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    persistenceEnabledRef.current = false;
    clearTransient();
    setPendingSwitch(null);
    if (syncTimer.current) clearTimeout(syncTimer.current);
    pipelineCtrls.current.forEach((ctrl) => ctrl.abort());
    pipelineCtrls.current.clear();
    const cur = stateRef.current;
    const inDefault = (x: { conversationId?: string }) =>
      conversationIdOf(x) === DEFAULT_CONVERSATION_ID;
    const result = await deleteSyncedData({
      messages: cur.messages.filter(inDefault),
      words: cur.words,
      chapters: cur.chapters.filter(inDefault),
    });
    await clearAudio();
    await clearAllLocalData({
      preserveLocalKeys: result.pending ? [SYNC_META_KEY] : [],
    });
    forgetRole();
    setSessionEpoch((e) => e + 1);
    setState(kind === "delete"
      ? { ...seedState(roleRef.current), messages: [], chapters: [], words: [], xp: 0, learnDays: [], sharing: false }
      : seedState(roleRef.current));
    router.replace("/");
  }, [clearTransient, router]);
  const deleteAll = useCallback(() => wipeAll("delete"), [wipeAll]);
  const resetDemo = useCallback(() => wipeAll("reset"), [wipeAll]);
  /* No toast on link/unlink: the Safety screen already shows the
     connected/disconnected state in-flow, and a floating pill only
     covered its buttons. */
  const onLinked = useCallback(() => { void runSync(roleRef.current); }, [runSync]);
  const onUnpaired = useCallback(() => {}, []);

  /* Double-confirm person-switch gate. For a URL role that disagrees
   * with memory this is the ONLY thing rendered (no chat behind it);
   * for an in-app switch tap it overlays the current person's screen.
   * Only the second Yes adopts the new person and remembers them. */
  const switchGate = pendingSwitch && (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-paper/95 px-5" role="alertdialog"
      aria-label={pendingSwitch.stage === 2 ? "Confirm changing person again" : "Confirm changing person"}>
      <div className="w-full max-w-md rounded-[22px] bg-white px-5 py-5 ring-2 ring-maroon/40 flex flex-col gap-3">
        <p className="text-center text-[20px] font-extrabold leading-[1.45] text-ink">
          {pendingSwitch.stage === 1
            ? pendingSwitch.next === "ammamma"
              ? "ఈ ఫోన్ ఇప్పుడు అమ్మమ్మ వాడుతున్నారా? · Is Ammamma using this phone now?"
              : "Is the grandchild using this phone now? · మనవడు / మనవరాలు వాడుతున్నారా?"
            : pendingSwitch.next === "ammamma"
              ? "మీరు ఖచ్చితంగా ఉన్నారా? ఈ ఫోన్ అమ్మమ్మదిగా గుర్తుంచుకుంటుంది. · Are you sure? This phone will remember it belongs to Ammamma."
              : "Are you sure? This phone will remember it belongs to the grandchild. · మీరు ఖచ్చితంగా ఉన్నారా?"}
        </p>
        <p className="text-center text-[14px] font-medium leading-[1.45] text-muted">
          {pendingSwitch.source === "url"
            ? "This link asked for a different person than this phone remembers. Nothing has been shown or shared yet."
            : "Chats and stories stay safe either way."}
        </p>
        <p className="text-center text-[14px] font-extrabold uppercase tracking-wide text-golddeep" aria-hidden>
          {pendingSwitch.stage} / 2
        </p>
        <div className="flex gap-3">
          <button type="button"
            onClick={() => {
              if (pendingSwitch.stage === 1) setPendingSwitch({ ...pendingSwitch, stage: 2 });
              else applyRoleSwitch(pendingSwitch.next);
            }}
            className="flex min-h-[64px] flex-1 items-center justify-center rounded-[18px] bg-forest px-3 text-[18px] font-extrabold text-white active:scale-[0.98]">
            {pendingSwitch.next === "ammamma" ? "అవును · YES" : "YES · అవును"}
          </button>
          <button type="button" onClick={cancelPendingSwitch}
            className="flex min-h-[64px] flex-1 items-center justify-center rounded-[18px] border-[3px] border-maroon bg-white px-3 text-[18px] font-extrabold text-maroon active:scale-[0.98]">
            {pendingSwitch.next === "ammamma" ? "వద్దు" : "NO · వద్దు"}
          </button>
        </div>
      </div>
    </div>
  );

  if (!roleReady) {
    return (
      <div className="ak-app ak-page-in" aria-busy={!pendingSwitch}>
        <BorderBand />
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[340px] rounded-[24px] border border-line/70 bg-white px-6 py-6 text-center shadow-sm" role="status">
            <p className="text-[20px] font-extrabold text-maroon">Ammamma Katha</p>
            <p lang="te" className="text-[17px] font-bold text-ink">అమ్మమ్మ కథ</p>
            <div className="mx-auto mt-4 h-1.5 w-32 overflow-hidden rounded-full bg-line/60" aria-hidden><div className="ak-boot-bar h-full w-1/2 rounded-full bg-maroon" /></div>
          </div>
        </div>
        {switchGate}
      </div>
    );
  }

  /* Lesson and AI Ammamma are overlays over whichever shell is showing,
     so opening/closing them never unmounts the chat/tab state beneath.
     AI stays mounted (hidden) in family mode across tab/mode switches,
     but is keyed by person + session epoch: a person switch, leave, or
     delete/reset remounts it so one person's AI draft/history-in-memory
     never follows the next person. */
  const lessonOverlay = lesson && (
    <div className="ak-lesson ak-page-in fixed inset-0 z-50">
      <LessonTab lesson={lesson.data} role={role}
        sourceMsg={lesson.msgId ? state.messages.find((m) => m.id === lesson.msgId) ?? null : null}
        live={live}
        onComplete={completeLesson}
        onClose={() => { stopAllAudio(); setLesson(null); }} />
    </div>
  );
  const aiOverlay = (
    <div className={mode === "ai" ? "fixed inset-0 z-40 flex flex-col bg-paper" : "hidden"}
      ref={(el) => { if (el) (el as HTMLElement & { inert: boolean }).inert = mode !== "ai"; }}
      style={{ paddingTop: "var(--ak-safe-top)" }} aria-hidden={mode !== "ai"}>
      <div className="ak-chat-wrap mx-auto flex w-full flex-1 min-h-0 flex-col overflow-hidden">
        <AiAmmammaChat key={`${role}-${sessionEpoch}`} viewer={role}
          onBack={() => changeMode("family")}
          onLesson={(data) => { stopAllAudio(); setLesson({ data, source: "ai" }); }} />
      </div>
    </div>
  );

  /* Elder approval queue is default-thread only — another relative's
   * pending chapter never surfaces on Ammamma's screen. */
  const pendingChapter = state.chapters.find(
    (c) => c.status === "pending" && !c.isSample && conversationIdOf(c) === DEFAULT_CONVERSATION_ID,
  ) ?? null;

  const HELP_TE = "నమస్తే అమ్మమ్మ. మాట్లాడాలంటే పెద్ద మైక్ నొక్కండి. మనవడి సందేశం వినాలంటే నీలం బటన్ నొక్కండి. పాఠం కోసం పసుపు కార్డు నొక్కండి.";
  async function speakHelp() {
    const res = await apiSpeak(HELP_TE, "te-IN").catch(() => null);
    if (res?.ok && res.data.audioBase64) {
      await playBlob("help", base64ToBlob(res.data.audioBase64));
      return;
    }
    await speakText("help", HELP_TE, "te-IN");
  }

  if (role === "ammamma") {
    const chapterToDecide = (approveChapter && !approveChapter.isSample && conversationIdOf(approveChapter) === DEFAULT_CONVERSATION_ID ? approveChapter : null) ?? pendingChapter;
    return (
      <div className="ak-app ak-app--elder ak-page-in">

        {/* Elder: one direct chat, kept mounted across help/approve so
            her draft/quote/scroll survive. Safety (linking, export,
            sharing, delete/reset) and ChangePerson live inside
            ElderChat; sharing toggle here is real both ways — she is
            the approver. */}
        <div key="elder-chat"
          className={elderView === "chat" ? "flex-1 min-h-0 flex flex-col ak-page-in" : "hidden"}>
          <ElderChat key={sessionEpoch} messages={elderMessages} pendingChapter={pendingChapter} banner={banner} dropKey={dropKey}
            live={live} onSendVoice={(blob, dur, q) => sendVoice(blob, dur, undefined, q)} onSendText={(t, q) => sendText(t, undefined, q)}
            handlers={handlers}
            onHelp={() => { changeElderView("help"); void speakHelp(); }}
            onApproveChapter={(c) => { setApproveChapter(c); changeElderView("approve"); }}
            onDecideChapter={decideChapter}
            onSwitchView={() => chooseRole("grandchild")}
            safety={{
              exportData,
              sharing: state.sharing,
              onToggleSharing: () => {
                const next = !state.sharing;
                setState((s) => ({ ...s, sharing: next }));
                showToast(next
                  ? "పంచుకోవచ్చు · Sharing on — with your approval"
                  : "మన మధ్యే ఉంటుంది · Sharing off. Chapters are private again");
              },
              onDeleteAll: deleteAll,
              onResetDemo: resetDemo,
              onRequestSync: () => runSync("ammamma"),
              onLinked,
              onUnpaired,
            }}
            onChangePerson={handleChangePerson}
            onOpenAi={() => changeMode("ai")} />
        </div>
        {elderView === "handoff" && (
          <div key="elder-handoff" className="flex-1 min-h-0 flex flex-col ak-page-in">
            <BorderBand compact />
            <div className="px-5 pt-8 flex flex-col items-center text-center gap-4">
              <CartoonAvatar role="ammamma" size={110} smile />
              <h2 lang="te" className="text-[26px] font-extrabold leading-[1.35] text-maroon">ఫోన్ అమ్మమ్మకి ఇవ్వండి</h2>
              <p className="text-muted text-[16px] font-medium leading-[1.45]">Give the phone to Ammamma.<br />Only she can say yes or no to sharing her story.</p>
              <button onClick={() => changeElderView("approve")}
                className="w-full max-w-sm bg-forest text-white font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[60px]">
                <span lang="te">నేను అమ్మమ్మను</span> · I am Ammamma
              </button>
              <button onClick={() => {
                changeElderView("chat");
                /* Handing the phone back to its remembered owner is not
                 * a person change; any other return gates double. */
                if (rememberedRole() === "grandchild") {
                  stopAllAudio();
                  setRole("grandchild");
                  router.replace("/chat?role=grandchild", { scroll: false });
                } else {
                  chooseRole("grandchild");
                }
              }}
                className="w-full max-w-sm bg-white text-forest font-bold text-[16px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
                Not now · Back
              </button>
            </div>
          </div>
        )}
        {elderView === "help" && (
          <div key="elder-help" className="flex-1 flex flex-col min-h-0 ak-page-in">
            <BorderBand compact />
            <div className="ak-scroll px-5 pt-2 pb-8 flex flex-col gap-4">
            <h2 lang="te" className="text-[27px] font-extrabold leading-[1.35] text-maroon">సహాయం · Help</h2>
            <div className="flex gap-3.5 bg-white rounded-[18px] px-4 py-4">
              <span className="w-12 h-12 rounded-full bg-indigo flex items-center justify-center shrink-0"><SpeakerHigh size={22} weight="fill" color="#ffffff" /></span>
              <div>
                <b lang="te" className="text-[18px] font-extrabold leading-[1.42]">వినండి</b>
                <button
                  onClick={() => void speakHelp()}
                  className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 bg-indigo text-white font-bold rounded-[24px] px-3.5 py-2 min-h-[56px] text-[15px] leading-[1.3]">
                  <Play size={18} weight="fill" /> <span lang="te">వినండి</span> <span lang="te" className="text-[14px]">యాప్ గొంతు</span>
                </button>
              </div>
            </div>
            <div className="flex gap-3.5 bg-white rounded-[18px] px-4 py-4">
              <span className="w-12 h-12 rounded-full bg-maroon flex items-center justify-center shrink-0"><Warning size={22} weight="fill" color="#ffffff" /></span>
              <div><b lang="te" className="text-[18px] font-extrabold leading-[1.42] text-maroon">జాగ్రత్త</b>
                <p lang="te" className="text-[15px] font-medium leading-[1.5] mt-1">డబ్బు / OTP అడిగితే కుటుంబాన్ని అడగండి.</p></div>
            </div>
            <div className="flex gap-3.5 bg-white rounded-[18px] px-4 py-4">
              <span className="w-12 h-12 rounded-full bg-forest flex items-center justify-center shrink-0"><Heart size={22} weight="fill" color="#ffffff" /></span>
              <div><b lang="te" className="text-[18px] font-extrabold leading-[1.42]">నేర్చుకున్న పదాలు</b>
                <p lang="te" className="text-muted text-[15px] font-medium leading-[1.5] mt-1">{state.words.length} పదాలు</p></div>
            </div>
            <button onClick={() => changeElderView("approve")}
              className="w-full bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
              <span lang="te">మీ కథ చూడండి</span>
            </button>
            <button onClick={() => changeMode("ai")}
              className="w-full bg-indigo text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px]">
              <span lang="te">AI అమ్మమ్మతో మాట్లాడండి</span>
              <span className="block text-[14px] font-semibold opacity-90" lang="te">నిజమైన మనిషి కాదు</span>
            </button>
            <button onClick={() => changeElderView("chat")}
              className="w-full bg-forest text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px]">
              <span lang="te">మనవడితో మాట్లాడండి</span>
            </button>
            <div className="flex justify-center">
              <ChangePerson currentRole="ammamma" onChanged={handleChangePerson} />
            </div>
            </div>
          </div>
        )}
        {elderView === "approve" && !chapterToDecide && (
          <div key="elder-approve-empty" className="flex-1 min-h-0 flex flex-col ak-page-in">
            <BorderBand compact />
            <div className="px-5 pt-6 flex flex-col items-center text-center gap-4">
              <CartoonAvatar role="ammamma" size={110} smile />
              <h2 lang="te" className="text-[26px] font-extrabold leading-[1.35] text-maroon">ఇంకా కథ లేదు</h2>
              <p lang="te" className="text-muted text-[16px] font-medium leading-[1.5]">మీ గొంతు నోట్లు కథగా మారతాయి.</p>
              <button onClick={() => changeElderView("chat")}
                className="w-full max-w-sm bg-forest text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px]">
                <span lang="te">మనవడితో మాట్లాడండి</span>
              </button>
            </div>
          </div>
        )}
        {elderView === "approve" && chapterToDecide && (
          <div key="elder-approve" className="flex-1 min-h-0 flex flex-col ak-page-in">
            <div className="ak-scroll">
            <BorderBand compact />
            <div className="pt-2 px-5 flex items-center justify-center gap-4">
              <CartoonAvatar role="ammamma" size={104} smile />
              <CartoonAvatar role="grandchild" size={84} smile />
            </div>
            <div className="px-5 pt-4 pb-6 flex flex-col gap-4">
              <h2 lang="te" className="text-[26px] font-extrabold leading-[1.35] text-maroon">మీ కథ సిద్ధంగా ఉంది</h2>
              <p className="text-muted text-[16px] font-medium leading-[1.42]">
                <span lang="te" className="font-bold text-ink">{chapterToDecide.titleTelugu}</span> · {chapterToDecide.title} · మీ గొంతుతోనే
              </p>
              <div className="flex flex-col gap-4">
                {chapterToDecide.msgIds.map((id) => elderMessages.find((m) => m.id === id)).filter(Boolean).map((m) => (
                  <div key={m!.id} className="bg-white rounded-[22px] px-[18px] py-5 flex flex-col gap-4">
                    <span lang={m!.language === "telugu" ? "te" : "en"} className="font-bold text-[18px] leading-[1.42] block">{m!.transcript}</span>
                    <span className="text-muted text-[16px] font-medium leading-[1.42]">{m!.translation}</span>
                  </div>
                ))}
              </div>
              <p className="text-center text-muted text-[16px] font-medium leading-[1.42]">
                మీరు ఒప్పుకుంటేనే పంచుకుంటాము.
              </p>
            </div>
            </div>
            {/* Decision stays visible: she never has to scroll to find it. */}
            <div className="shrink-0 border-t border-line/60 bg-paper px-5 pt-3 pb-[calc(12px+var(--ak-safe-bottom))]">
              <p lang="te" className="text-[20px] font-extrabold leading-[1.42] mb-2.5">ఈ కథను అందరితో పంచుకోవాలా?</p>
              <div className="flex flex-wrap gap-3">
                <button onClick={() => decideChapter(chapterToDecide, true)}
                  className="flex-1 min-w-[140px] bg-forest text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px]" lang="te">
                  అవును
                </button>
                <button onClick={() => decideChapter(chapterToDecide, false)}
                  className="flex-1 min-w-[140px] bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest" lang="te">
                  వద్దు
                </button>
              </div>
              <p lang="te" className="text-muted text-[15px] font-medium leading-[1.42] mt-2">వద్దు అంటే కథ మన మధ్యే ఉంటుంది.</p>
              <button onClick={() => changeElderView("chat")} className="mt-2 w-full min-h-[56px] rounded-[18px] bg-white px-4 text-[16px] font-extrabold text-muted ring-1 ring-line active:scale-[0.98]">
                <span lang="te">తర్వాత చూస్తాను</span>
              </button>
            </div>
          </div>
        )}
        {toastEl("elder")}
        {switchGate}
        {aiOverlay}
        {lessonOverlay}
      </div>
    );
  }

  /* Real-state counts for the laptop side panel / sidebar summary.
     No streak/XP/freeze here: those are seeded, so showing them in the
     shell would be mock stats. Words learnt starts at a true zero. */
  const voiceNoteCount = activeMessages.filter((m) => m.kind === "voice" && !m.isSample).length;
  const activeChapters = state.chapters.filter((c) => conversationIdOf(c) === activeConversation.id);
  const unreadTotal = state.messages.filter(
    (m) => m.sender === "ammamma" && !m.seen && !m.isSample).length;
  const sidePanel = (
    <aside className="ak-sidepanel" aria-label="Your katha so far">
      <section className="bg-white rounded-[22px] px-[18px] py-5">
        <h2 className="text-[20px] font-extrabold text-maroon leading-[1.42]">Your katha</h2>
        <dl className="mt-3 flex flex-col gap-2.5 text-[15px] font-medium">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">Words learnt</dt>
            <dd className="font-extrabold text-[18px]">{state.words.length}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">Voice notes</dt>
            <dd className="font-extrabold text-[18px]">{voiceNoteCount}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">Story chapters</dt>
            <dd className="font-extrabold text-[18px]">{activeChapters.length}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">Sharing</dt>
            <dd className="font-extrabold text-[15px]">{state.sharing ? "On" : "Off · private"}</dd>
          </div>
        </dl>
        {state.words.length === 0 && (
          <p className="text-muted text-[14px] font-medium mt-3 leading-[1.42]">
            Start from a voice note.
          </p>
        )}
      </section>

      {threadsReady.length > 0 && (
        <section className="bg-peach rounded-[22px] px-[18px] py-5">
          <h3 className="font-extrabold text-[17px] leading-[1.42]">Chapter ready</h3>
          <p className="text-[14px] font-medium mt-1 leading-[1.42]">
            “{threadsReady[0].thread}” · {threadsReady[0].count} notes
          </p>
          <button onClick={() => selectTab("stories")}
            className="mt-3 bg-forest text-white font-bold rounded-[24px] px-[14px] min-h-[56px] text-[15px]">
            Open Stories
          </button>
        </section>
      )}


    </aside>
  );

  return (
    <div className="ak-app">
      <Walkthrough key={sessionEpoch} onDone={() => selectTab("chat")} onStepChange={(step) => { if (step.id === "katha") selectTab("stories"); else if (step.id === "lesson") selectTab("learn"); else selectTab("chat"); }} />
      {/* Tablet icon rail (768-1023) / laptop sidebar (>=1024).
          Hidden on phone, where the bottom nav below is used instead. */}
      <aside className="ak-sidebar">
        <div className="ak-brand-full text-[28px] font-extrabold text-maroon leading-[1.42] px-2">Ammamma Katha</div>
        <div className="ak-brand-short text-[24px] font-extrabold text-maroon leading-[1.42] text-center" aria-hidden>AK</div>
        <span className="ak-sidebar-extra mt-2 mx-2 self-start inline-flex items-center"><LiveBindi live={live} showLabel /></span>
        <nav className="mt-6 flex flex-col gap-2" aria-label="Main">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => selectTab(t.id)}
              data-tour={t.id === "learn" ? "lesson" : t.id === "stories" ? "katha" : undefined}
              aria-current={tab === t.id ? "page" : undefined}
              data-active={tab === t.id}
              className="ak-nav-btn">
              <t.icon size={24} weight="fill" /> <span>{t.label}</span>
              {t.id === "chat" && unreadTotal > 0 && (
                <span aria-label={`${unreadTotal} unread`} className="ml-auto flex h-6 min-w-6 items-center justify-center rounded-full bg-forest px-1.5 text-[13px] font-extrabold text-white">
                  {unreadTotal > 99 ? "99+" : unreadTotal}
                </span>
              )}
            </button>
          ))}
        </nav>
        {/* Real state only: words actually learnt (true zero at start).
            Streak/XP/freeze are seeded, so they are not shown in the shell. */}
        <div className="ak-sidebar-extra mt-8 px-2 min-[1400px]:hidden">
          <div className="font-extrabold text-[16px] text-forest">
            {state.words.length} {state.words.length === 1 ? "word" : "words"} learnt
          </div>
          <p className="text-muted text-[14px] font-medium mt-1 leading-[1.42]">
            {state.words.length === 0
              ? "Learn your first word from a voice note."
              : "From Ammamma's own voice notes."}
          </p>
        </div>
        <div className="mt-auto flex flex-col gap-1">
          <button onClick={() => chooseRole("ammamma")} aria-label="Switch to Ammamma view" className="px-2 text-left text-muted text-[14px] font-bold inline-flex items-center justify-center lg:justify-start gap-1.5 min-h-[56px]">
            <ArrowsLeftRight size={15} weight="bold" />
            <span className="ak-sidebar-extra">Switch to Ammamma view</span>
          </button>
          <div className="ak-sidebar-extra px-2 pb-2">
            <ChangePerson currentRole="grandchild" onChanged={handleChangePerson} />
          </div>
        </div>
      </aside>

      <main className="ak-main">
        <div className="ak-stage">
        <div className="ak-content">
        {/* Keep-alive tabs: visited tabs stay mounted (hidden) so chat
            search/quote/draft and Learn/Stories state survive switching.
            Chat owns its scroller + composer (ak-no-scroll); other tabs
            get the single ak-scroll region. */}
        {TABS.filter((t) => visitedTabs.has(t.id)).map((t) => (
          <div key={t.id}
            className={tab !== t.id
              ? "hidden"
              : `${t.id === "chat" ? "ak-no-scroll" : "ak-scroll"} ${tabDir === "right" ? "ak-tab-in-right" : "ak-tab-in-left"}`}>
            {t.id === "chat" && (
              <div className="ak-chat-wrap flex flex-col min-h-0 overflow-hidden">
                {/* Full chat list (back arrow) and the thread both stay
                    mounted, so opening the list loses no draft/search. */}
                <div className={chatListOpen ? "flex flex-1 min-h-0 flex-col" : "hidden"}>
                  <BorderBand compact />
                  <RelativesList key={activeConversation.id} conversations={conversations} messages={state.messages}
                    activeId={activeConversation.id}
                    onSelect={selectConversation} onAdd={addRelative}
                    onClose={() => { stopAllAudio(); setChatListOpen(false); }} />
                </div>
                <div className={chatListOpen ? "hidden" : "flex flex-1 min-h-0 flex-col"}>
                  <ChatScreen key={activeConversation.id} messages={activeMessages} live={live} banner={banner} dropKey={dropKey}
                    chatTitle={activeConversation.name}
                    chatSubtitle={activeConversation.id === DEFAULT_CONVERSATION_ID
                      ? "Telugu"
                      : `${activeConversation.relation} · own family code`}
                    chatAvatar={<RelativeAvatar conversation={activeConversation} size={44} />}
                    onBack={() => { stopAllAudio(); setChatListOpen(true); }}
                    chatListSlot={(
                      <RelativesList key={activeConversation.id} compact conversations={conversations} messages={state.messages}
                        activeId={activeConversation.id}
                        onSelect={selectConversation} onAdd={addRelative} />
                    )}
                    onAi={() => changeMode("ai")}
                    onSendVoice={(blob, dur, thread, quote) => sendVoice(blob, dur, thread, quote)}
                    onSendText={(text, thread, quote) => sendText(text, thread, quote)}
                    handlers={handlers}
                    onSwitchView={() => chooseRole("ammamma")}
                    onSafety={() => selectTab("safety")} />
                </div>
              </div>
            )}
            {t.id === "learn" && (
              <LearnTab xp={state.xp} streak={streak} freeze={state.freeze} words={state.words}
                learnDays={state.learnDays} freezeUsedDays={state.freezeUsedDays}
                onLesson={(data) => { stopAllAudio(); setLesson({ data, source: "practice" }); }}
                onLetterPracticed={() => {
                  const today = dayKey(new Date());
                  setState((s) => {
                    const days = s.learnDays.includes(today) ? s.learnDays : [...s.learnDays, today];
                    const ns = computeStreak(days, s.freezeUsedDays);
                    return { ...s, xp: s.xp + 5, learnDays: days,
                      freeze: ns > 0 && ns % 3 === 0 && !s.learnDays.includes(today) ? Math.min(2, s.freeze + 1) : s.freeze };
                  });
                  showToast("+5 XP · Letter practiced");
                }} />
            )}
            {t.id === "stories" && (
              <KathaTab key={activeConversation.id} chapters={activeChapters} messages={activeMessages}
                threadsReady={threadsReady}
                onMakeChapter={makeChapter}
                onAskAmmamma={askAmmamma}
                onOpenChat={() => selectTab("chat")} onAppVoiceReady={(id, audioId) => patchMsg(id, { appVoiceAudioId: audioId })} />
            )}
            {t.id === "safety" && (
              <>
                <BorderBand compact />
                <SafetyScreen
                  role="grandchild"
                  exportData={exportData}
                  sharing={state.sharing}
                  onToggleSharing={() => {
                    if (state.sharing) {
                      setState((s) => ({ ...s, sharing: false }));
                      showToast("Sharing off. Chapters are private again.");
                    } else {
                      showToast("Only Ammamma can turn sharing on — ask her in Stories.");
                      selectTab("stories");
                    }
                  }}
                  onDeleteAll={deleteAll}
                  onResetDemo={resetDemo}
                  onRequestSync={() => runSync("grandchild")}
                  onLinked={onLinked}
                  onUnpaired={onUnpaired} />
                <div className="ak-col ak-col--wide px-4 sm:px-5 pb-8 flex flex-col items-center gap-3 lg:hidden">
                  <ChangePerson currentRole="grandchild" onChanged={handleChangePerson} />
                </div>
              </>
            )}
          </div>
        ))}
        </div>
        {tab !== "safety" && sidePanel}
        </div>
        {/* Phone bottom nav (<768 only; rail/sidebar take over above). */}
        <nav className="ak-bottom-nav" aria-label="Main">
          {TABS.map((t) => (
            <button key={t.id} data-tour={t.id === "learn" ? "lesson" : t.id === "stories" ? "katha" : undefined} onClick={() => selectTab(t.id)} aria-current={tab === t.id ? "page" : undefined}
              data-active={tab === t.id}
              className="ak-bottom-nav-btn">
              <span className="relative inline-flex">
                <t.icon size={24} weight={tab === t.id ? "bold" : "regular"} color={tab === t.id ? "#14523b" : "#4f5b55"} />
                {t.id === "chat" && unreadTotal > 0 && (
                  <span aria-label={`${unreadTotal} unread`} className="absolute -right-3 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1 text-[11px] font-extrabold text-white">
                    {unreadTotal > 99 ? "99+" : unreadTotal}
                  </span>
                )}
              </span>
              <span className={`text-[14px] leading-[1.28] ${tab === t.id ? "font-extrabold text-forest" : "font-semibold text-muted"}`}>{t.label}</span>
            </button>
          ))}
        </nav>
              </main>
      {toastEl(tab === "chat" && !chatListOpen ? "above-composer" : "")}
      {switchGate}
      {aiOverlay}
      {lessonOverlay}
    </div>
  );
}
