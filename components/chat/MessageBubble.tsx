"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  Play, Pause, Stop, Heart, Check, Checks, Leaf, Clock, WarningCircle,
  ArrowBendUpLeft, PushPin, ArrowClockwise, HandsPraying, Smiley, Flower,
} from "@phosphor-icons/react";
import { lessonForViewer, type Message, type Role } from "../../lib/persistence";
import {
  getAudio, playBlob, speakText, subscribePlayback, pausePlayback, resumePlayback,
  stopPlayback, setPlaybackRate, seekPlayback, base64ToBlob, putAudio, type PlaybackState,
} from "../../lib/audio";
import { apiSpeak } from "../../lib/api";
import { CartoonAvatar, JasmineBud, TranslatingBuds } from "../design/Identity";
import { WordPair, lessonPair } from "../design/BilingualText";

const BARS = [10,18,26,14,30,20,12,28,17,11,23,30,16,26,12,21,15,29,19,11,24,16,27,14,22,12,28,18,10,25,15,29,13,20,11,24];
const SPEEDS = [1, 1.5, 0.75];

export const REACTIONS = [
  { id: "heart", label: "Heart", icon: Heart, color: "#7a1e3a" },
  { id: "thanks", label: "Thank you", icon: HandsPraying, color: "#7a4f00" },
  { id: "smile", label: "Smile", icon: Smiley, color: "#14523b" },
  { id: "flower", label: "Jasmine", icon: Flower, color: "#14523b" },
];

export function Waveform({ color, progress = 0, onSeek, label }: {
  color: string;
  progress?: number;
  onSeek?: (fraction: number) => void;
  label?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const bars = (
    <span className="inline-flex items-center gap-[2px] flex-1 min-w-[40px] overflow-hidden" aria-hidden>
      {BARS.map((h, i) => (
        <span key={i} style={{ height: h, background: color, opacity: progress > 0 && i / BARS.length > progress ? 0.45 : 0.9 }}
          className="ak-wave-bar min-w-[1.5px] max-w-[2.5px] flex-1 rounded-full inline-block" />
      ))}
    </span>
  );
  if (!onSeek) return bars;
  return (
    <button ref={ref} type="button" aria-label={label ?? "Seek in voice note"}
      className="inline-flex items-center min-h-[44px] min-w-[56px] px-0.5 -my-1 flex-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50"
      onClick={(e) => {
        const r = ref.current?.getBoundingClientRect();
        if (r && r.width) onSeek(Math.min(0.99, Math.max(0, (e.clientX - r.left) / r.width)));
      }}>
      {bars}
    </button>
  );
}

/** mm:ss, always (never 0:456). Capped at 99:59 for absurd estimates. */
export function formatDuration(sec: number): string {
  const total = Math.min(5999, Math.max(0, Math.round(sec || 0)));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Rough reading-time estimate for app-voice rows with no recording. */
function estimateSec(text: string): number {
  return Math.min(208, Math.max(2, Math.round(text.length / 12)));
}

/** Actual clock time from createdAt (falls back to the stored label). */
function actualTime(msg: Message): { label: string; iso?: string; full?: string } {
  // Sample story keeps its sensible fixed label (10:24 AM…) in every
  // timezone — never a 2:14/5:03 am artefact of the viewer's clock.
  if (msg.isSample) return { label: msg.time };
  if (msg.createdAt > 0) {
    const d = new Date(msg.createdAt);
    return {
      label: d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }),
      iso: d.toISOString(),
      full: d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }),
    };
  }
  return { label: msg.time };
}

export const MessageBubble = memo(function MessageBubble({ msg, viewer, quotedMsg = null, onLesson, onReact, onReply, onPin, onRetry, onCancel, onHeard, onAppVoiceReady }: {
  msg: Message;
  viewer: Role;
  /** Resolved quoted message (by quotedId) for the quoted-reply block. */
  quotedMsg?: Message | null;
  onLesson?: (msg: Message) => void;
  onReact?: (msgId: string, reaction?: string) => void;
  onReply?: (msg: Message) => void;
  onPin?: (msgId: string) => void;
  onRetry?: (msgId: string) => void;
  onCancel?: (msgId: string) => void;
  onHeard?: (msgId: string) => void;
  onAppVoiceReady?: (msgId: string, audioId: string) => void;
}) {
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [reactOpen, setReactOpen] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [sendSecs, setSendSecs] = useState(0);
  // Set when audioId exists but the blob is not on this phone, so the
  // label can stop claiming "real voice" after the first play attempt.
  const [recordingMissing, setRecordingMissing] = useState(false);
  // Generation guard: stopping / starting another row invalidates any
  // in-flight load, so a late apiSpeak result never starts playing
  // after the user already pressed stop.
  const playGenRef = useRef(0);
  useEffect(() => {
    if (msg.status !== "sending") { setSendSecs(0); return; }
    const t0 = Date.now();
    const iv = setInterval(() => setSendSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(iv);
  }, [msg.status, msg.pipelineStep]);
  const pickerRef = useRef<HTMLDivElement>(null);
  const pickerRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reactOpen) pickerRowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [reactOpen]);
  const speed = SPEEDS[speedIdx];

  // Ownership is viewer-relative: MY messages sit right in green with
  // ticks, the OTHER person's sit left in white — whichever role is
  // viewing. Identity (avatar + name + their accent colour) is a
  // separate signal that always follows the sender.
  const mine = msg.sender === viewer;
  const elder = viewer === "ammamma";
  const fromAmmamma = msg.sender === "ammamma";
  const realKey = `real-${msg.id}`;
  const appKey = `app-${msg.id}`;
  const reaction = REACTIONS.find((r) => r.id === msg.reaction) ?? (msg.reacted ? REACTIONS[0] : null);
  const time = actualTime(msg);

  // The viewer's own language comes FIRST and is the primary (bold)
  // block: English first for the grandchild, Telugu first for Ammamma.
  // Both blocks are always visible; only their order follows the viewer.
  const viewerLang = elder ? "telugu" : "english";
  const originalLang = msg.language;
  const translationLang: "telugu" | "english" = originalLang === "telugu" ? "english" : "telugu";
  const originalPrimary = originalLang === viewerLang;
  const hasRecording = !!msg.audioId && !msg.isSample && !recordingMissing;

  useEffect(() => subscribePlayback(setPb), []);

  // Reaction picker closes on outside tap / Escape, like a real chat app.
  useEffect(() => {
    if (!reactOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setReactOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setReactOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [reactOpen]);

  function cycleSpeed() {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    setPlaybackRate(SPEEDS[next]);
  }

  /** Toggle a reaction; tapping the same one again removes it. */
  function toggleReaction(id: string) {
    onReact?.(msg.id, reaction?.id === id ? undefined : id);
    setReactOpen(false);
  }

  function stopRow(key: string) {
    playGenRef.current += 1;
    stopPlayback();
    setLoadingKey((cur) => (cur === key ? null : cur));
  }

  /**
   * App-voice reading of `text`. Only the translation row caches its
   * audio as appVoiceAudioId — caching an original-text reading there
   * would make the translation row play the wrong language.
   * Starts playback without awaiting its end, so loading feedback
   * clears as soon as sound starts (and never sticks after a stop).
   */
  async function startAppVoice(key: string, text: string, lang: "te-IN" | "en-IN", gen: number): Promise<boolean> {
    const res = await apiSpeak(text, lang).catch(() => null);
    if (gen !== playGenRef.current) return false;
    if (res?.ok && res.data.audioBase64) {
      const blob = base64ToBlob(res.data.audioBase64);
      if (key === appKey) {
        const audioId = `appvoice-${msg.id}`;
        await putAudio(audioId, blob);
        if (gen !== playGenRef.current) return false;
        onAppVoiceReady?.(msg.id, audioId);
      }
      void playBlob(key, blob, speed);
      return true;
    }
    void speakText(key, text, lang, speed);
    return true;
  }

  /**
   * One toggle for both rows: play → pause → resume, with a separate
   * Stop button while a row is active or loading. Tapping the play
   * button while it is loading cancels the load.
   */
  async function togglePlay(kind: "original" | "translation", seekTo?: number) {
    const key = kind === "original" ? realKey : appKey;
    const text = kind === "original" ? msg.transcript : msg.translation;
    if (!text) return;
    if (loadingKey === key && seekTo === undefined) { stopRow(key); return; }
    if (pb?.key === key) {
      if (seekTo !== undefined) { seekPlayback(seekTo); if (!pb.playing) resumePlayback(); return; }
      if (pb.playing) pausePlayback(); else resumePlayback();
      return;
    }
    const gen = ++playGenRef.current;
    setLoadingKey(key); // instant feedback before any await
    try {
      let started = false;
      if (kind === "original" && msg.audioId && !msg.isSample) {
        const blob = await getAudio(msg.audioId);
        if (gen !== playGenRef.current) return;
        if (blob) {
          void playBlob(key, blob, speed);
          started = true;
        } else {
          // Recording is not on this phone: say so in the label and
          // fall back to a labelled app-voice reading.
          setRecordingMissing(true);
        }
      }
      if (!started && kind === "translation" && msg.appVoiceAudioId) {
        const blob = await getAudio(msg.appVoiceAudioId);
        if (gen !== playGenRef.current) return;
        if (blob) {
          void playBlob(key, blob, speed);
          started = true;
        }
      }
      if (!started) {
        const lang = kind === "original"
          ? (originalLang === "telugu" ? "te-IN" : "en-IN")
          : (translationLang === "telugu" ? "te-IN" : "en-IN");
        started = await startAppVoice(key, text, lang, gen);
      }
      if (started && gen === playGenRef.current) {
        if (!mine && !msg.isSample) onHeard?.(msg.id);
        if (seekTo !== undefined) {
          setTimeout(() => { if (gen === playGenRef.current) seekPlayback(seekTo); }, 350);
        }
      }
    } finally {
      if (gen === playGenRef.current) setLoadingKey(null);
    }
  }

  function jumpToQuoted() {
    if (!msg.quotedId) return;
    const el = document.getElementById(`msg-${msg.quotedId}`);
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    if (!reduced && el.animate) {
      el.animate(
        [{ boxShadow: "0 0 0 3px rgba(122,30,58,0.55)", borderRadius: "22px" },
         { boxShadow: "0 0 0 3px rgba(122,30,58,0)", borderRadius: "22px" }],
        { duration: 1200, easing: "ease-out" });
    }
  }

  const bubbleCls = mine
    ? "bg-palegreen border-2 border-forest/40 rounded-br-md shadow-[0_2px_10px_rgba(20,82,59,0.12)]"
    : "bg-white border-2 border-line rounded-bl-md shadow-[0_2px_10px_rgba(23,35,29,0.08)]";
  // Identity accents follow the sender, not the side of the screen.
  const identityText = fromAmmamma ? "text-maroon" : "text-forest";
  const identityChip = fromAmmamma
    ? "bg-[#f7e3ea] text-maroon ring-maroon/25"
    : "bg-palegreen text-forest ring-forest/30";
  const nameLabel = elder
    ? (mine ? "మీరు" : "మనవడు")
    : (mine ? "You" : "Ammamma");
  const stepLabel: Record<string, string> = {
    transcribe: elder ? "వింటున్నాను…" : "Listening…",
    translate: elder ? "అనువదిస్తున్నాను…" : "Translating…",
    lesson: elder ? "పాఠం…" : "Lesson…",
    speak: elder ? "యాప్ గొంతు…" : "App voice…",
  };
  const langName = (lang: "telugu" | "english") =>
    lang === "telugu" ? (elder ? "తెలుగు" : "Telugu") : (elder ? "ఇంగ్లీషు" : "English");

  const displayLesson = msg.lesson ? lessonForViewer(msg.lesson, viewer) : null;
  const quotedSender = quotedMsg?.sender ?? (fromAmmamma ? "grandchild" : "ammamma");
  const quotedName = quotedSender === "ammamma"
    ? (elder ? "మీరు" : "Ammamma")
    : (elder ? "మనవడు" : "You");

  // Ticks, own real messages only: clock = sending, single tick = sent,
  // double tick in colour = heard. Failed gets a warning, never a tick.
  // Sample messages never get ticks, even on the viewer's own side.
  const ticks = mine && !msg.isSample && (
    msg.status === "heard" ? (
      <span className="inline-flex items-center gap-0.5 font-bold text-forest"
        role="img" aria-label={elder ? "విన్నాడు · Heard" : "Heard"} title={elder ? "విన్నాడు · Heard" : "Heard"}>
        <Checks size={18} weight="bold" aria-hidden />
        <span aria-hidden>{elder ? "విన్నాడు" : "Heard"}</span>
      </span>
    ) : msg.status === "sending" ? (
      <span className="inline-flex items-center gap-0.5 text-muted"
        role="img" aria-label={elder ? "పంపుతున్నాను…" : "Sending…"} title={elder ? "పంపుతున్నాను…" : "Sending…"}>
        <Clock size={15} weight="bold" aria-hidden />
        <span aria-hidden>{elder ? "పంపుతున్నాను…" : "Sending…"}</span>
      </span>
    ) : msg.status === "failed" ? (
      <span className="inline-flex items-center gap-0.5 font-bold text-geru"
        role="img" aria-label={elder ? "ఇంకా పంపలేదు" : "Not sent yet"} title={elder ? "ఇంకా పంపలేదు" : "Not sent yet"}>
        <WarningCircle size={15} weight="fill" aria-hidden />
        <span aria-hidden>{elder ? "ఇంకా పంపలేదు" : "Not sent"}</span>
      </span>
    ) : (
      <span className="inline-flex items-center gap-0.5 text-muted"
        role="img" aria-label={elder ? "పంపించారు · Sent" : "Sent"} title={elder ? "పంపించారు · Sent" : "Sent"}>
        <Check size={16} weight="bold" aria-hidden />
        <span aria-hidden>{elder ? "పంపించారు" : "Sent"}</span>
      </span>
    )
  );

  const actionBtn = "text-[14px] font-bold leading-[1.4] text-forest inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[22px] transition hover:bg-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/50";
  const elderActionBtn = "inline-flex min-h-[56px] items-center gap-2 rounded-[24px] bg-white px-4 text-[16px] font-bold leading-[1.5] transition hover:bg-peach/60 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50";

  /**
   * One always-visible language block: label + honest voice label,
   * its own play row, then its text. The viewer's language block is
   * bold and larger; the other stays regular. Telugu gets generous
   * line-height and nothing is line-clamped, so glyphs never clip.
   */
  function languageBlock(opts: {
    kind: "original" | "translation";
    title: string;
    voiceLabel: string;
    text: string;
    placeholder: string;
    lang: "telugu" | "english";
    primary: boolean;
    durationSec: number;
  }) {
    const key = opts.kind === "original" ? realKey : appKey;
    const active = pb?.key === key;
    const playing = active && !!pb?.playing;
    const paused = active && !pb?.playing;
    const loading = loadingKey === key;
    const hasText = !!opts.text;
    const playLabel = loading
      ? (elder ? "లోడ్ అవుతోంది, ఆపడానికి నొక్కండి" : "Loading — tap to cancel")
      : playing
        ? (elder ? "ఆపి ఉంచండి · Pause" : `Pause ${opts.title}`)
        : paused
          ? (elder ? "మళ్లీ వినండి · Resume" : `Resume ${opts.title}`)
          : (elder ? "వినండి · Play" : `Play ${opts.title}`);
    return (
      <div
        data-tour={opts.kind === "translation" ? "translation" : undefined}
        className={`flex min-w-0 flex-col gap-1.5 rounded-[14px] px-3 py-2.5 ${
          opts.kind === "translation"
            ? "bg-appvoice/80 ring-1 ring-indigo/25"
            : "bg-white/80 ring-1 ring-line/60"
        } ${active || loading ? "ring-2 ring-forest/50" : ""}`}>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
          <span className={`text-[12px] font-extrabold leading-[1.45] ${elder ? "" : "uppercase tracking-wide"} ${opts.kind === "translation" ? "text-indigo" : identityText}`}>
            {opts.title}
          </span>
          <span className="min-w-0 text-[12px] font-bold leading-[1.45] text-muted">{opts.voiceLabel}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => void togglePlay(opts.kind)}
            disabled={!hasText}
            aria-label={playLabel}
            aria-pressed={playing}
            aria-busy={loading}
            className={`${opts.kind === "translation" ? "bg-indigo" : fromAmmamma ? "bg-maroon" : "bg-forest"} text-white rounded-full shrink-0 flex items-center justify-center ${elder ? "w-14 h-14" : "w-11 h-11"} transition hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/60 disabled:ring-2 disabled:ring-maroon disabled:active:scale-100`}>
            {loading
              ? <ArrowClockwise size={22} weight="bold" className="animate-spin" aria-hidden />
              : playing
                ? <Pause size={20} weight="fill" aria-hidden />
                : <Play size={20} weight="fill" aria-hidden />}
          </button>
          <Waveform
            color={opts.kind === "translation" ? "#154a75" : fromAmmamma ? "#7a1e3a" : "#14523b"}
            progress={active ? (pb?.progress ?? 0) : 0}
            onSeek={hasText ? (f) => void togglePlay(opts.kind, f) : undefined}
            label={elder ? "ఇక్కడి నుంచి వినడానికి నొక్కండి" : `Tap waveform to seek in ${opts.title}`} />
          <span className="text-[13px] font-medium shrink-0 tabular-nums leading-[1.5]" role={loading || paused ? "status" : undefined}>
            {loading
              ? (elder ? "లోడ్ అవుతోంది…" : "Loading…")
              : paused
                ? (elder ? "ఆగింది" : "Paused")
                : formatDuration(active && pb && pb.duration > 0 ? pb.duration : opts.durationSec)}
          </span>
          {(active || loading) && (
            <button type="button" onClick={() => stopRow(key)}
              aria-label={elder ? "పూర్తిగా ఆపండి · Stop" : `Stop ${opts.title}`}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-[13px] font-extrabold leading-[1.5] text-maroon ring-1 ring-maroon/40 transition hover:bg-peach/60 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
              <Stop size={15} weight="fill" aria-hidden />
              {elder ? "ఆపండి" : "Stop"}
            </button>
          )}
          <button type="button" onClick={cycleSpeed}
            aria-label={elder ? `వేగం ${speed}x, మార్చడానికి నొక్కండి` : `Playback speed ${speed}x, tap to change`}
            className="text-[13px] font-bold leading-[1.5] bg-peach text-ink rounded-full px-2.5 py-1 min-h-[40px] min-w-[48px] inline-flex items-center justify-center shrink-0 transition hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
            {speed}x
          </button>
        </div>
        <p lang={opts.lang === "telugu" ? "te" : "en"}
          className={`min-w-0 whitespace-pre-line [overflow-wrap:anywhere] ${
            opts.lang === "telugu" ? "leading-[1.65]" : "leading-[1.5]"
          } ${
            opts.primary
              ? `font-extrabold text-ink ${elder ? "text-[21px]" : "text-[16px]"}`
              : `font-medium text-ink ${elder ? "text-[18px]" : "text-[14.5px]"}`
          } ${!hasText ? "text-muted" : ""} ${msg.status === "sending" && opts.kind === "original" ? "opacity-60" : ""}`}>
          {hasText ? opts.text : opts.placeholder}
        </p>
      </div>
    );
  }

  const originalVoiceLabel = hasRecording
    ? (mine
        ? (elder ? "మీ నిజ గొంతు" : "Your real voice")
        : (elder ? "అతని నిజ గొంతు" : "Her real voice"))
    : msg.isSample
      ? (elder ? "యాప్ గొంతు" : "App voice")
      : (elder
          ? "యాప్ గొంతు · రికార్డింగ్ లేదు"
          : "App voice · no recording");

  // Quoted snippet also follows the viewer: English for the grandchild,
  // Telugu for Ammamma, whichever side originally sent it.
  const quotedViewerText = quotedMsg
    ? ((elder ? quotedMsg.sender !== "ammamma" : quotedMsg.sender === "ammamma")
        ? (quotedMsg.translation || quotedMsg.transcript)
        : (quotedMsg.transcript || quotedMsg.translation))
    : msg.quotedText;
  const quotedViewerLang = /[\u0C00-\u0C7F]/.test(quotedViewerText ?? "") ? "te" : "en";

  // Viewer language first, the other language second — both always shown.
  const originalBlock = {
    kind: "original" as const,
    title: elder
      ? `అసలు · ${langName(originalLang)}`
      : `Original · ${langName(originalLang)}`,
    voiceLabel: originalVoiceLabel,
    text: msg.transcript,
    placeholder: elder ? "మాటలు లేవు…" : "No words yet…",
    lang: originalLang,
    primary: originalPrimary,
    durationSec: hasRecording && msg.durationSec > 0 ? msg.durationSec : estimateSec(msg.transcript),
  };
  const translationBlock = {
    kind: "translation" as const,
    title: elder
      ? `అనువాదం · ${langName(translationLang)}`
      : `Translation · ${langName(translationLang)}`,
    voiceLabel: elder ? "యాప్ గొంతు" : "App voice",
    text: msg.translation,
    placeholder: msg.status === "sending"
      ? (elder ? "అనువదిస్తున్నాను…" : "Translating…")
      : (elder ? "అనువాదం లేదు" : "No translation yet"),
    lang: translationLang,
    primary: !originalPrimary,
    durationSec: estimateSec(msg.translation),
  };
  const orderedBlocks = originalPrimary
    ? [originalBlock, translationBlock]
    : [translationBlock, originalBlock];

  return (
    <div className={`flex w-full ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`flex w-full min-w-0 gap-2 ${elder ? "max-w-[94%]" : "max-w-[94%] sm:max-w-[76%]"} ${mine ? "flex-row-reverse" : "flex-row"}`}>
        <span aria-hidden
          className={`mt-0 h-fit shrink-0 rounded-full p-0.5 ring-2 ${fromAmmamma ? "bg-peach ring-maroon/30" : "bg-appvoice ring-indigo/30"}`}>
          <CartoonAvatar role={msg.sender} size={elder ? 44 : 32} />
        </span>
        <div className={`flex min-w-0 flex-1 flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
          <div className={`flex max-w-full flex-wrap items-center gap-1.5 ${mine ? "flex-row-reverse" : ""}`}>
            <span className={`break-words rounded-full px-2.5 py-0.5 text-[13px] font-extrabold leading-[1.45] ring-1 ${identityChip}`}>
              {nameLabel}
            </span>
            <time dateTime={time.iso} title={time.full} suppressHydrationWarning
              className="text-[12px] font-medium leading-[1.45] text-muted">{time.label}</time>
            {msg.isSample && (
              <span className="rounded-full bg-peach px-2 py-0.5 text-[12px] font-extrabold leading-[1.45] text-maroon"
                title={elder ? "నమూనా కథ" : "Sample story — not a real message"}>
                {elder ? "నమూనా" : "Sample"}
              </span>
            )}
            {msg.pinned && (
              <span className="inline-flex items-center gap-1 rounded-full bg-peach px-2 py-0.5 text-[12px] font-extrabold leading-[1.45] text-maroon">
                <PushPin size={12} weight="fill" aria-hidden />
                {elder ? "పిన్" : "Pinned"}
              </span>
            )}
            {ticks && <span className="text-[12px] leading-[1.45]">{ticks}</span>}
          </div>

          <div
            onDoubleClick={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              if (onReact) toggleReaction("heart");
            }}
            className={`relative flex w-full min-w-0 flex-col gap-2 rounded-[20px] px-3 py-3 break-words ${bubbleCls}`}>
            {(msg.quotedText || quotedMsg) && (
              <button type="button" onClick={jumpToQuoted}
                aria-label={`Quoted reply to ${quotedName}. Tap to see the original message.`}
                className={`w-full min-w-0 rounded-[14px] border-l-4 bg-paper/80 px-3 py-1.5 text-left transition hover:bg-paper active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50 ${quotedSender === "ammamma" ? "border-maroon" : "border-forest"}`}>
                <span className={`block break-words text-[13px] font-extrabold leading-[1.55] ${quotedSender === "ammamma" ? "text-maroon" : "text-forest"}`}>
                  {elder ? "జవాబు · " : "Reply to "}{quotedName}
                  {quotedMsg && (
                    <span className="font-semibold text-muted"> · {actualTime(quotedMsg).label}</span>
                  )}
                </span>
                <span className="line-clamp-2 block break-words text-[13.5px] font-medium leading-[1.6] text-muted [overflow-wrap:anywhere]"
                  lang={quotedViewerLang}>
                  {quotedViewerText}
                </span>
              </button>
            )}

            {orderedBlocks.map((b) => (
              <div key={b.kind} className="min-w-0">{languageBlock(b)}</div>
            ))}

            {msg.status === "sending" && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[14px] font-semibold leading-[1.55] text-muted" role="status">
                  <TranslatingBuds label={`${stepLabel[msg.pipelineStep ?? "transcribe"] ?? "Sending…"}${sendSecs >= 6 ? (elder ? " కొంచెం సమయం పడుతుంది…" : " taking a little longer…") : ""}`} />
                </p>
                {onCancel && (
                  <button type="button" onClick={() => onCancel(msg.id)}
                    aria-label={elder ? "ఆపండి · Cancel sending" : "Cancel sending"}
                    className="inline-flex min-h-[56px] items-center rounded-[22px] border-2 border-line bg-white px-4 text-[14px] font-extrabold leading-[1.5] text-maroon transition hover:border-maroon/50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                    {elder ? "ఆపండి" : "Cancel"}
                  </button>
                )}
              </div>
            )}
            {msg.status === "failed" && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[14px] font-semibold leading-[1.55] text-geru">
                  {elder ? "పంపలేదు. మీ గొంతు భద్రం." : msg.error ?? "Not sent. Voice note safe."}
                </span>
                <button type="button" onClick={() => onRetry?.(msg.id)}
                  className="inline-flex min-h-[56px] items-center gap-1 rounded-[24px] border-2 border-line bg-white px-[14px] text-[14px] font-bold leading-[1.5] text-maroon transition hover:border-maroon/50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                  <ArrowClockwise size={15} weight="bold" aria-hidden /> {elder ? "మళ్లీ" : "Retry"}
                </button>
              </div>
            )}

            {reaction && (
              <button key={reaction.id} type="button"
                onClick={() => onReact && toggleReaction(reaction.id)}
                aria-pressed={true}
                aria-label={`Reaction: ${reaction.label}. Tap to remove.`}
                title={`${reaction.label} — tap to remove`}
                className={`ak-bloom inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-[24px] border border-line bg-white px-3 py-0.5 shadow-sm transition hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50 ${mine ? "self-end" : ""}`}>
                <reaction.icon size={16} weight="fill" color={reaction.color} aria-hidden />
                <span className="text-[13px] font-bold leading-[1.5] text-muted">{reaction.label}</span>
              </button>
            )}

          </div>

          {elder ? (
            <div className={`flex flex-wrap gap-2 ${mine ? "justify-end" : "justify-start"}`}>
              {onReact && (
                <button type="button" onClick={() => toggleReaction("heart")}
                  aria-pressed={reaction?.id === "heart"}
                  aria-label={reaction?.id === "heart" ? "ప్రేమ తీసేయండి · Remove heart" : "ప్రేమ · Send a heart"}
                  className={`${elderActionBtn} text-maroon`}>
                  <Heart size={24} weight={reaction?.id === "heart" ? "fill" : "bold"} color="#7a1e3a" aria-hidden />
                  <span lang="te">ప్రేమ</span>
                </button>
              )}
              {onReply && (
                <button type="button" onClick={() => onReply(msg)}
                  aria-label="జవాబు చెప్పండి · Reply with your voice"
                  className={`${elderActionBtn} text-forest`}>
                  <ArrowBendUpLeft size={24} weight="bold" aria-hidden />
                  <span lang="te">జవాబు</span>
                </button>
              )}
              {onPin && (
                <button type="button" onClick={() => onPin(msg.id)}
                  aria-pressed={!!msg.pinned}
                  aria-label={msg.pinned ? "పిన్ తీయండి · Unpin" : "పిన్ చేయండి · Pin"}
                  className={`${elderActionBtn} ${msg.pinned ? "bg-peach text-maroon ring-2 ring-maroon/40" : "text-maroon"}`}>
                  <PushPin size={24} weight={msg.pinned ? "fill" : "bold"} aria-hidden />
                  <span lang="te">{msg.pinned ? "పిన్ తీయండి" : "పిన్"}</span>
                </button>
              )}
            </div>
          ) : (
            <div ref={pickerRef} className={`relative flex w-full flex-wrap items-center gap-1 ${mine ? "justify-end" : "justify-start"}`}>
              {onReply && (
                <button type="button" onClick={() => onReply(msg)} className={actionBtn}>
                  <ArrowBendUpLeft size={18} weight="bold" aria-hidden /> Reply
                </button>
              )}
              {onReact && (
                <button type="button" onClick={() => setReactOpen(!reactOpen)} aria-expanded={reactOpen}
                  aria-pressed={!!reaction} className={actionBtn}>
                  <Heart size={18} weight={reaction ? "fill" : "bold"} color="#14523b" aria-hidden />
                  React
                </button>
              )}
              {onPin && (
                <button type="button" onClick={() => onPin(msg.id)} aria-pressed={!!msg.pinned}
                  className={`${actionBtn} ${msg.pinned ? "bg-peach text-maroon" : ""}`}>
                  <PushPin size={18} weight={msg.pinned ? "fill" : "bold"} aria-hidden /> {msg.pinned ? "Unpin" : "Pin"}
                </button>
              )}
              {reactOpen && (
                <div ref={pickerRowRef} role="group" aria-label="Choose a reaction"
                  className={`ak-fade-in order-last flex max-w-full flex-wrap gap-1 rounded-[24px] border border-line bg-white px-2 py-1 shadow-lg ${mine ? "ml-auto" : "mr-auto"}`}>
                  {REACTIONS.map((r) => (
                    <button key={r.id} type="button"
                      aria-label={`React with ${r.label}${reaction?.id === r.id ? " (tap again to remove)" : ""}`}
                      aria-pressed={reaction?.id === r.id}
                      title={r.label}
                      onClick={() => toggleReaction(r.id)}
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition hover:scale-110 hover:bg-peach/70 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50 ${reaction?.id === r.id ? "bg-peach ring-2 ring-maroon/40" : ""}`}>
                      <r.icon size={22} weight="fill" color={r.color} aria-hidden />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {msg.lesson && !msg.lessonDone && (!mine || msg.kind === "text") && onLesson && (
            <button type="button" onClick={() => onLesson(msg)}
              aria-label={elder ? "1 నిమిషం పాఠం తెరవండి" : "Open the 1-minute lesson from this message"}
              className="flex w-full min-w-0 items-center gap-2 rounded-[16px] bg-peach px-3 py-2.5 text-left transition hover:brightness-95 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
              <JasmineBud size={24} />
              {/* No word/meaning here: that would leak the lesson answer. */}
              <b className="min-w-0 flex-1 break-words text-[15px] font-extrabold leading-[1.45] text-maroon sm:text-[16px]">{elder ? "1 నిమిషం పాఠం · +20 XP ›" : "1-min lesson · +20 XP ›"}</b>
            </button>
          )}
          {msg.lesson && msg.lessonDone && (!mine || msg.kind === "text") && displayLesson && (
            <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-[24px] bg-palegreen px-3 py-1.5 text-[13.5px] font-bold leading-[1.5] text-forest min-h-[40px]">
              <Leaf size={14} weight="fill" aria-hidden />
              <span className="break-words [overflow-wrap:anywhere]">
                {elder ? "పాఠం పూర్తయింది" : "Lesson done"} · <WordPair {...lessonPair(displayLesson)} viewer={elder ? "ammamma" : "grandchild"} />
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
