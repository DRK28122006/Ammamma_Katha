"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import type { Message } from "../../lib/persistence";
import { ChatHeader } from "./ChatHeader";
import { ChatMessages, PinnedBanner, MAX_PINNED_MESSAGES, type BubbleHandlers, type JumpRequest } from "./ChatMessages";
import { ChatInput } from "./ChatInput";
import { BorderBand, LiveBindi, SwitchViewButton } from "../design/Identity";
import { DailyPrompt, type DailyPromptData } from "../onboarding/DailyPrompt";

// Topic chips are gone; new notes still file under the default thread so
// story-chapter grouping keeps working exactly as before.
const DEFAULT_THREAD = "Childhood home";

export function ChatScreen({ messages, live, banner, dropKey = 0, onSendVoice, onSendText, handlers, onSwitchView, onSafety, headerExtra, onAi, chatListSlot, chatTitle, chatSubtitle, chatAvatar, onBack }: {
  messages: Message[];
  live: boolean | null;
  banner: string;
  dropKey?: number;
  onSendVoice: (blob: Blob | null, durationSec: number, thread: string, quote?: Message | null) => void;
  onSendText: (text: string, thread: string, quote?: Message | null) => void;
  handlers: BubbleHandlers;
  onSwitchView: () => void;
  onSafety: () => void;
  /** Rendered under garland+header (daily prompt row) so garland is always at the very top. */
  headerExtra?: React.ReactNode;
  /** AI Ammamma entry, rendered in the bindi row (never squeezes the daily prompt). */
  onAi?: () => void;
  /** Many-relatives integration (optional; omit for today's single chat):
   *  relatives chat-list / switcher row under the header. */
  chatListSlot?: React.ReactNode;
  /** Chat partner name/subtitle/avatar/back for a relative's chat. */
  chatTitle?: string;
  chatSubtitle?: string;
  chatAvatar?: React.ReactNode;
  onBack?: () => void;
}) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [quote, setQuote] = useState<Message | null>(null);
  const [ask, setAsk] = useState<DailyPromptData | null>(null);
  const [jumpTo, setJumpTo] = useState<JumpRequest | null>(null);
  const [pinLimit, setPinLimit] = useState(false);
  const pinLimitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onReply = useCallback((m: Message) => setQuote(m), []);
  const stableHandlers = useMemo(() => ({ ...handlers, onReply }), [handlers, onReply]);

  const pinned = useMemo(() => messages.filter((m) => m.pinned), [messages]);
  const trimmedQuery = query.trim().replace(/\s+/g, " ");
  const shown = useMemo(() => {
    if (!trimmedQuery) return messages;
    const words = trimmedQuery.toLowerCase().split(" ");
    return messages.filter((m) => {
      const haystack = [
        m.transcript, m.translation, m.quotedText ?? "",
        m.sender === "ammamma" ? "ammamma" : "you grandson",
        m.lessonDone ? `${m.lesson?.word ?? ""} ${m.lesson?.meaning ?? ""}` : "",
      ].join(" ").toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }, [messages, trimmedQuery]);

  const closeSearch = useCallback(() => { setSearching(false); setQuery(""); }, []);

  const chatIdentity = `${chatTitle ?? ""}|${chatSubtitle ?? ""}`;
  const prevChatIdentity = useRef(chatIdentity);
  useEffect(() => {
    if (prevChatIdentity.current === chatIdentity) return;
    prevChatIdentity.current = chatIdentity;
    setSearching(false);
    setQuery("");
    setQuote(null);
    setAsk(null);
    setJumpTo(null);
    setPinLimit(false);
  }, [chatIdentity]);

  // A new search starts at the first (oldest) match, not wherever the
  // previous scroll position happened to land in the filtered list.
  const scrollerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (trimmedQuery) scrollerRef.current?.scrollTo({ top: 0 });
  }, [trimmedQuery]);

  // Jump from the docked pin banner: clear any search first so the
  // target message is actually in the list, then scroll + highlight.
  const jumpToMessage = useCallback((m: Message) => {
    setSearching(false);
    setQuery("");
    setJumpTo((prev) => ({ id: m.id, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const showPinLimit = useCallback(() => {
    setPinLimit(true);
    if (pinLimitTimer.current) clearTimeout(pinLimitTimer.current);
    pinLimitTimer.current = setTimeout(() => setPinLimit(false), 4000);
  }, []);
  useEffect(() => () => { if (pinLimitTimer.current) clearTimeout(pinLimitTimer.current); }, []);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <BorderBand dropKey={dropKey} compact />
      <ChatHeader onSearch={() => { if (searching) closeSearch(); else setSearching(true); }} searching={searching}
        onSafety={onSafety} title={chatTitle} subtitle={chatSubtitle} avatar={chatAvatar}
        onBack={onBack} backLabel={onBack ? "Back to chats" : undefined}
        chatListSlot={chatListSlot} />
      {headerExtra ?? (!ask && <div className="ak-daily-wrap shrink-0"><DailyPrompt compact audience="grandchild" className="mx-4 sm:mx-5 mt-1 mb-1.5" onAnswerVoice={(prompt) => setAsk(prompt)} /></div>)}
      {/* Pinned banner: docked here, OUTSIDE the message scroller, so it
          stays put while messages scroll under it. Slim one-line bar;
          tap cycles the pins, list button opens jump/unpin sheet. */}
      {pinned.length > 0 && (
        <PinnedBanner pinned={pinned} viewer="grandchild"
          onJump={jumpToMessage}
          onUnpin={handlers.onPin}
          className="mx-4 sm:mx-5 mb-1.5" />
      )}
      {pinLimit && (
        <p role="status" className="mx-4 sm:mx-5 mb-1.5 flex shrink-0 items-center gap-2 rounded-[16px] bg-maroon py-1 pl-4 pr-1 text-[14px] font-bold leading-[1.4] text-white">
          <span className="min-w-0 flex-1">Pin limit ({MAX_PINNED_MESSAGES}). Unpin one first.</span>
          <button type="button" onClick={() => setPinLimit(false)} aria-label="Dismiss pin limit notice"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full active:scale-95">
            <X size={17} weight="bold" aria-hidden />
          </button>
        </p>
      )}
      {banner && (
        <div className="bg-peach text-maroon font-bold text-[14px] px-4 py-2 text-center mx-4 sm:mx-5 mt-1 mb-1.5 shrink-0 rounded-[16px]">{banner}</div>
      )}
      {searching && (
        <div className="px-4 sm:px-5 pt-2 shrink-0">
          <div className="flex items-center gap-1 rounded-full border-2 border-line bg-white pl-4 pr-1 transition focus-within:border-forest">
            <input autoFocus aria-label="Search messages" value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { if (query) setQuery(""); else closeSearch(); } }}
              onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
              placeholder="Search messages…"
              enterKeyHint="search" autoComplete="off"
              className="min-h-[56px] min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted" />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search text"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-maroon transition hover:bg-peach/60 active:scale-95">
                <X size={19} weight="bold" aria-hidden />
              </button>
            ) : (
              <button type="button" onClick={closeSearch}
                className="min-h-[56px] shrink-0 px-3 text-[14px] font-extrabold text-maroon active:opacity-70">
                Cancel
              </button>
            )}
          </div>
          <p className="text-muted text-sm px-1 flex min-h-[40px] flex-wrap items-center gap-x-2" role="status" aria-live="polite">
            {trimmedQuery
              ? (shown.length === 0
                ? <>No matches</>
                : <>{shown.length} match{shown.length === 1 ? "" : "es"}</>)
              : null}
            {trimmedQuery && (
              <button type="button" onClick={closeSearch} className="font-extrabold text-maroon underline min-h-[48px] px-1">Show all</button>
            )}
          </p>
        </div>
      )}
      <div ref={scrollerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-2 pb-2 [scroll-padding-bottom:128px]">
        <ChatMessages messages={shown} viewer="grandchild"
          handlers={stableHandlers}
          jumpTo={jumpTo}
          hidePinnedBanner
          onPinLimit={showPinLimit}
          emptyTitle={trimmedQuery ? "No matches." : undefined}
          emptyActionLabel={trimmedQuery ? "Show all" : undefined}
          onEmptyAction={trimmedQuery ? closeSearch : undefined} />
      </div>
      {ask && (
        <div className="mx-4 sm:mx-5 mb-1 flex items-center gap-2 rounded-[16px] border-l-4 border-golddeep bg-peach/70 px-3.5 py-2" role="status">
          <span className="min-w-0 flex-1 text-[14px] font-bold leading-[1.35]">Ask: {ask.english}<span lang="te" className="block font-semibold text-ink">{ask.telugu}</span></span>
          <button type="button" onClick={() => setAsk(null)} aria-label="Cancel asking today's question" className="min-h-[56px] px-2 font-extrabold text-maroon">Cancel</button>
        </div>
      )}
      {/* Bottom area: bindi + word carries live/demo state (words in its
          title/aria), tiny uno-reverse demo switch beside it. */}
      <div className="ak-bidi-row flex min-h-[56px] shrink-0 flex-nowrap items-center gap-1.5 px-3 sm:px-5 py-0.5">
        {onAi && (
          <button onClick={onAi}
            className="inline-flex min-h-[56px] shrink-0 items-center whitespace-nowrap rounded-full border-2 border-indigo bg-white px-3 sm:px-4 text-[14px] sm:text-[15px] font-extrabold leading-[1.2] text-indigo active:scale-95"
            aria-label="No Ammamma to talk to? Chat with AI Ammamma, an AI character">
            AI · not real
          </button>
        )}
        <span className="flex-1" />
        <span className="lg:hidden inline-flex"><LiveBindi live={live} showLabel /></span>
        <span className="lg:hidden inline-flex"><SwitchViewButton onClick={onSwitchView} label="Switch to Ammamma view" text="Ammamma ›" /></span>
      </div>
      <ChatInput role="grandchild"
        quote={quote ? ((quote.sender === "ammamma" ? quote.translation || quote.transcript : quote.transcript || quote.translation)).slice(0, 70) : null}
        quoteLabel={quote ? (quote.sender === "ammamma" ? "Reply to Ammamma" : "Reply to you") : null}
        onClearQuote={() => setQuote(null)}
        onSendVoice={(blob, dur) => { onSendVoice(blob, dur, ask?.thread ?? DEFAULT_THREAD, quote); setQuote(null); setAsk(null); }}
        onSendText={(text) => { onSendText(text, ask?.thread ?? DEFAULT_THREAD, quote); setQuote(null); setAsk(null); }} />
    </div>
  );
}
