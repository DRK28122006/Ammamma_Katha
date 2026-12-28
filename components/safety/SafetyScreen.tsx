"use client";
import { useEffect, useState } from "react";
import { LockKey, SpeakerHigh, Warning, DownloadSimple, Trash, ArrowCounterClockwise, ArrowsLeftRight } from "@phosphor-icons/react";
import { BorderBand } from "../design/Identity";
import { clearPairing, createPairCode, getSyncStatus, joinPairCode, subscribeSyncStatus, type SyncStatus } from "../../lib/sync";

export function SafetyScreen({ exportData, sharing, onToggleSharing, onDeleteAll, onResetDemo }: {
  exportData: unknown;
  sharing: boolean;
  onToggleSharing: () => void;
  onDeleteAll: () => void;
  onResetDemo: () => void;
}) {
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");
  useEffect(() => subscribeSyncStatus(setSync), []);
  function exportChat() {
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ammamma-chat-export.json";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const rows = [
    { icon: LockKey, color: "bg-maroon", title: "Only you two", body: "Private pair. No strangers, no public feed. Voice notes go to Sarvam only to transcribe, translate and speak — recordings stay labelled, never cloned." },
    { icon: SpeakerHigh, color: "bg-indigo", title: "Real voice vs App voice", body: "Her recordings are labelled. Translated speech is marked App voice. No voice cloning." },
    { icon: Warning, color: "bg-maroon", title: "జాగ్రత్త · Careful", body: "If anyone asks for money or an OTP, ask family first. We will never ask." },
  ];

  return (
    <div className="w-full">
      <BorderBand compact />
      <div className="ak-col ak-col--wide px-4 sm:px-5 pt-3 pb-8 flex flex-col gap-3.5">
      <h2 className="text-[27px] font-extrabold leading-[1.3] text-maroon">Safety</h2>
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <div key={r.title} className="flex gap-3.5 bg-white rounded-[18px] px-4 py-4">
          <span className={`w-12 h-12 rounded-full ${r.color} flex items-center justify-center shrink-0`}>
            <r.icon size={22} weight="fill" color="#ffffff" />
          </span>
          <div>
            <b className="text-[18px] font-extrabold leading-[1.42]">{r.title}</b>
            <p className="text-muted text-[14px] font-medium leading-[1.42] mt-0.5">{r.body}</p>
          </div>
        </div>
      ))}
      </div>
      <div className="flex justify-between items-center gap-4 bg-white rounded-[18px] px-4 py-4">
        <div>
          <b className="text-[18px] font-extrabold leading-[1.42]">Share stories outside the pair</b>
          <p className="text-muted text-[14px] font-medium leading-[1.42] mt-0.5">{sharing ? "On · Ammamma approved" : "Off · only Ammamma can turn this on, in her view"}</p>
        </div>
        <button onClick={onToggleSharing} aria-label={`Share stories outside the pair, currently ${sharing ? "on" : "off"}`}
          className={`w-[76px] h-[56px] rounded-full relative shrink-0 transition-colors ${sharing ? "bg-forest" : "bg-line"}`}>
          <span className={`absolute top-[6px] w-[44px] h-[44px] rounded-full bg-white transition-all ${sharing ? "left-[26px]" : "left-[6px]"}`} />
        </button>
      </div>
      <section aria-label="Two-device sync" className="bg-white rounded-[18px] px-4 py-4 flex flex-col gap-3">
        <div className="flex gap-4">
          <span className="w-12 h-12 rounded-full bg-forest flex items-center justify-center shrink-0">
            <ArrowsLeftRight size={22} weight="fill" color="#ffffff" />
          </span>
          <div>
            <b className="text-[18px] font-extrabold leading-[1.42]">Two phones, one chat</b>
            <p className="text-muted text-[14px] font-medium leading-[1.42] mt-0.5" role="status">
              {sync ? sync.message : "Checking sync…"}
            </p>
            {sync?.pairCode && (
              <p className="text-[16px] font-extrabold tracking-[0.18em] mt-1" aria-label={`Your pair code ${sync.pairCode}`}>
                {sync.pairCode}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={!sync?.configured} onClick={() => { createPairCode(); setCodeError(""); }}
            className="flex-1 min-w-[150px] bg-forest disabled:opacity-40 text-white font-bold text-[15px] rounded-[16px] px-4 min-h-[56px]">
            Create pair code
          </button>
          {sync?.pairCode && (
            <button onClick={() => { clearPairing(); setCodeError(""); }}
              className="bg-white text-maroon font-bold text-[15px] rounded-[16px] px-4 min-h-[56px] border-2 border-maroon">
              Unpair
            </button>
          )}
        </div>
        <label className="text-[14px] font-bold" htmlFor="pair-code-input">Enter code from the other phone</label>
        <div className="flex gap-2">
          <input id="pair-code-input" value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX" autoComplete="off" autoCapitalize="characters"
            className="flex-1 min-w-0 bg-paper border-2 border-line rounded-[16px] px-4 min-h-[56px] text-[16px] font-bold tracking-[0.14em] outline-none focus:border-forest" />
          <button disabled={!sync?.configured} onClick={() => { const err = joinPairCode(codeInput); if (!err) setCodeError("Code accepted — waiting for the other phone to appear. If nothing arrives in a minute, check the code."); setCodeError(err ?? ""); if (!err) setCodeInput(""); }}
            className="bg-maroon disabled:opacity-40 text-white font-bold text-[15px] rounded-[16px] px-5 min-h-[56px] shrink-0">
            Join
          </button>
        </div>
        {codeError && <p className="text-maroon text-[14px] font-bold leading-[1.42]" role="alert">{codeError}</p>}
        {!sync?.configured && (
          <p className="text-muted text-[13px] font-medium leading-[1.42]">
            Two-phone sync is off in this build — pairing is disabled here. This chat stays on this device, except voice/text sent to Sarvam for transcription and translation when live.
          </p>
        )}
      </section>
      <button onClick={exportChat}
        className="w-full bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest inline-flex items-center justify-center gap-2">
        <DownloadSimple size={20} weight="bold" /> EXPORT CHAT
      </button>
      <button onClick={onResetDemo}
        className="w-full bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest inline-flex items-center justify-center gap-2">
        <ArrowCounterClockwise size={20} weight="bold" /> RESET TO SAMPLE
      </button>
      <button onClick={() => { if (window.confirm("Delete all messages and progress?")) onDeleteAll(); }}
        className="w-full bg-white text-maroon font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-maroon inline-flex items-center justify-center gap-2">
        <Trash size={20} weight="bold" /> DELETE ALL
      </button>
      </div>
    </div>
  );
}
