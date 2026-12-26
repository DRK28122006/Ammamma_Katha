"use client";

import { useState } from "react";
import { Microphone, PaperPlaneTilt, X, Play, ArrowCounterClockwise } from "@phosphor-icons/react";
import type { Role } from "../../lib/persistence";
import { useRecorder } from "../../lib/recorder";
import { playBlob, stopPlayback } from "../../lib/audio";

export function ChatInput({ role, onSendVoice, onSendText, quote, onClearQuote }: {
  role: Role;
  onSendVoice: (blob: Blob | null, durationSec: number) => void;
  onSendText: (text: string) => void;
  quote?: string | null;
  onClearQuote?: () => void;
}) {
  const elder = role === "ammamma";
  const [text, setText] = useState("");
  const rec = useRecorder(25);

  if (rec.state === "recording" || rec.state === "review") {
    const review = rec.state === "review" ? rec.review : null;
    return (
      <div className="bg-surface border-t-2 border-line rounded-t-[20px] px-5 py-5 text-center shrink-0">
        <div className="w-3.5 h-3.5 rounded-full bg-geru mx-auto animate-pulse" />
        <div className={`font-bold mt-2 ${elder ? "text-[22px]" : "text-[19px]"}`} lang={elder ? "te" : "en"}>
          {review
            ? (elder ? "వినండి, తర్వాత పంపించండి" : "Listen, then send")
            : (elder ? "మనవడు వింటున్నాడు…" : "Ammamma is listening…")}
        </div>
        <div className="flex items-center justify-center gap-[3px] h-9 mt-3" aria-hidden>
          {(rec.levels.length ? rec.levels : [0.2]).map((l, i) => (
            <span key={i} className="w-[3.5px] rounded-full bg-geru inline-block"
              style={{ height: 6 + l * 28 }} />
          ))}
        </div>
        <div className="text-geru font-bold text-[20px] mt-1">
          0:{String(review ? review.dur : rec.secs).padStart(2, "0")} <span className="text-muted text-[15px]">/ 0:25</span>
        </div>
        {review && (
          <div className="flex items-center justify-center gap-5 mt-3">
            <button onClick={() => void playBlob("review", review.blob)}
              className="inline-flex items-center gap-2 font-bold text-maroon">
              <span className="w-11 h-11 rounded-full bg-maroon text-paper flex items-center justify-center"><Play size={20} weight="fill" /></span>
              {elder ? "వినండి" : "Play it back"}
            </button>
            <button onClick={() => { stopPlayback(); void rec.start(); }}
              className="inline-flex items-center gap-1.5 font-bold text-teal">
              <ArrowCounterClockwise size={19} weight="bold" /> {elder ? "మళ్లీ చెప్పండి" : "Re-record"}
            </button>
          </div>
        )}
        <div className="flex gap-3 mt-4 max-w-md mx-auto">
          <button onClick={() => { stopPlayback(); rec.cancel(); }}
            className="flex-1 bg-paper text-teal font-bold rounded-2xl py-3.5 border-2 border-line shadow-[0_4px_0_#EAD9BE] inline-flex items-center justify-center gap-1.5">
            <X size={18} weight="bold" /> {elder ? "ఆపండి" : "CANCEL"}
          </button>
          {rec.state === "recording" && (
            <button onClick={rec.stop} className="flex-[2] bg-maroon text-paper font-bold rounded-2xl py-3.5 shadow-[0_4px_0_#5C1F1A]">
              {elder ? "అయింది · DONE" : "DONE"}
            </button>
          )}
          {review && (
            <button onClick={() => { stopPlayback(); onSendVoice(review.blob, review.dur); rec.reset(); }}
              className="flex-[2] bg-maroon text-paper font-bold rounded-2xl py-3.5 shadow-[0_4px_0_#5C1F1A] inline-flex items-center justify-center gap-2">
              <PaperPlaneTilt size={18} weight="fill" /> {elder ? "పంపించండి · SEND" : "SEND VOICE NOTE"}
            </button>
          )}
        </div>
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

  if (elder) {
    return (
      <div className="text-center py-4 shrink-0 px-4">
        {notice && <p className="text-geru font-semibold mb-2 text-[17px] leading-relaxed">{notice}</p>}
        {rec.state === "denied" && (
          <button onClick={() => { onSendVoice(null, 8); rec.reset(); }}
            className="mb-3 bg-[#FBEFD2] border-2 border-[#E9C98A] text-maroon font-bold rounded-2xl px-5 py-3 text-[17px]">
            డెమో నోట్ పంపించండి · Send demo note
          </button>
        )}
        <button onClick={() => void rec.start()} aria-label="Tap and speak"
          className="w-[92px] h-[92px] rounded-full bg-maroon text-paper shadow-[0_5px_0_#5C1F1A] inline-flex items-center justify-center">
          <Microphone size={46} weight="fill" />
        </button>
        <div className="font-bold text-[20px] mt-2">మాట్లాడండి · Tap and speak</div>
      </div>
    );
  }

  return (
    <div className="shrink-0">
      {notice && (
        <div className="px-4 pb-1.5 flex items-center gap-3 flex-wrap">
          <p className="text-geru font-semibold text-sm">{notice}</p>
          {rec.state === "denied" && (
            <button onClick={() => { onSendVoice(null, 5); rec.reset(); }}
              className="text-[13px] font-bold bg-[#FBEFD2] border border-[#E9C98A] text-maroon rounded-full px-3 py-1">
              Send demo note
            </button>
          )}
        </div>
      )}
      {quote && (
        <div className="mx-3.5 mb-1.5 flex items-center gap-2 bg-paper border-l-4 border-turmeric rounded-lg px-3 py-2 text-[13px] text-muted">
          <span className="flex-1 truncate" lang="te">{quote}</span>
          <button onClick={onClearQuote} aria-label="Clear quoted reply"><X size={15} weight="bold" /></button>
        </div>
      )}
      <div className="flex items-center gap-2.5 px-3.5 py-2.5">
        <div className="flex-1 bg-surface border-[1.5px] border-line rounded-full flex items-center pr-2">
          <input value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) { onSendText(text.trim()); setText(""); } }}
            placeholder="Message Ammamma…"
            className="flex-1 bg-transparent px-4 py-3.5 outline-none text-[15px] min-w-0" />
          {text.trim() && (
            <button aria-label="Send message" onClick={() => { onSendText(text.trim()); setText(""); }}
              className="text-teal p-1.5"><PaperPlaneTilt size={22} weight="fill" /></button>
          )}
        </div>
        <button onClick={() => void rec.start()} aria-label="Tap to speak"
          className="w-[58px] h-[58px] rounded-full bg-maroon text-paper shadow-[0_4px_0_#5C1F1A] flex items-center justify-center shrink-0">
          <Microphone size={29} weight="fill" />
        </button>
      </div>
    </div>
  );
}
