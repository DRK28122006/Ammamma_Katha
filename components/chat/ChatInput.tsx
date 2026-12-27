"use client";

import { useEffect, useRef, useState } from "react";
import { Microphone, PaperPlaneTilt, X, Play, ArrowCounterClockwise } from "@phosphor-icons/react";
import type { Role } from "../../lib/persistence";
import { useRecorder } from "../../lib/recorder";
import { playBlob, stopPlayback } from "../../lib/audio";

/**
 * Message box + mic. Mic behaviours (design handoff):
 * - hold to record, release to send, slide away to cancel;
 * - tap to start, tap DONE to stop (easier for unsteady hands, elder especially).
 * When text is present the mic becomes Send.
 */
export function ChatInput({ role, onSendVoice, onSendText, quote, onClearQuote }: {
  role: Role;
  onSendVoice: (blob: Blob | null, durationSec: number) => void;
  onSendText: (text: string) => void;
  quote?: string | null;
  onClearQuote?: () => void;
}) {
  const elder = role === "ammamma";
  const [text, setText] = useState("");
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
    setSlideCancel(p.hold && dist > 80);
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
    if (heldMs > 450 && rec.state === "recording") {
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
      <div className="bg-surface border-t-2 border-line rounded-t-[20px] px-5 py-5 text-center shrink-0">
        <div className="relative w-[76px] h-[76px] mx-auto flex items-center justify-center">
          <span aria-hidden className="ak-rec-ring absolute inset-0 rounded-full border-4 border-geru/50"
            style={{ transform: `scale(${1 + level * 0.45})`, opacity: 0.35 + level * 0.65 }} />
          <span className="w-14 h-14 rounded-full bg-geru text-paper flex items-center justify-center">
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
            <span key={i} className="w-[3.5px] rounded-full bg-geru inline-block"
              style={{ height: 6 + l * 28 }} />
          ))}
        </div>
        <div className="text-geru font-bold text-[20px] mt-1" aria-live="polite">
          0:{String(review ? review.dur : rec.secs).padStart(2, "0")} <span className="text-muted text-[15px]">/ 0:25</span>
        </div>
        {review && (
          <div className="flex items-center justify-center gap-5 mt-3">
            <button onClick={() => void playBlob("review", review.blob)}
              className="inline-flex items-center gap-2 font-bold text-maroon min-h-[48px]">
              <span className="w-11 h-11 rounded-full bg-maroon text-paper flex items-center justify-center"><Play size={20} weight="fill" /></span>
              {elder ? "వినండి" : "Play it back"}
            </button>
            <button onClick={() => { stopPlayback(); void rec.start(); }}
              className="inline-flex items-center gap-1.5 font-bold text-teal min-h-[48px] px-2">
              <ArrowCounterClockwise size={19} weight="bold" /> {elder ? "మళ్లీ చెప్పండి" : "Re-record"}
            </button>
          </div>
        )}
        <div className="flex gap-3 mt-4 max-w-md mx-auto">
          <button onClick={() => { stopPlayback(); autoSendRef.current = false; rec.cancel(); }}
            className="flex-1 bg-paper text-teal font-bold rounded-2xl py-3.5 min-h-[52px] border-2 border-line shadow-[0_4px_0_#EAD9BE] inline-flex items-center justify-center gap-1.5">
            <X size={18} weight="bold" /> {elder ? "ఆపండి · CANCEL" : "CANCEL"}
          </button>
          {rec.state === "recording" && (
            <button onClick={rec.stop} className="flex-[2] bg-forest text-paper font-bold rounded-2xl py-3.5 min-h-[52px] shadow-[0_4px_0_#083D27]">
              {elder ? "అయింది · DONE" : "DONE"}
            </button>
          )}
          {review && (
            <button onClick={() => { stopPlayback(); onSendVoice(review.blob, review.dur); rec.reset(); }}
              className="flex-[2] bg-forest text-paper font-bold rounded-2xl py-3.5 min-h-[52px] shadow-[0_4px_0_#083D27] inline-flex items-center justify-center gap-2">
              <PaperPlaneTilt size={18} weight="fill" /> {elder ? "పంపించండి · SEND" : "SEND VOICE NOTE"}
            </button>
          )}
        </div>
        {rec.state === "recording" && (
          <p className="text-muted text-[13px] mt-3">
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
        : "Mic permission is off. Allow the microphone in your browser, or send a demo note below.")
      : "";

  const micButton = (size: number, icon: number) => (
    <button
      onPointerDown={micDown} onPointerMove={micMove} onPointerUp={micUp} onPointerCancel={micUp}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={elder ? "మాట్లాడండి · Hold or tap and speak" : "Hold or tap to speak"}
      style={{ width: size, height: size, touchAction: "none" }}
      className="rounded-full bg-maroon text-paper shadow-[0_5px_0_#5C1F1A] inline-flex items-center justify-center shrink-0 select-none">
      <Microphone size={icon} weight="fill" />
    </button>
  );

  if (elder) {
    return (
      <div className="text-center py-4 shrink-0 px-4">
        {notice && <p className="text-geru font-semibold mb-2 text-[17px] leading-relaxed">{notice}</p>}
        {rec.state === "denied" && (
          <button onClick={() => { onSendVoice(null, 8); rec.reset(); }}
            className="mb-3 bg-[#FBEFD2] border-2 border-[#E9C98A] text-maroon font-bold rounded-2xl px-5 py-3 min-h-[52px] text-[17px]">
            డెమో నోట్ పంపించండి · Send demo note
          </button>
        )}
        {micButton(112, 54)}
        <div className="font-bold text-[20px] mt-2" lang="te">మాట్లాడండి · Tap and speak</div>
        <div className="text-muted text-[14px]">పట్టుకుని మాట్లాడినా సరే · Holding works too</div>
      </div>
    );
  }

  const hasText = text.trim().length > 0;
  return (
    <div className="shrink-0">
      {notice && (
        <div className="px-4 pb-1.5 flex items-center gap-3 flex-wrap">
          <p className="text-geru font-semibold text-sm">{notice}</p>
          {rec.state === "denied" && (
            <button onClick={() => { onSendVoice(null, 5); rec.reset(); }}
              className="text-[13px] font-bold bg-[#FBEFD2] border border-[#E9C98A] text-maroon rounded-full px-3 min-h-[44px]">
              Send demo note
            </button>
          )}
        </div>
      )}
      {quote && (
        <div className="mx-3.5 mb-1.5 flex items-center gap-2 bg-paper border-l-4 border-turmeric rounded-lg px-3 py-2 text-[13px] text-muted">
          <span className="flex-1 truncate" lang="te">{quote}</span>
          <button onClick={onClearQuote} aria-label="Clear quoted reply" className="min-w-[44px] min-h-[44px] flex items-center justify-center -my-2">
            <X size={16} weight="bold" />
          </button>
        </div>
      )}
      <div className="flex items-center gap-2.5 px-3.5 py-2.5">
        <div className="flex-1 bg-surface border-[1.5px] border-line rounded-full flex items-center">
          <input value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && hasText) { onSendText(text.trim()); setText(""); } }}
            placeholder="Message Ammamma…"
            className="flex-1 bg-transparent px-4 py-3.5 min-h-[52px] outline-none text-[15px] min-w-0" />
        </div>
        {hasText ? (
          <button aria-label="Send message"
            onClick={() => { onSendText(text.trim()); setText(""); }}
            className="w-[58px] h-[58px] rounded-full bg-forest text-paper shadow-[0_4px_0_#083D27] flex items-center justify-center shrink-0">
            <PaperPlaneTilt size={27} weight="fill" />
          </button>
        ) : micButton(58, 29)}
      </div>
    </div>
  );
}
