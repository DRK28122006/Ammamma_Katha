"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Pause, LockKey, BookOpen, Check } from "@phosphor-icons/react";
import type { Chapter, Message } from "../../lib/persistence";
import { Puppet } from "../puppet/Puppet";
import { getAudio, playBlob, speakText, pausePlayback, resumePlayback, stopPlayback, base64ToBlob, putAudio } from "../../lib/audio";
import { apiSpeak } from "../../lib/api";

// Actual stories: seeded chapters are real chat notes; new chapters assemble
// from threads with >=3 notes using their real transcripts/translations.
// Player plays entries in sequence (real recording if present, else Bulbul
// app voice when live, else labelled speechSynthesis demo app voice).
export function KathaTab({ chapters, messages, threadsReady, onMakeChapter, onAskAmmamma, onAppVoiceReady }: {
  chapters: Chapter[];
  messages: Message[];
  threadsReady: { thread: string; count: number }[];
  onMakeChapter: (thread: string) => void;
  onAskAmmamma: (chapter: Chapter) => void;
  onAppVoiceReady: (msgId: string, audioId: string) => void;
}) {
  const [openId, setOpenId] = useState<string>(chapters[0]?.id ?? "");
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const runRef = useRef(0);

  const chapter = chapters.find((c) => c.id === openId) ?? chapters[0];
  const entries = chapter
    ? chapter.msgIds.map((id) => messages.find((m) => m.id === id)).filter(Boolean) as Message[]
    : [];

  useEffect(() => () => { runRef.current++; stopPlayback(); }, []);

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

  if (!chapter) {
    return (
      <div className="px-6 py-10 max-w-2xl mx-auto text-center">
        <BookOpen size={44} weight="fill" color="#B9A58C" className="mx-auto" />
        <p className="text-muted text-[16px] leading-relaxed mt-4">
          No chapters yet. Talk more — chapters grow from your chats.
        </p>
      </div>
    );
  }

  const totalSec = entries.reduce((s, m) => s + m.durationSec, 0);
  return (
    <div className="max-w-2xl mx-auto w-full">
      <div className="bg-gradient-to-b from-[#BFE3F2] to-[#FBEFD2] rounded-b-[36px] px-6 pt-8 pb-2 flex items-end justify-center gap-6">
        <Puppet mood={playingIdx !== null && !paused ? "talking" : "idle"} role="ammamma" size={130} />
        <Puppet mood="listening" role="grandchild" size={104} />
      </div>
      <div className="px-6 py-6">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {chapters.map((c, i) => (
            <button key={c.id} onClick={() => { stopChapter(); setOpenId(c.id); }}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-bold border-[1.5px] whitespace-nowrap ${
                c.id === chapter.id ? "bg-[#FBE3C2] border-[#E9C98A] text-maroon" : "bg-surface border-line text-muted"}`}>
              Chapter {i + 1} · {c.title}
            </button>
          ))}
        </div>
        <span className="inline-block px-3 py-1 rounded-full bg-[#FBE3C2] text-maroon text-[12px] font-bold mt-4">
          {chapter.thread.toUpperCase()}
        </span>
        <h2 className="text-[32px] font-bold mt-3 leading-tight">
          {chapter.title} <span lang="te" className="text-maroon text-[24px]">· {chapter.titleTelugu}</span>
        </h2>
        <p className="text-muted text-[16px] leading-relaxed mt-2">
          {entries.length} voice notes · about {totalSec}s · told in Ammamma&apos;s words,
          translated for you. Seeded notes play in labelled app voice until real recordings replace them.
        </p>

        <div className="flex flex-col gap-3 mt-6">
          {entries.map((m, i) => (
            <button key={m.id}
              onClick={() => { stopChapter(); void playChapter(i); }}
              className={`text-left rounded-[18px] border-[1.5px] px-4 py-3.5 transition-colors ${
                playingIdx === i ? "bg-[#FBEFD2] border-[#E9C98A]" : "bg-surface border-line"}`}>
              <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                m.sender === "ammamma" ? "bg-[#FBE3C2] text-maroon" : "bg-[#DFF2E4] text-teal"}`}>
                {m.sender === "ammamma" ? "Ammamma" : "You"} · 0:{String(m.durationSec).padStart(2, "0")}
                {m.audioId ? " · real voice" : " · app voice"}
              </span>
              <span lang={m.language === "telugu" ? "te" : "en"} className="block font-semibold text-[16.5px] leading-relaxed mt-1.5">
                {m.transcript}
              </span>
              <span lang={m.language === "telugu" ? "en" : "te"} className="block text-muted text-[14.5px] leading-relaxed">
                {m.translation}
              </span>
              {m.lesson && (
                <span className="inline-block mt-2 text-[12.5px] font-bold text-teal bg-[#E2F0EC] rounded-full px-2.5 py-0.5">
                  {m.lesson.word} = {m.lesson.meaning}
                </span>
              )}
            </button>
          ))}
        </div>

        <button onClick={togglePlay}
          className="mt-7 w-full bg-maroon text-paper font-bold text-[17px] rounded-2xl py-4 shadow-[0_4px_0_#5C1F1A] inline-flex items-center justify-center gap-2">
          {playingIdx !== null && !paused ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
          {playingIdx === null ? "PLAY CHAPTER" : paused ? "RESUME CHAPTER" : "PAUSE CHAPTER"}
        </button>
        {playingIdx !== null && (
          <button onClick={stopChapter}
            className="mt-3 w-full bg-paper text-teal font-bold text-[15px] rounded-2xl py-3 border-2 border-line shadow-[0_4px_0_#EAD9BE]">
            STOP
          </button>
        )}

        {chapter.status === "approved" ? (
          <p className="text-center text-teal font-bold text-[15px] mt-5 inline-flex items-center gap-1.5 w-full justify-center">
            <Check size={17} weight="bold" /> Ammamma approved sharing this chapter.
          </p>
        ) : (
          <>
            <button onClick={() => onAskAmmamma(chapter)}
              className="mt-3 w-full bg-paper text-teal font-bold text-[16px] rounded-2xl py-3.5 border-2 border-line shadow-[0_4px_0_#EAD9BE]">
              ASK AMMAMMA TO SHARE
            </button>
            <p className="text-center text-muted text-[14px] mt-4 inline-flex items-center gap-1.5 w-full justify-center">
              <LockKey size={15} weight="fill" />
              {chapter.status === "pending"
                ? "Waiting for Ammamma's approval in her chat."
                : "Private to your pair until Ammamma approves."}
            </p>
          </>
        )}

        {threadsReady.length > 0 && (
          <div className="mt-8 border-t-2 border-line pt-5">
            <h3 className="font-bold text-[18px] text-maroon">Grow a new chapter</h3>
            <p className="text-muted text-[14.5px] mt-1">Threads with 3+ voice notes can become chapters from their real words.</p>
            {threadsReady.map((t) => (
              <button key={t.thread} onClick={() => onMakeChapter(t.thread)}
                className="mt-3 w-full bg-surface border-[1.5px] border-line rounded-2xl px-4 py-3.5 text-left font-semibold inline-flex justify-between items-center">
                <span>{t.thread} · {t.count} notes</span>
                <span className="text-teal font-bold">Make chapter</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
