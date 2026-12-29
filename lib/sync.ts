// Two-device sync for Ammamma Katha: grandmother's phone <-> grandchild's.
//
// Transport: Supabase PostgREST over plain fetch (no new dependencies).
// Setup (table SQL + env vars) is in docs/SYNC-SETUP.md. Without
// NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY, or before the
// two devices share a pair code, this layer is local-only: every function
// still works, nothing is sent anywhere, and getSyncStatus() says so
// honestly instead of pretending to sync.
//
// Model: one row per item in `katha_sync_items`, keyed by
// (pair_code, kind, item_id), payload = the item JSON. Conflict rule is
// last-write-wins on `updatedAt` (falling back to createdAt/learnedAt),
// with pin/reaction/seen/lessonDone and chapter status merged
// FIELD-by-field on their own timestamps — a pin on one phone and a
// reaction on the other both survive. syncNow() pulls first, merges,
// then pushes only the items that actually win, so a stale device
// cannot overwrite a newer edit just by syncing later. Edits made while
// offline (or while a sync fails) sit in a persisted queue and flush on
// the next syncNow(). Duplicates (same id twice locally, in the queue,
// in a pull page, or in one upsert) always collapse to one winner.
//
// Never synced: the sample story/chat (isSample), audio blobs (they live in
// IndexedDB; audioId/appVoiceAudioId are stripped from payloads so the
// other device never holds a dangling reference — it hears the Bulbul app
// voice / TTS instead), and per-device progress (xp, streak, freezes).
//
// Linking (grandchild creates, Ammamma joins): the creator announces a
// `kind='presence'` row in the same table. The joiner VERIFIES that row
// (opposite role, different device, FRESH — see PRESENCE_TTL_MS) before
// anything is stored locally, so a wrong/typo'd code can never
// false-pair or receive this phone's data, and a stale code whose
// creator phone has not opened the app recently is rejected as expired
// until that phone re-announces. The creator sits in "waiting" until
// the joiner's fresh presence row appears, then both sides are
// "connected"; connected likewise expires back to "waiting" when the
// peer has not been seen within the TTL. Presence rows never enter the
// snapshot, and a phone's presence role is locked at pairing time —
// switching the on-screen view never re-announces as the other person.
//
// Security, honestly: the pair code is the shared secret, sent as an
// `x-pair-code` header so RLS can scope every row to that one pair (the
// anon key alone cannot list other families' codes or rows). Anyone
// holding the anon key AND the pair code can still read/write that pair's
// rows. That is a hackathon-grade trade-off, not production auth — see
// docs/SYNC-SETUP.md.

import type { Chapter, Message, WordEntry } from "./persistence";
import { DEFAULT_CONVERSATION_ID, conversationIdOf, dedupeById } from "./persistence";

export type SyncKind = "message" | "word" | "chapter";
export type SyncItem = Message | WordEntry | Chapter;

export interface SyncSnapshot {
  messages: Message[];
  words: WordEntry[];
  chapters: Chapter[];
}

export type SyncMode = "local-only" | "unpaired" | "waiting" | "ready" | "syncing" | "offline" | "error";
/** Who this phone is in the pair. Grandchild creates, Ammamma joins. */
export type PairRole = "ammamma" | "grandchild";
/** none: no code · waiting: code created, other phone not seen yet ·
 *  connected: the other phone's presence row has been verified. */
export type LinkState = "none" | "waiting" | "connected";

export interface SyncStatus {
  mode: SyncMode;
  /** Supabase env vars present. */
  configured: boolean;
  /** A pair code is set on this device. */
  paired: boolean;
  pairCode: string | null;
  linkState: LinkState;
  /** True only when the other phone's presence was verified. */
  connected: boolean;
  pairRole: PairRole | null;
  peerRole: PairRole | null;
  peerSeenAt: number | null;
  deviceId: string;
  /** Items waiting in the offline queue. */
  pending: number;
  lastSyncAt: number | null;
  lastError: string | null;
  /** Human-readable, safe to show in the UI as-is. */
  message: string;
}

export interface SyncResult {
  status: SyncStatus;
  /** Local snapshot merged with whatever the other device had. Apply this
   *  to app state (it equals the input when local-only/offline/error). */
  merged: SyncSnapshot;
  pushed: number;
  pulled: number;
  /** Items present on both sides with different content; LWW picked one. */
  conflicts: number;
  /** True when no round ran (local-only/offline/already syncing) or the
   *  pairing changed mid-round (unpair/delete/re-pair): callers must NOT
   *  apply `merged`, or a stale snapshot could resurrect deleted data. */
  aborted?: boolean;
}

// ---------------------------------------------------------------------------
// Config + persisted sync metadata (separate key: app state saves must never
// clobber the queue, and vice versa).

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const TABLE = "katha_sync_items";
const META_KEY = "ammamma-katha-sync-v1";
/** Exported so delete/reset can preserve ONLY this key when tombstones
 *  are still queued offline, while wiping every other app store. */
export const SYNC_META_KEY = META_KEY;

/**
 * Presence freshness window. A phone re-announces every ~30s while the
 * app is open (poll/sync), so 30 minutes means "that phone opened the
 * app recently". Joining requires a fresh creator presence: an old code
 * read off a screenshot weeks later, with the creator phone nowhere
 * near the app, is rejected as expired until the creator opens Safety
 * again. Connected status expires on the same window. Data sync itself
 * is not blocked by a stale peer — queued changes still cross — only
 * the linking claim ("the other phone is here") expires.
 */
export const PRESENCE_TTL_MS = 30 * 60 * 1000;
/** Clock-skew allowance: a presence stamped slightly in the future is
 *  fresh; one stamped far in the future is forged/broken, not fresh. */
const PRESENCE_FUTURE_SKEW_MS = 5 * 60 * 1000;

export function isPresenceFresh(updatedAt: number | null | undefined, now = Date.now()): boolean {
  if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt) || updatedAt <= 0) return false;
  return updatedAt <= now + PRESENCE_FUTURE_SKEW_MS && now - updatedAt <= PRESENCE_TTL_MS;
}

interface QueueEntry {
  qid: string;
  kind: SyncKind;
  itemId: string;
  /** Item JSON to push, or null for a deletion tombstone. */
  payload: SyncItem | null;
  updatedAt: number;
}

/** Collapse queue entries to one per (kind, itemId): newest updatedAt
 *  wins; on a tie a tombstone beats a payload (deletion is the safer
 *  duplicate to keep). */
function dedupeQueue(queue: QueueEntry[]): QueueEntry[] {
  const byKey = new Map<string, QueueEntry>();
  for (const entry of queue) {
    const key = `${entry.kind}:${entry.itemId}`;
    const existing = byKey.get(key);
    if (
      !existing ||
      entry.updatedAt > existing.updatedAt ||
      (entry.updatedAt === existing.updatedAt && entry.payload === null && existing.payload !== null)
    ) {
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()];
}

interface SyncMeta {
  pairCode: string | null;
  linkState: LinkState;
  pairRole: PairRole | null;
  peerRole: PairRole | null;
  peerSeenAt: number | null;
  /** When this phone last announced its presence row (throttle). */
  presenceAt: number | null;
  deviceId: string;
  queue: QueueEntry[];
  lastSyncAt: number | null;
  lastError: string | null;
  /** Delete/reset tombstones could not be delivered yet (offline).
   *  While true, nothing new is announced/queued/pushed to the old
   *  pair; the next sync round only flushes tombstones, then unpairs. */
  pendingDelete?: boolean;
}

function newDeviceId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

let metaCache: SyncMeta | null = null;
let syncing = false;
/** Bumped whenever pairing identity changes (create/join/unpair/delete)
 *  so a sync round started under the old pairing can never apply or
 *  push its results into the new one — the delete-then-resurrect race. */
let syncEpoch = 0;
const listeners = new Set<(s: SyncStatus) => void>();

function loadMeta(): SyncMeta {
  if (metaCache) return metaCache;
  let meta: SyncMeta = {
    pairCode: null, linkState: "none", pairRole: null, peerRole: null,
    peerSeenAt: null, presenceAt: null,
    deviceId: newDeviceId(), queue: [], lastSyncAt: null, lastError: null,
  };
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SyncMeta>;
      const legacyCode = typeof parsed.pairCode === "string" ? parsed.pairCode : null;
      meta = {
        pairCode: legacyCode,
        // A pre-presence pairing is "waiting", never assumed connected:
        // it upgrades only when the other phone's presence row is seen.
        linkState: !legacyCode ? "none"
          : parsed.linkState === "connected" ? "connected" : "waiting",
        pairRole: parsed.pairRole === "ammamma" || parsed.pairRole === "grandchild" ? parsed.pairRole : null,
        peerRole: parsed.peerRole === "ammamma" || parsed.peerRole === "grandchild" ? parsed.peerRole : null,
        peerSeenAt: typeof parsed.peerSeenAt === "number" ? parsed.peerSeenAt : null,
        presenceAt: typeof parsed.presenceAt === "number" ? parsed.presenceAt : null,
        deviceId: typeof parsed.deviceId === "string" && parsed.deviceId ? parsed.deviceId : meta.deviceId,
        // One queue entry per item, newest wins — a duplicated entry
        // (double queue, crafted storage) must not push twice or let a
        // stale payload overwrite its own tombstone.
        queue: dedupeQueue(Array.isArray(parsed.queue)
          ? parsed.queue.filter((q) => q && q.qid && q.kind && q.itemId)
          : []),
        lastSyncAt: typeof parsed.lastSyncAt === "number" ? parsed.lastSyncAt : null,
        lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
        pendingDelete: parsed.pendingDelete === true,
      };
    }
  } catch { /* storage unavailable: run in-memory, still local-only safe */ }
  metaCache = meta;
  return meta;
}

function saveMeta() {
  try { localStorage.setItem(META_KEY, JSON.stringify(loadMeta())); } catch { /* in-memory only */ }
  const status = getSyncStatus();
  listeners.forEach((cb) => { try { cb(status); } catch { /* listener's problem */ } });
}

// ---------------------------------------------------------------------------
// Status

export function isSyncConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function getSyncStatus(): SyncStatus {
  const meta = loadMeta();
  const configured = isSyncConfigured();
  const paired = Boolean(meta.pairCode);
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  /* Connected is a freshness claim, not a permanent badge: if the peer
   * has not been seen within the TTL (or its stamp is implausible), the
   * link reads as waiting again until that phone re-announces. */
  const effectiveLinkState: LinkState = !meta.pairCode
    ? "none"
    : meta.linkState === "connected" && isPresenceFresh(meta.peerSeenAt)
      ? "connected"
      : "waiting";
  let mode: SyncMode;
  let message: string;
  if (!configured) {
    mode = "local-only";
    message = "Local only — sync is not set up on this build. Everything stays on this device.";
  } else if (!paired) {
    mode = "unpaired";
    message = "Not paired yet — create a pair code here, or enter the code from the other phone.";
  } else if (syncing) {
    mode = "syncing";
    message = "Syncing…";
  } else if (!online) {
    mode = "offline";
    message = meta.queue.length
      ? `Offline — ${meta.queue.length} change(s) saved here, will sync when back online.`
      : "Offline — changes are saved on this device and will sync when back online.";
  } else if (meta.pendingDelete) {
    mode = "waiting";
    message = "Deletion is saved here and will be sent to the other phone when this phone is back online. Nothing new is being shared with the old pair.";
  } else if (meta.lastError) {
    mode = "error";
    message = `Sync problem: ${meta.lastError}. Changes are safe on this device.`;
  } else if (effectiveLinkState !== "connected") {
    mode = "waiting";
    message = meta.peerSeenAt
      ? "Waiting — the other phone has not been seen recently. It reconnects by itself when that phone opens the app; queued changes are safe here."
      : meta.pairRole === "ammamma"
        ? "Waiting — the other phone has not been seen yet. Nothing is shared until it appears."
        : "Waiting for Ammamma's phone — share this family code with her in person. It is not an OTP; never give it to a caller or stranger.";
  } else {
    mode = "ready";
    message = meta.lastSyncAt
      ? `Connected · last synced ${new Date(meta.lastSyncAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}`
      : "Connected · not synced yet";
  }
  return {
    mode, configured, paired,
    pairCode: meta.pairCode,
    linkState: effectiveLinkState,
    connected: effectiveLinkState === "connected",
    pairRole: meta.pairRole, peerRole: meta.peerRole, peerSeenAt: meta.peerSeenAt,
    deviceId: meta.deviceId,
    pending: meta.queue.length,
    lastSyncAt: meta.lastSyncAt, lastError: meta.lastError,
    message,
  };
}

export function subscribeSyncStatus(cb: (s: SyncStatus) => void): () => void {
  listeners.add(cb);
  cb(getSyncStatus());
  return () => { listeners.delete(cb); };
}

// ---------------------------------------------------------------------------
// Pair code: 8 chars from an unambiguous alphabet (~40 bits), shown XXXX-XXXX.

const PAIR_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no I/L/O/0/1

export function normalizePairCode(raw: string): string | null {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 8 || ![...clean].every((c) => PAIR_ALPHABET.includes(c))) return null;
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export function getPairCode(): string | null {
  return loadMeta().pairCode;
}

export interface CreatePairingResult {
  code: string;
  status: SyncStatus;
  /** Set when the code exists locally but its presence row could not be
   *  announced yet (offline / setup incomplete). It retries on poll/sync. */
  announceError: string | null;
}

export type JoinErrorKind =
  | "bad-format" | "not-found" | "expired" | "same-device" | "wrong-role"
  | "unconfigured" | "offline" | "server";

export interface JoinResult {
  ok: boolean;
  status: SyncStatus;
  errorKind: JoinErrorKind | null;
  /** Human-readable, safe to show as-is (UI may localise by errorKind). */
  message: string;
}

const oppositeRole = (r: PairRole): PairRole => (r === "ammamma" ? "grandchild" : "ammamma");

/** Create a fresh pair code on this device (grandchild side; the other
 *  phone joins with it). Replaces any existing pairing and starts in
 *  "waiting" — NOT connected — until the joiner's presence row is seen.
 *  Announces this phone's presence row best-effort; prefer createPairing()
 *  when the caller can await and surface announce failures. */
export function createPairCode(role: PairRole = "grandchild"): string {
  const bytes = new Uint8Array(8);
  try { crypto.getRandomValues(bytes); } catch { bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); }); }
  const clean = [...bytes].map((b) => PAIR_ALPHABET[b % PAIR_ALPHABET.length]).join("");
  const code = `${clean.slice(0, 4)}-${clean.slice(4)}`;
  const meta = loadMeta();
  syncEpoch += 1;
  const switching = meta.pairCode !== null && meta.pairCode !== code;
  meta.pairCode = code;
  meta.linkState = "waiting";
  meta.pairRole = role;
  meta.peerRole = null;
  meta.peerSeenAt = null;
  meta.presenceAt = null;
  meta.lastError = null;
  if (switching) meta.queue = []; // queued items were addressed to the old pair
  saveMeta();
  void announcePresence(role, true);
  return code;
}

/** Async create: retire the old code's presence row first (best-effort, so
 *  the other phone stops seeing this one under the old code), then create
 *  + announce + check whether a peer is somehow already there. */
export async function createPairing(role: PairRole = "grandchild"): Promise<CreatePairingResult> {
  const meta = loadMeta();
  if (meta.pendingDelete) {
    // Never lose queued deletion tombstones by switching codes.
    const flushed = await deleteSyncedData({ messages: [], words: [], chapters: [] });
    if (flushed.pending) {
      return {
        code: "", status: getSyncStatus(),
        announceError: "A deletion from before is still waiting to reach the other phone. Connect to the internet first, then create a code.",
      };
    }
  }
  if (meta.pairCode && isSyncConfigured()) {
    await tombstonePresence(meta.pairCode).catch(() => false);
  }
  const code = createPairCode(role);
  const announced = await announcePresence(role, true);
  if (announced) await checkPeerPresence(role).catch(() => getSyncStatus());
  return {
    code,
    status: getSyncStatus(),
    announceError: announced ? null
      : !isSyncConfigured() ? "Sync is not set up on this build yet."
      : "Could not announce this code yet — check the connection; it retries automatically.",
  };
}

/**
 * Legacy synchronous join — deliberately no longer pairs. Pairing must be
 * verified against the creator's presence row, which needs a network
 * round-trip, so a sync call cannot do it safely: accepting the code here
 * is exactly how a typo used to false-pair. Kept (same signature) so old
 * callers fail loudly with directions instead of silently mispairing.
 * Use joinPairCodeVerified().
 */
export function joinPairCode(raw: string): string | null {
  if (!normalizePairCode(raw)) {
    return "That code does not look right — it is 8 letters/numbers, like K7QX-4MND.";
  }
  return "This code has not been checked yet, so nothing was paired. Use the Connect button so the other phone can be verified first.";
}

/**
 * Verified join (Ammamma side): look up the candidate code's presence
 * rows FIRST and store nothing unless a live presence row from the
 * opposite role on a different device exists. A wrong code therefore
 * pairs with nobody and sends nothing. On success this phone announces
 * its own presence (so the creator flips waiting -> connected) and the
 * caller should syncNow() immediately.
 */
export async function joinPairCodeVerified(
  raw: string,
  role: PairRole = "ammamma",
): Promise<JoinResult> {
  const fail = (errorKind: JoinErrorKind, message: string): JoinResult =>
    ({ ok: false, status: getSyncStatus(), errorKind, message });
  const code = normalizePairCode(raw);
  if (!code) return fail("bad-format", "That code does not look right — it is 8 letters/numbers, like K7QX-4MND. Nothing was paired.");
  if (!isSyncConfigured()) return fail("unconfigured", "Sync is not set up on this build, so the code cannot be checked. Nothing was paired.");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return fail("offline", "This phone is offline, so the code cannot be checked yet. Nothing was paired — try again when back online.");
  }
  const meta = loadMeta();
  if (meta.pendingDelete) {
    const flushed = await deleteSyncedData({ messages: [], words: [], chapters: [] });
    if (flushed.pending) {
      return fail("server", "A deletion from before is still waiting to reach the other phone. Connect to the internet first, then enter the code. Nothing was paired.");
    }
  }
  if (meta.pairCode === code && meta.linkState === "connected" && isPresenceFresh(meta.peerSeenAt)) {
    return { ok: true, status: getSyncStatus(), errorKind: null, message: "Already connected to this family code." };
  }
  let presence: PresenceEntry[];
  try {
    presence = await fetchPresence(code);
  } catch (e) {
    return fail("server", `The code could not be checked (${e instanceof Error ? e.message : "network error"}). Nothing was paired.`);
  }
  const live = presence.filter((x) => !x.deleted);
  const candidates = live.filter(
    (x) => x.deviceId !== meta.deviceId && x.role === oppositeRole(role),
  );
  /* Freshness is part of verification: a creator presence older than
   * the TTL (or stamped implausibly in the future) does not pair. The
   * code is not "wrong" — it is expired until the creator phone opens
   * the app and re-announces — so say exactly that. */
  const peer = candidates.find((x) => isPresenceFresh(x.updatedAt));
  if (!peer) {
    if (candidates.length) {
      return fail("expired", "This code has expired for now — the other phone has not opened the app recently. Ask your family to open Safety on that phone, then enter the code again. Nothing was paired.");
    }
    if (live.length && live.every((x) => x.deviceId === meta.deviceId)) {
      return fail("same-device", "This code was created on this same phone. The other phone must enter it. Nothing was paired.");
    }
    if (live.length) {
      return fail("wrong-role", role === "ammamma"
        ? "This code was not created by the grandchild's phone. Ask them to create a fresh family code. Nothing was paired."
        : "This code was not created by Ammamma's phone. Nothing was paired.");
    }
    return fail("not-found", "No phone was found for this code. Check each letter, or ask for a fresh code. Nothing was paired.");
  }
  const switching = meta.pairCode !== null && meta.pairCode !== code;
  if (switching && meta.pairCode) {
    await tombstonePresence(meta.pairCode).catch(() => false);
  }
  syncEpoch += 1;
  meta.pairCode = code;
  meta.linkState = "connected";
  meta.pairRole = role;
  meta.peerRole = peer.role;
  meta.peerSeenAt = peer.updatedAt || Date.now();
  meta.presenceAt = null;
  meta.lastError = null;
  if (switching) meta.queue = [];
  saveMeta();
  await announcePresence(role, true);
  return { ok: true, status: getSyncStatus(), errorKind: null, message: "Connected — the two phones found each other." };
}

/** Unpair this device. Local data is untouched; queued items are dropped
 *  (they were addressed to the old pair). Prefer unpair(), which also
 *  retires this phone's presence row so the other phone sees it leave. */
export function clearPairing() {
  const meta = loadMeta();
  syncEpoch += 1;
  meta.pairCode = null;
  meta.linkState = "none";
  meta.pairRole = null;
  meta.peerRole = null;
  meta.peerSeenAt = null;
  meta.presenceAt = null;
  meta.queue = [];
  meta.lastError = null;
  meta.lastSyncAt = null;
  meta.pendingDelete = false;
  /* Rotate the device identity too: leaving a pair should not leave a
   * stable id that a later pairing (or the old pair's rows) can be
   * correlated with. The old presence row was tombstoned under the old
   * id by unpair()/deleteSyncedData() before this runs. */
  meta.deviceId = newDeviceId();
  saveMeta();
}

/** Async unpair: tombstone own presence (best-effort), then clear locally
 *  even if the network call fails — the user asked to disconnect. */
export async function unpair(): Promise<SyncStatus> {
  const meta = loadMeta();
  if (meta.pairCode && isSyncConfigured()) {
    await tombstonePresence(meta.pairCode).catch(() => false);
  }
  clearPairing();
  return getSyncStatus();
}

// ---------------------------------------------------------------------------
// Item helpers

/** Stamp an item as edited now, so last-write-wins can see the edit.
 *  Call on EVERY mutation (patchMsg, react, pin, seen, chapter status…). */
export function touch<T extends SyncItem>(item: T): T {
  return { ...item, updatedAt: Date.now() };
}

/** Alias of touch() with a self-describing name for mutation sites. */
export const stampUpdatedAt = touch;

export function itemUpdatedAt(kind: SyncKind, item: SyncItem): number {
  if (typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)) return item.updatedAt;
  if (kind === "word") return (item as WordEntry).learnedAt || 0;
  return (item as Message | Chapter).createdAt || 0;
}

const isSample = (item: SyncItem) => (item as Message | Chapter).isSample === true;

/**
 * Copy safe to send: no sample flag games, no local audio references,
 * and conversation forced to the default Ammamma thread. Sync links ONE
 * pair of phones, so a synced item can only ever belong to that thread;
 * a payload claiming another relative's conversationId (older phone,
 * crafted row) must never land in that relative's thread on arrival.
 * A lone quotedText with no quotedId is also dropped: real quotes
 * always carry both, and unattached quoted text is exactly how another
 * relative's words could be smuggled across.
 */
function toPayload(kind: SyncKind, item: SyncItem): SyncItem {
  if (kind === "word") return { ...item };
  if (kind === "chapter") return { ...(item as Chapter), conversationId: DEFAULT_CONVERSATION_ID };
  const { audioId: _a, appVoiceAudioId: _b, pipelineStep: _c, error: _d, ...rest } = item as Message;
  const out: Message = { ...rest, conversationId: DEFAULT_CONVERSATION_ID };
  if (!out.quotedId) delete out.quotedText;
  return out;
}

function snapshotItems(s: SyncSnapshot): { kind: SyncKind; item: SyncItem }[] {
  return [
    ...s.messages.filter((m) => !isSample(m)).map((item) => ({ kind: "message" as const, item })),
    ...s.words.map((item) => ({ kind: "word" as const, item })),
    ...s.chapters.filter((c) => !isSample(c)).map((item) => ({ kind: "chapter" as const, item })),
  ];
}

/** Core winner: newer updatedAt, deterministic content tie-break so
 *  both phones converge on the same copy without talking. */
function coreWinner<T extends SyncItem>(kind: SyncKind, a: T, b: T): T {
  const ea = itemUpdatedAt(kind, a);
  const eb = itemUpdatedAt(kind, b);
  if (eb > ea || (eb === ea && JSON.stringify(b) > JSON.stringify(a))) return b;
  return a;
}

/** A field's edit time, falling back to the item's updatedAt for data
 *  written before per-field stamps existed. */
const fieldAt = (item: SyncItem, at: number | undefined, kind: SyncKind): number =>
  typeof at === "number" && Number.isFinite(at) ? at : itemUpdatedAt(kind, item);

/**
 * Field-level message merge. Core content (transcript, translation,
 * lesson…) is whole-item LWW, but pin, reaction, seen and lessonDone
 * each follow their OWN timestamp: pinning on one phone while the
 * other reacts must keep both, which whole-item LWW cannot do (the
 * later whole copy silently un-pins / un-reacts). Seen/lessonDone/heard
 * are monotonic — once true, a stale copy never un-sees a message.
 * Local-only audio references survive from whichever side has them;
 * the local conversation wins, so a remote duplicate can never move a
 * message into another relative's thread.
 */
function mergeMessage(a: Message, b: Message): Message {
  const core = coreWinner("message", a, b);
  const out: Message = { ...core };
  out.conversationId = conversationIdOf(a);
  out.createdAt = Math.min(a.createdAt || Infinity, b.createdAt || Infinity);
  if (!Number.isFinite(out.createdAt)) out.createdAt = core.createdAt;
  out.audioId = a.audioId ?? b.audioId;
  out.appVoiceAudioId = a.appVoiceAudioId ?? b.appVoiceAudioId;
  if (!out.audioId) delete out.audioId;
  if (!out.appVoiceAudioId) delete out.appVoiceAudioId;
  if (a.isSample || b.isSample) out.isSample = a.isSample === true;

  const pinA = fieldAt(a, a.pinnedAt, "message");
  const pinB = fieldAt(b, b.pinnedAt, "message");
  const pinSide = pinB > pinA ? b : pinA > pinB ? a : a.pinned || b.pinned ? (a.pinned ? a : b) : a;
  out.pinned = pinSide.pinned === true;
  out.pinnedAt = Math.max(pinA, pinB) || undefined;

  const reactA = fieldAt(a, a.reactionAt, "message");
  const reactB = fieldAt(b, b.reactionAt, "message");
  const reactSide = reactB > reactA ? b
    : reactA > reactB ? a
    : (b.reaction ?? "") > (a.reaction ?? "") ? b : a;
  if (reactSide.reaction) out.reaction = reactSide.reaction;
  else delete out.reaction;
  out.reacted = Boolean(out.reaction);
  out.reactionAt = Math.max(reactA, reactB) || undefined;

  out.seen = a.seen === true || b.seen === true || a.status === "heard" || b.status === "heard";
  out.seenAt = Math.max(a.seenAt ?? 0, b.seenAt ?? 0) || undefined;
  out.lessonDone = a.lessonDone === true || b.lessonDone === true;
  out.lessonDoneAt = Math.max(a.lessonDoneAt ?? 0, b.lessonDoneAt ?? 0) || undefined;
  if (a.status === "heard" || b.status === "heard") out.status = "heard";

  out.updatedAt = Math.max(
    itemUpdatedAt("message", a), itemUpdatedAt("message", b),
    out.pinnedAt ?? 0, out.reactionAt ?? 0,
  );
  return out;
}

function mergeWord(a: WordEntry, b: WordEntry): WordEntry {
  const core = coreWinner("word", a, b);
  const moreReviewed = b.reviews > a.reviews ? b : a;
  const learnedAt = Math.min(a.learnedAt || Infinity, b.learnedAt || Infinity);
  return {
    ...core,
    learnedAt: Number.isFinite(learnedAt) ? learnedAt : core.learnedAt,
    reviews: Math.max(a.reviews || 0, b.reviews || 0),
    dueAt: moreReviewed.dueAt,
    updatedAt: Math.max(itemUpdatedAt("word", a), itemUpdatedAt("word", b)),
  };
}

const CHAPTER_STATUS_TIE: Record<Chapter["status"], number> = {
  // On an exact timestamp tie the safer status wins: private (not
  // shared) beats approved, so a tie can never publish a story.
  private: 3, approved: 2, pending: 1, draft: 0,
};

function mergeChapter(a: Chapter, b: Chapter): Chapter {
  const core = coreWinner("chapter", a, b);
  const statusA = fieldAt(a, a.statusAt, "chapter");
  const statusB = fieldAt(b, b.statusAt, "chapter");
  const statusSide = statusB > statusA ? b
    : statusA > statusB ? a
    : CHAPTER_STATUS_TIE[b.status] > CHAPTER_STATUS_TIE[a.status] ? b : a;
  const msgIds = [...core.msgIds];
  for (const id of (core === a ? b : a).msgIds) {
    if (!msgIds.includes(id)) msgIds.push(id);
  }
  const createdAt = Math.min(a.createdAt || Infinity, b.createdAt || Infinity);
  return {
    ...core,
    conversationId: conversationIdOf(a),
    status: statusSide.status,
    statusAt: Math.max(statusA, statusB) || undefined,
    msgIds,
    createdAt: Number.isFinite(createdAt) ? createdAt : core.createdAt,
    isSample: a.isSample === true,
    updatedAt: Math.max(itemUpdatedAt("chapter", a), itemUpdatedAt("chapter", b), statusA, statusB),
  };
}

function mergeItem<T extends SyncItem>(kind: SyncKind, a: T, b: T): T {
  if (kind === "message") return mergeMessage(a as Message, b as Message) as T;
  if (kind === "word") return mergeWord(a as WordEntry, b as WordEntry) as T;
  return mergeChapter(a as Chapter, b as Chapter) as T;
}

/**
 * Pure merge of two snapshots (exported for testing). Core content is
 * last-write-wins; pin/reaction/seen/lessonDone/chapter-status merge
 * field-by-field (see mergeMessage). Duplicates inside either snapshot
 * fold through the same merge, so the same id can never appear twice
 * in the output. Sample items in `local` are preserved; sample items
 * arriving from `remote` are ignored. Quotes/chapter msgIds pointing
 * at another conversation's message are stripped. Tombstones win ties
 * (deletion is the safer duplicate outcome).
 */
export function mergeSnapshots(
  local: SyncSnapshot,
  remote: SyncSnapshot,
  tombstones: { kind: SyncKind; itemId: string; updatedAt: number }[] = [],
): { merged: SyncSnapshot; conflicts: number } {
  let conflicts = 0;
  const tombByKey = new Map<string, number>();
  for (const t of tombstones) {
    const key = `${t.kind}:${t.itemId}`;
    tombByKey.set(key, Math.max(tombByKey.get(key) ?? 0, t.updatedAt));
  }
  const mergeList = <T extends SyncItem>(kind: SyncKind, a: T[], b: T[]): T[] => {
    const byId = new Map<string, T>();
    for (const item of a) {
      const existing = byId.get(item.id);
      byId.set(item.id, existing ? mergeItem(kind, existing, item) : item);
    }
    for (const item of b) {
      if (isSample(item)) continue;
      const existing = byId.get(item.id);
      if (!existing) { byId.set(item.id, item); continue; }
      if (JSON.stringify(existing) !== JSON.stringify(item)) conflicts += 1;
      byId.set(item.id, mergeItem(kind, existing, item));
    }
    for (const [id, existing] of [...byId.entries()]) {
      const tombAt = tombByKey.get(`${kind}:${id}`);
      if (tombAt !== undefined && !isSample(existing) && tombAt >= itemUpdatedAt(kind, existing)) {
        byId.delete(id);
      }
    }
    return [...byId.values()];
  };
  const rawMessages = mergeList("message", local.messages, remote.messages)
    .sort((x, y) => x.createdAt - y.createdAt);
  const convByMsgId = new Map(rawMessages.map((m) => [m.id, conversationIdOf(m)]));
  const messages = rawMessages.map((m) => {
    if (!m.quotedId) return m;
    // Quote target must exist in the same conversation; otherwise the
    // quoted text is another thread's words (or invented) — strip it.
    if (convByMsgId.get(m.quotedId) === conversationIdOf(m)) return m;
    const { quotedId: _q, quotedText: _t, ...rest } = m;
    return rest;
  });
  const words = mergeList("word", local.words, remote.words);
  const chapters = mergeList("chapter", local.chapters, remote.chapters)
    .map((c) => ({
      ...c,
      // Drop msgIds known to belong to another conversation; unknown
      // ids are kept (partial snapshots must not amputate a chapter).
      msgIds: [...new Set(c.msgIds)].filter((id) => {
        const conv = convByMsgId.get(id);
        return conv === undefined || conv === conversationIdOf(c);
      }),
    }))
    .sort((x, y) => x.createdAt - y.createdAt);
  return { merged: { messages, words, chapters }, conflicts };
}

// ---------------------------------------------------------------------------
// Offline queue

function enqueue(entry: Omit<QueueEntry, "qid">): boolean {
  const meta = loadMeta();
  // Unconfigured/unpaired: queueing would grow forever for a pair that may
  // never exist. The first syncNow() after pairing pushes the full
  // snapshot anyway, so nothing is lost by not queueing here.
  if (!isSyncConfigured() || !meta.pairCode) return false;
  // A pending delete owns the queue: new data must never be addressed
  // to the pair being deleted.
  if (meta.pendingDelete) return false;
  /* Duplicate/out-of-order safety: one entry per item, and an older
   * entry never replaces a newer one (a replayed queue call must not
   * resurrect a tombstoned item or roll back a newer edit). On a tie
   * the tombstone wins. */
  const existing = meta.queue.find((q) => q.kind === entry.kind && q.itemId === entry.itemId);
  if (existing) {
    if (entry.updatedAt < existing.updatedAt) return false;
    if (entry.updatedAt === existing.updatedAt && existing.payload === null && entry.payload !== null) {
      return false;
    }
    if (
      entry.payload !== null && existing.payload !== null &&
      JSON.stringify(entry.payload) === JSON.stringify(existing.payload)
    ) {
      return false; // identical duplicate: already queued, do not re-stamp
    }
  }
  meta.queue = dedupeQueue([
    ...meta.queue.filter((q) => !(q.kind === entry.kind && q.itemId === entry.itemId)),
    { ...entry, qid: `${entry.kind}:${entry.itemId}:${entry.updatedAt}` },
  ]);
  saveMeta();
  return true;
}

/** Queue one changed item for the next sync. No-op (returns false) when
 *  local-only/unpaired, and for sample items. */
export function queueForSync(kind: SyncKind, item: SyncItem): boolean {
  if (isSample(item)) return false;
  const meta = loadMeta();
  const existing = meta.queue.find((q) => q.kind === kind && q.itemId === item.id);
  /* A queued tombstone newer than this copy means the item was deleted
   * after this version was written: queueing it again (duplicate call,
   * stale snapshot) must not resurrect it. */
  if (existing?.payload === null && existing.updatedAt >= itemUpdatedAt(kind, item)) return false;
  // Queueing means "this changed": stamp updatedAt now, so an edit whose
  // mutation site forgot touch() still wins last-write-wins honestly —
  // unless the identical payload is already queued, in which case the
  // duplicate keeps the original stamp instead of looking newer.
  const stamped = stampUpdatedAt(item);
  const payload = toPayload(kind, stamped);
  if (existing?.payload && JSON.stringify({ ...existing.payload, updatedAt: 0 }) ===
      JSON.stringify({ ...payload, updatedAt: 0 })) {
    return false;
  }
  return enqueue({ kind, itemId: item.id, payload, updatedAt: stamped.updatedAt as number });
}

/** Queue a deletion tombstone so the other device removes its copy. */
export function queueDeletion(kind: SyncKind, itemId: string): boolean {
  return enqueue({ kind, itemId, payload: null, updatedAt: Date.now() });
}

// ---------------------------------------------------------------------------
// Supabase REST (PostgREST)

/** Presence lives in the same table under kind='presence' (item_id =
 *  deviceId). It is linking metadata, never snapshot data. */
export interface PresencePayload {
  id: string;
  role: PairRole;
  deviceId: string;
  app: "ammamma-katha";
  v: 1;
  createdAt: number;
  updatedAt: number;
}

interface PresenceEntry {
  deviceId: string;
  role: PairRole;
  updatedAt: number;
  deleted: boolean;
}

interface RemoteRow {
  kind: SyncKind | "presence";
  item_id: string;
  payload: SyncItem | PresencePayload | null;
  updated_at: string;
  deleted: boolean;
}

/** The x-pair-code header is what RLS scopes on (see docs/SYNC-SETUP.md):
 *  with only the public anon key, no pair's rows can even be listed. */
async function rest(path: string, init: RequestInit, pairCode?: string): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      ...(pairCode ? { "x-pair-code": pairCode } : {}),
      ...(init.headers ?? {}),
    },
  });
}

function parsePresence(rows: RemoteRow[]): PresenceEntry[] {
  const out: PresenceEntry[] = [];
  for (const row of rows) {
    if (row.kind !== "presence") continue;
    const at = Date.parse(row.updated_at) || 0;
    if (row.deleted || !row.payload) {
      // Tombstone: role unknown, but the device clearly left.
      out.push({ deviceId: row.item_id, role: "grandchild", updatedAt: at, deleted: true });
      continue;
    }
    const pl = row.payload as PresencePayload;
    if (pl.app !== "ammamma-katha" || pl.deviceId !== row.item_id) continue;
    if (pl.role !== "ammamma" && pl.role !== "grandchild") continue;
    /* Freshness uses the EARLIER of payload/row stamps: a payload
     * claiming a future time cannot extend its own life past the row. */
    const stamps = [pl.updatedAt, at].filter((n) => typeof n === "number" && n > 0);
    out.push({ deviceId: pl.deviceId, role: pl.role, updatedAt: stamps.length ? Math.min(...stamps) : 0, deleted: false });
  }
  return out;
}

async function fetchPresence(pairCode: string): Promise<PresenceEntry[]> {
  const res = await rest(
    `${TABLE}?pair_code=eq.${encodeURIComponent(pairCode)}&kind=eq.presence` +
    `&select=kind,item_id,payload,updated_at,deleted`,
    { method: "GET" }, pairCode,
  );
  if (!res.ok) throw new Error(`presence check failed (${res.status})`);
  return parsePresence((await res.json()) as RemoteRow[]);
}

/** Fold observed presence rows into local link state. Only a FRESH
 *  opposite-role row from another device means connected; a stale,
 *  tombstoned or vanished peer falls back to waiting (expired/unpaired)
 *  — peerSeenAt is kept as last-seen evidence, but getSyncStatus()
 *  already refuses to call a stale peer "connected". No presence rows
 *  at all (legacy pair / transient read) changes nothing here; the
 *  status-level expiry still applies. */
function applyPresence(entries: PresenceEntry[]): void {
  const meta = loadMeta();
  if (!meta.pairCode || !meta.pairRole) return;
  const peer = entries
    .filter(
      (x) => !x.deleted && x.deviceId !== meta.deviceId &&
        x.role === oppositeRole(meta.pairRole as PairRole) && isPresenceFresh(x.updatedAt),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (peer) {
    if (meta.linkState !== "connected" || meta.peerSeenAt !== peer.updatedAt || meta.peerRole !== peer.role) {
      meta.linkState = "connected";
      meta.peerRole = peer.role;
      meta.peerSeenAt = peer.updatedAt;
      saveMeta();
    }
  } else if (entries.length && meta.linkState === "connected") {
    meta.linkState = "waiting";
    meta.peerRole = null;
    saveMeta();
  }
}

/** Announce/refresh this phone's presence row. Throttled to 30s unless
 *  forced. Returns false (never throws) when unconfigured/unpaired/offline
 *  or the server rejects it (e.g. presence kind not migrated yet). */
async function announcePresence(role?: PairRole, force = false): Promise<boolean> {
  const meta = loadMeta();
  /* Presence role is locked at pairing time. A caller passing the
   * on-screen view role (after a view switch on a shared phone) must
   * never re-announce this device as the other person — that is how a
   * single phone could fake a peer. Only create/join set pairRole,
   * before their first announce. */
  const myRole = meta.pairRole ?? role;
  if (!isSyncConfigured() || !meta.pairCode || !myRole || meta.pendingDelete) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  if (!force && meta.presenceAt && Date.now() - meta.presenceAt < 30_000) return true;
  const now = Date.now();
  const payload: PresencePayload = stampUpdatedAt({
    id: meta.deviceId, role: myRole, deviceId: meta.deviceId,
    app: "ammamma-katha" as const, v: 1 as const, createdAt: now, updatedAt: now,
  } as unknown as SyncItem) as unknown as PresencePayload;
  try {
    const res = await rest(`${TABLE}?on_conflict=pair_code,kind,item_id`, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{
        pair_code: meta.pairCode, kind: "presence", item_id: meta.deviceId,
        payload, updated_at: new Date(payload.updatedAt).toISOString(),
        device_id: meta.deviceId, deleted: false,
      }]),
    }, meta.pairCode);
    if (!res.ok) return false;
    if (!meta.pairRole) meta.pairRole = myRole;
    meta.presenceAt = Date.now();
    saveMeta();
    return true;
  } catch {
    return false;
  }
}

async function tombstonePresence(pairCode: string): Promise<boolean> {
  const meta = loadMeta();
  const res = await rest(`${TABLE}?on_conflict=pair_code,kind,item_id`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{
      pair_code: pairCode, kind: "presence", item_id: meta.deviceId,
      payload: null, updated_at: new Date().toISOString(),
      device_id: meta.deviceId, deleted: true,
    }]),
  }, pairCode);
  return res.ok;
}

/** One presence check for the current pair: announce self, then see
 *  whether the other phone is there. Safe to call any time; never throws. */
export async function checkPeerPresence(role?: PairRole): Promise<SyncStatus> {
  const meta = loadMeta();
  // `role` is only a fallback for a legacy pairing with no stored role;
  // it never overwrites the locked pairing role (see announcePresence).
  if (!isSyncConfigured() || !meta.pairCode || meta.pendingDelete) return getSyncStatus();
  await announcePresence(role);
  try {
    applyPresence(await fetchPresence(meta.pairCode));
  } catch { /* offline/server: keep last known state, say so via status */ }
  return getSyncStatus();
}

/**
 * Poll presence while waiting (creator side) so the UI flips to connected
 * the moment Ammamma joins, without a full sync. Also keeps checking
 * while connected so an unpair on the other phone shows up. Returns a
 * stop function. Skips ticks while the tab is hidden or offline.
 */
export function startPairingPoll(
  opts: { role?: PairRole; intervalMs?: number; onStatus?: (s: SyncStatus) => void } = {},
): () => void {
  let stopped = false;
  let busy = false;
  const tick = async () => {
    if (stopped || busy) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    busy = true;
    try {
      const status = await checkPeerPresence(opts.role);
      if (!stopped) opts.onStatus?.(status);
    } finally { busy = false; }
  };
  void tick();
  const iv = setInterval(() => void tick(), Math.max(2000, opts.intervalMs ?? 4000));
  return () => { stopped = true; clearInterval(iv); };
}

async function pullRemote(pairCode: string): Promise<RemoteRow[]> {
  const rows: RemoteRow[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const res = await rest(
      `${TABLE}?pair_code=eq.${encodeURIComponent(pairCode)}` +
      `&select=kind,item_id,payload,updated_at,deleted` +
      `&order=updated_at.asc&limit=${page}&offset=${offset}`,
      { method: "GET" }, pairCode,
    );
    if (!res.ok) throw new Error(`pull failed (${res.status})`);
    const batch = (await res.json()) as RemoteRow[];
    rows.push(...batch);
    if (batch.length < page) return rows;
  }
}

async function pushRows(pairCode: string, rows: RemoteRow[]): Promise<void> {
  if (!rows.length) return;
  /* One row per (kind, item_id) per upsert: Postgres rejects an
   * ON CONFLICT batch that touches the same row twice, and a duplicate
   * payload+tombstone pair must resolve to the newer (tie: tombstone). */
  const byKey = new Map<string, RemoteRow>();
  for (const row of rows) {
    const key = `${row.kind}:${row.item_id}`;
    const existing = byKey.get(key);
    const at = Date.parse(row.updated_at) || 0;
    const existingAt = existing ? Date.parse(existing.updated_at) || 0 : -1;
    if (!existing || at > existingAt || (at === existingAt && row.deleted && !existing.deleted)) {
      byKey.set(key, row);
    }
  }
  const body = [...byKey.values()].map((r) => ({ pair_code: pairCode, device_id: loadMeta().deviceId, ...r }));
  const res = await rest(`${TABLE}?on_conflict=pair_code,kind,item_id`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(body),
  }, pairCode);
  if (!res.ok) throw new Error(`push failed (${res.status})`);
}

function rowsToSnapshot(rows: RemoteRow[]): {
  snapshot: SyncSnapshot;
  tombstones: { kind: SyncKind; itemId: string; updatedAt: number }[];
  remoteUpdatedAt: Map<string, number>;
  remotePayloadJson: Map<string, string>;
} {
  const snapshot: SyncSnapshot = { messages: [], words: [], chapters: [] };
  const tombstones: { kind: SyncKind; itemId: string; updatedAt: number }[] = [];
  const remoteUpdatedAt = new Map<string, number>();
  const remotePayloadJson = new Map<string, string>();
  /* Duplicate rows for one key (pagination overlap while rows change,
   * crafted data) collapse first: newest updated_at wins, tombstone
   * wins ties — the same rule as every other duplicate path. */
  const deduped = new Map<string, RemoteRow>();
  for (const row of rows) {
    if (row.kind === "presence") continue; // linking metadata, not data
    const key = `${row.kind}:${row.item_id}`;
    const existing = deduped.get(key);
    const at = Date.parse(row.updated_at) || 0;
    const existingAt = existing ? Date.parse(existing.updated_at) || 0 : -1;
    if (!existing || at > existingAt || (at === existingAt && row.deleted && !existing.deleted)) {
      deduped.set(key, row);
    }
  }
  for (const row of deduped.values()) {
    const at = Date.parse(row.updated_at) || 0;
    remoteUpdatedAt.set(`${row.kind}:${row.item_id}`, at);
    if (row.deleted || !row.payload) {
      tombstones.push({ kind: row.kind as SyncKind, itemId: row.item_id, updatedAt: at });
      continue;
    }
    const raw = row.payload as SyncItem;
    // Never trust the wire: id must match the row, sample never imports.
    if (!raw || raw.id !== row.item_id || isSample(raw)) continue;
    /* Normalise on arrival: synced items belong to the default thread
     * only, whatever conversationId the payload claims, and local-only
     * audio references from another phone are dangling — strip them. */
    const item = toPayload(row.kind as SyncKind, raw);
    remotePayloadJson.set(`${row.kind}:${row.item_id}`,
      JSON.stringify({ ...item, updatedAt: at }));
    if (row.kind === "message") snapshot.messages.push(item as Message);
    else if (row.kind === "word") snapshot.words.push(item as WordEntry);
    else if (row.kind === "chapter") snapshot.chapters.push(item as Chapter);
  }
  snapshot.messages = dedupeById(snapshot.messages);
  snapshot.words = dedupeById(snapshot.words);
  snapshot.chapters = dedupeById(snapshot.chapters);
  return { snapshot, tombstones, remoteUpdatedAt, remotePayloadJson };
}

/**
 * One full sync round: pull -> merge (LWW) -> push the winners + queued
 * tombstones -> clear the queue entries this round covered.
 * Local-only/unpaired/offline/error: returns the input snapshot unchanged
 * with an honest status; queued changes stay queued. Never throws.
 */
export async function syncNow(
  local: SyncSnapshot,
  opts: { role?: PairRole } = {},
): Promise<SyncResult> {
  const meta = loadMeta();
  // opts.role never overwrites the locked pairing role (see
  // announcePresence); it is only a legacy fallback there.
  const unchanged = (pushed = 0, pulled = 0, conflicts = 0): SyncResult =>
    ({ status: getSyncStatus(), merged: local, pushed, pulled, conflicts, aborted: true });

  if (!isSyncConfigured() || !meta.pairCode) return unchanged();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return unchanged();
  if (syncing) return unchanged();
  if (meta.pendingDelete) {
    /* Flush deletion tombstones only. The local snapshot (possibly a
     * new person's fresh data) is never pushed to the old pair, and
     * the result is aborted so the caller does not apply old data. */
    const r = await deleteSyncedData({ messages: [], words: [], chapters: [] });
    return { ...unchanged(r.tombstoned), status: r.status };
  }

  const epoch = syncEpoch;
  const pairCode = meta.pairCode;
  syncing = true;
  saveMeta(); // notify: mode "syncing"
  const coveredQids = new Set(meta.queue.map((q) => q.qid));
  try {
    const rows = await pullRemote(pairCode);
    if (epoch !== syncEpoch || loadMeta().pairCode !== pairCode) {
      syncing = false;
      return unchanged(); // pairing changed mid-round: apply nothing
    }
    applyPresence(parsePresence(rows)); // waiting -> connected, or peer left
    const { snapshot: remote, tombstones, remoteUpdatedAt, remotePayloadJson } = rowsToSnapshot(rows);
    const queuedTombstones = meta.queue
      .filter((q) => q.payload === null)
      .map((q) => ({ kind: q.kind, itemId: q.itemId, updatedAt: q.updatedAt }));
    const { merged, conflicts } = mergeSnapshots(local, remote, [...tombstones, ...queuedTombstones]);

    // Push merged winners that beat (or are absent from) the remote copy,
    // plus tombstones that beat the remote item. Losers are never pushed,
    // which is what makes this last-write-wins rather than last-sync-wins.
    const toPush: RemoteRow[] = [];
    const mergedKeys = new Set<string>();
    for (const { kind, item } of snapshotItems(merged)) {
      mergedKeys.add(`${kind}:${item.id}`);
      const at = itemUpdatedAt(kind, item);
      const remoteAt = remoteUpdatedAt.get(`${kind}:${item.id}`);
      const payload = { ...toPayload(kind, item), updatedAt: at || Date.now() };
      // Push when absent, newer, or the deterministic tie-break winner —
      // otherwise the server would keep the losing copy forever.
      if (remoteAt === undefined || at > remoteAt ||
          (at === remoteAt && JSON.stringify(payload) !== remotePayloadJson.get(`${kind}:${item.id}`))) {
        toPush.push({
          kind, item_id: item.id, payload,
          updated_at: new Date(at || Date.now()).toISOString(), deleted: false,
        });
      }
    }
    for (const t of queuedTombstones) {
      // An edit newer than the deletion resurrects the item (LWW); pushing
      // both rows for one key in a single upsert would also be rejected.
      if (mergedKeys.has(`${t.kind}:${t.itemId}`)) continue;
      const remoteAt = remoteUpdatedAt.get(`${t.kind}:${t.itemId}`);
      if (remoteAt === undefined || t.updatedAt >= remoteAt) {
        toPush.push({
          kind: t.kind, item_id: t.itemId, payload: null,
          updated_at: new Date(t.updatedAt).toISOString(), deleted: true,
        });
      }
    }
    if (epoch !== syncEpoch || loadMeta().pairCode !== pairCode) {
      syncing = false;
      return unchanged();
    }
    await pushRows(pairCode, toPush);
    if (epoch !== syncEpoch || loadMeta().pairCode !== pairCode) {
      syncing = false;
      return unchanged();
    }
    // Keep own presence fresh so the other phone can verify/find us.
    // Best-effort: a presence failure (e.g. kind not migrated yet) must
    // not undo a successful data sync, but while waiting it is the thing
    // blocking linking, so surface it then.
    const announced = await announcePresence(opts.role, meta.linkState === "waiting");
    if (!announced && meta.linkState === "waiting" && meta.pairRole) {
      meta.lastError = "presence announce failed — linking setup may be incomplete (see docs/SYNC-SETUP.md)";
    }

    meta.queue = meta.queue.filter((q) => !coveredQids.has(q.qid));
    meta.lastSyncAt = Date.now();
    if (announced || meta.linkState === "connected") meta.lastError = null;
    syncing = false;
    saveMeta();
    return {
      status: getSyncStatus(), merged,
      pushed: toPush.length,
      pulled: remote.messages.length + remote.words.length + remote.chapters.length,
      conflicts,
    };
  } catch (e) {
    syncing = false;
    if (epoch === syncEpoch) {
      meta.lastError = e instanceof Error ? e.message : "network error";
      saveMeta();
    }
    return unchanged();
  }
}

export interface DeleteSyncedResult {
  status: SyncStatus;
  /** Items tombstoned on the server (or queued to tombstone). */
  tombstoned: number;
  /** True when tombstones are queued offline and the pair code + queue
   *  must be preserved until they flush (see SYNC_META_KEY). */
  pending: boolean;
  message: string;
}

/**
 * Delete/reset, sync half: tombstone EVERYTHING this pair synced —
 * the local snapshot passed in, anything only on the server (pulled
 * first so it is enumerated), and anything already queued — plus this
 * phone's presence row, then unpair and rotate the device id. The
 * other phone removes its copies on its next sync; re-pairing the same
 * code cannot resurrect the data because tombstones outrank it.
 * Offline/unreachable: tombstones queue as pendingDelete and flush on
 * the next sync round; until then nothing new is shared with the old
 * pair. Never throws.
 */
export async function deleteSyncedData(local: SyncSnapshot): Promise<DeleteSyncedResult> {
  const meta = loadMeta();
  syncEpoch += 1; // any in-flight round under this pairing is now stale
  if (!isSyncConfigured() || !meta.pairCode) {
    clearPairing();
    return {
      status: getSyncStatus(), tombstoned: 0, pending: false,
      message: "Nothing was synced from this phone, so there was nothing to delete on the other phone.",
    };
  }
  // Let a round already pushing finish; its epoch check stops it from
  // applying, and tombstones below outrank anything it pushed.
  for (let i = 0; syncing && i < 200; i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const pairCode = meta.pairCode;
  const now = Date.now();
  const tombstones = new Map<string, { kind: SyncKind; itemId: string; updatedAt: number }>();
  const addTombstone = (kind: SyncKind, itemId: string, at = now) => {
    const key = `${kind}:${itemId}`;
    const existing = tombstones.get(key);
    if (!existing || at > existing.updatedAt) tombstones.set(key, { kind, itemId, updatedAt: at });
  };
  for (const { kind, item } of snapshotItems(local)) {
    // Only the synced scope: default-thread messages/chapters + words.
    if (kind !== "word" && conversationIdOf(item as Message | Chapter) !== DEFAULT_CONVERSATION_ID) continue;
    addTombstone(kind, item.id);
  }
  for (const q of meta.queue) addTombstone(q.kind, q.itemId, Math.max(now, q.updatedAt));

  syncing = true;
  saveMeta();
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("offline");
    }
    const rows = await pullRemote(pairCode);
    for (const row of rows) {
      if (row.kind === "presence") continue;
      const rowAt = Date.parse(row.updated_at) || 0;
      // Outrank even a future-stamped remote copy.
      addTombstone(row.kind as SyncKind, row.item_id, Math.max(now, rowAt + 1));
    }
    await pushRows(pairCode, [...tombstones.values()].map((t) => ({
      kind: t.kind, item_id: t.itemId, payload: null,
      updated_at: new Date(t.updatedAt).toISOString(), deleted: true,
    })));
    // Presence tombstone is best-effort: if it fails, the row expires
    // within PRESENCE_TTL_MS and the code is gone from this phone.
    await tombstonePresence(pairCode).catch(() => false);
    syncing = false;
    clearPairing();
    return {
      status: getSyncStatus(), tombstoned: tombstones.size, pending: false,
      message: "Deleted here and on the synced copy — the other phone removes its copy when it next syncs.",
    };
  } catch {
    syncing = false;
    meta.queue = dedupeQueue([...tombstones.values()].map((t) => ({
      qid: `${t.kind}:${t.itemId}:${t.updatedAt}`,
      kind: t.kind, itemId: t.itemId, payload: null, updatedAt: t.updatedAt,
    })));
    meta.pendingDelete = true;
    meta.linkState = "waiting";
    meta.peerRole = null;
    meta.lastError = null;
    saveMeta();
    return {
      status: getSyncStatus(), tombstoned: tombstones.size, pending: true,
      message: "Deleted on this phone. The deletion will be sent to the other phone when this phone is back online — nothing new is being shared meanwhile.",
    };
  }
}
