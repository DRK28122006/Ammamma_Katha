"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, LockKey, LockKeyOpen, BookOpen, CheckCircle } from "@phosphor-icons/react";
import type { Chapter, Message } from "../../lib/persistence";
import { BorderBand, CartoonAvatar, JasmineFlower } from "../design/Identity";
import { getAudio, playBlob, speakText, pausePlayback, resumePlayback, stopPlayback, base64ToBlob, putAudio } from "../../lib/audio";
import { apiSpeak } from "../../lib/api";
import { MemoryGarland, ProgressGarland, FlowerBead, KathaStyles, type GarlandItem } from "./MemoryGarland";

// Stories = memory build-up. Each voice note is a flower; flowers string
// together in spoken order into a garland, and a garland of 3+ notes from
// one thread becomes a chapter. Real chapters come only from real notes:
// seeded content is shown as at most ONE story, clearly labelled sample.
// Player plays entries in sequence (real recording if present, else Bulbul
// app voice when live, else labelled speechSynthesis demo app voice).
// Sharing is Ammamma's decision (అవును / వద్దు in her view); here that state
// is shown, never decided by the grandchild.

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
  const [paused, setPaused] = useState(false);
  const [unlockedId, setUnlockedId] = useState<string | null>(null);
  const runRef = useRef(0);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);

  // At most one seeded story, labelled sample; real chapters first.
  const realChapters = chapters.filter((c) => !c.seeded && !c.isSample);
  const sampleChapter = chapters.find((c) => c.seeded || c.isSample) ?? null;
  const displayed = sampleChapter ? [...realChapters, sampleChapter] : realChapters;
  const chapter = displayed.find((c) => c.id === openId) ?? displayed[0];
  const isSample = !!(chapter?.seeded || chapter?.isSample);
  const entries = chapter
    ? chapter.msgIds.map((id) => messages.find((m) => m.id === id)).filter(Boolean) as Message[]
    : [];

  // Notes not yet strung into any chapter, grouped by thread: these are the
  // flowers of the next chapter forming. Threads already ready (>= goal)
  // come from the threadsReady prop and get the Make-chapter action.
  const forming = useMemo(() => {
    const captured = new Set(chapters.flatMap((c) => c.msgIds));
    const readyThreads = new Set(threadsReady.map((t) => t.thread));
    const byThread = new Map<string, number>();
    messages
      .filter((m) => m.kind === "voice" && !captured.has(m.id) && !readyThreads.has(m.thread))
      .forEach((m) => byThread.set(m.thread, (byThread.get(m.thread) ?? 0) + 1));
    return [...byThread.entries()]
      .map(([thread, count]) => ({ thread, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);
  }, [chapters, messages, threadsReady]);

  // A genuinely new real chapter appearing = unlock moment: open it and
  // celebrate. The first render never counts as an unlock.
  const knownIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(chapters.map((c) => c.id));
    if (knownIdsRef.current === null) { knownIdsRef.current = ids; return; }
    const fresh = chapters.find((c) => !c.seeded && !c.isSample && !knownIdsRef.current!.has(c.id));
    knownIdsRef.current = ids;
    if (fresh) {
      runRef.current++;
      stopPlayback();
      setPlayingIdx(null);
      setPaused(false);
      setOpenId(fresh.id);
      setUnlockedId(fresh.id);
      setTimeout(() => setUnlockedId((u) => (u === fresh.id ? null : u)), 6000);
    }
  }, [chapters]);

  useEffect(() => () => { runRef.current++; stopPlayback(); }, []);

  // Keep the playing note in view as the sequence moves down the string.
  useEffect(() => {
    if (playingIdx === null) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    cardRefs.current[playingIdx]?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [playingIdx]);

  async function playEntry(msg: Message): Promise<void> {
    if (msg.audioId) {
      const blob = await getAudio(msg.audioId);
      if (blob) { await playBlob(`katha-${msg.id}`, blob); return; }
    }
    if (msg.appVoiceAudioId) {
      const blob = await getAudio(msg.appVoiceAudioId);
      if (blob) { await playBlob(`katha-${msg.id}`, blob); return; }
    }
    const lang = msg.language === "telugu" ? "te-IN" : "en-IN";
    const res = await apiSpeak(msg.transcript, lang).catch(() => null);
    if (res?.ok && res.data.audioBase64) {
      const blob = base64ToBlob(res.data.audioBase64);
      const audioId = `appvoice-${msg.id}`;
      await putAudio(audioId, blob);
      onAppVoiceReady(msg.id, audioId);
      await playBlob(`katha-${msg.id}`, blob);
      return;
    }
    await speakText(`katha-${msg.id}`, msg.transcript, lang);
  }

  async function playChapter(from = 0) {
    const run = ++runRef.current;
    setPaused(false);
    for (let i = from; i < entries.length; i++) {
      if (runRef.current !== run) return;
      setPlayingIdx(i);
      await playEntry(entries[i]);
      // Wait out a pause before advancing.
      while (runRef.current === run && pausedRef.current) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (runRef.current === run) { setPlayingIdx(null); setPaused(false); }
  }
  const pausedRef = useRef(false);
  useEffect(() => { pausedRef.current = paused; }, [paused]);

  function togglePlay() {
    if (playingIdx === null) { void playChapter(0); return; }
    if (paused) { resumePlayback(); setPaused(false); }
    else { pausePlayback(); setPaused(true); }
  }

  function stopChapter() {
    runRef.current++;
    stopPlayback();
    setPlayingIdx(null);
    setPaused(false);
  }

  function playFrom(i: number) {
    stopChapter();
    void playChapter(i);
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
    // entries identity changes each render; key on the chapter + its notes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter?.id, entries.map((m) => m.id).join(",")]);

  const nextChapterSection = (
    <section aria-label="Next chapter forming" className="border-t-2 border-line pt-5 flex flex-col gap-3.5">
      <div>
        <h3 className="font-extrabold text-[22px] leading-[1.42] text-maroon">Next chapter forming</h3>
        <p className="text-muted text-[16px] font-medium leading-[1.42] mt-1">
          Every voice note is a flower on the string. {CHAPTER_GOAL} notes in one thread
          string together into a new chapter — from your real words, nothing invented.
        </p>
      </div>

      {threadsReady.map((t) => (
        <div key={t.thread} className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-2">
          <ProgressGarland count={t.count} goal={CHAPTER_GOAL} thread={t.thread} />
          <p className="text-center font-extrabold text-[18px] leading-[1.42] text-forest">
            {Math.min(t.count, CHAPTER_GOAL)} of {CHAPTER_GOAL} notes — ready
          </p>
          <p className="text-center text-muted text-[14px] font-medium leading-[1.42]">
            “{t.thread}” has {t.count} voice notes. String them into a chapter?
          </p>
          <button onClick={() => onMakeChapter(t.thread)}
            className="mt-2 w-full bg-forest text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] inline-flex items-center justify-center gap-2">
            <LockKeyOpen size={20} weight="fill" /> MAKE CHAPTER
          </button>
        </div>
      ))}

      {forming.map((t) => (
        <div key={t.thread} className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-2">
          <ProgressGarland count={t.count} goal={CHAPTER_GOAL} thread={t.thread} />
          <p className="text-center font-extrabold text-[18px] leading-[1.42] text-maroon">
            {Math.min(t.count, CHAPTER_GOAL)} of {CHAPTER_GOAL} notes to next chapter
          </p>
          <p className="text-center text-muted text-[14px] font-medium leading-[1.42]">
            {Math.max(CHAPTER_GOAL - t.count, 0)} more voice {CHAPTER_GOAL - t.count === 1 ? "note" : "notes"} in
            “{t.thread}” and the buds open into a chapter.
          </p>
          {onOpenChat && (
            <button onClick={onOpenChat}
              className="mt-2 w-full bg-white text-forest font-bold text-[16px] rounded-[18px] px-4 py-[12px] min-h-[56px] border-2 border-forest">
              Send a voice note
            </button>
          )}
        </div>
      ))}

      {threadsReady.length === 0 && forming.length === 0 && (
        <div className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-2">
          <ProgressGarland count={0} goal={CHAPTER_GOAL} />
          <p className="text-center font-extrabold text-[18px] leading-[1.42] text-maroon">
            0 of {CHAPTER_GOAL} notes to next chapter
          </p>
          <p className="text-center text-muted text-[14px] font-medium leading-[1.42]">
            Talk in Chat — each voice note adds a flower here until a chapter forms.
          </p>
          {onOpenChat && (
            <button onClick={onOpenChat}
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
        <div className="ak-col ak-col--wide px-4 sm:px-5 py-6 flex flex-col gap-4">
          <div className="text-center flex flex-col gap-3">
            <BookOpen size={44} weight="fill" color="#14523b" className="mx-auto" />
            <h2 className="text-[24px] font-extrabold leading-[1.42] text-maroon">Your first chapter is forming</h2>
            <p className="text-muted text-[16px] font-medium leading-[1.42]">
              No chapters yet. Chapters grow from your chats — voice note by voice note.
            </p>
          </div>
          {nextChapterSection}
        </div>
      </div>
    );
  }

  const totalSec = entries.reduce((s, m) => s + m.durationSec, 0);
  const realVoiceCount = entries.filter((m) => m.audioId).length;
  const garlandItems: GarlandItem[] = entries.map((m, i) => ({
    key: m.id,
    kind: m.sender,
    active: playingIdx === i && !paused,
    done: playingIdx !== null && i < playingIdx,
    label: `Play from note ${i + 1}, ${m.sender === "ammamma" ? "Ammamma" : "you"}, ${m.durationSec} seconds`,
  }));

  return (
    <div className="w-full">
      <KathaStyles />
      <BorderBand compact />
      <div className="ak-col ak-col--wide">
      <div className="px-4 sm:px-5 pt-3 flex items-center justify-center gap-4">
        <CartoonAvatar role="ammamma" size={104} talking={playingIdx !== null && !paused} smile />
        <CartoonAvatar role="grandchild" size={84} smile />
      </div>
      <div key={chapter.id} className="ak-fade-in px-4 sm:px-5 pt-4 pb-8 flex flex-col gap-4">
        <div className="flex gap-2 flex-wrap">
          {displayed.map((c) => (
            <button key={c.id} onClick={() => { stopChapter(); setOpenId(c.id); }}
              aria-current={c.id === chapter.id ? "true" : undefined}
              className={`px-[14px] py-2 min-h-[56px] rounded-[24px] text-[14px] font-bold leading-[1.28] whitespace-nowrap ${
                c.id === chapter.id ? "bg-forest text-white" : "bg-white text-ink"}`}>
              {(c.seeded || c.isSample) ? `Sample story · ${c.title.replace(/^Sample · /, "")}` : `Chapter ${realChapters.indexOf(c) + 1} · ${c.title}`}
            </button>
          ))}
        </div>

        {unlockedId === chapter.id && !isSample && (
          <div role="status" className="akk-unlock relative overflow-hidden bg-palegreen rounded-[22px] px-[18px] py-5 text-center">
            {[8, 26, 48, 68, 86].map((left, i) => (
              <span key={left} className="akk-petal" style={{ left: `${left}%`, animationDelay: `${i * 180}ms` }} aria-hidden>
                <JasmineFlower size={20} />
              </span>
            ))}
            <span className="akk-lock-open text-forest"><LockKeyOpen size={34} weight="fill" /></span>
            <p className="font-extrabold text-[22px] leading-[1.42] text-forest mt-1">New chapter unlocked</p>
            <p className="text-ink text-[16px] font-medium leading-[1.42]">
              Your {entries.length} voice notes strung together into “{chapter.title}”.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <span className={`self-start text-[12px] font-extrabold tracking-wide rounded-[24px] px-[12px] py-1.5 ${
            isSample ? "bg-peach text-gold" : "bg-palegreen text-forest"}`}>
            {isSample ? "SAMPLE STORY" : "FROM YOUR VOICE NOTES"}
          </span>
          <h2 className="text-[26px] font-extrabold leading-[1.35] text-maroon">
            {chapter.title.replace(/^Sample · /, "")} <span lang="te">· {chapter.titleTelugu}</span>
          </h2>
          <p className="text-ink text-[16px] font-medium leading-[1.42]">
            {isSample
              ? "Labelled app voice. Your real chapters form from your own voice notes."
              : `${entries.length} voice notes from “${chapter.thread}”, strung into one chapter in the order they were spoken. Told in Ammamma's words, translated for you.`}
            {" "}About {totalSec}s
            {realVoiceCount > 0
              ? ` · ${realVoiceCount} in real voice${realVoiceCount < entries.length ? ", the rest in labelled app voice" : ""}.`
              : " · app voice until real recordings replace it."}
          </p>
        </div>

        {/* The garland: one flower per note, in spoken order. Tap to play from there. */}
        <div className="bg-white rounded-[22px] px-3 pt-4 pb-3 w-full max-w-[520px] mx-auto">
          <MemoryGarland items={garlandItems} onPick={playFrom} animateKey={chapter.id}
            ariaLabel={`${entries.length} voice notes strung into the chapter ${chapter.title}. Tap a flower to play from that note.`} />
          <p className="text-center text-muted text-[13px] font-semibold leading-[1.42] px-2" aria-live="polite">
            {playingIdx !== null
              ? `${paused ? "Paused at" : "Playing"} note ${playingIdx + 1} of ${entries.length} — ${entries[playingIdx]?.sender === "ammamma" ? "Ammamma" : "you"}`
              : "White flower = Ammamma · turmeric flower = you · tap a flower to hear from there"}
          </p>
        </div>

        {wordTags.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-[14px] font-extrabold tracking-wide text-muted">WORDS IN THIS CHAPTER</h3>
            <div className="flex flex-wrap gap-2">
              {wordTags.map((m) => (
                <button key={m.id} onClick={() => setWordOpen(m)}
                  aria-label={`Open word ${m.lesson!.word} with audio`}
                  className="inline-flex items-center gap-1.5 text-[14px] font-bold leading-[1.28] text-ink bg-palegreen rounded-[24px] px-[14px] py-2 min-h-[56px]">
                  <JasmineFlower size={16} />
                  <span lang={m.lesson!.learnLang === "telugu" ? "te" : "en"}>{m.lesson!.word}</span>
                  = {m.lesson!.meaning}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Notes on their string, top to bottom, in playback order. */}
        <div className="relative grid gap-4 lg:grid-cols-2">
          <span aria-hidden className="absolute left-[17px] top-6 bottom-6 w-[2px] rounded-full bg-line lg:hidden" />
          {entries.map((m, i) => (
            <div key={m.id} className="relative flex gap-2 items-start">
              <span className="relative z-10 w-[36px] shrink-0 flex justify-center pt-4 bg-transparent">
                <FlowerBead kind={m.sender} active={playingIdx === i && !paused}
                  done={playingIdx !== null && i <= playingIdx} />
              </span>
              <div ref={(el) => { cardRefs.current[i] = el; }}
                role="button" tabIndex={0}
                aria-label={`Play chapter from note ${i + 1}`}
                onClick={() => playFrom(i)}
                onKeyDown={(e) => { if (e.key === "Enter") playFrom(i); }}
                className={`cursor-pointer flex-1 min-w-0 text-left rounded-[20px] px-4 py-4 flex flex-col gap-3 transition-colors duration-300 ${
                  playingIdx === i ? "bg-peach" : "bg-white"}`}>
                <span className={`text-[14px] font-bold leading-[1.42] ${
                  m.sender === "ammamma" ? "text-maroon" : "text-indigo"}`}>
                  Note {i + 1} · {m.sender === "ammamma" ? "Ammamma" : "You"} · 0:{String(m.durationSec).padStart(2, "0")}
                  {m.audioId ? " · real voice" : " · app voice"}
                </span>
                <span className="block rounded-[14px] bg-paper px-3 py-3">
                  <span className="block text-[12px] font-bold leading-[1.35] text-maroon mb-1.5">{m.audioId ? "Real voice" : "App voice"}</span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="w-14 h-14 rounded-full bg-maroon text-white flex items-center justify-center shrink-0">
                      {playingIdx === i && !paused ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
                    </span>
                    <span className="inline-flex items-center gap-[2px] flex-1 min-w-0 overflow-hidden" aria-hidden>
                      {[10,18,26,14,30,20,12,28,17,11,23,30,16,26,12,21,15,29,19,11,24,16,27,14,22,12,28,18,10,25,15,29,13,20,11,24].map((h, bi) => (
                        <span key={bi} style={{ height: h }} className="min-w-[1.5px] max-w-[2.5px] flex-1 rounded-full bg-maroon inline-block" />
                      ))}
                    </span>
                    <span className="text-[14px] font-medium shrink-0">0:{String(m.durationSec).padStart(2, "0")}</span>
                    <span className="text-[13px] font-bold leading-[1.28] bg-peach rounded-full px-3 py-1.5 min-h-[48px] min-w-[52px] flex items-center justify-center shrink-0">1x</span>
                  </span>
                </span>
                <span lang={m.language === "telugu" ? "te" : "en"} className="block font-bold text-[17px] leading-[1.4]">
                  {m.transcript}
                </span>
                <span lang={m.language === "telugu" ? "en" : "te"} className="block text-ink font-medium text-[15px] leading-[1.4]">
                  {m.translation}
                </span>
                {m.lesson && (
                  <button onClick={(e) => { e.stopPropagation(); setWordOpen(m); }}
                    aria-label={`Open word ${m.lesson.word} with audio`}
                    className="inline-flex items-center self-start gap-1.5 text-[14px] font-bold leading-[1.28] text-ink bg-palegreen rounded-[24px] px-[14px] py-2 min-h-[56px]">
                    {m.lesson.word} = {m.lesson.meaning}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <button onClick={togglePlay}
          className="lg:sticky lg:bottom-3 z-10 w-full bg-forest text-white font-bold text-[17px] leading-[1.28] rounded-[18px] px-4 py-3 min-h-[56px] inline-flex items-center justify-center gap-2 shadow-lg shadow-forest/25">
          {playingIdx !== null && !paused ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
          {playingIdx === null ? "PLAY CHAPTER" : paused ? "RESUME CHAPTER" : "PAUSE CHAPTER"}
        </button>
        {playingIdx !== null && (
          <button onClick={stopChapter}
            className="w-full bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
            STOP
          </button>
        )}

        {/* Elder approval: Ammamma decides అవును / వద్దు in her view. */}
        {isSample ? (
          <p className="text-center text-muted text-[14px] font-medium leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center px-2">
            <LockKey size={15} weight="fill" className="shrink-0" />
            Sample story — real chapters stay private until Ammamma approves sharing.
          </p>
        ) : (
          <section aria-label="Ammamma's approval" className="bg-white rounded-[20px] px-4 py-4 flex flex-col gap-3.5">
            <div className="flex items-center gap-3">
              <CartoonAvatar role="ammamma" size={52} smile />
              <div className="min-w-0">
                <h3 className="font-extrabold text-[18px] leading-[1.42] text-maroon">Ammamma decides</h3>
                <p className="text-muted text-[14px] font-medium leading-[1.42]">
                  {chapter.status === "approved"
                    ? "She said yes — this story may be shared."
                    : chapter.status === "pending"
                      ? "Waiting for her choice in her view."
                      : chapter.status === "private"
                        ? "Ammamma said keep it between you two."
                        : "Private to your pair until she says yes."}
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <span lang="te" className={`flex-1 min-h-[56px] rounded-[18px] px-3 py-3 text-center font-extrabold text-[18px] leading-[1.42] border-2 transition-colors duration-300 ${
                chapter.status === "approved"
                  ? "bg-forest text-white border-forest"
                  : chapter.status === "pending"
                    ? "akk-waiting bg-palegreen text-forest border-forest"
                    : "bg-paper text-muted border-line"}`}>
                అవును
                <span className="block text-[12px] font-bold tracking-wide">YES, SHARE</span>
              </span>
              <span lang="te" className={`flex-1 min-h-[56px] rounded-[18px] px-3 py-3 text-center font-extrabold text-[18px] leading-[1.42] border-2 transition-colors duration-300 ${
                chapter.status === "pending"
                  ? "akk-waiting bg-peach text-maroon border-maroon"
                  : "bg-paper text-muted border-line opacity-70"}`}>
                వద్దు
                <span className="block text-[12px] font-bold tracking-wide">NO, KEEP PRIVATE</span>
              </span>
            </div>
            {chapter.status === "approved" ? (
              <p className="text-center text-forest font-bold text-[16px] leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center">
                <CheckCircle size={19} weight="fill" /> Allowed to share — Ammamma approved
              </p>
            ) : chapter.status === "pending" ? (
              <p className="text-center text-muted text-[14px] font-medium leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center">
                <LockKey size={15} weight="fill" className="shrink-0" />
                Waiting for Ammamma — <span lang="te">అవును</span> shares it, <span lang="te">వద్దు</span> keeps it between you two.
              </p>
            ) : (
              <>
                <button onClick={() => onAskAmmamma(chapter)}
                  className="w-full bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
                  {chapter.status === "private" ? "ASK AGAIN LATER — HAND PHONE TO AMMAMMA" : "ASK AMMAMMA TO SHARE"}
                </button>
                <p className="text-center text-muted text-[14px] font-medium leading-[1.42] inline-flex items-center gap-1.5 w-full justify-center">
                  <LockKey size={15} weight="fill" className="shrink-0" />
                  Only Ammamma can share this story.
                </p>
              </>
            )}
          </section>
        )}

        {nextChapterSection}
      </div>
      </div>
      {wordOpen?.lesson && (
        <div className="fixed inset-0 bg-ink/40 z-40 flex items-end sm:items-center justify-center p-5" role="dialog" aria-label="Word">
          <div className="bg-white rounded-[28px] max-w-sm w-full px-5 py-5 text-center ak-fade-in flex flex-col gap-4">
            <div className="flex justify-center"><CartoonAvatar role="ammamma" size={96} smile /></div>
            <div lang={wordOpen.lesson.learnLang === "telugu" ? "te" : "en"} className="text-[48px] font-extrabold leading-[1.42] text-maroon">{wordOpen.lesson.word}</div>
            <p className="text-ink font-medium text-[16px] leading-[1.42]">{wordOpen.lesson.transliteration ? `${wordOpen.lesson.transliteration} · ` : ""}{wordOpen.lesson.word} = {wordOpen.lesson.meaning}</p>
            <p className="text-[14px] font-bold text-indigo">App voice</p>
            <button onClick={() => void playEntry(wordOpen)}
              className="w-full bg-forest text-white font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] inline-flex items-center justify-center gap-2">
              <Play size={19} weight="fill" /> HEAR THE WORD
            </button>
            <button onClick={() => setWordOpen(null)}
              className="w-full bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
