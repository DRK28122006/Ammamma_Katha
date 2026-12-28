"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Message, Role } from "../../lib/persistence";
import { MessageBubble } from "./MessageBubble";
import { CartoonAvatar } from "../design/Identity";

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
    const behavior = firstScroll.current ? "auto" : "smooth";
    firstScroll.current = false;
    const root = bottomRef.current?.parentElement;
    const scroller = root?.parentElement;
    const last = messages[messages.length - 1];
    const lastEl = last ? document.getElementById(`msg-${last.id}`) : null;
    if (scroller && lastEl && lastEl.offsetHeight > scroller.clientHeight * 0.55) {
      // Tall bubble: land on its top (name + first lines visible under
      // the header) instead of scrolling past it to the lesson card.
      const top = scroller.scrollTop
        + lastEl.getBoundingClientRect().top
        - scroller.getBoundingClientRect().top - 10;
      scroller.scrollTo({ top: Math.max(0, top), behavior });
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior, block: "end" });
  }, [messages.length, messages[messages.length - 1]?.status, messages[messages.length - 1]?.lesson]);

  return (
    <div className="flex flex-col gap-3.5">

      {pinned.length > 0 && viewer !== "ammamma" && (
        <button type="button"
          onClick={() => document.getElementById(`msg-${pinned[pinned.length - 1].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
          className="sticky top-0 z-10 bg-peach rounded-[16px] px-4 py-2.5 text-left text-[14px] min-h-[56px] shadow-sm"
          aria-label="Pinned message, tap to jump to it">
          <b className="text-maroon">Pinned · </b>
          <span>{pinned[pinned.length - 1].translation || pinned[pinned.length - 1].transcript}</span>
          <span className="block text-[12px] font-bold text-muted">Tap to jump to it</span>
        </button>
      )}
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay = m.createdAt > 0 &&
          (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString());
        return (
          <div key={m.id} id={`msg-${m.id}`} className={`scroll-mt-4 ${i >= seenCount.current ? "ak-msg-in" : ""}`}>
            {newDay && (
              <div className="text-center mb-2">
                <span suppressHydrationWarning className="inline-block px-3 py-1 rounded-full bg-white/80 border border-line/60 text-[12px] font-bold text-muted">
                  {m.isSample ? (elder ? "నమూనా కథ · Sample story" : "Sample story") : dayLabel(m.createdAt, elder)}
                </span>
              </div>
            )}
            {i === firstUnread && (
              <div className="text-center mb-2">
                <span className="inline-block px-3 py-1.5 rounded-full bg-palegreen text-[12px] font-bold text-forest">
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
        <div className="flex flex-col items-center gap-3 py-14 text-center">
          <CartoonAvatar role={elder ? "grandchild" : "ammamma"} size={84} smile />
          <p className="max-w-[300px] text-[17px] font-bold leading-[1.45] text-ink" lang={elder ? "te" : "en"}>
            {elder
              ? "ఇంకా సందేశాలు లేవు. కింద ఉన్న పెద్ద మైక్ నొక్కి మాట్లాడండి."
              : "No messages yet. Tap the big mic below and say hello to Ammamma."}
          </p>
          <p className="text-[14px] font-medium text-muted">{elder ? "మీ గొంతే మొదటి కథ · Your voice is the first story" : "Your first voice note starts her Katha."}</p>
        </div>
      )}
      <div ref={bottomRef} aria-hidden className="h-3 shrink-0 scroll-mb-8" />
    </div>
  );
}
