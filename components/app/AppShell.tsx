"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatCircle, Leaf, BookOpen, ShieldCheck, Flame, SpeakerHigh, Warning, Heart, ArrowsLeftRight, Play } from "@phosphor-icons/react";
import type { Chapter, LessonData, Message, Role, SavedState } from "../../lib/persistence";
import {
  WORDS, applyFreeze, clearState, computeStreak, dayKey, demoLessonFor,
  lessonFromApi, loadState, saveState, seedState,
} from "../../lib/persistence";
import { putAudio, getAudio, clearAudio, base64ToBlob, playBlob, speakText } from "../../lib/audio";
import { apiLesson, apiSpeak, apiStatus, apiTranscribe, apiTranslate } from "../../lib/api";
import { extForMime } from "../../lib/recorder";
import { ChatScreen } from "../chat/ChatScreen";
import type { BubbleHandlers } from "../chat/ChatMessages";
import { ElderChat } from "../elder/ElderChat";
import { LessonTab } from "../learn/LessonTab";
import { LearnTab } from "../learn/LearnTab";
import { KathaTab } from "../katha/KathaTab";
import { SafetyScreen } from "../safety/SafetyScreen";
import { BorderBand, CartoonAvatar } from "../design/Identity";

type Tab = "chat" | "learn" | "stories" | "safety";
type ElderView = "chat" | "help" | "approve";

const TABS: { id: Tab; label: string; icon: typeof ChatCircle }[] = [
  { id: "chat", label: "Chat", icon: ChatCircle },
  { id: "learn", label: "Learn", icon: Leaf },
  { id: "stories", label: "Stories", icon: BookOpen },
  { id: "safety", label: "Safety", icon: ShieldCheck },
];

export function AppShell({ initialRole }: { initialRole: Role }) {
  const [state, setState] = useState<SavedState>(() => seedState(initialRole));
  const [role, setRole] = useState<Role>(initialRole);
  const [tab, setTab] = useState<Tab>("chat");
  const [elderView, setElderView] = useState<ElderView>("chat");
  const [approveChapter, setApproveChapter] = useState<Chapter | null>(null);
  const [lesson, setLesson] = useState<{ data: LessonData; msgId?: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; actionLabel?: string; action?: () => void } | null>(null);
  const [dropKey, setDropKey] = useState(0);
  const [live, setLive] = useState<boolean | null>(null);
  const [banner, setBanner] = useState("");
  const [online, setOnline] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const streak = computeStreak(state.learnDays, state.freezeUsedDays);

  useEffect(() => {
    const saved = loadState();
    if (saved) setState(applyFreeze({ ...saved, role: initialRole }));
    setHydrated(true);
    void apiStatus().then((s) => {
      setLive(s.live);
      setState((prev) => ({ ...prev, demo: !s.live }));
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
    if (hydrated) saveState({ ...state, role });
  }, [hydrated, state, role]);

  // Mark other side's messages seen shortly after viewing chat (unread divider clears).
  useEffect(() => {
    const t = setTimeout(() => {
      setState((s) => {
        if (!s.messages.some((m) => m.sender !== role && !m.seen)) return s;
        return { ...s, messages: s.messages.map((m) => (m.sender !== role ? { ...m, seen: true } : m)) };
      });
    }, 2500);
    return () => clearTimeout(t);
  }, [role, tab, elderView, state.messages.length]);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((text: string, actionLabel?: string, action?: () => void) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, actionLabel, action });
    toastTimer.current = setTimeout(() => setToast(null), actionLabel ? 6000 : 3400);
  }, []);
  const toastEl = toast && (
    <div className="absolute bottom-28 left-1/2 -translate-x-1/2 bg-ink text-paper font-bold rounded-full pl-5 pr-2 py-1.5 text-[15px] whitespace-nowrap z-30 inline-flex items-center gap-2 shadow-lg" role="status">
      <span>{toast.text}</span>
      {toast.actionLabel && (
        <button onClick={() => { toast.action?.(); setToast(null); }}
          className="bg-[#F3C26B] text-maroon font-bold rounded-full px-4 min-h-[44px]">
          {toast.actionLabel}
        </button>
      )}
    </div>
  );

  const patchMsg = useCallback((id: string, patch: Partial<Message>) => {
    setState((s) => ({ ...s, messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  }, []);

  /**
   * Send pipeline: bubble first (playable), then transcribe -> translate ->
   * lesson -> app voice, filling the bubble step by step. Any failure keeps
   * the audio and offers Retry; 402 shows credits banner + demo fallback.
   */
  const runPipeline = useCallback(async (msg: Message) => {
    const sender = msg.sender;
    const srcLang = sender === "ammamma" ? "te-IN" : "en-IN";
    const tgtLang = sender === "ammamma" ? "en-IN" : "te-IN";
    const learner: Role = sender === "ammamma" ? "grandchild" : "ammamma";
    let demo = stateRef.current.demo;
    let transcript = msg.transcript;
    let translation = msg.translation;

    const creditsFallback = () => {
      setBanner("Sarvam credits finished — demo mode is on so the chat still works. Add credits to go live again.");
      demo = true;
    };

    try {
      // 1) Transcribe
      patchMsg(msg.id, { status: "sending", pipelineStep: "transcribe", error: undefined });
      const blob = msg.audioId ? await getAudio(msg.audioId) : null;
      const tr = await apiTranscribe(blob, srcLang, `voice.${blob ? extForMime(blob.type) : "webm"}`);
      if (tr.creditsFinished) creditsFallback();
      else if (!tr.ok) throw new Error(tr.data.error ?? "Transcription failed");
      if (tr.demo) demo = true;
      if (tr.data.transcript) transcript = tr.data.transcript;
      if (!transcript || transcript === "…") {
        transcript = sender === "ammamma" ? "ఈరోజు పప్పు, అన్నం చేశాను" : "Save some for me, Ammamma!";
        demo = true;
      }
      patchMsg(msg.id, { transcript, pipelineStep: "translate", demo });

      // 2) Translate
      const tl = await apiTranslate(transcript, srcLang, tgtLang);
      if (tl.creditsFinished) creditsFallback();
      else if (!tl.ok) throw new Error(tl.data.error ?? "Translation failed");
      if (tl.demo) demo = true;
      if (tl.data.translatedText) translation = tl.data.translatedText;
      patchMsg(msg.id, { translation, pipelineStep: "lesson", demo });

      // 3) Lesson from the sender's actual words
      const ls = await apiLesson(transcript, learner);
      if (ls.creditsFinished) creditsFallback();
      if (ls.demo) demo = true;
      const lessonData = lessonFromApi(ls.data, learner) ?? demoLessonFor(transcript, learner);
      patchMsg(msg.id, { lesson: lessonData, pipelineStep: "speak", demo });

      // 4) App voice for the receiver (Bulbul live; demo = speechSynthesis on play)
      const sp = await apiSpeak(translation, tgtLang);
      if (sp.creditsFinished) creditsFallback();
      if (sp.demo) demo = true;
      let appVoiceAudioId: string | undefined;
      if (sp.ok && sp.data.audioBase64) {
        appVoiceAudioId = `appvoice-${msg.id}`;
        await putAudio(appVoiceAudioId, base64ToBlob(sp.data.audioBase64));
      }
      patchMsg(msg.id, {
        appVoiceAudioId, status: "sent", pipelineStep: "done", demo, error: undefined,
      });
      if (demo) setState((s) => ({ ...s, demo: true }));
    } catch (e) {
      patchMsg(msg.id, {
        status: "failed",
        error: e instanceof Error ? e.message : "Something failed. Your voice note is safe — tap Retry.",
      });
    }
  }, [patchMsg]);

  const sendVoice = useCallback((
    blob: Blob | null, durationSec: number, thread = "Childhood home", quote?: Message | null,
  ) => {
    const id = `m${Date.now()}`;
    const msg: Message = {
      id, sender: role, kind: "voice", transcript: "…", translation: "",
      language: role === "ammamma" ? "telugu" : "english",
      durationSec: Math.max(1, durationSec),
      time: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      createdAt: Date.now(), status: "sending", thread,
      audioId: blob ? `audio-${id}` : undefined,
      quotedId: quote?.id, quotedText: quote ? quote.transcript.slice(0, 70) : undefined,
      seen: true, demo: !blob || stateRef.current.demo,
    };
    setState((s) => ({ ...s, messages: [...s.messages, msg] }));
    setDropKey((k) => k + 1);
    if (role === "ammamma") showToast("పంపించారు · Sent");
    void (async () => {
      if (blob && msg.audioId) await putAudio(msg.audioId, blob);
      await runPipeline(msg);
    })();
  }, [role, runPipeline, showToast]);

  const sendText = useCallback((text: string, thread = "Childhood home", quote?: Message | null) => {
    const id = `m${Date.now()}`;
    const msg: Message = {
      id, sender: role, kind: "text", transcript: text, translation: "",
      language: role === "ammamma" ? "telugu" : "english",
      durationSec: 0,
      time: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      createdAt: Date.now(), status: "sending", thread,
      quotedId: quote?.id, quotedText: quote ? quote.transcript.slice(0, 70) : undefined,
      seen: true, demo: stateRef.current.demo,
    };
    setState((s) => ({ ...s, messages: [...s.messages, msg] }));
    void (async () => {
      const srcLang = role === "ammamma" ? "te-IN" : "en-IN";
      const tgtLang = role === "ammamma" ? "en-IN" : "te-IN";
      try {
        const tl = await apiTranslate(text, srcLang, tgtLang);
        if (tl.creditsFinished) setBanner("Sarvam credits finished — demo mode is on so the chat still works.");
        const translation = tl.data.translatedText ?? text;
        const ls = await apiLesson(text, role === "ammamma" ? "grandchild" : "ammamma");
        const lessonData = lessonFromApi(ls.data, role === "ammamma" ? "grandchild" : "ammamma")
          ?? demoLessonFor(text, role === "ammamma" ? "grandchild" : "ammamma");
        patchMsg(id, { translation, lesson: lessonData, status: "sent", demo: tl.demo || ls.demo });
      } catch {
        patchMsg(id, { status: "failed", error: "Translation failed. Your message is safe — tap Retry." });
      }
    })();
  }, [role, patchMsg]);

  const retryMsg = useCallback((id: string) => {
    const msg = stateRef.current.messages.find((m) => m.id === id);
    if (!msg) return;
    if (msg.kind === "text") {
      setState((s) => ({ ...s, messages: s.messages.filter((m) => m.id !== id) }));
      sendText(msg.transcript, msg.thread);
      return;
    }
    void runPipeline({ ...msg, transcript: msg.transcript === "…" ? "…" : msg.transcript });
  }, [runPipeline, sendText]);

  // Auto-retry failed notes when back online.
  useEffect(() => {
    if (!online) return;
    stateRef.current.messages
      .filter((m) => m.status === "failed")
      .forEach((m) => void runPipeline(m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const completeLesson = useCallback((reply: { blob: Blob | null; dur: number } | null) => {
    if (!lesson) return;
    const data = lesson.data;
    const known = WORDS.find((w) => w.id === data.id);
    const today = dayKey(new Date());
    setState((s) => {
      const existing = s.words.find((w) => w.id === data.id);
      const entry = {
        id: data.id,
        telugu: known?.telugu ?? (data.learnLang === "telugu" ? data.word : data.meaning),
        english: known?.english ?? (data.learnLang === "english" ? data.word : data.meaning),
        transliteration: data.transliteration ?? known?.transliteration ?? "",
        learnedAt: existing?.learnedAt ?? Date.now(),
        reviews: (existing?.reviews ?? 0) + 1,
        dueAt: Date.now() + 86400000 * Math.min(7, (existing?.reviews ?? 0) + 1),
        sourceMsgId: lesson.msgId,
      };
      return {
        ...s,
        xp: s.xp + 20,
        learnDays: s.learnDays.includes(today) ? s.learnDays : [...s.learnDays, today],
        words: existing ? s.words.map((w) => (w.id === data.id ? entry : w)) : [...s.words, entry],
        messages: lesson.msgId
          ? s.messages.map((m) => (m.id === lesson.msgId ? { ...m, lessonDone: true } : m))
          : s.messages,
      };
    });
    const thread = lesson.msgId
      ? stateRef.current.messages.find((m) => m.id === lesson.msgId)?.thread ?? "Childhood home"
      : "Childhood home";
    setLesson(null);
    showToast(role === "ammamma" ? "బాగుంది! పాఠం పూర్తయింది" : "+20 XP · Lesson complete");
    if (reply) sendVoice(reply.blob, reply.dur, thread);
  }, [lesson, role, sendVoice, showToast]);

  const handlers: BubbleHandlers = useMemo(() => ({
    onLesson: (msg) => { if (msg.lesson) setLesson({ data: msg.lesson, msgId: msg.id }); },
    onReact: (id, reaction) => setState((s) => ({ ...s, messages: s.messages.map((m) => m.id === id ? { ...m, reaction, reacted: !!reaction } : m) })),
    onPin: (id) => {
      const wasPinned = stateRef.current.messages.find((m) => m.id === id)?.pinned;
      setState((s) => ({ ...s, messages: s.messages.map((m) => m.id === id ? { ...m, pinned: !m.pinned } : m) }));
      showToast(wasPinned ? "Unpinned" : "Pinned", "Undo", () => {
        setState((s) => ({ ...s, messages: s.messages.map((m) => m.id === id ? { ...m, pinned: !!wasPinned } : m) }));
      });
    },
    onRetry: retryMsg,
    onHeard: (id) => setState((s) => ({
      ...s,
      messages: s.messages.map((m) => (m.id === id && m.status === "sent" ? { ...m, status: "heard" as const, seen: true } : m)),
    })),
    onAppVoiceReady: (id, audioId) => patchMsg(id, { appVoiceAudioId: audioId }),
  }), [patchMsg, retryMsg, showToast]);

  const threadsReady = useMemo(() => {
    const byThread = new Map<string, Message[]>();
    state.messages.filter((m) => m.kind === "voice").forEach((m) => {
      byThread.set(m.thread, [...(byThread.get(m.thread) ?? []), m]);
    });
    return [...byThread.entries()]
      .filter(([thread, msgs]) => msgs.length >= 3 && !state.chapters.some((c) => c.thread === thread && c.msgIds.length >= msgs.length))
      .map(([thread, msgs]) => ({ thread, count: msgs.length }));
  }, [state.messages, state.chapters]);

  function makeChapter(thread: string) {
    const msgs = state.messages.filter((m) => m.thread === thread && m.kind === "voice");
    if (msgs.length < 3) return;
    const chapter: Chapter = {
      id: `ch-${Date.now()}`,
      title: thread,
      titleTelugu: thread === "Today's food" ? "పప్పు అన్నం" : "మన కథ",
      thread,
      msgIds: msgs.map((m) => m.id),
      status: "draft",
      createdAt: Date.now(),
    };
    setState((s) => ({ ...s, chapters: [...s.chapters, chapter] }));
    showToast(`Chapter made from ${msgs.length} voice notes`);
  }

  function askAmmamma(chapter: Chapter) {
    setState((s) => ({
      ...s,
      chapters: s.chapters.map((c) => (c.id === chapter.id ? { ...c, status: "pending" as const } : c)),
    }));
    setApproveChapter({ ...chapter, status: "pending" });
    setRole("ammamma");
    setElderView("approve");
  }

  function decideChapter(chapter: Chapter, share: boolean) {
    setState((s) => ({
      ...s,
      sharing: share ? true : s.sharing,
      chapters: s.chapters.map((c) => (c.id === chapter.id ? { ...c, status: share ? "approved" as const : "private" as const } : c)),
    }));
    showToast(share ? "పంచుకున్నారు · Shared with your approval" : "మన మధ్యే ఉంటుంది · Kept private");
    setApproveChapter(null);
    setElderView("chat");
  }

  if (lesson) {
    const sourceMsg = lesson.msgId ? state.messages.find((m) => m.id === lesson.msgId) ?? null : null;
    return (
      <div className="h-dvh overflow-y-auto bg-paper">
        <LessonTab lesson={lesson.data} role={role} sourceMsg={sourceMsg} live={live}
          onComplete={completeLesson} onClose={() => setLesson(null)} />
      </div>
    );
  }

  const pendingChapter = state.chapters.find((c) => c.status === "pending") ?? null;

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
    const chapterToDecide = approveChapter ?? pendingChapter ?? state.chapters[0];
    return (
      <div className="h-dvh flex flex-col bg-paper max-w-2xl mx-auto w-full relative">
        {elderView === "chat" && (
          <ElderChat messages={state.messages} pendingChapter={pendingChapter} banner={banner} dropKey={dropKey}
            onSendVoice={(blob, dur) => sendVoice(blob, dur)}
            handlers={handlers}
            onHelp={() => { setElderView("help"); void speakHelp(); }}
            onApproveChapter={(c) => { setApproveChapter(c); setElderView("approve"); }}
            onDecideChapter={decideChapter} />
        )}
        {elderView === "help" && (
          <div className="flex-1 flex flex-col min-h-0">
            <BorderBand compact />
            <div className="px-7 py-7 overflow-y-auto">
            <h2 lang="te" className="text-[30px] font-bold text-maroon">సహాయం · Help</h2>
            <div className="flex gap-4 py-6 border-b-2 border-line">
              <span className="w-[62px] h-[62px] rounded-full bg-indigo flex items-center justify-center shrink-0"><SpeakerHigh size={31} weight="fill" color="#FFF6E3" /></span>
              <div>
                <b className="text-[21px]">వినండి · Listen</b>
                <p className="text-muted text-[17px] leading-relaxed mt-1">ఏదైనా అర్థం కాకపోతే, నేను చెబుతాను.<br />If anything is unclear, I will explain.</p>
                <button
                  onClick={() => void speakHelp()}
                  className="mt-3 inline-flex items-center gap-2 bg-indigo text-paper font-bold rounded-full px-5 min-h-[52px] text-[16px]">
                  <Play size={18} weight="fill" /> వినండి · Listen <span className="text-[12px] opacity-85">యాప్ గొంతు · App voice</span>
                </button>
              </div>
            </div>
            <div className="flex gap-4 py-6 border-b-2 border-line">
              <span className="w-[62px] h-[62px] rounded-full bg-geru flex items-center justify-center shrink-0"><Warning size={31} weight="fill" color="#FFF6E3" /></span>
              <div><b className="text-[21px] text-geru">జాగ్రత్త · Careful</b>
                <p className="text-[17px] leading-relaxed mt-1">ఎవరైనా డబ్బు లేదా OTP అడిగితే, ముందు కుటుంబాన్ని అడగండి.<br /><span className="text-muted">If anyone asks for money or an OTP, ask family first.</span></p></div>
            </div>
            <div className="flex gap-4 py-6">
              <span className="w-[62px] h-[62px] rounded-full bg-teal flex items-center justify-center shrink-0"><Heart size={31} weight="fill" color="#FFF6E3" /></span>
              <div><b className="text-[21px]">నేర్చుకున్న పదాలు · Words learnt</b>
                <p className="text-muted text-[17px] leading-relaxed mt-1">{state.words.length} పదాలు · బాగా చేస్తున్నారు!<br />You are doing well!</p></div>
            </div>
            <button onClick={() => setElderView("approve")}
              className="w-full bg-paper text-teal font-bold text-[18px] rounded-2xl py-4 border-2 border-line shadow-[0_4px_0_#EAD9BE]">
              మీ కథ చూడండి · SEE YOUR STORY
            </button>
            <button onClick={() => setElderView("chat")}
              className="mt-3 w-full bg-forest text-paper font-bold text-[20px] rounded-2xl py-4 min-h-[60px] shadow-[0_4px_0_#083D27]">
              మనవడితో మాట్లాడండి · TALK
            </button>
            </div>
          </div>
        )}
        {elderView === "approve" && chapterToDecide && (
          <div className="overflow-y-auto">
            <BorderBand compact />
            <div className="pt-6 flex items-end justify-center gap-5">
              <CartoonAvatar role="ammamma" size={112} smile />
              <CartoonAvatar role="grandchild" size={92} smile />
            </div>
            <div className="px-7 py-7">
              <h2 lang="te" className="text-[28px] font-bold leading-snug">మీ కథ సిద్ధంగా ఉంది</h2>
              <p className="text-muted text-[17px] leading-relaxed mt-2">
                Your story chapter is ready.<br />
                <b className="text-ink">{chapterToDecide.title}</b> · <span lang="te">{chapterToDecide.titleTelugu}</span> · మీ గొంతుతోనే
              </p>
              <div className="flex flex-col gap-3 mt-5">
                {chapterToDecide.msgIds.map((id) => state.messages.find((m) => m.id === id)).filter(Boolean).map((m) => (
                  <div key={m!.id} className="bg-surface border border-line rounded-2xl px-4 py-3">
                    <span lang={m!.language === "telugu" ? "te" : "en"} className="font-semibold text-[16.5px] leading-relaxed block">{m!.transcript}</span>
                    <span className="text-muted text-[14.5px]">{m!.translation}</span>
                  </div>
                ))}
              </div>
              <p lang="te" className="text-[20px] font-bold mt-8">ఈ కథను అందరితో పంచుకోవాలా?</p>
              <div className="flex gap-3 mt-3">
                <button onClick={() => decideChapter(chapterToDecide, true)}
                  className="flex-1 bg-forest text-paper font-bold text-[20px] rounded-2xl py-4 min-h-[60px] shadow-[0_4px_0_#083D27]" lang="te">
                  అవును · YES, SHARE
                </button>
                <button onClick={() => decideChapter(chapterToDecide, false)}
                  className="flex-1 bg-paper text-teal font-bold text-[20px] rounded-2xl py-4 min-h-[60px] border-2 border-line shadow-[0_4px_0_#EAD9BE]" lang="te">
                  వద్దు · NO
                </button>
              </div>
              <p lang="te" className="text-muted text-[16px] mt-2">వద్దు అంటే కథ మన మధ్యే ఉంటుంది · No keeps it between you two.</p>
              <p className="text-center text-muted text-[16px] leading-relaxed mt-5">
                మీరు ఒప్పుకుంటేనే పంచుకుంటాము.<br />Shared only if you agree.
              </p>
            </div>
          </div>
        )}
        {live !== true && (
          <button onClick={() => setRole("grandchild")}
            className="absolute top-[118px] left-2 text-[11px] font-bold bg-surface/90 border border-line rounded-full px-3 min-h-[44px] inline-flex items-center gap-1 text-muted z-10">
            <ArrowsLeftRight size={12} weight="bold" /> Demo: switch view
          </button>
        )}
        {toastEl}
      </div>
    );
  }

  return (
    <div className="h-dvh flex bg-paper relative">
      <aside className="hidden lg:flex w-[270px] shrink-0 flex-col border-r-2 border-line px-5 py-7">
        <div className="text-[26px] font-bold text-maroon leading-tight px-2">Ammamma Katha</div>
        <span className={`mt-2 mx-2 self-start text-[11px] font-bold rounded-full px-2.5 py-1 ${live ? "bg-teal text-paper" : "bg-[#F3C26B] text-maroon"}`}>
          {live === null ? "…" : live ? "LIVE · Sarvam APIs" : "DEMO MODE"}
        </span>
        <nav className="mt-6 flex flex-col gap-2">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-3.5 px-4 py-3.5 rounded-2xl border-2 text-left font-bold text-[17px] ${
                tab === t.id ? "bg-[#FBEFD2] border-[#E9C98A] text-maroon" : "border-transparent text-[#B9A58C]"}`}>
              <t.icon size={27} weight="fill" /> {t.label}
            </button>
          ))}
        </nav>
        <div className="mt-8 px-2 font-bold text-[#B97A14] inline-flex items-center gap-2">
          <Flame size={23} weight="fill" /> {streak}-day streak
        </div>
        <p className="px-2 text-muted text-[14px] mt-1">Learning only · {state.freeze} freeze days</p>
        {live !== true && (
          <button onClick={() => setRole("ammamma")} className="mt-auto px-2 text-left text-muted text-[14px] font-semibold inline-flex items-center gap-1.5 min-h-[44px]">
            <ArrowsLeftRight size={15} weight="bold" /> Demo mode · Switch to Ammamma view
          </button>
        )}
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">
        <div className="flex-1 min-h-0 overflow-y-auto">
          {tab === "chat" && (
            <div className="h-full max-w-[680px] mx-auto w-full">
              <ChatScreen messages={state.messages} live={live} banner={banner} dropKey={dropKey}
                onSendVoice={(blob, dur, thread, quote) => sendVoice(blob, dur, thread, quote)}
                onSendText={(text, thread, quote) => sendText(text, thread, quote)}
                handlers={handlers}
                onSwitchView={() => setRole("ammamma")}
                onSafety={() => setTab("safety")} />
            </div>
          )}
          {tab === "learn" && (
            <LearnTab xp={state.xp} streak={streak} freeze={state.freeze} words={state.words}
              learnDays={state.learnDays} freezeUsedDays={state.freezeUsedDays}
              onLesson={(data) => setLesson({ data })} />
          )}
          {tab === "stories" && (
            <KathaTab chapters={state.chapters} messages={state.messages}
              threadsReady={threadsReady}
              onMakeChapter={makeChapter}
              onAskAmmamma={askAmmamma}
              onAppVoiceReady={(id, audioId) => patchMsg(id, { appVoiceAudioId: audioId })} />
          )}
          {tab === "safety" && (
            <SafetyScreen
              exportData={{
                exportedAt: new Date().toISOString(),
                messages: state.messages, chapters: state.chapters, words: state.words,
                xp: state.xp, learnDays: state.learnDays, sharing: state.sharing,
              }}
              sharing={state.sharing}
              onToggleSharing={() => {
                if (state.sharing) {
                  setState((s) => ({ ...s, sharing: false }));
                  showToast("Sharing off. Chapters are private again.");
                } else {
                  showToast("Only Ammamma can turn sharing on — ask her in Stories.");
                  setTab("stories");
                }
              }}
              onDeleteAll={() => {
                clearState();
                void clearAudio();
                setState({ ...seedState(role), messages: [], chapters: [], words: [], xp: 0, learnDays: [], sharing: false });
                showToast("Everything deleted from this device.");
              }}
              onResetDemo={() => {
                clearState();
                void clearAudio();
                setState(seedState(role));
                showToast("Demo reset");
              }} />
          )}
        </div>
        <nav className="lg:hidden flex gap-1.5 bg-surface border-t-2 border-line px-3.5 pt-2 pb-4 shrink-0">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex-1 text-center py-2 min-h-[56px] rounded-[14px] ${tab === t.id ? "bg-[#FBE3C2]" : ""}`}>
              <t.icon size={27} weight="fill" color={tab === t.id ? "#7B2D26" : "#B9A58C"} className="mx-auto" />
              <div className={`text-[12px] font-bold ${tab === t.id ? "text-maroon" : "text-[#B9A58C]"}`}>{t.label}</div>
            </button>
          ))}
        </nav>
      </main>
      {toastEl}
    </div>
  );
}
