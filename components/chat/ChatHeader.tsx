"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, DotsThreeVertical, CaretLeft, ShieldCheck, House } from "@phosphor-icons/react";
import { CartoonAvatar } from "../design/Identity";

/**
 * Child-view header. No Live/Demo text label here: that state is the tiny
 * bindi dot in the bottom area of the chat screen (see ChatScreen), with
 * the small demo switch-view button beside it. `live`/`onSwitchView` are
 * still accepted so existing callers keep working.
 */
export function ChatHeader({ onSearch, searching, onSafety }: {
  onSearch: () => void;
  searching: boolean;
  /** @deprecated live/demo state is shown by the bindi dot, not header text */
  live?: boolean | null;
  /** @deprecated demo switch-view is the tiny button beside the bindi dot */
  onSwitchView?: () => void;
  onSafety: () => void;
}) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const iconBtn = "w-[44px] h-[44px] sm:w-[48px] sm:h-[48px] rounded-[24px] bg-white flex items-center justify-center shrink-0 transition hover:bg-peach/60 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50";
  return (
    <header className="ak-chat-header px-[12px] sm:px-[20px] pt-[8px] pb-[4px] flex items-center gap-[6px] sm:gap-[8px] shrink-0 relative w-full min-w-0">
      <button onClick={() => router.push("/")} aria-label="Back to welcome" className={iconBtn}><CaretLeft size={22} weight="bold" /></button>
      <span className="ak-header-avatar rounded-full bg-peach p-[2px] ring-2 ring-maroon/30 shrink-0">
        <CartoonAvatar role="ammamma" size={48} />
      </span>
      <div className="flex-1 min-w-0">
        <div className="truncate text-[20px] sm:text-[22px] font-extrabold leading-[1.42] text-maroon">Ammamma</div>
        <div className="truncate text-[13px] sm:text-[14px] font-medium text-ink leading-[1.42]">Grandmother · Telugu</div>
      </div>
      <button onClick={onSearch} aria-label="Search messages" aria-pressed={searching}
        className={`${iconBtn} ${searching ? "bg-peach text-maroon" : ""}`}>
        <MagnifyingGlass size={22} weight="bold" />
      </button>
      <button onClick={() => setMenu(!menu)} aria-label="More options" aria-expanded={menu} className={iconBtn}>
        <DotsThreeVertical size={22} weight="bold" />
      </button>
      {menu && (
        <div className="absolute right-[12px] sm:right-[20px] top-full mt-1 bg-white text-ink rounded-[18px] border border-line shadow-lg py-2 w-[min(256px,calc(100vw-24px))] z-20">
          <button onClick={() => { setMenu(false); onSafety(); }}
            className="w-full text-left px-4 py-3 min-h-[48px] font-semibold inline-flex items-center gap-2.5 hover:bg-paper active:bg-peach/60">
            <ShieldCheck size={18} weight="fill" /> Safety &amp; sharing
          </button>
          <button onClick={() => router.push("/")}
            className="w-full text-left px-4 py-3 min-h-[48px] font-semibold inline-flex items-center gap-2.5 hover:bg-paper active:bg-peach/60">
            <House size={18} weight="fill" /> Welcome screen
          </button>
        </div>
      )}
    </header>
  );
}
