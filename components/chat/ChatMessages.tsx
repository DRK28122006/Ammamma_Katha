"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { List, PushPin, X } from "@phosphor-icons/react";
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

/** At most this many messages can be pinned at once. */
export const MAX_PINNED_MESSAGES = 3;

/** Ask ChatMessages to scroll to a message and flash-highlight it.
 *  Bump `nonce` to repeat a jump to the same message. */
export interface JumpRequest {
  id: string;
  nonce: number;
}

function pinnedText(m: Message, elder = false): string {
  // Viewer language first: elder reads Telugu, grandchild reads English.
  const viewerText = elder
    ? (m.sender === "ammamma" ? m.transcript : m.translation)
    : (m.sender === "ammamma" ? m.translation : m.transcript);
  return viewerText || m.translation || m.transcript || m.lesson?.word || "Voice note";
}

function senderLabel(m: Message, elder: boolean): string {
  if (m.sender === "ammamma") return elder ? "మీరు" : "Ammamma";
  return elder ? "మనవడు" : "You";
}

/**
 * Slim pinned-message banner. Dock it OUTSIDE the message scroller
 * (ChatScreen does) so it never scrolls away or covers messages.
 * Tap cycles through the pinned messages, jumping to each in turn;
 * the list button opens a sheet with every pin, jump and unpin.
 * Shows at most MAX_PINNED_MESSAGES (the most recent) in the cycle.
 */
export function PinnedBanner({ pinned, viewer, onJump, onUnpin, className = "" }: {
  pinned: Message[];
  viewer: Role;
  onJump: (msg: Message) => void;
  onUnpin?: (msgId: string) => void;
  className?: string;
}) {
  const elder = viewer === "ammamma";
  const cycle = useMemo(() => pinned.slice(-MAX_PINNED_MESSAGES), [pinned]);
  const [index, setIndex] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Keep the cycle position valid as pins come and go.
  const cycleKey = cycle.map((m) => m.id).join(",");
  useEffect(() => { setIndex(0); }, [cycleKey]);
  useEffect(() => {
    if (!sheetOpen) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSheetOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  if (cycle.length === 0) return null;
  const current = cycle[Math.min(index, cycle.length - 1)];
  const label = elder ? "పిన్" : "Pinned";

  const tapBanner = () => {
    onJump(current);
    if (cycle.length > 1) setIndex((i) => (i + 1) % cycle.length);
  };

  return (
    <>
      <div className={`flex shrink-0 items-stretch gap-1 rounded-[16px] border border-golddeep/40 bg-peach pl-3 pr-1 shadow-sm ${className}`}>
        <button type="button" onClick={tapBanner}
          aria-label={`${label}, ${Math.min(index, cycle.length - 1) + 1} of ${cycle.length}: ${pinnedText(current, elder)}. Tap to jump to it${cycle.length > 1 ? "; tap again for the next pinned message" : ""}.`}
          className="flex min-h-[56px] min-w-0 flex-1 items-center gap-2 text-left active:opacity-70">
          <PushPin size={17} weight="fill" className="shrink-0 text-maroon" aria-hidden />
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span lang={elder ? "te" : "en"} className="shrink-0 text-[12px] font-extrabold uppercase tracking-wide leading-[1.3] text-maroon">
              {label}{cycle.length > 1 ? ` ${Math.min(index, cycle.length - 1) + 1}/${cycle.length}` : ""}
            </span>
            <span className={`min-w-0 truncate font-semibold leading-[1.35] text-ink ${elder ? "text-[16px]" : "text-[14px]"}`}>
              {pinnedText(current, elder)}
            </span>
          </span>
          {cycle.length > 1 && (
            <span className="flex shrink-0 gap-1 pr-1" aria-hidden>
              {cycle.map((m, i) => (
                <span key={m.id} className={`h-1.5 w-1.5 rounded-full ${i === Math.min(index, cycle.length - 1) ? "bg-maroon" : "bg-maroon/30"}`} />
              ))}
            </span>
          )}
        </button>
        <button type="button" onClick={() => setSheetOpen(true)}
          aria-label={elder ? "పిన్ చేసినవన్నీ చూడండి · See all pinned messages" : "See all pinned messages"}
          aria-haspopup="dialog"
          className="flex min-h-[56px] w-12 shrink-0 items-center justify-center rounded-[14px] text-maroon transition hover:bg-white/60 active:scale-95">
          <List size={21} weight="bold" aria-hidden />
        </button>
      </div>

      {sheetOpen && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/45 sm:items-center"
          role="dialog" aria-modal="true"
          aria-label={elder ? "పిన్ చేసిన సందేశాలు · Pinned messages" : "Pinned messages"}
          onClick={() => setSheetOpen(false)}>
          <div className="max-h-[82dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[24px] bg-paper px-4 pb-[calc(16px+var(--ak-safe-bottom,0px))] shadow-xl sm:rounded-[24px]"
            onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 -mx-4 flex items-center gap-2 bg-paper px-4 pb-1 pt-3">
              <PushPin size={19} weight="fill" className="shrink-0 text-maroon" aria-hidden />
              <h2 lang={elder ? "te" : "en"} className={`flex-1 font-extrabold text-maroon ${elder ? "text-[20px]" : "text-[18px]"}`}>
                {elder ? "పిన్ చేసినవి" : "Pinned"}
              </h2>
              <span className="text-[13px] font-bold text-muted">{pinned.length}/{MAX_PINNED_MESSAGES}</span>
              <button ref={closeRef} type="button" onClick={() => setSheetOpen(false)}
                aria-label={elder ? "మూయండి · Close" : "Close pinned messages"}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-maroon transition hover:bg-peach active:scale-95">
                <X size={20} weight="bold" aria-hidden />
              </button>
            </div>
            <p className="mt-0.5 text-[13px] font-medium leading-[1.4] text-muted">
              {elder ? "నొక్కితే చూపిస్తుంది." : "Tap to jump."}
              {pinned.length > MAX_PINNED_MESSAGES
                ? (elder ? ` బ్యానర్‌లో చివరి ${MAX_PINNED_MESSAGES}.` : ` Banner cycles latest ${MAX_PINNED_MESSAGES}.`)
                : ""}
            </p>
            <ul className="mt-2 flex flex-col gap-2">
              {[...pinned].reverse().map((m) => (
                <li key={m.id} className="flex items-stretch gap-1.5 rounded-[16px] border border-line/70 bg-white p-1.5 pl-3">
                  <button type="button"
                    onClick={() => { setSheetOpen(false); onJump(m); }}
                    aria-label={`${elder ? "చూడండి · See it" : "Jump to"}: ${pinnedText(m, elder)}`}
                    className="min-h-[56px] min-w-0 flex-1 text-left active:opacity-70">
                    <span className="block text-[12px] font-extrabold uppercase tracking-wide text-forest">
                      {senderLabel(m, elder)}{m.time ? ` · ${m.time}` : ""}
                    </span>
                    <span className={`line-clamp-2 block font-semibold leading-[1.4] text-ink ${elder ? "text-[16px]" : "text-[14px]"}`}>
                      {pinnedText(m, elder)}
                    </span>
                  </button>
                  {onUnpin && (
                    <button type="button" onClick={() => onUnpin(m.id)}
                      aria-label={`${elder ? "పిన్ తీయండి · Unpin" : "Unpin"}: ${pinnedText(m, elder)}`}
                      className="flex min-h-[56px] shrink-0 items-center gap-1 rounded-[12px] px-3 text-[14px] font-extrabold text-maroon transition hover:bg-peach active:scale-95">
                      <PushPin size={16} weight="bold" aria-hidden />
                      {elder ? "తీయండి" : "Unpin"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

function dayLabel(ts: number, elder: boolean): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, today)) return elder ? "ఈరోజు" : "Today";
  if (sameDay(d, yesterday)) return elder ? "నిన్న" : "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function ChatMessages({ messages, viewer, handlers, jumpTo, hidePinnedBanner = false, onPinLimit, emptyTitle, emptyActionLabel, onEmptyAction }: {
  messages: Message[];
  viewer: Role;
  handlers: BubbleHandlers;
  /** Scroll to + highlight a message (e.g. from the docked pin banner). */
  jumpTo?: JumpRequest | null;
  /** Set when the caller docks <PinnedBanner> outside the scroller itself. */
  hidePinnedBanner?: boolean;
  /** Called instead of the built-in notice when a 4th pin is attempted. */
  onPinLimit?: () => void;
  /** Overrides the "no messages yet" empty state (e.g. search found none). */
  emptyTitle?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstUnread = messages.findIndex((m) => m.sender !== viewer && !m.seen);
  const pinned = useMemo(() => messages.filter((m) => m.pinned), [messages]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const elder = viewer === "ammamma";

  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [pinNotice, setPinNotice] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const jump = useCallback((id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 2600);
  }, []);

  // External jump requests (docked banner). The nonce ref also lets the
  // auto-scroll below stand down when a jump arrives with new messages
  // (e.g. search cleared to reveal the pinned message).
  const handledJumpNonce = useRef(0);
  const pendingJumpNonce = jumpTo && jumpTo.nonce !== handledJumpNonce.current ? jumpTo.nonce : 0;

  const seenCount = useRef(messages.length);
  const firstScroll = useRef(true);
  useEffect(() => {
    if (pendingJumpNonce) return; // a jump is about to position the list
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
    if (scroller && bottomRef.current) {
      // Land with the last message at the scroller's bottom edge; the
      // toast-clearance spacer below it stays below the fold until the
      // user scrolls, so no permanent blank gap under the chat.
      const spacer = bottomRef.current.offsetHeight;
      scroller.scrollTo({
        top: Math.max(0, scroller.scrollHeight - scroller.clientHeight - spacer + 8),
        behavior,
      });
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior, block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, messages[messages.length - 1]?.status, messages[messages.length - 1]?.lesson]);

  useEffect(() => {
    if (!jumpTo || jumpTo.nonce === handledJumpNonce.current) return;
    handledJumpNonce.current = jumpTo.nonce;
    // Next frame: the target may have just been un-filtered by search.
    const raf = requestAnimationFrame(() => jump(jumpTo.id));
    return () => cancelAnimationFrame(raf);
  }, [jumpTo, jump]);

  useEffect(() => () => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    if (pinNoticeTimer.current) clearTimeout(pinNoticeTimer.current);
  }, []);

  // Wrap pin/reply/react so the cap is enforced in one place and every
  // action is announced (screen readers) in plain words.
  const pinnedIdsRef = useRef<Set<string>>(new Set());
  pinnedIdsRef.current = new Set(pinned.map((m) => m.id));
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const onPinLimitRef = useRef(onPinLimit);
  onPinLimitRef.current = onPinLimit;

  const wrappedHandlers = useMemo<BubbleHandlers>(() => ({
    ...handlers,
    onPin: handlers.onPin ? (msgId: string) => {
      const isPinned = pinnedIdsRef.current.has(msgId);
      if (!isPinned && pinnedIdsRef.current.size >= MAX_PINNED_MESSAGES) {
        setAnnouncement(`Only ${MAX_PINNED_MESSAGES} messages can be pinned. Unpin one first.`);
        if (onPinLimitRef.current) onPinLimitRef.current();
        else {
          setPinNotice(true);
          if (pinNoticeTimer.current) clearTimeout(pinNoticeTimer.current);
          pinNoticeTimer.current = setTimeout(() => setPinNotice(false), 4000);
        }
        return;
      }
      setAnnouncement(isPinned ? "Message unpinned." : "Message pinned. It stays in the banner above the chat.");
      handlersRef.current.onPin?.(msgId);
    } : undefined,
    onReply: handlers.onReply ? (msg: Message) => {
      setAnnouncement(elder
        ? "జవాబు ఎంచుకున్నారు. కింద మైక్ నొక్కి చెప్పండి."
        : "Replying to that message. Speak or type below; tap Cancel reply to stop.");
      handlersRef.current.onReply?.(msg);
    } : undefined,
    onReact: handlers.onReact ? (msgId: string, reaction?: string) => {
      setAnnouncement(reaction
        ? "Reaction added. Tap the same reaction again to remove it."
        : "Reaction removed.");
      handlersRef.current.onReact?.(msgId, reaction);
    } : undefined,
    // Identity of the three wrapped callbacks must stay stable for the
    // memoised bubbles; everything else passes through as before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [handlers.onLesson, handlers.onRetry, handlers.onCancel, handlers.onHeard, handlers.onAppVoiceReady, !!handlers.onPin, !!handlers.onReply, !!handlers.onReact, elder]);

  return (
    <div className="flex flex-col gap-3.5">
      <span className="sr-only" role="status" aria-live="polite">{announcement}</span>

      {!hidePinnedBanner && pinned.length > 0 && (
        // Fallback for callers that don't dock the banner outside the
        // scroller (elder view): slim and sticky, so it stays visible.
        <div className="sticky top-0 z-10">
          <PinnedBanner pinned={pinned} viewer={viewer}
            onJump={(m) => jump(m.id)}
            onUnpin={wrappedHandlers.onPin} />
        </div>
      )}
      {pinNotice && (
        <p role="status" lang={elder ? "te" : "en"}
          className="sticky top-0 z-10 rounded-[16px] bg-maroon px-4 py-3 text-center text-[15px] font-bold leading-[1.4] text-white shadow-sm">
          {elder
            ? `${MAX_PINNED_MESSAGES} మాత్రమే పిన్. ముందు ఒకటి తీయండి.`
            : `Pin limit (${MAX_PINNED_MESSAGES}). Unpin one first.`}
        </p>
      )}

      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay = m.createdAt > 0 &&
          (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString());
        const highlighted = highlightId === m.id;
        return (
          <div key={m.id} id={`msg-${m.id}`}
            className={`scroll-mt-4 rounded-[22px] transition-shadow duration-500 ${highlighted ? "ring-4 ring-golddeep/70 shadow-lg" : "ring-0 ring-transparent"} ${i >= seenCount.current ? "ak-msg-in" : ""}`}>
            {newDay && (
              <div className="text-center mb-1">
                <span suppressHydrationWarning className="inline-block px-3 py-1 rounded-full bg-white/80 border border-line/60 text-[12px] font-bold text-muted">
                  {m.isSample ? (elder ? "నమూనా కథ" : "Sample story") : dayLabel(m.createdAt, elder)}
                </span>
              </div>
            )}
            {i === firstUnread && (
              <div className="text-center mb-1">
                <span className="inline-block px-3 py-1.5 rounded-full bg-palegreen text-[12px] font-bold text-forest">
                  {elder ? "కొత్తవి" : "NEW"}
                </span>
              </div>
            )}
            <MessageBubble msg={m} viewer={viewer}
              quotedMsg={m.quotedId ? byId.get(m.quotedId) ?? null : null}
              {...wrappedHandlers} />
          </div>
        );
      })}
      {messages.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CartoonAvatar role={elder ? "grandchild" : "ammamma"} size={84} smile />
          <p className="max-w-[300px] text-[17px] font-bold leading-[1.45] text-ink" lang={elder ? "te" : "en"}>
            {emptyTitle ?? (elder
              ? "సందేశాలు లేవు. కింద మైక్ నొక్కి మాట్లాడండి."
              : "No messages yet. Tap the mic, say hello.")}
          </p>
          {emptyActionLabel && onEmptyAction ? (
            <button type="button" onClick={onEmptyAction}
              className="min-h-[56px] rounded-full bg-maroon px-5 text-[15px] font-extrabold text-white active:scale-95">
              {emptyActionLabel}
            </button>
          ) : null}
        </div>
      )}
      <div ref={bottomRef} aria-hidden className={`${elder ? "h-16" : "h-[112px]"} shrink-0 scroll-mb-2`} />
    </div>
  );
}
