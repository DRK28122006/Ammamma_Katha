"use client";

import { useEffect, useRef } from "react";
import type { Message, Role } from "../../lib/persistence";
import { MessageBubble } from "./MessageBubble";

export interface BubbleHandlers {
  onLesson?: (msg: Message) => void;
  onReact?: (msgId: string, reaction?: string) => void;
  onReply?: (msg: Message) => void;
  onPin?: (msgId: string) => void;
  onRetry?: (msgId: string) => void;
  onHeard?: (msgId: string) => void;
  onAppVoiceReady?: (msgId: string, audioId: string) => void;
}

export function ChatMessages({ messages, viewer, handlers }: {
  messages: Message[];
  viewer: Role;
  handlers: BubbleHandlers;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstUnread = messages.findIndex((m) => m.sender !== viewer && !m.seen);
  const pinned = messages.filter((m) => m.pinned);

  const seenCount = useRef(messages.length);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  return (
    <div className="flex flex-col gap-4">
      <div className="text-center">
        <span className="inline-block px-3.5 py-1 rounded-full bg-[#F3E7CF] text-[12px] font-bold text-muted">
          {viewer === "ammamma" ? "ఈరోజు · TODAY" : "TODAY"}
        </span>
      </div>
      {pinned.length > 0 && viewer !== "ammamma" && (
        <div className="bg-[#FBEFD2] border border-[#E9C98A] rounded-xl px-3.5 py-2 text-[13px]">
          <b className="text-maroon">Pinned · </b>
          <span lang="te">{pinned[pinned.length - 1].transcript.slice(0, 60)}</span>
        </div>
      )}
      {messages.map((m, i) => (
        <div key={m.id} className={i >= seenCount.current ? "ak-msg-in" : ""}>
          {i === firstUnread && (
            <div className="text-center mb-3">
              <span className="inline-block px-3.5 py-1 rounded-full bg-[#DFF2E4] text-[12px] font-bold text-teal">
                {viewer === "ammamma" ? "కొత్త సందేశాలు · NEW" : "NEW MESSAGES"}
              </span>
            </div>
          )}
          <MessageBubble msg={m} viewer={viewer} {...handlers} />
        </div>
      ))}
      {messages.length === 0 && (
        <p className="text-center text-muted py-10 leading-relaxed">
          {viewer === "ammamma"
            ? "ఇంకా సందేశాలు లేవు. మైక్ నొక్కి మాట్లాడండి."
            : "No messages yet. Tap the mic and say hello to Ammamma."}
        </p>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
