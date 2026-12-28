"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  Play, Pause, Heart, Check, Checks, Leaf, Clock, WarningCircle,
  ArrowBendUpLeft, PushPin, ArrowClockwise, HandsPraying, Smiley, Flower,
} from "@phosphor-icons/react";
import { lessonForViewer, type Message, type Role } from "../../lib/persistence";
import {
  getAudio, playBlob, speakText, subscribePlayback, pausePlayback, resumePlayback,
  setPlaybackRate, seekPlayback, base64ToBlob, putAudio, type PlaybackState,
} from "../../lib/audio";
import { apiSpeak } from "../../lib/api";
import { CartoonAvatar, JasmineBud, TranslatingBuds } from "../design/Identity";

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
      className="inline-flex items-center min-h-[56px] min-w-[40px] px-0.5 -my-1 flex-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50"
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
  const [expanded, setExpanded] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [sendSecs, setSendSecs] = useState(0);
  useEffect(() => {
    if (msg.status !== "sending") { setSendSecs(0); return; }
    const t0 = Date.now();
    const iv = setInterval(() => setSendSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(iv);
  }, [msg.status, msg.pipelineStep]);
  const pickerRef = useRef<HTMLDivElement>(null);
  const speed = SPEEDS[speedIdx];
  const mine = msg.sender === viewer;
  const elder = viewer === "ammamma";
  const fromAmmamma = msg.sender === "ammamma";
  const realKey = `real-${msg.id}`;
  const appKey = `app-${msg.id}`;
  const realPlaying = pb?.key === realKey && pb.playing;
  const appPlaying = pb?.key === appKey && pb.playing;
  const reaction = REACTIONS.find((r) => r.id === msg.reaction) ?? (msg.reacted ? REACTIONS[0] : null);
  const time = actualTime(msg);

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

  async function playReal(seekTo?: number) {
    setLoadingKey(realKey); // instant feedback before any await
    try { await playRealInner(seekTo); } finally { setLoadingKey(null); }
  }
  async function playRealInner(seekTo?: number) {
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
    setLoadingKey(appKey);
    try { await playAppInner(seekTo); } finally { setLoadingKey(null); }
  }
  async function playAppInner(seekTo?: number) {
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

  // Grandmother vs child is fixed by sender in BOTH views, so the two
  // people are recognisable at a glance: Ammamma always left, white
  // bubble, maroon accents, her avatar; grandchild always right, green
  // bubble, forest accents, his avatar. Name label on every bubble.
  const bubbleCls = fromAmmamma
    ? "bg-white border-2 border-maroon/35 border-l-[6px] border-l-maroon rounded-bl-md shadow-[0_2px_10px_rgba(122,30,58,0.10)]"
    : "bg-[#dff0dc] border-2 border-forest/35 border-r-[6px] border-r-forest rounded-br-md shadow-[0_2px_10px_rgba(20,82,59,0.12)]";
  const accentText = fromAmmamma ? "text-maroon" : "text-forest";
  const playColor = fromAmmamma ? "bg-maroon" : "bg-forest";
  const nameLabel = fromAmmamma
    ? (elder ? "మీరు · You" : "Ammamma")
    : (elder ? "మనవడు · Grandson" : "You · Grandson");
  const stepLabel: Record<string, string> = {
    transcribe: elder ? "వింటున్నాను…" : "Listening…",
    translate: elder ? "అనువదిస్తున్నాను…" : "Translating…",
    lesson: elder ? "పాఠం చేస్తున్నాను…" : "Making lesson…",
    speak: elder ? "యాప్ గొంతు సిద్ధం చేస్తున్నాను…" : "Preparing app voice…",
  };
  // Figma reading order: child reads English bold first, Telugu below;
  // Ammamma reads Telugu bold first, English below.
  const viewerLang = elder ? "telugu" : "english";
  const mainIsTranslation = msg.language !== viewerLang && !!msg.translation;
  const mainText = mainIsTranslation ? msg.translation : msg.transcript;
  const mainLang = viewerLang === "telugu" ? "te" : "en";
  const subText = mainIsTranslation ? msg.transcript : msg.translation;
  const subLang = viewerLang === "telugu" ? "en" : "te";

  const displayLesson = msg.lesson ? lessonForViewer(msg.lesson, viewer) : null;
  const quotedSender = quotedMsg?.sender ?? (fromAmmamma ? "grandchild" : "ammamma");
  const quotedName = quotedSender === "ammamma"
    ? (elder ? "మీరు · You" : "Ammamma")
    : (elder ? "మనవడు · Grandson" : "You");

  // Ticks, own messages only: clock = sending, single tick = sent,
  // double tick in colour = heard. Failed gets a warning, never a tick.
  const ticks = mine && (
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

  const actionBtn = "text-[15px] font-bold leading-[1.28] text-forest inline-flex items-center gap-1 min-h-[56px] px-3.5 rounded-[22px] transition hover:bg-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/50";

  return (
    <div className={`flex w-full ${fromAmmamma ? "justify-start" : "justify-end"}`}>
      <div className={`flex min-w-0 w-fit gap-1.5 ${elder ? "max-w-[92%]" : "max-w-[90%] sm:max-w-[76%]" } ${fromAmmamma ? "flex-row" : "flex-row-reverse"}`}>
        <span aria-hidden
          className={`mt-0 h-fit shrink-0 rounded-full p-0.5 ring-2 ${fromAmmamma ? "bg-peach ring-maroon/30" : "bg-appvoice ring-indigo/30"}`}>
          <CartoonAvatar role={msg.sender} size={elder ? 44 : 36} />
        </span>
        <div className={`flex min-w-0 flex-col gap-1.5 ${fromAmmamma ? "items-start" : "items-end"}`}>
          <div className={`relative z-10 -mb-[13px] whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-extrabold leading-[1.3] ring-1 ${fromAmmamma ? "ml-3 bg-[#f7e3ea] text-maroon ring-maroon/25" : "mr-3 bg-white text-forest ring-forest/30"}`}>
            {nameLabel}
          </div>

          <div
            onDoubleClick={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              if (onReact) toggleReaction("heart");
            }}
            className={`relative flex w-fit max-w-full min-w-0 flex-col gap-2 rounded-[20px] px-3 pb-3 pt-[18px] break-words ${bubbleCls} ${reaction ? "mb-4" : ""}`}>
            {msg.isSample && (
              <div className="rounded-[12px] bg-peach px-3 py-2 text-[14px] font-extrabold text-maroon" lang={elder ? "te" : "en"}>
                {elder ? "నమూనా కథ · Sample" : "Sample story · not a real message from Ammamma"}
              </div>
            )}
            {msg.pinned && (
              <div className="inline-flex items-center gap-1 text-[14px] font-bold text-maroon">
                <PushPin size={12} weight="fill" /> {elder ? "పిన్ చేసారు · Pinned" : "Pinned"}
              </div>
            )}
            {(msg.quotedText || quotedMsg) && (
              <button type="button" onClick={jumpToQuoted}
                aria-label={`Quoted reply to ${quotedName}. Tap to see the original message.`}
                className={`w-full rounded-[14px] border-l-4 bg-paper/80 px-3.5 py-2 text-left transition hover:bg-paper active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50 ${quotedSender === "ammamma" ? "border-maroon" : "border-forest"}`}>
                <span className={`block text-[13px] font-extrabold leading-[1.28] ${quotedSender === "ammamma" ? "text-maroon" : "text-forest"}`}>
                  {elder ? "జవాబు · " : "Replying to "}{quotedName}
                  {quotedMsg && (
                    <span className="font-semibold text-muted"> · {actualTime(quotedMsg).label}</span>
                  )}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-[14px] font-medium leading-[1.42] text-muted"
                  lang={quotedMsg?.language === "english" ? "en" : "te"}>
                  {quotedMsg ? quotedMsg.transcript : msg.quotedText}
                </span>
              </button>
            )}
            {msg.kind === "voice" && (
              <div className="rounded-[14px] bg-paper/80 px-2.5 py-2 flex min-w-0 flex-col gap-1">
                <div className={`text-[12px] font-bold leading-[1.35] ${accentText}`}>
                  {msg.isSample ? (elder ? "యాప్ గొంతు · App voice · నమూనా" : "App voice · sample") : fromAmmamma ? (elder ? "మీ గొంతు · Telugu" : "Her voice · Telugu") : (elder ? "His voice · English" : "Your voice · English")}
                </div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => void playReal()}
                    aria-label={realPlaying ? "Pause voice note" : `Play ${fromAmmamma ? "Ammamma's" : "grandson's"} voice note`}
                    aria-pressed={realPlaying}
                    className={`${playColor} text-white rounded-full shrink-0 flex items-center justify-center w-14 h-14 transition hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/60`}>
                    {loadingKey === realKey && !realPlaying ? <span aria-hidden className="ak-bud-pulse block h-3 w-3 rounded-full bg-white" /> : realPlaying ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
                  </button>
                  <Waveform color={fromAmmamma ? "#7a1e3a" : "#154a75"}
                    progress={pb?.key === realKey ? pb.progress : 0}
                    onSeek={(f) => void playReal(f)} label="Tap waveform to seek" />
                  <b className="text-[13px] font-medium shrink-0 tabular-nums">{formatDuration(msg.durationSec)}</b>
                  <button onClick={cycleSpeed} aria-label={`Playback speed ${speed}x, tap to change`}
                    className="text-[13px] font-bold leading-[1.28] bg-peach text-ink rounded-full px-3 py-1.5 min-h-[48px] min-w-[52px] inline-flex items-center justify-center shrink-0 transition hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                    {speed}x
                  </button>
                </div>
              </div>
            )}
            <div data-tour="translation" className="flex min-w-0 flex-col gap-0.5">
              <span className={`text-[11px] font-extrabold uppercase ${elder ? "" : "tracking-wide"} ${accentText}`}>
                {mainIsTranslation
                  ? (elder ? "అనువాదం · Translation" : "Translation · English")
                  : mine
                    ? (elder ? "మీరు చెప్పినది · You said" : "You wrote · English")
                    : (elder ? "అతను చెప్పినది" : "Ammamma said · Telugu")}
              </span>
              <p lang={mainLang}
                className={`${elder ? "font-bold leading-[1.4]" : "font-semibold leading-[1.4]"} [overflow-wrap:anywhere] ${elder ? (mine ? "text-[21px]" : "text-[20px]") : "text-[16px]"} ${msg.status === "sending" ? "opacity-60" : ""} ${!expanded && mainText.length > (elder ? 70 : 150) ? (elder ? "line-clamp-3" : "line-clamp-4") : ""}`}>
                {mainText}
              </p>
            </div>
            {((subText && subText !== mainText) || msg.translation) && msg.status !== "sending" && (
              <button type="button" onClick={() => setDetailsOpen(!detailsOpen)} aria-expanded={detailsOpen}
                className="self-start inline-flex min-h-[56px] items-center gap-1.5 rounded-[22px] border border-line/70 bg-white/80 px-3.5 text-[13px] font-extrabold text-indigo transition hover:bg-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo/50">
                {detailsOpen
                  ? (elder ? "దాచండి · Hide details" : "Hide original + app voice")
                  : (elder ? "అసలు మాటలు + యాప్ గొంతు చూడండి" : "Original + app voice")}
                <span aria-hidden>{detailsOpen ? "▴" : "▾"}</span>
              </button>
            )}
            {detailsOpen && subText && subText !== mainText && (
              <div className="flex min-w-0 flex-col gap-0.5 rounded-[12px] bg-paper border border-line/50 px-2.5 py-2">
                <span className={`text-[11px] font-extrabold uppercase text-muted ${elder ? "" : "tracking-wide"}`}>
                  {mainIsTranslation
                    ? (elder ? "అసలు మాటలు · Original" : "Original · Telugu")
                    : mine
                      ? (elder ? "అతను వింటాడు · He hears" : "She hears · Telugu")
                      : "Translation"}
                </span>
                <p lang={subLang} className={`text-ink font-medium leading-[1.4] [overflow-wrap:anywhere] ${elder ? (mine ? "text-[17px]" : "text-[18px]") : "text-[14px]"} ${!expanded && subText.length > 150 ? "line-clamp-3" : ""}`}>
                  {subText}
                </p>
              </div>
            )}
            {(mainText.length > (elder ? 70 : 150) || (subText?.length ?? 0) > 150) && (
              <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
                className="self-start inline-flex min-h-[56px] items-center rounded-[22px] bg-white/80 px-4 text-[14px] font-extrabold text-maroon transition hover:bg-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                {expanded ? (elder ? "తక్కువ చూపించండి · Show less" : "Show less") : (elder ? "అంతా చదవండి · Read all" : "Read all")}
              </button>
            )}
            {msg.status === "sending" && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[14px] font-semibold text-muted" role="status">
                  <TranslatingBuds label={`${stepLabel[msg.pipelineStep ?? "transcribe"] ?? "Sending…"}${sendSecs >= 6 ? (elder ? " కొంచెం సమయం పడుతుంది…" : " taking a little longer…") : ""}`} />
                </p>
                {onCancel && (
                  <button type="button" onClick={() => onCancel(msg.id)}
                    aria-label={elder ? "ఆపండి · Cancel sending" : "Cancel sending"}
                    className="inline-flex min-h-[56px] items-center rounded-[22px] border-2 border-line bg-white px-4 text-[14px] font-extrabold text-maroon transition hover:border-maroon/50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                    {elder ? "ఆపండి · Cancel" : "Cancel"}
                  </button>
                )}
              </div>
            )}
            {msg.status === "failed" && (
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-[14px] font-semibold text-geru">
                  {elder ? "పంపడం కుదరలేదు. మీ గొంతు భద్రంగా ఉంది." : msg.error ?? "Failed to send. Your voice note is safe."}
                </span>
                <button onClick={() => onRetry?.(msg.id)}
                  className="inline-flex items-center gap-1 text-[14px] font-bold bg-white border-2 border-line rounded-[24px] px-[14px] min-h-[56px] text-maroon transition hover:border-maroon/50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                  <ArrowClockwise size={15} weight="bold" /> {elder ? "మళ్లీ ప్రయత్నించండి · Retry" : "Retry"}
                </button>
              </div>
            )}
            {detailsOpen && msg.translation && msg.status !== "sending" && (
              <div className="bg-appvoice rounded-[14px] px-2.5 py-2 flex flex-col gap-1">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold leading-[1.35] text-indigo">
                  {mine
                    ? (elder ? "యాప్ గొంతు · అతను ఇంగ్లీషులో వింటాడు" : "App voice · she hears Telugu")
                    : (elder ? "యాప్ గొంతు · App voice" : "App voice · English")}
                </span>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => void playApp()} aria-label={appPlaying ? "Pause app voice" : "Play app voice"}
                    aria-pressed={appPlaying}
                    className="bg-indigo text-white rounded-full w-14 h-14 flex items-center justify-center shrink-0 transition hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo/60">
                    {loadingKey === appKey && !appPlaying ? <span aria-hidden className="ak-bud-pulse block h-3 w-3 rounded-full bg-white" /> : appPlaying ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
                  </button>
                  <Waveform color="#154a75" progress={pb?.key === appKey ? pb.progress : 0}
                    onSeek={(f) => void playApp(f)} label="Tap waveform to seek app voice" />
                  <span className="text-[13px] font-medium shrink-0 tabular-nums">{formatDuration(msg.durationSec || Math.min(208, Math.max(2, Math.round(msg.translation.length / 12))))}</span>
                  <button onClick={cycleSpeed} aria-label={`App voice speed ${speed}x, tap to change`}
                    className="text-[13px] font-bold leading-[1.28] bg-peach text-ink rounded-full px-3 py-1.5 min-h-[48px] min-w-[52px] inline-flex items-center justify-center shrink-0 transition hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                    {speed}x
                  </button>
                </div>
              </div>
            )}
            <div className={`flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-muted ${fromAmmamma ? "self-start" : "self-end"}`}>
              <time dateTime={time.iso} title={time.full} suppressHydrationWarning>{time.label}</time>
              {msg.isSample && <span>· Sample</span>}
              {msg.kind === "voice" && !msg.isSample && <span>{fromAmmamma ? (elder ? "· మీ గొంతు" : "· real voice") : (elder ? "· అతని గొంతు" : "· your voice")}</span>}
              {ticks}
            </div>
            {reaction && (
              <button key={reaction.id} type="button"
                onClick={() => onReact && toggleReaction(reaction.id)}
                aria-pressed={true}
                aria-label={`Reaction: ${reaction.label}. Tap to remove.`}
                title={`${reaction.label} — tap to remove`}
                className={`ak-bloom absolute -bottom-3 z-10 ${fromAmmamma ? "right-4" : "left-4"} inline-flex min-h-[56px] items-center gap-1 rounded-[24px] border border-line bg-white px-3.5 py-1 shadow-sm transition hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50`}>
                <reaction.icon size={15} weight="fill" color={reaction.color} aria-hidden />
                <span className="text-[13px] font-bold text-muted">{reaction.label}</span>
              </button>
            )}
          </div>

          {elder ? (
            <div className={`relative flex gap-2 ${fromAmmamma ? "" : "flex-row-reverse"}`}>
              {onReact && (
                <button type="button" onClick={() => toggleReaction("heart")}
                  aria-pressed={reaction?.id === "heart"}
                  aria-label={reaction?.id === "heart" ? "ప్రేమ తీసేయండి · Remove heart" : "ప్రేమ · Send a heart"}
                  className="inline-flex min-h-[56px] items-center gap-2 rounded-[24px] bg-white px-4 text-[16px] font-bold text-maroon transition hover:bg-peach/60 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                  <Heart size={24} weight={reaction?.id === "heart" ? "fill" : "bold"} color="#7a1e3a" aria-hidden />
                  <span lang="te">ప్రేమ</span>
                </button>
              )}
              {onReply && (
                <button type="button" onClick={() => onReply(msg)}
                  aria-label="జవాబు చెప్పండి · Reply with your voice"
                  className="inline-flex min-h-[56px] items-center gap-2 rounded-[24px] bg-white px-4 text-[16px] font-bold text-forest transition hover:bg-palegreen active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/50">
                  <ArrowBendUpLeft size={24} weight="bold" aria-hidden />
                  <span lang="te">జవాబు</span>
                </button>
              )}
            </div>
          ) : (
            <div ref={pickerRef} className={`relative flex items-center gap-1 ${fromAmmamma ? "" : "flex-row-reverse"}`}>
              <button onClick={() => onReply?.(msg)} className={actionBtn}>
                <ArrowBendUpLeft size={18} weight="bold" aria-hidden /> Reply
              </button>
              <button onClick={() => setReactOpen(!reactOpen)} aria-expanded={reactOpen}
                aria-pressed={!!reaction} className={actionBtn}>
                <Heart size={18} weight={reaction ? "fill" : "bold"} color="#14523b" aria-hidden /> React
              </button>
              <button onClick={() => onPin?.(msg.id)} aria-pressed={!!msg.pinned} className={actionBtn}>
                <PushPin size={18} weight={msg.pinned ? "fill" : "bold"} aria-hidden /> {msg.pinned ? "Unpin" : "Pin"}
              </button>
              {reactOpen && (
                <div role="group" aria-label="Choose a reaction"
                  className={`ak-fade-in absolute bottom-full z-20 mb-1 flex gap-1 rounded-[24px] border border-line bg-white px-2 py-1 shadow-lg ${fromAmmamma ? "left-16" : "right-16"}`}>
                  {REACTIONS.map((r) => (
                    <button key={r.id} type="button"
                      aria-label={`React with ${r.label}${reaction?.id === r.id ? " (tap again to remove)" : ""}`}
                      aria-pressed={reaction?.id === r.id}
                      title={r.label}
                      onClick={() => toggleReaction(r.id)}
                      className={`flex h-12 w-12 items-center justify-center rounded-full transition hover:scale-110 hover:bg-peach/70 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50 ${reaction?.id === r.id ? "bg-peach ring-2 ring-maroon/40" : ""}`}>
                      <r.icon size={22} weight="fill" color={r.color} aria-hidden />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {msg.lesson && !msg.lessonDone && (!mine || msg.kind === "text") && onLesson && (
            <button onClick={() => onLesson(msg)}
              className="flex w-full items-center gap-2.5 rounded-[16px] bg-peach px-3 py-3 text-left transition hover:brightness-95 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
              <JasmineBud size={30} />
              <span className="flex-1">
                <b className="text-maroon block whitespace-nowrap text-[16px] sm:text-[18px] font-extrabold leading-[1.42]">{elder ? "1\u00A0నిమిషం\u00A0పాఠం\u00A0›" : "1-minute\u00A0lesson\u00A0›"}</b>
                <span className="text-ink text-[14px] font-medium leading-[1.42]">
                  {elder ? "ఈ సందేశం నుంచి" : "From this message"} · <span lang={displayLesson!.learnLang === "telugu" ? "te" : "en"}>{displayLesson!.word}</span> = {displayLesson!.meaning} · +20 XP
                </span>
              </span>
            </button>
          )}
          {msg.lesson && msg.lessonDone && (!mine || msg.kind === "text") && (
            <div className="inline-flex items-center gap-1.5 text-[14px] font-bold text-forest bg-palegreen rounded-[24px] px-[14px] py-2 min-h-[56px]">
              <Leaf size={14} weight="fill" /> {elder ? "పాఠం పూర్తయింది" : "Lesson done"} · {displayLesson!.word} = {displayLesson!.meaning}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
