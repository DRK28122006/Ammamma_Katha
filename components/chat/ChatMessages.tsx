"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Message, Role } from "../../lib/persistence";
import { MessageBubble } from "./MessageBubble";

export interface BubbleHandlers {
  onLesson?: (msg: Message) => void;
  onReact?: (msgId: string, reaction?: string) => void;
  onReply?: (msg: Message) => void;
  onPin?: (msgId: string) => void;
  onRetry?: (msgId: string) => void;
  onCancel?: (msgId: string) => void;
  onHeard?: (msgId: string) => void;
  onAppVoiceReady?: (msgId: string, audioId: string) => void;
}

function dayLabel(ts: number, elder: boolean): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, today)) return elder ? "ఈరోజు · Today" : "Today";
  if (sameDay(d, yesterday)) return elder ? "నిన్న · Yesterday" : "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function ChatMessages({ messages, viewer, handlers }: {
  messages: Message[];
  viewer: Role;
  handlers: BubbleHandlers;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstUnread = messages.findIndex((m) => m.sender !== viewer && !m.seen);
  const pinned = messages.filter((m) => m.pinned);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const elder = viewer === "ammamma";

  const seenCount = useRef(messages.length);
  const firstScroll = useRef(true);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: firstScroll.current ? "auto" : "smooth", block: "end" });
    firstScroll.current = false;
  }, [messages.length, messages[messages.length - 1]?.status, messages[messages.length - 1]?.lesson]);

  return (
    <div className="flex flex-col gap-[18px]">

      {pinned.length > 0 && viewer !== "ammamma" && (
        <div className="bg-peach rounded-[18px] px-[18px] py-3 text-[14px]">
          <b className="text-maroon">Pinned · </b>
          <span lang="te">{pinned[pinned.length - 1].transcript.slice(0, 60)}</span>
        </div>
      )}
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay = m.createdAt > 0 &&
          (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString());
        return (
          <div key={m.id} id={`msg-${m.id}`} className={i >= seenCount.current ? "ak-msg-in" : ""}>
            {newDay && (
              <div className="text-center mb-3">
                <span suppressHydrationWarning className="inline-block px-[14px] py-1.5 rounded-[24px] bg-white/80 border border-line/60 text-[13px] font-bold text-muted">
                  {dayLabel(m.createdAt, elder)}
                </span>
              </div>
            )}
            {i === firstUnread && (
              <div className="text-center mb-3">
                <span className="inline-block px-[14px] py-2 min-h-[44px] rounded-[24px] bg-palegreen text-[14px] font-bold text-forest">
                  {elder ? "కొత్త సందేశాలు · NEW" : "NEW MESSAGES"}
                </span>
              </div>
            )}
            <MessageBubble msg={m} viewer={viewer}
              quotedMsg={m.quotedId ? byId.get(m.quotedId) ?? null : null}
              {...handlers} />
          </div>
        );
      })}
      {messages.length === 0 && (
        <p className="text-center text-muted py-10 leading-relaxed">
          {elder
            ? "ఇంకా సందేశాలు లేవు. మైక్ నొక్కి మాట్లాడండి."
            : "No messages yet. Tap the mic and say hello to Ammamma."}
        </p>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
