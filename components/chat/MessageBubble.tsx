"use client";

import { useEffect, useState } from "react";
import {
  Play, Pause, Heart, Checks, SpeakerHigh, Leaf, ArrowRight,
  ArrowBendUpLeft, PushPin, ArrowClockwise,
} from "@phosphor-icons/react";
import type { Message, Role } from "../../lib/persistence";
import { getAudio, playBlob, speakText, subscribePlayback, pausePlayback, resumePlayback, setPlaybackRate, type PlaybackState } from "../../lib/audio";
import { apiSpeak } from "../../lib/api";
import { base64ToBlob, putAudio } from "../../lib/audio";

const BARS = [10, 18, 26, 14, 30, 20, 12, 28, 18, 10, 24, 30, 16, 26, 12, 22];

export function Waveform({ color, progress = 0 }: { color: string; progress?: number }) {
  return (
    <span className="inline-flex items-center gap-[3px]" aria-hidden>
      {BARS.map((h, i) => (
        <span key={i} style={{ height: h, background: color, opacity: i / BARS.length <= progress ? 1 : 0.35 }}
          className="w-[3.5px] rounded-full inline-block" />
      ))}
    </span>
  );
}

export function MessageBubble({ msg, viewer, onLesson, onReact, onReply, onPin, onRetry, onHeard, onAppVoiceReady }: {
  msg: Message;
  viewer: Role;
  onLesson?: (msg: Message) => void;
  onReact?: (msgId: string) => void;
  onReply?: (msg: Message) => void;
  onPin?: (msgId: string) => void;
  onRetry?: (msgId: string) => void;
  onHeard?: (msgId: string) => void;
  onAppVoiceReady?: (msgId: string, audioId: string) => void;
}) {
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const [slow, setSlow] = useState(false);
  const mine = msg.sender === viewer;
  const elder = viewer === "ammamma";
  const realKey = `real-${msg.id}`;
  const appKey = `app-${msg.id}`;
  const realPlaying = pb?.key === realKey && pb.playing;
  const appPlaying = pb?.key === appKey && pb.playing;

  useEffect(() => subscribePlayback(setPb), []);

  async function playReal() {
    if (pb?.key === realKey) { pb.playing ? pausePlayback() : resumePlayback(); return; }
    const rate = slow ? 0.7 : 1;
    if (msg.audioId) {
      const blob = await getAudio(msg.audioId);
      if (blob) {
        if (!mine) onHeard?.(msg.id);
        await playBlob(realKey, blob, rate);
        return;
      }
    }
    // Seeded/demo note with no recording: labelled app-voice reading of the
    // transcript (Bulbul via /api/speak when live, speechSynthesis in demo).
    await playAppVoiceText(realKey, msg.transcript, msg.language === "telugu" ? "te-IN" : "en-IN", rate);
    if (!mine) onHeard?.(msg.id);
  }

  async function playAppVoiceText(key: string, text: string, lang: "te-IN" | "en-IN", rate = 1) {
    const res = await apiSpeak(text, lang).catch(() => null);
    if (res?.ok && res.data.audioBase64) {
      const blob = base64ToBlob(res.data.audioBase64);
      const audioId = `appvoice-${msg.id}`;
      await putAudio(audioId, blob);
      onAppVoiceReady?.(msg.id, audioId);
      await playBlob(key, blob, rate);
      return;
    }
    await speakText(key, text, lang, rate);
  }

  async function playApp() {
    if (pb?.key === appKey) { pb.playing ? pausePlayback() : resumePlayback(); return; }
    const rate = slow ? 0.7 : 1;
    if (msg.appVoiceAudioId) {
      const blob = await getAudio(msg.appVoiceAudioId);
      if (blob) {
        if (!mine) onHeard?.(msg.id);
        await playBlob(appKey, blob, rate);
        return;
      }
    }
    await playAppVoiceText(appKey, msg.translation, msg.language === "telugu" ? "en-IN" : "te-IN", rate);
    if (!mine) onHeard?.(msg.id);
  }

  const bubbleCls = mine
    ? "bg-[#DFF2E4] border-[#BFDCD4] rounded-tr-md ml-auto"
    : "bg-surface border-line rounded-tl-md";
  const playColor = msg.sender === "ammamma" ? "bg-maroon" : "bg-teal";
  const stepLabel: Record<string, string> = {
    transcribe: "Listening…", translate: "Translating…", lesson: "Making lesson…", speak: "Preparing app voice…",
  };

  return (
    <div className={`max-w-[86%] ${mine ? "ml-auto" : ""}`}>
      <div className={`relative border-[1.5px] rounded-[18px] px-4 py-3 shadow-sm ${bubbleCls}`}>
        {msg.pinned && (
          <div className="inline-flex items-center gap-1 text-[11px] font-bold text-maroon mb-1.5">
            <PushPin size={12} weight="fill" /> {elder ? "పిన్ చేసారు · Pinned" : "Pinned"}
          </div>
        )}
        {msg.quotedText && (
          <div className="border-l-4 border-turmeric bg-paper/70 rounded-lg px-3 py-1.5 text-[13px] text-muted mb-2" lang="te">
            {msg.quotedText}
          </div>
        )}
        <span className={`inline-block px-3 py-1 rounded-full text-[12px] font-bold ${
          msg.sender === "ammamma" ? "bg-[#FBE3C2] text-maroon" : "bg-white text-teal"}`}>
          {msg.sender === "ammamma"
            ? (elder ? "మీ గొంతు · Your voice" : "Ammamma's real voice")
            : (elder ? "మనవడి గొంతు · His voice" : "Your voice")}
          {msg.demo && !msg.audioId ? " · Demo" : ""}
        </span>
        {msg.kind === "voice" && (
          <div className="flex items-center gap-3 mt-2.5">
            <button onClick={() => void playReal()} aria-label={realPlaying ? "Pause" : "Play voice note"}
              className={`${playColor} text-paper rounded-full shrink-0 flex items-center justify-center ${elder ? "w-14 h-14" : "w-11 h-11"}`}>
              {realPlaying ? <Pause size={22} weight="fill" /> : <Play size={22} weight="fill" />}
            </button>
            <Waveform color={msg.sender === "ammamma" ? "#E9A13B" : "#146B66"}
              progress={pb?.key === realKey ? pb.progress : 0} />
            <b className="text-sm">0:{String(msg.durationSec).padStart(2, "0")}</b>
            {!elder && (
              <button onClick={() => { const v = !slow; setSlow(v); setPlaybackRate(v ? 0.7 : 1); }}
                className="text-[11px] font-bold bg-[#F3E7CF] text-muted rounded-full px-2 py-0.5">
                {slow ? "0.7x" : "1x"}
              </button>
            )}
          </div>
        )}
        <p lang={msg.language === "telugu" ? "te" : "en"}
          className={`font-semibold leading-relaxed mt-2 ${elder ? "text-[21px]" : "text-[17px]"} ${msg.status === "sending" ? "opacity-60" : ""}`}>
          {msg.transcript}
        </p>
        {msg.translation && msg.translation !== msg.transcript && (
          <p lang={msg.language === "telugu" ? "en" : "te"} className={`text-muted leading-relaxed ${elder ? "text-[17px]" : "text-[15px]"}`}>
            {msg.translation}
          </p>
        )}
        {msg.status === "sending" && (
          <p className="text-[13px] font-semibold text-muted mt-1.5 animate-pulse">
            {stepLabel[msg.pipelineStep ?? "transcribe"] ?? "Sending…"}
          </p>
        )}
        {msg.status === "failed" && (
          <div className="mt-2 flex items-center gap-3 flex-wrap">
            <span className="text-[13px] font-semibold text-geru">{msg.error ?? "Something failed. Your voice note is safe."}</span>
            <button onClick={() => onRetry?.(msg.id)}
              className="inline-flex items-center gap-1 text-[13px] font-bold bg-surface border border-line rounded-full px-3 py-1 text-maroon">
              <ArrowClockwise size={14} weight="bold" /> Retry
            </button>
          </div>
        )}
        {msg.kind === "voice" && msg.translation && msg.status !== "sending" && (
          <div className="mt-2 bg-[#E7EEF7] border border-[#C3D3E8] rounded-xl px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-indigo">
              <SpeakerHigh size={15} weight="fill" />
              {mine
                ? (elder ? "యాప్ గొంతు · అతను ఇంగ్లీషులో వింటాడు" : "App voice · she hears Telugu")
                : (elder ? "యాప్ గొంతు · App voice" : "App voice · English")}
            </span>
            <div className="flex items-center gap-3 mt-1.5">
              <button onClick={() => void playApp()} aria-label="Play app voice"
                className="bg-indigo text-paper rounded-full w-9 h-9 flex items-center justify-center shrink-0">
                {appPlaying ? <Pause size={17} weight="fill" /> : <Play size={17} weight="fill" />}
              </button>
              <Waveform color="#2F4B7C" progress={pb?.key === appKey ? pb.progress : 0} />
            </div>
          </div>
        )}
        <div className="text-right text-[12px] text-muted mt-1.5 flex items-center justify-end gap-1">
          {msg.time}
          {mine && (msg.status === "heard"
            ? <span className="inline-flex items-center gap-0.5 text-teal font-bold"><Checks size={15} weight="bold" />{elder ? "విన్నాడు · Heard" : "Heard"}</span>
            : msg.status === "sending" ? <span>Sending…</span>
            : msg.status === "failed" ? <span className="text-geru font-bold">Not sent yet</span>
            : <span>{elder ? "పంపించారు · Sent" : "Sent"}</span>)}
        </div>
        {msg.reacted && (
          <span className="absolute -bottom-3 right-4 bg-surface border border-line rounded-full px-2 py-0.5">
            <Heart size={14} weight="fill" color="#C65D7B" />
          </span>
        )}
      </div>
      {!elder && (
        <div className="flex gap-4 mt-1.5 ml-1">
          <button onClick={() => onReply?.(msg)} className="text-[12px] font-semibold text-muted inline-flex items-center gap-1">
            <ArrowBendUpLeft size={13} weight="bold" /> Reply
          </button>
          <button onClick={() => onReact?.(msg.id)} className="text-[12px] font-semibold text-muted inline-flex items-center gap-1">
            <Heart size={13} weight={msg.reacted ? "fill" : "bold"} color="#C65D7B" /> React
          </button>
          <button onClick={() => onPin?.(msg.id)} className="text-[12px] font-semibold text-muted inline-flex items-center gap-1">
            <PushPin size={13} weight={msg.pinned ? "fill" : "bold"} /> {msg.pinned ? "Unpin" : "Pin"}
          </button>
        </div>
      )}
      {msg.lesson && !msg.lessonDone && !mine && onLesson && (
        <button onClick={() => onLesson(msg)}
          className="mt-2.5 w-full flex items-center gap-3 bg-[#FBEFD2] border-[1.5px] border-[#E9C98A] rounded-[18px] px-4 py-3 text-left">
          <span className="w-11 h-11 rounded-full bg-turmeric flex items-center justify-center shrink-0 shadow-[0_3px_0_rgba(46,33,24,.25)]">
            <Leaf size={22} weight="fill" color="#FFF6E3" />
          </span>
          <span className="flex-1">
            <b className="text-maroon block text-[15px]">{elder ? "1 నిమిషం పాఠం" : "1-minute lesson"}</b>
            <span className="text-muted text-[13px]">
              {elder ? "ఈ సందేశం నుంచి" : "From this message"} · <span lang={msg.lesson.learnLang === "telugu" ? "te" : "en"}>{msg.lesson.word}</span> = {msg.lesson.meaning} · +20 XP
            </span>
          </span>
          <ArrowRight size={20} weight="bold" color="#7B2D26" />
        </button>
      )}
      {msg.lesson && msg.lessonDone && !mine && (
        <div className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-teal bg-[#E2F0EC] rounded-full px-3 py-1">
          <Leaf size={14} weight="fill" /> {elder ? "పాఠం పూర్తయింది" : "Lesson done"} · {msg.lesson.word} = {msg.lesson.meaning}
        </div>
      )}
    </div>
  );
}
