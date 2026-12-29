"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, LockKey, LockKeyOpen, BookOpen, CheckCircle, X } from "@phosphor-icons/react";
import type { Chapter, Message } from "../../lib/persistence";
import { BorderBand, CartoonAvatar, JasmineFlower } from "../design/Identity";
import { getAudio, playBlob, speakText, pausePlayback, resumePlayback, stopPlayback, base64ToBlob, putAudio } from "../../lib/audio";
import { apiSpeak } from "../../lib/api";
import { MemoryGarland, ProgressGarland, FlowerBead, KathaStyles, type GarlandItem } from "./MemoryGarland";
import { WordPair, lessonPair } from "../design/BilingualText";

// Stories = memory build-up. Each voice note is a flower; flowers string
// together in spoken order into a garland, and a garland of 3+ notes from
// one thread becomes a chapter. Real chapters come only from real notes:
// seeded content is shown as at most ONE story, clearly labelled sample,
// and duplicated sample/chapter/entry rows (e.g. from a sync merge) are
// deduped before anything renders or plays.
// Reading order is the app-wide grandchild standard: English primary,
// original Telugu below — for Ammamma's notes and the grandchild's alike.
// Player plays entries in sequence (real recording if present, else Bulbul
// app voice when live, else labelled speechSynthesis demo app voice).
// Tapping the playing note/flower toggles pause/resume; tapping another
// note plays from there. Audio stops on word-dialog close, chapter-tab
// switch, browser-tab hide, and unmount — including audio whose fetch was
// still in flight when the stop happened (run-token checks after awaits).
// Sharing is Ammamma's decision (అవును / వద్దు in her view); here that state
// is shown clearly after the story itself, and asking her is enabled once
// the story has actually been seen/heard on screen.

const CHAPTER_GOAL = 3;

export function KathaTab({ chapters, messages, threadsReady, onMakeChapter, onAskAmmamma, onAppVoiceReady, onOpenChat }: {
  chapters: Chapter[];
  messages: Message[];
  threadsReady: { thread: string; count: number }[];
  onMakeChapter: (thread: string) => void;
  onAskAmmamma: (chapter: Chapter) => void;
  onAppVoiceReady: (msgId: string, audioId: string) => void;
  /** Optional: lets the "next chapter forming" card send the user to Chat. */
  onOpenChat?: () => void;
}) {
  const [openId, setOpenId] = useState<string>("");
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [wordOpen, setWordOpen] = useState<Message | null>(null);
  const [wordPhase, setWordPhase] = useState<null | "loading" | "playing">(null);
  const [paused, setPaused] = useState(false);
  const [unlockedId, setUnlockedId] = useState<string | null>(null);
  const [seenChapterId, setSeenChapterId] = useState<string | null>(null);
  const runRef = useRef(0);
  const wordRunRef = useRef(0);
  const pausedRef = useRef(false);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const approvalRef = useRef<HTMLElement | null>(null);
  const wordAudioCache = useRef(new Map<string, Blob>());
  // Message ids whose REAL recording blob actually exists on this device.
  // An audioId alone proves nothing (recorded on the other phone, storage
  // cleared): those notes play in app voice and are labelled app voice.
  const [realBlobIds, setRealBlobIds] = useState<ReadonlySet<string>>(new Set());

  // ---- Dedupe: one sample story, no repeated chapters, no repeated notes.
  const { displayed, realChapters } = useMemo(() => {
    const seenIds = new Set<string>();
    const seenSignatures = new Set<string>();
    const real: Chapter[] = [];
    let sample: Chapter | null = null;
    for (const c of chapters) {
      if (!c?.id || seenIds.has(c.id)) continue;
      seenIds.add(c.id);
      if (c.seeded || c.isSample) {
        if (!sample) sample = c; // at most ONE sample story, ever
        continue;
      }
      const signature = [...new Set(c.msgIds)].sort().join(",");
      if (signature && seenSignatures.has(signature)) continue;
      if (signature) seenSignatures.add(signature);
      real.push(c);
    }
    return { realChapters: real, displayed: sample ? [...real, sample] : real };
  }, [chapters]);

  const chapter = displayed.find((c) => c.id === openId) ?? displayed[0];
  const isSample = !!(chapter?.seeded || chapter?.isSample);

  const entries = useMemo<Message[]>(() => {
    if (!chapter) return [];
    const byId = new Map<string, Message>();
    for (const m of messages) if (m?.id && !byId.has(m.id)) byId.set(m.id, m);
    const seenMsgIds = new Set<string>();
    const seenSampleContent = new Set<string>();
    const out: Message[] = [];
    for (const id of chapter.msgIds) {
      if (seenMsgIds.has(id)) continue;
      seenMsgIds.add(id);
      const m = byId.get(id);
      if (!m) continue;
      if (isSample) {
        // A re-seeded/merged sample can carry the same note under a new id.
        const contentKey = `${m.sender}|${m.transcript}|${m.translation}`;
        if (seenSampleContent.has(contentKey)) continue;
        seenSampleContent.add(contentKey);
      }
      out.push(m);
    }
    return out;
  }, [chapter, messages, isSample]);

  useEffect(() => {
    let liveCheck = true;
    const candidates = entries.filter((m) => m.audioId && !m.isSample && !isSample);
    if (!candidates.length) { setRealBlobIds(new Set()); return; }
    void Promise.all(candidates.map(async (m) => {
      const blob = await getAudio(m.audioId!).catch(() => null);
      return blob && blob.size > 0 ? m.id : null;
    })).then((ids) => {
      if (liveCheck) setRealBlobIds(new Set(ids.filter((x): x is string => !!x)));
    });
    return () => { liveCheck = false; };
  }, [entries, isSample]);

  const uniqueThreadsReady = useMemo(() => {
    const byThread = new Map<string, number>();
    for (const t of threadsReady) {
      byThread.set(t.thread, Math.max(byThread.get(t.thread) ?? 0, t.count));
    }
    return [...byThread.entries()].map(([thread, count]) => ({ thread, count }));
  }, [threadsReady]);

  // Notes not yet strung into any chapter, grouped by thread: these are the
  // flowers of the next chapter forming. Threads already ready (>= goal)
  // come from the threadsReady prop and get the Make-chapter action.
  const forming = useMemo(() => {
    const captured = new Set(chapters.flatMap((c) => c.msgIds));
    const readyThreads = new Set(uniqueThreadsReady.map((t) => t.thread));
    const seenMsgIds = new Set<string>();
    const byThread = new Map<string, number>();
    messages
      .filter((m) => {
        if (!m?.id || seenMsgIds.has(m.id)) return false;
        seenMsgIds.add(m.id);
        return m.kind === "voice" && !m.isSample && !captured.has(m.id) && !readyThreads.has(m.thread);
      })
      .forEach((m) => byThread.set(m.thread, (byThread.get(m.thread) ?? 0) + 1));
    return [...byThread.entries()]
      .map(([thread, count]) => ({ thread, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);
  }, [chapters, messages, uniqueThreadsReady]);

  // ---- Audio stopping: every exit path funnels through here.
  function stopChapter() {
    runRef.current++;
    stopPlayback();
    pausedRef.current = false;
    setPlayingIdx(null);
    setPaused(false);
  }

  function stopWordAudio() {
    wordRunRef.current++;
    stopPlayback();
    setWordPhase(null);
  }

  function closeWord() {
    stopWordAudio();
    setWordOpen(null);
  }

  function stopAllAudio() {
    runRef.current++;
    wordRunRef.current++;
    stopPlayback();
    pausedRef.current = false;
    setPlayingIdx(null);
    setPaused(false);
    setWordPhase(null);
    setWordOpen(null);
  }

  function openWord(msg: Message) {
    stopChapter(); // one thing plays at a time; the dialog owns audio now
    setWordPhase(null);
    setWordOpen(msg);
  }

  // A genuinely new real chapter appearing = unlock moment: open it and
  // celebrate. The first render never counts as an unlock.
  const knownIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(chapters.map((c) => c.id));
    if (knownIdsRef.current === null) { knownIdsRef.current = ids; return; }
    const fresh = chapters.find((c) => !c.seeded && !c.isSample && !knownIdsRef.current!.has(c.id));
    knownIdsRef.current = ids;
    if (fresh) {
      stopAllAudio();
      setOpenId(fresh.id);
      setUnlockedId(fresh.id);
      setTimeout(() => setUnlockedId((u) => (u === fresh.id ? null : u)), 6000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters]);

  // Unmount (leaving the Stories tab) and browser-tab hide stop everything,
  // including fetches still in flight (run tokens invalidate their starts).
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) stopAllAudio(); };
    const onPageHide = () => stopAllAudio();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      runRef.current++;
      wordRunRef.current++;
      stopPlayback();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switching chapter (tab tap, unlock, or the open chapter disappearing)
  // stops the previous chapter's audio and closes any word dialog.
  const chapterIdRef = useRef<string | null>(null);
  useEffect(() => {
    const id = chapter?.id ?? null;
    if (chapterIdRef.current !== null && chapterIdRef.current !== id) stopAllAudio();
    chapterIdRef.current = id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter?.id]);

  // Approval becomes askable once the story has been seen: the approval
  // section sits after every note, so it entering the viewport (or any
  // playback starting) means the story above it was on screen.
  useEffect(() => {
    if (!chapter || isSample || entries.length === 0) return;
    const el = approvalRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeenChapterId(chapter.id);
      return;
    }
    const io = new IntersectionObserver(
      (hits) => { if (hits.some((h) => h.isIntersecting)) setSeenChapterId(chapter.id); },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [chapter, isSample, entries.length]);

  // Escape closes the word dialog (and stops its audio).
  useEffect(() => {
    if (!wordOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeWord(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wordOpen]);

  // Keep the playing note in view as the sequence moves down the string.
  useEffect(() => {
    if (playingIdx === null) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    cardRefs.current[playingIdx]?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [playingIdx]);

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function waitWhilePaused(run: number): Promise<boolean> {
    while (runRef.current === run && pausedRef.current) await sleep(150);
    return runRef.current === run;
  }

  /** Race playback against a stop, so stopping while paused (when the
   *  underlying play promise may never settle) still frees the sequence. */
  async function cancellable(promise: Promise<unknown>, run: number): Promise<void> {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stopped = new Promise<void>((resolve) => {
      timer = setInterval(() => { if (runRef.current !== run) resolve(); }, 120);
    });
    try {
      await Promise.race([promise, stopped]);
    } finally {
      if (timer) clearInterval(timer);
    }
  }

  async function playEntry(msg: Message, run: number): Promise<void> {
    const key = `katha-${msg.id}`;
    if (msg.audioId) {
      const blob = await getAudio(msg.audioId).catch(() => null);
      if (blob) {
        if (!(await waitWhilePaused(run))) return;
        await cancellable(playBlob(key, blob), run);
        return;
      }
    }
    if (msg.appVoiceAudioId) {
      const blob = await getAudio(msg.appVoiceAudioId).catch(() => null);
      if (blob) {
        if (!(await waitWhilePaused(run))) return;
        await cancellable(playBlob(key, blob), run);
        return;
      }
    }
    if (!msg.transcript.trim()) return;
    const lang = msg.language === "telugu" ? "te-IN" : "en-IN";
    const res = await apiSpeak(msg.transcript, lang).catch(() => null);
    if (runRef.current !== run) return; // stopped/switched while fetching
    if (res?.ok && res.data.audioBase64) {
      const blob = base64ToBlob(res.data.audioBase64);
      const audioId = `appvoice-${msg.id}`;
      await putAudio(audioId, blob).catch(() => undefined);
      if (runRef.current !== run) return;
      onAppVoiceReady(msg.id, audioId);
      if (!(await waitWhilePaused(run))) return;
      await cancellable(playBlob(key, blob), run);
      return;
    }
    if (!(await waitWhilePaused(run))) return;
    await cancellable(speakText(key, msg.transcript, lang), run);
  }

  async function playChapter(from = 0, list: Message[] = entries) {
    const run = ++runRef.current;
    pausedRef.current = false;
    setPaused(false);
    if (chapter) setSeenChapterId(chapter.id);
    for (let i = from; i < list.length; i++) {
      if (runRef.current !== run) return;
      setPlayingIdx(i);
      await playEntry(list[i], run);
      if (!(await waitWhilePaused(run))) return;
    }
    if (runRef.current === run) {
      setPlayingIdx(null);
      pausedRef.current = false;
      setPaused(false);
    }
  }

  function togglePlay() {
    if (playingIdx === null) { void playChapter(0); return; }
    if (paused) {
      pausedRef.current = false;
      setPaused(false);
      resumePlayback();
    } else {
      pausedRef.current = true;
      setPaused(true);
      pausePlayback();
    }
  }

  function playFrom(i: number) {
    stopChapter();
    void playChapter(i);
  }

  /** Player toggle: same note pauses/resumes, another note plays from there. */
  function toggleEntry(i: number) {
    if (playingIdx === i) togglePlay();
    else playFrom(i);
  }

  async function toggleWordHear() {
    const lesson = wordOpen?.lesson;
    if (!wordOpen || !lesson) return;
    if (wordPhase !== null) { stopWordAudio(); return; }
    const run = ++wordRunRef.current;
    setWordPhase("loading");
    stopPlayback();
    const lang = lesson.learnLang === "telugu" ? "te-IN" : "en-IN";
    try {
      const cacheKey = `${lang}:${lesson.word}`;
      let blob = wordAudioCache.current.get(cacheKey) ?? null;
      if (!blob) {
        const res = await apiSpeak(lesson.word, lang).catch(() => null);
        if (res?.ok && res.data.audioBase64) {
          blob = base64ToBlob(res.data.audioBase64);
          wordAudioCache.current.set(cacheKey, blob); // replay is free
        }
      }
      if (wordRunRef.current !== run) return; // closed/stopped while fetching
      setWordPhase("playing");
      if (blob) {
        await playBlob(`katha-word-${wordOpen.id}`, blob);
      } else {
        await speakText(`katha-word-${wordOpen.id}`, lesson.word, lang);
      }
    } finally {
      if (wordRunRef.current === run) setWordPhase(null);
    }
  }

  const wordTags = useMemo(() => {
    const seen = new Set<string>();
    return entries.filter((m) => {
      if (!m.lesson) return false;
      const k = `${m.lesson.word}=${m.lesson.meaning}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [entries]);

  const nextChapterSection = (
    <section aria-label="Next chapter forming" className="border-t-2 border-line pt-6 flex flex-col gap-4">
      <h3 className="font-extrabold text-[22px] leading-[1.42] text-maroon">Next chapter</h3>

      {uniqueThreadsReady.map((t) => (
        <div key={t.thread} className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-2">
          <ProgressGarland count={t.count} goal={CHAPTER_GOAL} thread={t.thread} />
          <p className="text-center font-extrabold text-[18px] leading-[1.42] text-forest">
            {t.thread} · {Math.min(t.count, CHAPTER_GOAL)}/{CHAPTER_GOAL} — ready
          </p>
          <button onClick={() => { stopAllAudio(); onMakeChapter(t.thread); }}
            className="mt-2 w-full bg-forest text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] inline-flex items-center justify-center gap-2">
            <LockKeyOpen size={20} weight="fill" /> Make chapter
          </button>
        </div>
      ))}

      {forming.map((t) => (
        <div key={t.thread} className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-2">
          <ProgressGarland count={t.count} goal={CHAPTER_GOAL} thread={t.thread} />
          <p className="text-center font-extrabold text-[18px] leading-[1.42] text-maroon">
            {t.thread} · {Math.min(t.count, CHAPTER_GOAL)}/{CHAPTER_GOAL} notes
          </p>
          {onOpenChat && (
            <button onClick={() => { stopAllAudio(); onOpenChat(); }}
              className="mt-2 w-full bg-white text-forest font-bold text-[16px] rounded-[18px] px-4 py-[12px] min-h-[56px] border-2 border-forest">
              Send a voice note
            </button>
          )}
        </div>
      ))}

      {uniqueThreadsReady.length === 0 && forming.length === 0 && (
        <div className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-2">
          <ProgressGarland count={0} goal={CHAPTER_GOAL} />
          <p className="text-center font-extrabold text-[18px] leading-[1.42] text-maroon">
            0/{CHAPTER_GOAL} notes
          </p>
          {onOpenChat && (
            <button onClick={() => { stopAllAudio(); onOpenChat(); }}
              className="mt-2 w-full bg-white text-forest font-bold text-[16px] rounded-[18px] px-4 py-[12px] min-h-[56px] border-2 border-forest">
              Send a voice note
            </button>
          )}
        </div>
      )}
    </section>
  );

  if (!chapter) {
    return (
      <div className="w-full">
        <KathaStyles />
        <BorderBand compact />
        <div className="ak-col ak-col--wide px-4 sm:px-5 py-8 flex flex-col gap-6">
          <div className="text-center flex flex-col gap-3">
            <BookOpen size={44} weight="fill" color="#14523b" className="mx-auto" />
            <h2 className="text-[24px] font-extrabold leading-[1.42] text-maroon">Stories</h2>
          </div>
          {nextChapterSection}
        </div>
      </div>
    );
  }

  const realVoiceCount = entries.filter((m) => realBlobIds.has(m.id)).length;
  // Duration is only claimed for real recordings on this device. App-voice
  // reading length is not the stored note length, so it is not summed or
  // shown as if it were.
  const realSec = entries.filter((m) => realBlobIds.has(m.id)).reduce((sum, m) => sum + m.durationSec, 0);
  const missingCount = Math.max(0, new Set(chapter.msgIds).size - entries.length);
  const storySeen =
    isSample || entries.length === 0 || seenChapterId === chapter.id || playingIdx !== null;
  const garlandItems: GarlandItem[] = entries.map((m, i) => ({
    key: m.id,
    kind: m.sender,
    active: playingIdx === i,
    paused: playingIdx === i && paused,
    done: playingIdx !== null && i < playingIdx,
    label:
      playingIdx === i
        ? `${paused ? "Resume" : "Pause"} note ${i + 1}, ${m.sender === "ammamma" ? "Ammamma" : "you"}`
        : `Play from note ${i + 1}, ${m.sender === "ammamma" ? "Ammamma" : "you"}${realBlobIds.has(m.id) ? `, ${m.durationSec} seconds, real voice` : ", app voice"}`,
  }));

  const approvalPill =
    chapter.status === "approved"
      ? { text: "Approved", cls: "bg-palegreen text-forest" }
      : chapter.status === "pending"
        ? { text: "Waiting", cls: "bg-peach text-maroon" }
        : chapter.status === "private"
          ? { text: "Private", cls: "bg-paper text-muted" }
          : { text: "Not asked", cls: "bg-paper text-muted" };

  return (
    <div className="w-full">
      <KathaStyles />
      <BorderBand compact />
      <div className="ak-col ak-col--wide">
      <div className="px-4 sm:px-5 pt-3 flex items-center justify-center gap-4">
        <CartoonAvatar role="ammamma" size={104} talking={playingIdx !== null && !paused} smile />
        <CartoonAvatar role="grandchild" size={84} smile />
      </div>
      <div key={chapter.id} className="ak-fade-in px-4 sm:px-5 pt-4 pb-10 flex flex-col gap-5">
        {displayed.length > 1 && (<div className="flex gap-2 flex-wrap" aria-label="Stories">
          {displayed.map((c) => (
            <button key={c.id}
              onClick={() => { if (c.id !== chapter.id) { stopAllAudio(); setOpenId(c.id); } }}
              aria-current={c.id === chapter.id ? "true" : undefined}
              className={`px-[14px] py-2 min-h-[56px] rounded-[24px] text-[14px] font-bold leading-[1.28] whitespace-nowrap ${
                c.id === chapter.id ? "bg-forest text-white" : "bg-white text-ink"}`}>
              {(c.seeded || c.isSample) ? `Sample · ${c.title.replace(/^Sample · /, "")}` : `${realChapters.indexOf(c) + 1} · ${c.title}`}
            </button>
          ))}
        </div>)}

        {unlockedId === chapter.id && !isSample && (
          <div role="status" className="akk-unlock relative overflow-hidden bg-palegreen rounded-[22px] px-[18px] py-5 text-center">
            {[8, 26, 48, 68, 86].map((left, i) => (
              <span key={left} className="akk-petal" style={{ left: `${left}%`, animationDelay: `${i * 180}ms` }} aria-hidden>
                <JasmineFlower size={20} />
              </span>
            ))}
            <span className="akk-lock-open text-forest"><LockKeyOpen size={34} weight="fill" /></span>
            <p className="font-extrabold text-[22px] leading-[1.42] text-forest mt-1">New chapter</p>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <span className={`self-start text-[12px] font-extrabold tracking-wide rounded-[24px] px-[12px] py-1.5 ${
            isSample ? "bg-peach text-gold" : "bg-palegreen text-forest"}`}>
            {isSample ? "Sample" : "Your voice notes"}
          </span>
          {/* English title primary, Telugu title below (grandchild standard). */}
          <h2 lang="en" className="text-[26px] font-extrabold leading-[1.35] text-maroon">
            {chapter.title.replace(/^Sample · /, "")}
          </h2>
          {chapter.titleTelugu && (
            <p lang="te" className="text-[18px] font-semibold leading-[1.4] text-muted -mt-1">
              {chapter.titleTelugu}
            </p>
          )}
          <p className="text-muted text-[15px] font-semibold leading-[1.42]">
            {entries.length} notes
            {realVoiceCount > 0
              ? ` · ${realVoiceCount} real voice (${realSec}s)${realVoiceCount < entries.length ? ", rest app voice" : ""}`
              : " · App voice"}
            {missingCount > 0 ? ` · ${missingCount} not on this phone` : ""}
          </p>
        </div>

        {/* The garland: one flower per note, in spoken order. Tap toggles. */}
        <div className="bg-white rounded-[22px] px-3 pt-4 pb-3 w-full max-w-[520px] mx-auto">
          <MemoryGarland items={garlandItems} onPick={toggleEntry} animateKey={chapter.id}
            ariaLabel={`${entries.length} voice notes strung into the chapter ${chapter.title}. Tap a flower to play from that note; tap the playing flower to pause or resume.`} />
          {playingIdx !== null && (
            <p className="text-center text-muted text-[13px] font-semibold leading-[1.42] px-2" aria-live="polite">
              {paused ? "Paused" : "Playing"} · {playingIdx + 1}/{entries.length}
            </p>
          )}
        </div>

        {wordTags.length > 0 && (
          <section aria-label="Words from this chapter" className="bg-white rounded-[22px] border border-line/70 overflow-hidden">
            <h3 className="px-4 pt-3.5 pb-1 text-[14px] font-extrabold tracking-wide text-muted">Words</h3>
            <ul className="divide-y divide-line/70">
              {wordTags.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => openWord(m)}
                    aria-label={`Open word ${lessonPair(m.lesson!).en} with audio`}
                    className="flex w-full items-center gap-3 px-4 py-3 min-h-[56px] text-left active:bg-paper">
                    <JasmineFlower size={20} />
                    <span className="flex-1 min-w-0 text-[16px] font-bold leading-[1.4] text-ink [overflow-wrap:anywhere]">
                      <WordPair {...lessonPair(m.lesson!)} viewer="grandchild" />
                    </span>
                    <span aria-hidden className="shrink-0 text-[18px] font-extrabold text-maroon">›</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Notes on their string, top to bottom, in playback order. */}
        <div className="relative grid gap-4 lg:grid-cols-2">
          <span aria-hidden className="absolute left-[17px] top-6 bottom-6 w-[2px] rounded-full bg-line lg:hidden" />
          {entries.map((m, i) => {
            // Grandchild standard: English primary, Telugu below, whoever spoke.
            const hasTranslation = !!m.translation?.trim() && m.translation.trim() !== m.transcript.trim();
            const primaryText = m.language === "english" ? m.transcript : (hasTranslation ? m.translation : m.transcript);
            const primaryLang = m.language === "english" || hasTranslation ? "en" : "te";
            const primaryLabel = primaryLang === "en" ? "English" : "Telugu";
            const secondaryText = hasTranslation
              ? (m.language === "english" ? m.translation : m.transcript)
              : "";
            const secondaryLang = m.language === "english" ? "te" : "te";
            const secondaryLabel = "Telugu";
            const isCurrent = playingIdx === i;
            return (
            <div key={m.id} className="relative flex gap-2 items-start">
              <span className="relative z-10 w-[36px] shrink-0 flex justify-center pt-4 bg-transparent">
                <FlowerBead kind={m.sender} active={isCurrent} paused={isCurrent && paused}
                  done={playingIdx !== null && i <= playingIdx} />
              </span>
              <div ref={(el) => { cardRefs.current[i] = el; }}
                className={`flex-1 min-w-0 text-left rounded-[20px] px-4 py-4 flex flex-col gap-3 transition-colors duration-300 ${
                  isCurrent ? "bg-peach" : "bg-white"}`}>
                <span className={`text-[14px] font-bold leading-[1.42] ${
                  m.sender === "ammamma" ? "text-maroon" : "text-indigo"}`}>
                  {i + 1} · {m.sender === "ammamma" ? "Ammamma" : "You"}
                  {isCurrent ? (paused ? " · paused" : " · playing") : ""}
                </span>
                <button type="button" onClick={() => toggleEntry(i)}
                  aria-pressed={isCurrent && !paused}
                  aria-label={isCurrent ? `${paused ? "Resume" : "Pause"} note ${i + 1}` : `Play chapter from note ${i + 1}`}
                  className="block w-full text-left rounded-[14px] bg-paper px-3 py-3 min-h-[56px]">
                  <span className="block text-[12px] font-bold leading-[1.35] text-maroon mb-1.5">
                    {realBlobIds.has(m.id) ? "Real voice" : "App voice"}
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="w-14 h-14 rounded-full bg-maroon text-white flex items-center justify-center shrink-0">
                      {isCurrent && !paused ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
                    </span>
                    <span className="inline-flex items-center gap-[2px] flex-1 min-w-0 overflow-hidden" aria-hidden>
                      {[10,18,26,14,30,20,12,28,17,11,23,30,16,26,12,21,15,29,19,11,24,16,27,14,22,12,28,18,10,25,15,29,13,20,11,24].map((h, bi) => (
                        <span key={bi} style={{ height: h }} className="min-w-[1.5px] max-w-[2.5px] flex-1 rounded-full bg-maroon inline-block" />
                      ))}
                    </span>
                    {realBlobIds.has(m.id) && (
                      <span className="text-[14px] font-medium shrink-0">0:{String(m.durationSec).padStart(2, "0")}</span>
                    )}
                  </span>
                </button>
                <span className="block">
                  <span className="block text-[11px] font-extrabold uppercase tracking-wide text-muted leading-[1.35]">
                    {primaryLabel}
                  </span>
                  <span lang={primaryLang} className="block font-bold text-[17px] leading-[1.4] [overflow-wrap:anywhere]">
                    {primaryText}
                  </span>
                </span>
                {secondaryText && (
                  <span className="block">
                    <span className="block text-[11px] font-extrabold uppercase tracking-wide text-muted leading-[1.35]">
                      {secondaryLabel}
                    </span>
                    <span lang={secondaryLang} className="block text-ink font-medium text-[15px] leading-[1.4] [overflow-wrap:anywhere]">
                      {secondaryText}
                    </span>
                  </span>
                )}
                {m.lesson && (
                  <button onClick={() => openWord(m)}
                    aria-label={`Open word ${m.lesson.word} with audio`}
                    className="flex w-full items-center gap-2 text-left text-[15px] font-bold leading-[1.4] text-ink bg-paper border border-line/70 rounded-[16px] px-3.5 py-2.5 min-h-[56px]">
                    <WordPair {...lessonPair(m.lesson)} viewer="grandchild" />
                  </button>
                )}
              </div>
            </div>
            );
          })}
        </div>

        <button onClick={togglePlay}
          aria-pressed={playingIdx !== null && !paused}
          className="lg:sticky lg:bottom-3 z-10 w-full bg-forest text-white font-bold text-[17px] leading-[1.28] rounded-[18px] px-4 py-3 min-h-[56px] inline-flex items-center justify-center gap-2 shadow-lg shadow-forest/25">
          {playingIdx !== null && !paused ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
          {playingIdx === null ? "Play chapter" : paused ? "Resume" : "Pause"}
        </button>
        {playingIdx !== null && (
          <button onClick={stopChapter}
            className="w-full bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
            Stop
          </button>
        )}

        {/* Elder approval, after the story: state is explicit, and asking is
            enabled only once the story above has been seen/heard. */}
        {isSample ? (
          <p className="text-center text-muted text-[14px] font-medium leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center px-2">
            <LockKey size={15} weight="fill" className="shrink-0" />
            Sample — private until Ammamma approves.
          </p>
        ) : (
          <section ref={approvalRef} aria-label="Ammamma's approval" className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-3.5">
            <div className="flex items-center gap-3">
              <CartoonAvatar role="ammamma" size={52} smile />
              <div className="min-w-0 flex-1">
                <h3 className="font-extrabold text-[18px] leading-[1.42] text-maroon">Ammamma decides</h3>
                <p className="text-muted text-[14px] font-medium leading-[1.42]">
                  {chapter.status === "approved"
                    ? "May be shared."
                    : chapter.status === "pending"
                      ? "Waiting for her choice."
                      : "Private until she says yes."}
                </p>
              </div>
              <span className={`shrink-0 text-[11px] font-extrabold tracking-wide rounded-full px-2.5 py-1.5 ${approvalPill.cls}`}>
                {approvalPill.text}
              </span>
            </div>
            <div className="flex gap-3" aria-hidden>
              <span lang="te" className={`flex-1 min-h-[56px] rounded-[18px] px-3 py-3 text-center font-extrabold text-[18px] leading-[1.42] border-2 transition-colors duration-300 ${
                chapter.status === "approved"
                  ? "bg-forest text-white border-forest"
                  : chapter.status === "pending"
                    ? "akk-waiting bg-palegreen text-forest border-forest"
                    : "bg-paper text-muted border-line opacity-70"}`}>
                అవును
                <span className="block text-[12px] font-bold tracking-wide">Share</span>
              </span>
              <span lang="te" className={`flex-1 min-h-[56px] rounded-[18px] px-3 py-3 text-center font-extrabold text-[18px] leading-[1.42] border-2 transition-colors duration-300 ${
                chapter.status === "private"
                  ? "bg-maroon text-white border-maroon"
                  : chapter.status === "pending"
                    ? "akk-waiting bg-peach text-maroon border-maroon"
                    : "bg-paper text-muted border-line opacity-70"}`}>
                వద్దు
                <span className="block text-[12px] font-bold tracking-wide">Private</span>
              </span>
            </div>
            {chapter.status === "approved" ? (
              <p className="text-center text-forest font-bold text-[16px] leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center" role="status">
                <CheckCircle size={19} weight="fill" /> Approved
              </p>
            ) : chapter.status === "pending" ? (
              <p className="text-center text-muted text-[14px] font-medium leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center" role="status">
                <LockKey size={15} weight="fill" className="shrink-0" />
                Waiting for Ammamma.
              </p>
            ) : (
              <>
                <button onClick={() => { stopAllAudio(); onAskAmmamma(chapter); }}
                  disabled={!storySeen}
                  aria-describedby="katha-approval-hint"
                  className="w-full bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon disabled:border-golddeep/60">
                  {!storySeen ? "Read story first" : chapter.status === "private" ? "Ask again" : "Ask Ammamma"}
                </button>
                <p id="katha-approval-hint" className="sr-only">
                  {storySeen ? "Only Ammamma can share this story." : "Hear or read the story above first, then Ammamma decides."}
                </p>
              </>
            )}
          </section>
        )}

        {nextChapterSection}
      </div>
      </div>
      {wordOpen?.lesson && (
        <div className="fixed inset-0 bg-ink/40 z-40 flex items-end sm:items-center justify-center p-5"
          role="dialog" aria-modal="true" aria-label="Word"
          onClick={(e) => { if (e.target === e.currentTarget) closeWord(); }}>
          <div className="bg-white rounded-[28px] max-w-sm w-full px-5 py-5 text-center ak-fade-in flex flex-col gap-4">
            <div className="flex justify-center"><CartoonAvatar role="ammamma" size={96} smile /></div>
            <div className="text-[40px] font-extrabold leading-[1.42] text-maroon"><WordPair {...lessonPair(wordOpen.lesson)} viewer="grandchild" /></div>
            {wordOpen.lesson.transliteration && <p className="text-ink font-medium text-[16px] leading-[1.42]">{wordOpen.lesson.transliteration}</p>}
            <p className="text-[14px] font-bold text-indigo">App voice</p>
            <button onClick={() => void toggleWordHear()}
              aria-pressed={wordPhase !== null}
              className="w-full bg-forest text-white font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] inline-flex items-center justify-center gap-2">
              {wordPhase !== null ? <X size={19} weight="bold" /> : <Play size={19} weight="fill" />}
              {wordPhase === "loading" ? "Preparing…" : wordPhase === "playing" ? "Stop" : "Hear word"}
            </button>
            <button onClick={closeWord}
              className="w-full bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
