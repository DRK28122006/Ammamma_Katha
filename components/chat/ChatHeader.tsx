"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, DotsThreeVertical, CaretLeft, ShieldCheck, House } from "@phosphor-icons/react";
import { CartoonAvatar } from "../design/Identity";

/**
 * Child-view header. No Live/Demo text label here: that state is the tiny
 * bindi dot in the bottom area of the chat screen (see ChatScreen), with
 * the small demo switch-view button beside it. `live`/`onSwitchView` are
 * still accepted so existing callers keep working.
 *
 * Many-relatives integration (all optional, defaults = today's Ammamma
 * chat, so existing callers are untouched):
 * - `title` / `subtitle` / `avatar`: who this chat is with.
 * - `onBack` / `backLabel`: where the back arrow goes (default welcome).
 * - `chatListSlot`: rendered as a full-width row directly under the
 *   header — drop a relatives chat-list / switcher here. It sits above
 *   the daily prompt and pinned banner, outside the message scroller.
 */
export function ChatHeader({ onSearch, searching, onSafety, title = "Ammamma", subtitle = "Telugu", avatar, onBack, backLabel = "Back to welcome", chatListSlot }: {
  onSearch: () => void;
  searching: boolean;
  /** @deprecated live/demo state is shown by the bindi dot, not header text */
  live?: boolean | null;
  /** @deprecated demo switch-view is the tiny button beside the bindi dot */
  onSwitchView?: () => void;
  onSafety: () => void;
  /** Chat partner's name. Default "Ammamma". */
  title?: string;
  /** Line under the name, e.g. "Grandmother · Telugu". */
  subtitle?: string;
  /** Custom avatar node; defaults to the Ammamma cartoon avatar. */
  avatar?: React.ReactNode;
  /** Back-arrow action; defaults to the welcome screen. */
  onBack?: () => void;
  backLabel?: string;
  /** Relatives chat-list / switcher row, under the header. */
  chatListSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest("[data-ak-menu-toggle]")) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);
  const iconBtn = "w-12 h-12 rounded-full bg-white flex items-center justify-center shrink-0 transition hover:bg-peach/60 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50";
  return (
    <>
      <header className="ak-chat-header px-3 min-[400px]:px-4 sm:px-5 pt-1.5 pb-1 flex items-center gap-1.5 min-[400px]:gap-2 shrink-0 relative w-full min-w-0">
        <button onClick={() => (onBack ? onBack() : router.push("/"))} aria-label={backLabel} className={iconBtn}><CaretLeft size={22} weight="bold" /></button>
        <span className="ak-header-avatar rounded-full bg-peach p-[2px] ring-2 ring-maroon/30 shrink-0">
          {avatar ?? <CartoonAvatar role="ammamma" size={44} />}
        </span>
        <div className="flex-1 min-w-0">
          <div className="truncate text-[19px] sm:text-[20px] font-extrabold leading-[1.25] text-maroon">{title}</div>
          <div className="ak-header-sub truncate text-[12px] min-[400px]:text-[13px] font-medium text-ink leading-[1.3]">{subtitle}</div>
        </div>
        <button onClick={onSearch} aria-label={searching ? "Close search" : "Search messages"} aria-pressed={searching}
          className={`${iconBtn} ${searching ? "bg-peach text-maroon" : ""}`}>
          <MagnifyingGlass size={22} weight="bold" />
        </button>
        <button data-ak-menu-toggle onClick={() => setMenu(!menu)} aria-label="More options" aria-expanded={menu} className={iconBtn}>
          <DotsThreeVertical size={22} weight="bold" />
        </button>
        {menu && (
          <div ref={menuRef} className="absolute right-[12px] sm:right-[20px] top-full mt-1 bg-white text-ink rounded-[18px] border border-line shadow-lg py-2 w-[min(256px,calc(100vw-24px))] z-30">
            <button onClick={() => { setMenu(false); onSafety(); }}
              className="w-full text-left px-4 py-3 min-h-[56px] font-semibold inline-flex items-center gap-2.5 hover:bg-paper active:bg-peach/60">
              <ShieldCheck size={18} weight="fill" /> Safety
            </button>
            <button onClick={() => router.push("/")}
              className="w-full text-left px-4 py-3 min-h-[56px] font-semibold inline-flex items-center gap-2.5 hover:bg-paper active:bg-peach/60">
              <House size={18} weight="fill" /> Welcome
            </button>
          </div>
        )}
      </header>
      {chatListSlot && (
        <div className="shrink-0 px-4 sm:px-5 pb-1">{chatListSlot}</div>
      )}
    </>
  );
}
