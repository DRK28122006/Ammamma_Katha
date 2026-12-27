"use client";

import { useMemo, useState } from "react";
import type { Message } from "../../lib/persistence";
import { ChatHeader } from "./ChatHeader";
import { ChatMessages, type BubbleHandlers } from "./ChatMessages";
import { ChatInput } from "./ChatInput";
import { BorderBand } from "../design/Identity";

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
  const [thread, setThread] = useState("All");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [quote, setQuote] = useState<Message | null>(null);

  const threads = useMemo(() => {
    const set = ["Childhood home", "Today's food"];
    messages.forEach((m) => { if (!set.includes(m.thread)) set.push(m.thread); });
    return ["All", ...set];
  }, [messages]);

  const shown = useMemo(() => messages.filter((m) =>
    (thread === "All" || m.thread === thread) &&
    (!query || (m.transcript + " " + m.translation).toLowerCase().includes(query.toLowerCase()))
  ), [messages, thread, query]);

  const activeThread = thread === "All" ? "Childhood home" : thread;

  return (
    <div className="flex flex-col h-full bg-[#F7EDD8]">
      <BorderBand dropKey={dropKey} compact />
      <ChatHeader onSearch={() => setSearching(!searching)} searching={searching} live={live}
        onSwitchView={onSwitchView} onSafety={onSafety} />
      {banner && (
        <div className="bg-[#FBE7E2] text-geru font-semibold text-[13.5px] px-4 py-2 text-center">{banner}</div>
      )}
      {searching && (
        <div className="px-4 pt-3">
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages…"
            className="w-full bg-surface border-[1.5px] border-line rounded-full px-4 py-2.5 outline-none text-[15px]" />
          {query && shown.length === 0 && (
            <p className="text-muted text-sm mt-2 px-1">No messages match “{query}”.</p>
          )}
        </div>
      )}
      <div className="px-4 pt-3 flex gap-2 overflow-x-auto shrink-0">
        {threads.map((t) => (
          <button key={t} onClick={() => setThread(t)}
            className={`px-4 min-h-[44px] rounded-full text-[13px] font-semibold border-[1.5px] whitespace-nowrap ${
              thread === t ? "bg-forest border-forest text-paper" : "bg-surface border-line text-muted"}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <ChatMessages messages={shown} viewer="grandchild"
          handlers={{ ...handlers, onReply: (m) => setQuote(m) }} />
      </div>
      <ChatInput role="grandchild"
        quote={quote ? quote.transcript.slice(0, 70) : null}
        onClearQuote={() => setQuote(null)}
        onSendVoice={(blob, dur) => { onSendVoice(blob, dur, activeThread, quote); setQuote(null); }}
        onSendText={(text) => { onSendText(text, activeThread, quote); setQuote(null); }} />
    </div>
  );
}
