"use client";

import { useMemo, useState } from "react";
import { CaretLeft, Plus, X } from "@phosphor-icons/react";
import type { Conversation, Message } from "../../lib/persistence";
import { PAIR_CODE_NOTE, conversationIdOf, dedupeById } from "../../lib/persistence";
import { CartoonAvatar } from "../design/Identity";

/**
 * The grandchild's chat list: many relatives, one thread each.
 *
 * Two shapes, same data:
 *  - full: WhatsApp-style list (back arrow in ChatScreen opens it) with
 *    last-message preview, unread count and the pair-code note per row.
 *  - compact: a horizontally scrolling switcher that lives in
 *    ChatScreen's chatListSlot, so switching never leaves the chat.
 *
 * Honesty rules: the sample chat is labelled "Sample:" in its preview
 * and never counts as unread; every relative carries the note that they
 * need their OWN family code on their own phone (sync links one pair of
 * phones — a new relative's thread is separate here until their phone
 * is the linked one). The elder side never sees this list: she has one
 * direct chat.
 */

export interface RelativesListProps {
  conversations: Conversation[];
  /** All messages; previews/unread are derived per conversation here. */
  messages: Message[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Returns nothing; parent creates, activates and persists the thread. */
  onAdd: (name: string, relation: string) => void;
  compact?: boolean;
  /** Full list only: back to the open thread. */
  onClose?: () => void;
}

const AVATAR_BG = ["bg-peach", "bg-palegreen", "bg-appvoice", "bg-peach", "bg-palegreen"];

function initial(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase();
}

export function RelativeAvatar({ conversation, size = 48 }: { conversation: Conversation; size?: number }) {
  if (conversation.id === "ammamma") {
    return (
      <span className="rounded-full bg-peach p-[2px] ring-2 ring-maroon/30 shrink-0 inline-flex">
        <CartoonAvatar role="ammamma" size={size - 4} />
      </span>
    );
  }
  let hash = 0;
  for (const ch of conversation.id + conversation.name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden
      className={`${AVATAR_BG[hash % AVATAR_BG.length]} shrink-0 inline-flex items-center justify-center rounded-full font-extrabold text-maroon ring-2 ring-maroon/20`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    >
      {initial(conversation.name)}
    </span>
  );
}

interface Row {
  conversation: Conversation;
  unread: number;
  preview: string;
  previewTime: string;
  lastAt: number;
}

function buildRows(conversations: Conversation[], messages: Message[]): Row[] {
  /* Isolation + duplicate safety: one row per conversation id (first
     wins), one copy per message id (newest wins), and a message only
     ever previews/counts under its OWN conversation — a duplicated or
     mis-filed message must not surface in another relative's row. */
  const uniqueConversations = [...new Map(conversations.map((c) => [c.id, c])).values()];
  const knownIds = new Set(uniqueConversations.map((c) => c.id));
  const uniqueMessages = dedupeById(messages).filter((m) => knownIds.has(conversationIdOf(m)));
  const rows = uniqueConversations.map((conversation) => {
    const mine = uniqueMessages.filter((m) => conversationIdOf(m) === conversation.id);
    const last = mine.length ? mine.reduce((a, b) => (b.createdAt >= a.createdAt ? b : a)) : null;
    const unread = mine.filter((m) => m.sender === "ammamma" && !m.seen && !m.isSample).length;
    let preview = "No messages yet";
    if (last) {
      const body = last.kind === "voice" && (!last.transcript || last.transcript === "…")
        ? "Voice note"
        : last.transcript;
      preview = `${last.isSample ? "Sample: " : last.sender === "grandchild" ? "You: " : ""}${body}`;
    }
    return {
      conversation, unread, preview,
      previewTime: last?.time ?? "",
      lastAt: last?.createdAt ?? conversation.createdAt,
    };
  });
  // Most recent first, like a chat list; the default Ammamma thread is
  // pinned first only while it is the sole conversation. Ties break on
  // name so the order never shuffles between renders.
  return rows.sort((a, b) => b.lastAt - a.lastAt || a.conversation.name.localeCompare(b.conversation.name));
}

function AddRelativeForm({ onAdd, onCancel }: {
  onAdd: (name: string, relation: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const valid = name.trim().length > 0;
  return (
    <form
      className="rounded-[18px] bg-white px-4 py-4 ring-1 ring-line flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onAdd(name.trim().slice(0, 60), (relation.trim() || "Relative").slice(0, 60));
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <b className="text-[17px] font-extrabold text-maroon">Add relative</b>
        <button type="button" onClick={onCancel} aria-label="Cancel adding a relative"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-paper text-maroon active:scale-95">
          <X size={19} weight="bold" aria-hidden />
        </button>
      </div>
      <label className="flex flex-col gap-1 text-[14px] font-bold text-muted">
        Name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Lakshmi" maxLength={60} autoComplete="off"
          className="min-h-[56px] rounded-[14px] border-2 border-line bg-paper px-3.5 text-[16px] font-semibold text-ink outline-none focus:border-forest" />
      </label>
      <label className="flex flex-col gap-1 text-[14px] font-bold text-muted">
        Relation
        <input value={relation} onChange={(e) => setRelation(e.target.value)}
          placeholder="e.g. Aunt" maxLength={60} autoComplete="off"
          className="min-h-[56px] rounded-[14px] border-2 border-line bg-paper px-3.5 text-[16px] font-semibold text-ink outline-none focus:border-forest" />
      </label>
      <p className="text-[13px] font-medium leading-[1.45] text-muted">{PAIR_CODE_NOTE}</p>
      <button type="submit" disabled={!valid}
        className="min-h-[56px] rounded-[16px] bg-forest px-4 text-[16px] font-extrabold text-white disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon active:scale-[0.98]">
        Start chat
      </button>
    </form>
  );
}

export function RelativesList({
  conversations, messages, activeId, onSelect, onAdd, compact = false, onClose,
}: RelativesListProps) {
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => buildRows(conversations, messages), [conversations, messages]);
  const totalUnread = rows.reduce((n, r) => n + r.unread, 0);

  const add = (name: string, relation: string) => {
    setAdding(false);
    onAdd(name, relation);
  };

  if (compact) {
    /* Small quick-switch chips only: avatar + name. The chat header
       above stays the primary identity (name + relation/language);
       these never repeat the relation line or grow into a second
       header. Full details live in the Chats list (back arrow). */
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5" role="listbox" aria-label="Your relatives">
          {rows.map(({ conversation: c, unread }) => {
            const active = c.id === activeId;
            return (
              <button key={c.id} type="button" role="option" aria-selected={active}
                onClick={() => onSelect(c.id)}
                aria-label={`${c.name}, ${c.relation}${unread ? `, ${unread} unread` : ""}`}
                className={`relative flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-left active:scale-[0.98] ${
                  active ? "bg-maroon text-white" : "bg-white text-ink ring-1 ring-line"
                }`}>
                <RelativeAvatar conversation={c} size={32} />
                <span className="max-w-[96px] truncate text-[13px] font-extrabold leading-[1.25]">{c.name}</span>
                {unread > 0 && (
                  <span aria-hidden className="flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1 text-[11px] font-extrabold text-white">
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
              </button>
            );
          })}
          <button type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding} aria-label="Add relative"
            className="flex min-h-[48px] shrink-0 items-center gap-1 rounded-full bg-palegreen px-3 text-[13px] font-extrabold text-forest active:scale-[0.98]">
            <Plus size={15} weight="bold" aria-hidden /> Add
          </button>
        </div>
        {adding && (
          <div className="max-h-[46dvh] overflow-y-auto">
            <AddRelativeForm onAdd={add} onCancel={() => setAdding(false)} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-4 pt-2 sm:px-5">
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Back to chat"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-maroon ring-1 ring-line active:scale-95">
            <CaretLeft size={22} weight="bold" aria-hidden />
          </button>
        )}
        <div className="min-w-0">
          <h2 className="text-[22px] font-extrabold leading-[1.3] text-maroon">
            Chats{totalUnread > 0 ? ` · ${totalUnread} unread` : ""}
          </h2>

        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3 sm:px-5">
        <ul className="flex flex-col gap-2">
          {rows.map(({ conversation: c, unread, preview, previewTime }) => {
            const active = c.id === activeId;
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onSelect(c.id)} aria-current={active ? "true" : undefined}
                  className={`flex w-full items-center gap-3 rounded-[18px] px-3.5 py-3 text-left active:scale-[0.99] ${
                    active ? "bg-peach ring-2 ring-maroon/40" : "bg-white ring-1 ring-line"
                  }`}>
                  <RelativeAvatar conversation={c} size={52} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <b className="truncate text-[17px] font-extrabold leading-[1.3]">{c.name}</b>
                      {previewTime && (
                        <span className={`shrink-0 text-[12px] font-bold ${unread ? "text-forest" : "text-muted"}`}>{previewTime}</span>
                      )}
                    </span>
                    <span className="block truncate text-[13px] font-semibold leading-[1.35] text-muted">
                      {c.relation} · own family code
                    </span>
                    <span className={`block truncate text-[14px] leading-[1.4] ${unread ? "font-extrabold text-ink" : "font-medium text-muted"}`}>
                      {preview}
                    </span>
                  </span>
                  {unread > 0 && (
                    <span aria-label={`${unread} unread`}
                      className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-forest px-2 text-[14px] font-extrabold text-white">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-3">
          {adding ? (
            <AddRelativeForm onAdd={add} onCancel={() => setAdding(false)} />
          ) : (
            <button type="button" onClick={() => setAdding(true)}
              className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-[18px] bg-forest px-4 text-[16px] font-extrabold text-white active:scale-[0.98]">
              <Plus size={20} weight="bold" aria-hidden /> Add relative
            </button>
          )}
        </div>
        <p className="mt-3 text-center text-[13px] font-medium leading-[1.45] text-muted">
          Only Ammamma syncs with the linked phone. Other threads stay
          on this phone.
        </p>
      </div>
    </div>
  );
}
