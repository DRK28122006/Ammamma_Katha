"use client";

import { useCallback, useMemo, useState } from "react";
import type { Message } from "../../lib/persistence";
import { ChatHeader } from "./ChatHeader";
import { ChatMessages, type BubbleHandlers } from "./ChatMessages";
import { ChatInput } from "./ChatInput";
import { BorderBand, LiveBindi, SwitchViewButton } from "../design/Identity";
import { DailyPrompt, type DailyPromptData } from "../onboarding/DailyPrompt";

// Topic chips are gone; new notes still file under the default thread so
// story-chapter grouping keeps working exactly as before.
const DEFAULT_THREAD = "Childhood home";

export function ChatScreen({ messages, live, banner, dropKey = 0, onSendVoice, onSendText, handlers, onSwitchView, onSafety, headerExtra, onAi }: {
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
}) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [quote, setQuote] = useState<Message | null>(null);
  const [ask, setAsk] = useState<DailyPromptData | null>(null);
  const onReply = useCallback((m: Message) => setQuote(m), []);
  const stableHandlers = useMemo(() => ({ ...handlers, onReply }), [handlers, onReply]);

  const shown = useMemo(() => messages.filter((m) =>
    !query || (m.transcript + " " + m.translation + " " + (m.lesson?.word ?? "") + " " + (m.lesson?.meaning ?? "")).toLowerCase().includes(query.toLowerCase())
  ), [messages, query]);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <BorderBand dropKey={dropKey} compact />
      <ChatHeader onSearch={() => { setSearching(!searching); if (searching) setQuery(""); }} searching={searching}
        onSafety={onSafety} />
      {headerExtra ?? <div className="ak-daily-wrap shrink-0"><DailyPrompt compact audience="grandchild" className="mx-4 sm:mx-5 mt-1 mb-1.5" onAnswerVoice={(prompt) => setAsk(prompt)} /></div>}
      {banner && (
        <div className="bg-peach text-maroon font-bold text-[14px] px-4 py-2 text-center mx-4 sm:mx-5 mt-2 rounded-[16px]">{banner}</div>
      )}
      {searching && (
        <div className="px-4 sm:px-5 pt-2">
          <input autoFocus aria-label="Search messages" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages…"
            className="w-full bg-white border-2 border-line rounded-full px-4 py-2 min-h-[56px] outline-none text-[16px] focus:border-forest" />
          {query && (
            <p className="text-muted text-sm mt-2 px-1 flex items-center gap-2" role="status">
              {shown.length === 0 ? `No messages match “${query}”.` : `${shown.length} message${shown.length === 1 ? "" : "s"} match “${query}”.`}
              <button type="button" onClick={() => setQuery("")} className="font-extrabold text-maroon underline min-h-[56px] px-1">Clear</button>
            </p>
          )}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-3 pb-5 [scroll-padding-bottom:32px]">
        <ChatMessages messages={shown} viewer="grandchild"
          handlers={stableHandlers} />
      </div>
      {ask && (
        <div className="mx-4 sm:mx-5 mb-1 flex items-center gap-2 rounded-[16px] border-l-4 border-golddeep bg-peach/70 px-3.5 py-2" role="status">
          <span className="min-w-0 flex-1 text-[14px] font-bold leading-[1.35]">Asking Ammamma: {ask.english}<span className="block font-medium text-muted">Tap the mic below and ask in your voice.</span></span>
          <button type="button" onClick={() => setAsk(null)} aria-label="Cancel asking today's question" className="min-h-[56px] px-2 font-extrabold text-maroon">Cancel</button>
        </div>
      )}
      {/* Bottom area: bindi + word carries live/demo state (words in its
          title/aria), tiny uno-reverse demo switch beside it. */}
      <div className="ak-bidi-row flex min-h-[56px] shrink-0 flex-wrap items-center gap-1.5 px-4 sm:px-5 py-0.5">
        {onAi && (
          <button onClick={onAi}
            className="inline-flex min-h-[56px] shrink-0 items-center whitespace-nowrap rounded-full border-2 border-indigo bg-white px-4 text-[15px] font-extrabold leading-[1.2] text-indigo active:scale-95"
            aria-label="No Ammamma to talk to? Chat with AI Ammamma, an AI character">
            AI · not real
          </button>
        )}
        <span className="flex-1" />
        <LiveBindi live={live} showLabel />
        <SwitchViewButton onClick={onSwitchView} label="Switch to Ammamma view" text="Ammamma ›" />
      </div>
      <ChatInput role="grandchild"
        quote={quote ? quote.transcript.slice(0, 70) : null}
        quoteLabel={quote ? (quote.sender === "ammamma" ? "Replying to Ammamma" : "Replying to yourself") : null}
        onClearQuote={() => setQuote(null)}
        onSendVoice={(blob, dur) => { onSendVoice(blob, dur, ask?.thread ?? DEFAULT_THREAD, quote); setQuote(null); setAsk(null); }}
        onSendText={(text) => { onSendText(text, ask?.thread ?? DEFAULT_THREAD, quote); setQuote(null); setAsk(null); }} />
    </div>
  );
}
