"use client";

import { LockKey, SpeakerHigh, Warning, DownloadSimple, Trash, ArrowCounterClockwise } from "@phosphor-icons/react";
import { BorderBand } from "../design/Identity";

export function SafetyScreen({ exportData, sharing, onToggleSharing, onDeleteAll, onResetDemo }: {
  exportData: unknown;
  sharing: boolean;
  onToggleSharing: () => void;
  onDeleteAll: () => void;
  onResetDemo: () => void;
}) {
  function exportChat() {
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ammamma-chat-export.json";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const rows = [
    { icon: LockKey, color: "bg-maroon", title: "Only you two", body: "Private pair. No strangers, no public feed." },
    { icon: SpeakerHigh, color: "bg-indigo", title: "Real voice vs App voice", body: "Her recordings are labelled. Translated speech is marked App voice. No voice cloning." },
    { icon: Warning, color: "bg-geru", title: "జాగ్రత్త · Careful", body: "If anyone asks for money or an OTP, ask family first. We will never ask." },
  ];

  return (
    <div className="w-full">
      <BorderBand compact />
      <div className="px-6 py-6 max-w-2xl mx-auto w-full">
      <h2 className="text-[30px] font-bold text-maroon">Safety</h2>
      {rows.map((r) => (
        <div key={r.title} className="flex gap-4 py-5 border-b-2 border-line">
          <span className={`w-14 h-14 rounded-full ${r.color} flex items-center justify-center shrink-0 shadow-[0_4px_0_rgba(46,33,24,.25)]`}>
            <r.icon size={27} weight="fill" color="#FFF6E3" />
          </span>
          <div>
            <b className="text-[18px]">{r.title}</b>
            <p className="text-muted text-[15px] leading-relaxed mt-1">{r.body}</p>
          </div>
        </div>
      ))}
      <div className="flex justify-between items-center py-5 gap-4">
        <div>
          <b className="text-[17px]">Share stories outside the pair</b>
          <p className="text-muted text-[14px] mt-0.5">{sharing ? "On · Ammamma approved" : "Off · only Ammamma can turn this on, in her view"}</p>
        </div>
        <button onClick={onToggleSharing} aria-label={`Share stories outside the pair, currently ${sharing ? "on" : "off"}`}
          className={`w-[64px] h-[44px] rounded-full relative shrink-0 transition-colors ${sharing ? "bg-forest" : "bg-line"}`}>
          <span className={`absolute top-[5px] w-[34px] h-[34px] rounded-full bg-surface transition-all ${sharing ? "left-[25px]" : "left-[5px]"}`} />
        </button>
      </div>
      <button onClick={exportChat}
        className="w-full bg-paper text-teal font-bold rounded-2xl py-3.5 min-h-[52px] border-2 border-line shadow-[0_4px_0_#EAD9BE] inline-flex items-center justify-center gap-2">
        <DownloadSimple size={19} weight="bold" /> EXPORT CHAT
      </button>
      <button onClick={onResetDemo}
        className="mt-3 w-full bg-paper text-teal font-bold rounded-2xl py-3.5 min-h-[52px] border-2 border-line shadow-[0_4px_0_#EAD9BE] inline-flex items-center justify-center gap-2">
        <ArrowCounterClockwise size={19} weight="bold" /> RESET DEMO
      </button>
      <button onClick={() => { if (window.confirm("Delete all messages and progress?")) onDeleteAll(); }}
        className="mt-3 w-full bg-paper text-geru font-bold rounded-2xl py-3.5 min-h-[52px] border-2 border-[#E5B8AC] shadow-[0_4px_0_#E5B8AC] inline-flex items-center justify-center gap-2">
        <Trash size={19} weight="bold" /> DELETE ALL
      </button>
      </div>
    </div>
  );
}
