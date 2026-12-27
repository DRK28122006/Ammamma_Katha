"use client";

import { useMemo, useState } from "react";
import type { Message } from "../../lib/persistence";
import { ChatHeader } from "./ChatHeader";
import { ChatMessages, type BubbleHandlers } from "./ChatMessages";
import { ChatInput } from "./ChatInput";
import { BorderBand, LiveBindi, SwitchViewButton } from "../design/Identity";

// Topic chips are gone; new notes still file under the default thread so
// story-chapter grouping keeps working exactly as before.
const DEFAULT_THREAD = "Childhood home";

export function ChatScreen({ messages, live, banner, dropKey = 0, onSendVoice, onSendText, handlers, onSwitchView, onSafety }: {
  messages: Message[];
  live: boolean | null;
  banner: string;
  dropKey?: number;
  onSendVoice: (blob: Blob | null, durationSec: number, thread: string, quote?: Message | null) => void;
  onSendText: (text: string, thread: string, quote?: Message | null) => void;
  handlers: BubbleHandlers;
  onSwitchView: () => void;
  onSafety: () => void;
}) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [quote, setQuote] = useState<Message | null>(null);

  const shown = useMemo(() => messages.filter((m) =>
    !query || (m.transcript + " " + m.translation).toLowerCase().includes(query.toLowerCase())
  ), [messages, query]);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <BorderBand dropKey={dropKey} compact />
      <ChatHeader onSearch={() => setSearching(!searching)} searching={searching}
        onSafety={onSafety} />
      {banner && (
        <div className="bg-peach text-maroon font-bold text-[14px] px-[20px] py-2.5 text-center mx-[20px] mt-3 rounded-[18px]">{banner}</div>
      )}
      {searching && (
        <div className="px-[20px] pt-3">
          <input autoFocus aria-label="Search messages" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages…"
            className="w-full bg-white border-2 border-line rounded-[24px] px-4 py-2.5 min-h-[48px] outline-none text-[16px] focus:border-forest" />
          {query && shown.length === 0 && (
            <p className="text-muted text-sm mt-2 px-1">No messages match “{query}”.</p>
          )}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto px-[20px] py-3">
        <ChatMessages messages={shown} viewer="grandchild"
          handlers={{ ...handlers, onReply: (m) => setQuote(m) }} />
      </div>
      {/* Bottom area: tiny red bindi carries live/demo state (words in its
          title/aria), tiny uno-reverse demo switch beside it. */}
      <div className="ak-bidi-row flex h-7 shrink-0 items-center justify-end gap-1.5 px-[20px]">
        <LiveBindi live={live} />
        {live !== true && (
          <SwitchViewButton onClick={onSwitchView}
            label="Switch to Ammamma view" />
        )}
      </div>
      <ChatInput role="grandchild"
        quote={quote ? quote.transcript.slice(0, 70) : null}
        quoteLabel={quote ? (quote.sender === "ammamma" ? "Replying to Ammamma" : "Replying to yourself") : null}
        onClearQuote={() => setQuote(null)}
        onSendVoice={(blob, dur) => { onSendVoice(blob, dur, DEFAULT_THREAD, quote); setQuote(null); }}
        onSendText={(text) => { onSendText(text, DEFAULT_THREAD, quote); setQuote(null); }} />
    </div>
  );
}
