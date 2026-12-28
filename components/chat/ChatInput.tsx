"use client";

import { useEffect, useRef, useState } from "react";
import { Microphone, PaperPlaneTilt, X, Play, ArrowCounterClockwise, Keyboard } from "@phosphor-icons/react";
import type { Role } from "../../lib/persistence";
import { useRecorder } from "../../lib/recorder";
import { playBlob, stopPlayback } from "../../lib/audio";

/**
 * Message box + mic. Mic behaviours (design handoff):
 * - hold to record, release to send, slide away to cancel;
 * - tap to start, tap DONE to stop (easier for unsteady hands, elder especially).
 * When text is present the mic becomes Send.
 */
export function ChatInput({ role, onSendVoice, onSendText, quote, quoteLabel, onClearQuote, allowText = false }: {
  role: Role;
  onSendVoice: (blob: Blob | null, durationSec: number) => void;
  onSendText: (text: string) => void;
  quote?: string | null;
  /** e.g. "Replying to Ammamma" shown above the quoted text. */
  quoteLabel?: string | null;
  onClearQuote?: () => void;
  /** Elder only: offer a small "type instead" fallback under the big mic.
   *  Voice stays primary; typing is one tap away, never the default. */
  allowText?: boolean;
}) {
  const elder = role === "ammamma";
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [slideCancel, setSlideCancel] = useState(false);
  const rec = useRecorder(25);
  const pressRef = useRef<{ at: number; x: number; y: number; hold: boolean } | null>(null);
  const autoSendRef = useRef(false);

  // Hold-release: when the review lands after a hold, send it straight away.
  useEffect(() => {
    if (rec.state === "review" && rec.review && autoSendRef.current) {
      autoSendRef.current = false;
      onSendVoice(rec.review.blob, rec.review.dur);
      rec.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.state, rec.review]);

  function micDown(e: React.PointerEvent) {
    if (rec.state === "recording" || rec.state === "review") return;
    pressRef.current = { at: Date.now(), x: e.clientX, y: e.clientY, hold: false };
    setSlideCancel(false);
    void rec.start();
  }
  function micMove(e: React.PointerEvent) {
    const p = pressRef.current;
    if (!p || rec.state !== "recording") return;
    const dist = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    if (Date.now() - p.at > 350) p.hold = true;
    setSlideCancel(!elder && p.hold && dist > 80);
  }
  function micUp() {
    const p = pressRef.current;
    pressRef.current = null;
    if (!p) return;
    const heldMs = Date.now() - p.at;
    if (slideCancel) {
      setSlideCancel(false);
      autoSendRef.current = false;
      rec.cancel();
      return;
    }
    if (!elder && heldMs > 450 && rec.state === "recording") {
      // Hold-to-record: release sends.
      autoSendRef.current = true;
      rec.stop();
    }
    // Quick tap: keep recording; DONE button stops to review (tap-start/tap-stop).
  }

  const level = rec.levels.length ? rec.levels[rec.levels.length - 1] : 0;

  if (rec.state === "recording" || rec.state === "review") {
    const review = rec.state === "review" ? rec.review : null;
    return (
      <div className="bg-white rounded-t-[22px] px-4 sm:px-5 py-4 text-center shrink-0 mx-0">
        <div className="relative w-[76px] h-[76px] mx-auto flex items-center justify-center">
          <span aria-hidden className="ak-rec-ring absolute inset-0 rounded-full border-4 border-maroon/50"
            style={{ transform: `scale(${1 + level * 0.45})`, opacity: 0.35 + level * 0.65 }} />
          <span className="w-14 h-14 rounded-full bg-maroon text-white flex items-center justify-center">
            <Microphone size={28} weight="fill" />
          </span>
        </div>
        <div className={`font-bold mt-2 ${elder ? "text-[22px]" : "text-[19px]"}`} lang={elder ? "te" : "en"}>
          {review
            ? (elder ? "వినండి, తర్వాత పంపించండి" : "Listen, then send")
            : slideCancel
              ? (elder ? "వదిలేస్తే ఆగిపోతుంది · Release to cancel" : "Release to cancel")
              : (elder ? "మనవడు వింటున్నాడు…" : "Ammamma is listening…")}
        </div>
        <div className="flex items-center justify-center gap-[3px] h-9 mt-3" aria-hidden>
          {(rec.levels.length ? rec.levels : [0.2]).map((l, i) => (
            <span key={i} className="w-[3.5px] rounded-full bg-maroon inline-block"
              style={{ height: 6 + l * 28 }} />
          ))}
        </div>
        <div className="text-maroon font-extrabold text-[20px] mt-1" aria-live="polite">
          0:{String(review ? review.dur : rec.secs).padStart(2, "0")} <span className="text-muted text-[15px]">/ 0:25</span>
        </div>
        {review && (
          <div className="flex items-center justify-center gap-5 mt-3">
            <button onClick={() => void playBlob("review", review.blob)}
              className="inline-flex items-center gap-2 font-bold text-maroon min-h-[56px]">
              <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center"><Play size={20} weight="fill" /></span>
              {elder ? "వినండి" : "Play it back"}
            </button>
            <button onClick={() => { stopPlayback(); void rec.start(); }}
              className="inline-flex items-center gap-1.5 font-bold text-forest min-h-[56px] px-2">
              <ArrowCounterClockwise size={19} weight="bold" /> {elder ? "మళ్లీ చెప్పండి" : "Re-record"}
            </button>
          </div>
        )}
        <div className="flex gap-3 mt-4 max-w-md mx-auto">
          <button onClick={() => { stopPlayback(); autoSendRef.current = false; rec.cancel(); }}
            className="flex-1 bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest inline-flex items-center justify-center gap-1.5">
            <X size={18} weight="bold" /> {elder ? "ఆపండి · CANCEL" : "CANCEL"}
          </button>
          {rec.state === "recording" && (
            <button onClick={rec.stop} className="flex-[2] bg-forest text-white font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px]">
              {elder ? "అయింది · DONE" : "DONE"}
            </button>
          )}
          {review && (
            <button onClick={() => { stopPlayback(); onSendVoice(review.blob, review.dur); rec.reset(); }}
              className="flex-[2] bg-forest text-white font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] inline-flex items-center justify-center gap-2">
              <PaperPlaneTilt size={18} weight="fill" /> {elder ? "పంపించండి · SEND" : "SEND VOICE NOTE"}
            </button>
          )}
        </div>
        {rec.state === "recording" && (
          <p className="text-muted text-[14px] font-medium mt-3">
            {elder ? "పట్టుకుని మాట్లాడి వదిలేస్తే పంపిస్తుంది" : "Hold and release to send · slide away to cancel · or tap DONE"}
          </p>
        )}
      </div>
    );
  }

  const notice = rec.state === "tooshort"
    ? (elder ? "చాలా చిన్నది, మళ్లీ ప్రయత్నించండి · That was very short, try again" : "That was very short, try again.")
    : rec.state === "denied"
      ? (elder
        ? "మైక్ అనుమతి లేదు. బ్రౌజర్‌లో మైక్‌కి అనుమతి ఇవ్వండి · Mic permission is off. Allow the microphone in your browser."
        : "Mic permission is off. Allow the microphone in your browser, or send a sample note below.")
      : "";

  const micButton = (size: number, icon: number) => (
    <button data-tour="mic"
      onPointerDown={micDown} onPointerMove={micMove} onPointerUp={micUp} onPointerCancel={micUp}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={elder ? "మాట్లాడండి · Hold or tap and speak" : "Hold or tap to speak"}
      style={{ width: size, height: size, touchAction: "none" }}
      className="rounded-full bg-maroon text-white inline-flex items-center justify-center shrink-0 select-none shadow-lg shadow-maroon/25 transition hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-maroon/40">
      <Microphone size={icon} weight="fill" />
    </button>
  );

  if (elder) {
    // Voice-first: one huge mic is the composer. Replying shows the quoted
    // message right above it so she knows what she is answering; typing is
    // only a small fallback (allowText), never competing with the mic.
    return (
      <div className="text-center pt-1 pb-[calc(8px+var(--ak-safe-bottom,0px))] shrink-0 px-4 sm:px-5">
        {quote && (
          <div className="mb-3 flex items-center gap-2 rounded-[16px] border-l-4 border-forest bg-white px-4 py-2.5 text-left">
            <span className="min-w-0 flex-1">
              {quoteLabel && <span className="block text-[14px] font-extrabold text-forest">{quoteLabel}</span>}
              <span className="block truncate text-[16px] font-medium text-muted">{quote}</span>
            </span>
            <button onClick={onClearQuote} aria-label="జవాబు వద్దు · Cancel reply"
              className="flex min-h-[56px] min-w-[48px] items-center justify-center rounded-full text-maroon transition hover:bg-peach/60 active:scale-95">
              <X size={20} weight="bold" aria-hidden />
            </button>
          </div>
        )}
        {notice && <p className="text-maroon font-bold mb-2 text-[16px] leading-[1.42]">{notice}</p>}
        {rec.state === "denied" && (
          <button onClick={() => { onSendVoice(null, 8); rec.reset(); }}
            className="mb-3 bg-peach text-maroon font-bold rounded-[18px] px-[20px] py-[14px] min-h-[56px] text-[18px]">
            నమూనా నోట్ పంపించండి · Send sample note
          </button>
        )}
        {typing && allowText ? (
          <div className="mx-auto max-w-md">
            <div className="flex items-center gap-2">
              <div className="flex min-h-[64px] flex-1 items-center rounded-[28px] border-2 border-line bg-white focus-within:border-forest">
                <input autoFocus aria-label="Type a message to your grandson" value={text} onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) { onSendText(text.trim()); setText(""); setTyping(false); } }}
                  placeholder="ఇక్కడ రాయండి… · Type here…"
                  className="min-w-0 flex-1 bg-transparent px-[20px] py-[14px] text-[18px] font-medium outline-none placeholder:text-muted" />
              </div>
              <button aria-label="పంపించండి · Send message" disabled={!text.trim()}
                onClick={() => { onSendText(text.trim()); setText(""); setTyping(false); }}
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-forest text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40">
                <PaperPlaneTilt size={24} weight="fill" aria-hidden />
              </button>
            </div>
            <button onClick={() => setTyping(false)}
              className="mt-2 inline-flex min-h-[56px] items-center gap-2 rounded-[24px] px-4 text-[16px] font-bold text-maroon transition hover:bg-white active:scale-95">
              <Microphone size={20} weight="fill" aria-hidden />
              <span lang="te">మాట్లాడటం మంచిది · Speaking is easier</span>
            </button>
          </div>
        ) : (
          <>
            <span className="relative inline-flex">
              <span aria-hidden className="absolute inset-0 animate-pulse rounded-full bg-maroon/15 scale-110" />
              <span className="relative">{micButton(96, 42)}</span>
            </span>
            <div className="font-extrabold text-[20px] leading-[1.3] mt-1.5" lang="te">
              {quote ? "జవాబు చెప్పండి · Tap and reply" : "మాట్లాడండి · Tap and speak"}
            </div>
            <div className="text-muted text-[15px] font-medium mt-0.5">పట్టుకుని మాట్లాడినా సరే · Holding works too</div>
            {allowText && (
              <button onClick={() => setTyping(true)}
                className="mt-1.5 inline-flex min-h-[56px] items-center gap-1.5 rounded-[24px] px-3 text-[14px] font-bold text-muted transition hover:bg-white hover:text-ink active:scale-95">
                <Keyboard size={17} weight="bold" aria-hidden />
                <span lang="te">రాయాలంటే · Type instead</span>
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  const hasText = text.trim().length > 0;
  return (
    <div className="shrink-0">
      {notice && (
        <div className="px-4 sm:px-5 pb-1.5 flex items-center gap-3 flex-wrap">
          <p className="text-maroon font-bold text-[14px]">{notice}</p>
          {rec.state === "denied" && (
            <button onClick={() => { onSendVoice(null, 5); rec.reset(); }}
              className="text-[14px] font-bold bg-peach text-maroon rounded-[24px] px-[14px] min-h-[56px]">
              Send sample note
            </button>
          )}
        </div>
      )}
      {quote && (
        <div className="mx-4 sm:mx-5 mb-1.5 flex items-center gap-2 bg-white border-l-4 border-maroon rounded-[16px] px-4 py-2 text-[14px] text-muted">
          <span className="min-w-0 flex-1">
            {quoteLabel && <span className="block text-[13px] font-extrabold text-maroon">{quoteLabel}</span>}
            <span className="block truncate" lang="te">{quote}</span>
          </span>
          <button onClick={onClearQuote} aria-label="Clear quoted reply" className="min-w-[44px] min-h-[56px] flex items-center justify-center -my-2">
            <X size={16} weight="bold" />
          </button>
        </div>
      )}
      <div className="flex items-center gap-2 px-4 sm:px-5 py-1.5">
        <div className="flex-1 min-w-0 bg-white border-2 border-line rounded-full flex items-center min-h-[56px] transition focus-within:border-forest">
          <input aria-label="Message Ammamma" value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && hasText) { onSendText(text.trim()); setText(""); } }}
            placeholder="Message Ammamma…"
            className="flex-1 bg-transparent px-4 py-3 min-h-[56px] outline-none text-[16px] font-medium placeholder:text-muted min-w-0" />
        </div>
        {hasText ? (
          <button aria-label="Send message"
            onClick={() => { onSendText(text.trim()); setText(""); }}
            className="w-14 h-14 rounded-full bg-forest text-white flex items-center justify-center shrink-0 shadow-lg shadow-forest/25 transition hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-forest/40">
            <PaperPlaneTilt size={23} weight="fill" />
          </button>
        ) : micButton(56, 26)}
      </div>
    </div>
  );
}
