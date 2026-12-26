"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, DotsThreeVertical, CaretLeft, ArrowsLeftRight, ShieldCheck, House } from "@phosphor-icons/react";

export function ChatHeader({ onSearch, searching, live, onSwitchView, onSafety }: {
  onSearch: () => void;
  searching: boolean;
  live: boolean | null;
  onSwitchView: () => void;
  onSafety: () => void;
}) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  return (
    <header className="bg-maroon text-paper px-4 py-3.5 flex items-center gap-3 shrink-0 relative">
      <button onClick={() => router.push("/")} aria-label="Back to welcome"><CaretLeft size={24} weight="bold" /></button>
      <div className="w-11 h-11 rounded-t-[22px] rounded-b-xl bg-[#FBE3C2] border-2 border-[#F3C26B] flex items-center justify-center text-maroon font-bold text-lg shrink-0" lang="te">
        అ
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[19px] font-bold leading-tight">Ammamma</div>
        <div className="text-[13px] opacity-85">Grandmother · Telugu</div>
      </div>
      <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 ${live ? "bg-teal text-paper" : "bg-[#F3C26B] text-maroon"}`}>
        {live === null ? "…" : live ? "LIVE · Sarvam" : "DEMO"}
      </span>
      <button onClick={onSearch} aria-label="Search messages" className={searching ? "opacity-60" : ""}>
        <MagnifyingGlass size={23} weight="bold" />
      </button>
      <button onClick={() => setMenu(!menu)} aria-label="More options">
        <DotsThreeVertical size={23} weight="bold" />
      </button>
      {menu && (
        <div className="absolute right-3 top-full mt-1 bg-surface text-ink rounded-2xl border border-line shadow-lg py-2 w-60 z-20">
          <button onClick={() => { setMenu(false); onSwitchView(); }}
            className="w-full text-left px-4 py-2.5 font-semibold inline-flex items-center gap-2.5 hover:bg-paper">
            <ArrowsLeftRight size={18} weight="bold" /> Switch to Ammamma view (demo)
          </button>
          <button onClick={() => { setMenu(false); onSafety(); }}
            className="w-full text-left px-4 py-2.5 font-semibold inline-flex items-center gap-2.5 hover:bg-paper">
            <ShieldCheck size={18} weight="fill" /> Safety &amp; sharing
          </button>
          <button onClick={() => router.push("/")}
            className="w-full text-left px-4 py-2.5 font-semibold inline-flex items-center gap-2.5 hover:bg-paper">
            <House size={18} weight="fill" /> Welcome screen
          </button>
        </div>
      )}
    </header>
  );
}
