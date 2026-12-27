"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play, Pause, Heart, Checks, SpeakerHigh, Leaf, ArrowRight,
  ArrowBendUpLeft, PushPin, ArrowClockwise, HandsPraying, Smiley, Flower,
} from "@phosphor-icons/react";
import type { Message, Role } from "../../lib/persistence";
import {
  getAudio, playBlob, speakText, subscribePlayback, pausePlayback, resumePlayback,
  setPlaybackRate, seekPlayback, base64ToBlob, putAudio, type PlaybackState,
} from "../../lib/audio";
import { apiSpeak } from "../../lib/api";
import { CartoonAvatar, TranslatingBuds } from "../design/Identity";

const BARS = [10, 18, 26, 14, 30, 20, 12, 28, 18, 10, 24, 30, 16, 26, 12, 22];
const SPEEDS = [1, 1.5, 0.75];

export const REACTIONS = [
  { id: "heart", label: "Heart", icon: Heart, color: "#C65D7B" },
  { id: "thanks", label: "Thank you", icon: HandsPraying, color: "#B97A14" },
  { id: "smile", label: "Smile", icon: Smiley, color: "#146B66" },
  { id: "flower", label: "Jasmine", icon: Flower, color: "#4E7A3E" },
];

export function Waveform({ color, progress = 0, onSeek, label }: {
  color: string;
  progress?: number;
  onSeek?: (fraction: number) => void;
  label?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const bars = (
    <span className="inline-flex items-center gap-[3px]" aria-hidden>
      {BARS.map((h, i) => (
        <span key={i} style={{ height: h, background: color, opacity: i / BARS.length <= progress ? 1 : 0.35 }}
          className="w-[3.5px] rounded-full inline-block" />
      ))}
    </span>
  );
  if (!onSeek) return bars;
  return (
    <button ref={ref} type="button" aria-label={label ?? "Seek in voice note"}
      className="inline-flex items-center min-h-[44px] px-1 -my-2"
      onClick={(e) => {
        const r = ref.current?.getBoundingClientRect();
        if (r && r.width) onSeek(Math.min(0.99, Math.max(0, (e.clientX - r.left) / r.width)));
      }}>
      {bars}
    </button>
  );
}

export function MessageBubble({ msg, viewer, onLesson, onReact, onReply, onPin, onRetry, onHeard, onAppVoiceReady }: {
  msg: Message;
  viewer: Role;
  onLesson?: (msg: Message) => void;
  onReact?: (msgId: string, reaction?: string) => void;
  onReply?: (msg: Message) => void;
  onPin?: (msgId: string) => void;
  onRetry?: (msgId: string) => void;
  onHeard?: (msgId: string) => void;
  onAppVoiceReady?: (msgId: string, audioId: string) => void;
}) {
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [reactOpen, setReactOpen] = useState(false);
  const speed = SPEEDS[speedIdx];
  const mine = msg.sender === viewer;
  const elder = viewer === "ammamma";
  const realKey = `real-${msg.id}`;
  const appKey = `app-${msg.id}`;
  const realPlaying = pb?.key === realKey && pb.playing;
  const appPlaying = pb?.key === appKey && pb.playing;
  const reaction = REACTIONS.find((r) => r.id === msg.reaction) ?? (msg.reacted ? REACTIONS[0] : null);

  useEffect(() => subscribePlayback(setPb), []);

  function cycleSpeed() {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    setPlaybackRate(SPEEDS[next]);
  }

  async function playReal(seekTo?: number) {
    if (pb?.key === realKey) {
      if (seekTo !== undefined) { seekPlayback(seekTo); if (!pb.playing) resumePlayback(); return; }
      pb.playing ? pausePlayback() : resumePlayback();
      return;
    }
    if (msg.audioId) {
      const blob = await getAudio(msg.audioId);
      if (blob) {
        if (!mine) onHeard?.(msg.id);
        const done = playBlob(realKey, blob, speed);
        if (seekTo !== undefined) setTimeout(() => seekPlayback(seekTo), 350);
        await done;
        return;
      }
    }
    // Seeded note with no recording: labelled app-voice reading (Bulbul live,
    // speechSynthesis demo). Never presented as her real voice in the label.
    await playAppVoiceText(realKey, msg.transcript, msg.language === "telugu" ? "te-IN" : "en-IN", speed);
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

  async function playApp(seekTo?: number) {
    if (pb?.key === appKey) {
      if (seekTo !== undefined) { seekPlayback(seekTo); if (!pb.playing) resumePlayback(); return; }
      pb.playing ? pausePlayback() : resumePlayback();
      return;
    }
    if (msg.appVoiceAudioId) {
      const blob = await getAudio(msg.appVoiceAudioId);
      if (blob) {
        if (!mine) onHeard?.(msg.id);
        const done = playBlob(appKey, blob, speed);
        if (seekTo !== undefined) setTimeout(() => seekPlayback(seekTo), 350);
        await done;
        return;
      }
    }
    await playAppVoiceText(appKey, msg.translation, msg.language === "telugu" ? "en-IN" : "te-IN", speed);
    if (!mine) onHeard?.(msg.id);
  }

  // Own messages right with teal tint; hers left white (child view).
  const bubbleCls = mine
    ? "bg-[#DDEEE8] border-[#BFDCD4] rounded-tr-md ml-auto"
    : "bg-surface border-line rounded-tl-md";
  const playColor = msg.sender === "ammamma" ? "bg-maroon" : "bg-teal";
  const stepLabel: Record<string, string> = {
    transcribe: elder ? "వింటున్నాను…" : "Listening…",
    translate: elder ? "అనువదిస్తున్నాను…" : "Translating…",
    lesson: elder ? "పాఠం చేస్తున్నాను…" : "Making lesson…",
    speak: elder ? "యాప్ గొంతు సిద్ధం చేస్తున్నాను…" : "Preparing app voice…",
  };
  // On her side, Telugu is largest in his message (design handoff).
  const teluguLargest = elder && msg.sender === "grandchild";
  const mainText = teluguLargest && msg.translation ? msg.translation : msg.transcript;
  const mainLang = teluguLargest && msg.translation ? "te" : msg.language === "telugu" ? "te" : "en";
  const subText = teluguLargest && msg.translation ? msg.transcript : msg.translation;
  const subLang = teluguLargest && msg.translation ? "en" : msg.language === "telugu" ? "en" : "te";

  return (
    <div className={`max-w-[88%] ${mine ? "ml-auto" : ""}`}>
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
        <div className="flex items-center gap-2">
          <CartoonAvatar role={msg.sender} size={elder ? 40 : 34} talking={realPlaying} />
          <span className={`inline-block px-3 py-1 rounded-full text-[12px] font-bold ${
            msg.sender === "ammamma" ? "bg-[#FBE3C2] text-maroon" : "bg-white text-teal"}`}>
            {msg.sender === "ammamma"
              ? (elder ? "మీ గొంతు · Your voice" : "Ammamma's real voice")
              : (elder ? "మనవడి గొంతు · His voice" : "Your voice")}
          </span>
        </div>
        {msg.kind === "voice" && (
          <div className="flex items-center gap-2.5 mt-2.5">
            <button onClick={() => void playReal()} aria-label={realPlaying ? "Pause" : "Play voice note"}
              className={`${playColor} text-paper rounded-full shrink-0 flex items-center justify-center ${elder ? "w-14 h-14" : "w-11 h-11"}`}>
              {realPlaying ? <Pause size={22} weight="fill" /> : <Play size={22} weight="fill" />}
            </button>
            <Waveform color={msg.sender === "ammamma" ? "#E9A13B" : "#146B66"}
              progress={pb?.key === realKey ? pb.progress : 0}
              onSeek={(f) => void playReal(f)} label="Tap waveform to seek" />
            <b className="text-sm">0:{String(msg.durationSec).padStart(2, "0")}</b>
            <button onClick={cycleSpeed} aria-label={`Playback speed ${speed}x, tap to change`}
              className="text-[12px] font-bold bg-[#F3E7CF] text-muted rounded-full px-2.5 min-h-[44px] min-w-[44px]">
              {speed}x
            </button>
          </div>
        )}
        <p lang={mainLang}
          className={`font-semibold leading-relaxed mt-2 ${elder ? "text-[23px]" : "text-[17px]"} ${msg.status === "sending" ? "opacity-60" : ""}`}>
          {mainText}
        </p>
        {subText && subText !== mainText && (
          <p lang={subLang} className={`text-muted leading-relaxed ${elder ? "text-[16px]" : "text-[15px]"}`}>
            {subText}
          </p>
        )}
        {msg.status === "sending" && (
          <p className="text-[14px] font-semibold text-muted mt-1.5">
            <TranslatingBuds label={stepLabel[msg.pipelineStep ?? "transcribe"] ?? "Sending…"} />
          </p>
        )}
        {msg.status === "failed" && (
          <div className="mt-2 flex items-center gap-3 flex-wrap">
            <span className="text-[14px] font-semibold text-geru">
              {elder ? "పంపడం కుదరలేదు. మీ గొంతు భద్రంగా ఉంది." : msg.error ?? "Failed to send. Your voice note is safe."}
            </span>
            <button onClick={() => onRetry?.(msg.id)}
              className="inline-flex items-center gap-1 text-[14px] font-bold bg-surface border border-line rounded-full px-4 min-h-[44px] text-maroon">
              <ArrowClockwise size={15} weight="bold" /> {elder ? "మళ్లీ ప్రయత్నించండి · Retry" : "Retry"}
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
            <div className="flex items-center gap-2.5 mt-1">
              <button onClick={() => void playApp()} aria-label="Play app voice"
                className="bg-indigo text-paper rounded-full w-11 h-11 flex items-center justify-center shrink-0">
                {appPlaying ? <Pause size={18} weight="fill" /> : <Play size={18} weight="fill" />}
              </button>
              <Waveform color="#2F4B7C" progress={pb?.key === appKey ? pb.progress : 0}
                onSeek={(f) => void playApp(f)} label="Tap waveform to seek app voice" />
              <button onClick={cycleSpeed} aria-label={`App voice speed ${speed}x, tap to change`}
                className="text-[12px] font-bold bg-white/70 text-indigo rounded-full px-2.5 min-h-[44px] min-w-[44px]">
                {speed}x
              </button>
            </div>
          </div>
        )}
        <div className="text-right text-[12px] text-muted mt-1.5 flex items-center justify-end gap-1">
          {msg.time}
          {mine && (msg.status === "heard"
            ? <span className="inline-flex items-center gap-0.5 text-teal font-bold"><Checks size={15} weight="bold" />{elder ? "విన్నాడు · Heard" : "Heard"}</span>
            : msg.status === "sending" ? <span>{elder ? "పంపుతున్నాను…" : "Sending…"}</span>
            : msg.status === "failed" ? <span className="text-geru font-bold">{elder ? "ఇంకా పంపలేదు" : "Not sent yet"}</span>
            : <span>{elder ? "పంపించారు · Sent" : "Sent"}</span>)}
        </div>
        {reaction && (
          <span className="absolute -bottom-3 right-4 bg-surface border border-line rounded-full px-2 py-0.5 inline-flex items-center gap-1"
            aria-label={`Reaction: ${reaction.label}`}>
            <reaction.icon size={14} weight="fill" color={reaction.color} />
            <span className="text-[11px] font-bold text-muted">{reaction.label}</span>
          </span>
        )}
      </div>
      {!elder && (
        <div className="relative flex gap-1 mt-1 ml-1">
          <button onClick={() => onReply?.(msg)} className="text-[13px] font-semibold text-muted inline-flex items-center gap-1 min-h-[44px] px-2">
            <ArrowBendUpLeft size={14} weight="bold" /> Reply
          </button>
          <button onClick={() => setReactOpen(!reactOpen)} aria-expanded={reactOpen}
            className="text-[13px] font-semibold text-muted inline-flex items-center gap-1 min-h-[44px] px-2">
            <Heart size={14} weight={reaction ? "fill" : "bold"} color="#C65D7B" /> React
          </button>
          <button onClick={() => onPin?.(msg.id)} className="text-[13px] font-semibold text-muted inline-flex items-center gap-1 min-h-[44px] px-2">
            <PushPin size={14} weight={msg.pinned ? "fill" : "bold"} /> {msg.pinned ? "Unpin" : "Pin"}
          </button>
          {reactOpen && (
            <div className="absolute left-16 bottom-full mb-1 bg-surface border border-line rounded-full shadow-lg px-2 py-1 flex gap-1 z-20">
              {REACTIONS.map((r) => (
                <button key={r.id} aria-label={`React with ${r.label}`}
                  onClick={() => { onReact?.(msg.id, msg.reaction === r.id ? undefined : r.id); setReactOpen(false); }}
                  className={`w-11 h-11 rounded-full flex items-center justify-center ${msg.reaction === r.id ? "bg-[#FBE3C2]" : ""}`}>
                  <r.icon size={22} weight="fill" color={r.color} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {msg.lesson && !msg.lessonDone && !mine && onLesson && (
        <button onClick={() => onLesson(msg)}
          className="mt-2.5 w-full flex items-center gap-3 bg-[#FBEFD2] border-[1.5px] border-[#E9C98A] rounded-[18px] px-4 py-3 text-left min-h-[56px]">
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
        <div className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-forest bg-[#E2F0EC] rounded-full px-3 py-1.5">
          <Leaf size={14} weight="fill" /> {elder ? "పాఠం పూర్తయింది" : "Lesson done"} · {msg.lesson.word} = {msg.lesson.meaning}
        </div>
      )}
    </div>
  );
}
