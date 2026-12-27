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
// last-write-wins per item on `updatedAt` (falling back to
// createdAt/learnedAt). syncNow() pulls first, merges, then pushes only
// the items that actually win, so a stale device cannot overwrite a newer
// edit just by syncing later. Edits made while offline (or while a sync
// fails) sit in a persisted queue and flush on the next syncNow().
//
// Never synced: the sample story/chat (isSample), audio blobs (they live in
// IndexedDB; audioId/appVoiceAudioId are stripped from payloads so the
// other device never holds a dangling reference — it hears the Bulbul app
// voice / TTS instead), and per-device progress (xp, streak, freezes).
//
// Security, honestly: the pair code is the shared secret. Anyone holding
// the anon key AND the pair code can read/write that pair's rows. That is
// a hackathon-grade trade-off, not production auth — see docs/SYNC-SETUP.md.

import type { Chapter, Message, WordEntry } from "./persistence";

export type SyncKind = "message" | "word" | "chapter";
export type SyncItem = Message | WordEntry | Chapter;

export interface SyncSnapshot {
  messages: Message[];
  words: WordEntry[];
  chapters: Chapter[];
}

export type SyncMode = "local-only" | "unpaired" | "ready" | "syncing" | "offline" | "error";

export interface SyncStatus {
  mode: SyncMode;
  /** Supabase env vars present. */
  configured: boolean;
  /** A pair code is set on this device. */
  paired: boolean;
  pairCode: string | null;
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
}

// ---------------------------------------------------------------------------
// Config + persisted sync metadata (separate key: app state saves must never
// clobber the queue, and vice versa).

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const TABLE = "katha_sync_items";
const META_KEY = "ammamma-katha-sync-v1";

interface QueueEntry {
  qid: string;
  kind: SyncKind;
  itemId: string;
  /** Item JSON to push, or null for a deletion tombstone. */
  payload: SyncItem | null;
  updatedAt: number;
}

interface SyncMeta {
  pairCode: string | null;
  deviceId: string;
  queue: QueueEntry[];
  lastSyncAt: number | null;
  lastError: string | null;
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
const listeners = new Set<(s: SyncStatus) => void>();

function loadMeta(): SyncMeta {
  if (metaCache) return metaCache;
  let meta: SyncMeta = { pairCode: null, deviceId: newDeviceId(), queue: [], lastSyncAt: null, lastError: null };
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SyncMeta>;
      meta = {
        pairCode: typeof parsed.pairCode === "string" ? parsed.pairCode : null,
        deviceId: typeof parsed.deviceId === "string" && parsed.deviceId ? parsed.deviceId : meta.deviceId,
        queue: Array.isArray(parsed.queue) ? parsed.queue.filter((q) => q && q.qid && q.kind && q.itemId) : [],
        lastSyncAt: typeof parsed.lastSyncAt === "number" ? parsed.lastSyncAt : null,
        lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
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
  } else if (meta.lastError) {
    mode = "error";
    message = `Sync problem: ${meta.lastError}. Changes are safe on this device.`;
  } else {
    mode = "ready";
    message = meta.lastSyncAt
      ? `Paired · last synced ${new Date(meta.lastSyncAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}`
      : "Paired · not synced yet";
  }
  return {
    mode, configured, paired,
    pairCode: meta.pairCode, deviceId: meta.deviceId,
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

/** Create a fresh pair code on this device (the other phone joins with it).
 *  Replaces any existing pairing; queued items are kept and will go to the
 *  new pair on the next sync. */
export function createPairCode(): string {
  const bytes = new Uint8Array(8);
  try { crypto.getRandomValues(bytes); } catch { bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); }); }
  const clean = [...bytes].map((b) => PAIR_ALPHABET[b % PAIR_ALPHABET.length]).join("");
  const code = `${clean.slice(0, 4)}-${clean.slice(4)}`;
  loadMeta().pairCode = code;
  loadMeta().lastError = null;
  saveMeta();
  return code;
}

/** Join the pair the other phone created. Returns an error string, or null. */
export function joinPairCode(raw: string): string | null {
  const code = normalizePairCode(raw);
  if (!code) return "That code does not look right — it is 8 letters/numbers, like K7QX-4MND.";
  loadMeta().pairCode = code;
  loadMeta().lastError = null;
  saveMeta();
  return null;
}

/** Unpair this device. Local data is untouched; queued items are dropped
 *  (they were addressed to the old pair). */
export function clearPairing() {
  const meta = loadMeta();
  meta.pairCode = null;
  meta.queue = [];
  meta.lastError = null;
  saveMeta();
}

// ---------------------------------------------------------------------------
// Item helpers

/** Stamp an item as edited now, so last-write-wins can see the edit.
 *  Call on EVERY mutation (patchMsg, react, pin, seen, chapter status…). */
export function touch<T extends SyncItem>(item: T): T {
  return { ...item, updatedAt: Date.now() };
}

export function itemUpdatedAt(kind: SyncKind, item: SyncItem): number {
  if (typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)) return item.updatedAt;
  if (kind === "word") return (item as WordEntry).learnedAt || 0;
  return (item as Message | Chapter).createdAt || 0;
}

const isSample = (item: SyncItem) => (item as Message | Chapter).isSample === true;

/** Copy safe to send: no sample flag games, no local audio references. */
function toPayload(kind: SyncKind, item: SyncItem): SyncItem {
  if (kind !== "message") return { ...item };
  const { audioId: _a, appVoiceAudioId: _b, pipelineStep: _c, error: _d, ...rest } = item as Message;
  return rest;
}

function snapshotItems(s: SyncSnapshot): { kind: SyncKind; item: SyncItem }[] {
  return [
    ...s.messages.filter((m) => !isSample(m)).map((item) => ({ kind: "message" as const, item })),
    ...s.words.map((item) => ({ kind: "word" as const, item })),
    ...s.chapters.filter((c) => !isSample(c)).map((item) => ({ kind: "chapter" as const, item })),
  ];
}

/**
 * Pure last-write-wins merge of two snapshots (exported for testing).
 * Sample items in `local` are preserved untouched; sample items arriving
 * from `remote` are ignored. Ties break deterministically on payload text
 * so both devices converge on the same winner.
 */
export function mergeSnapshots(
  local: SyncSnapshot,
  remote: SyncSnapshot,
  tombstones: { kind: SyncKind; itemId: string; updatedAt: number }[] = [],
): { merged: SyncSnapshot; conflicts: number } {
  let conflicts = 0;
  const mergeList = <T extends SyncItem>(kind: SyncKind, a: T[], b: T[]): T[] => {
    const byId = new Map<string, T>();
    for (const item of a) byId.set(item.id, item);
    for (const item of b) {
      if (isSample(item)) continue;
      const existing = byId.get(item.id);
      if (!existing) { byId.set(item.id, item); continue; }
      const ea = itemUpdatedAt(kind, existing);
      const eb = itemUpdatedAt(kind, item);
      if (JSON.stringify(existing) !== JSON.stringify(item)) conflicts += 1;
      if (eb > ea || (eb === ea && JSON.stringify(item) > JSON.stringify(existing))) {
        byId.set(item.id, item);
      }
    }
    for (const t of tombstones) {
      if (t.kind !== kind) continue;
      const existing = byId.get(t.itemId);
      if (existing && !isSample(existing) && t.updatedAt >= itemUpdatedAt(kind, existing)) {
        byId.delete(t.itemId);
      }
    }
    return [...byId.values()];
  };
  const messages = mergeList("message", local.messages, remote.messages)
    .sort((x, y) => x.createdAt - y.createdAt);
  const words = mergeList("word", local.words, remote.words);
  const chapters = mergeList("chapter", local.chapters, remote.chapters)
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
  meta.queue = [
    ...meta.queue.filter((q) => !(q.kind === entry.kind && q.itemId === entry.itemId)),
    { ...entry, qid: `${entry.kind}:${entry.itemId}:${entry.updatedAt}` },
  ];
  saveMeta();
  return true;
}

/** Queue one changed item for the next sync. No-op (returns false) when
 *  local-only/unpaired, and for sample items. */
export function queueForSync(kind: SyncKind, item: SyncItem): boolean {
  if (isSample(item)) return false;
  return enqueue({ kind, itemId: item.id, payload: toPayload(kind, item), updatedAt: itemUpdatedAt(kind, item) });
}

/** Queue a deletion tombstone so the other device removes its copy. */
export function queueDeletion(kind: SyncKind, itemId: string): boolean {
  return enqueue({ kind, itemId, payload: null, updatedAt: Date.now() });
}

// ---------------------------------------------------------------------------
// Supabase REST (PostgREST)

interface RemoteRow {
  kind: SyncKind;
  item_id: string;
  payload: SyncItem | null;
  updated_at: string;
  deleted: boolean;
}

async function rest(path: string, init: RequestInit): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

async function pullRemote(pairCode: string): Promise<RemoteRow[]> {
  const rows: RemoteRow[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const res = await rest(
      `${TABLE}?pair_code=eq.${encodeURIComponent(pairCode)}` +
      `&select=kind,item_id,payload,updated_at,deleted` +
      `&order=updated_at.asc&limit=${page}&offset=${offset}`,
      { method: "GET" },
    );
    if (!res.ok) throw new Error(`pull failed (${res.status})`);
    const batch = (await res.json()) as RemoteRow[];
    rows.push(...batch);
    if (batch.length < page) return rows;
  }
}

async function pushRows(pairCode: string, rows: RemoteRow[]): Promise<void> {
  if (!rows.length) return;
  const body = rows.map((r) => ({ pair_code: pairCode, device_id: loadMeta().deviceId, ...r }));
  const res = await rest(`${TABLE}?on_conflict=pair_code,kind,item_id`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(body),
  });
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
  for (const row of rows) {
    const at = Date.parse(row.updated_at) || 0;
    remoteUpdatedAt.set(`${row.kind}:${row.item_id}`, at);
    if (row.deleted || !row.payload) {
      tombstones.push({ kind: row.kind, itemId: row.item_id, updatedAt: at });
      continue;
    }
    const item = row.payload;
    // Never trust the wire: id must match the row, sample never imports.
    if (!item || item.id !== row.item_id || isSample(item)) continue;
    remotePayloadJson.set(`${row.kind}:${row.item_id}`,
      JSON.stringify({ ...toPayload(row.kind, item), updatedAt: at }));
    if (row.kind === "message") snapshot.messages.push(item as Message);
    else if (row.kind === "word") snapshot.words.push(item as WordEntry);
    else if (row.kind === "chapter") snapshot.chapters.push(item as Chapter);
  }
  return { snapshot, tombstones, remoteUpdatedAt, remotePayloadJson };
}

/**
 * One full sync round: pull -> merge (LWW) -> push the winners + queued
 * tombstones -> clear the queue entries this round covered.
 * Local-only/unpaired/offline/error: returns the input snapshot unchanged
 * with an honest status; queued changes stay queued. Never throws.
 */
export async function syncNow(local: SyncSnapshot): Promise<SyncResult> {
  const meta = loadMeta();
  const unchanged = (pushed = 0, pulled = 0, conflicts = 0): SyncResult =>
    ({ status: getSyncStatus(), merged: local, pushed, pulled, conflicts });

  if (!isSyncConfigured() || !meta.pairCode) return unchanged();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return unchanged();
  if (syncing) return unchanged();

  syncing = true;
  saveMeta(); // notify: mode "syncing"
  const coveredQids = new Set(meta.queue.map((q) => q.qid));
  try {
    const rows = await pullRemote(meta.pairCode);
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
    await pushRows(meta.pairCode, toPush);

    meta.queue = meta.queue.filter((q) => !coveredQids.has(q.qid));
    meta.lastSyncAt = Date.now();
    meta.lastError = null;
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
    meta.lastError = e instanceof Error ? e.message : "network error";
    saveMeta();
    return unchanged();
  }
}
