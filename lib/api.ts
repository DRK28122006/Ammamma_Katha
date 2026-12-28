// Client calls to our own /api routes (key stays server-side).
// Every response carries demo:true when no SARVAM_API_KEY is configured, and
// creditsExhausted:true (HTTP 402) when Sarvam credits are finished.
//
// Voice: apiSpeak(text, language, profile) with profile
// "ammamma" (default, older grandmother) | "grandchild" | "app". The server
// maps profiles to Bulbul speaker/pitch/pace (lib/server-sarvam.ts).
//
// Smooth playback: speak audio is cached by a hash of profile+language+text
// (in-flight requests are de-duplicated), so replaying / preloading a line
// is instant and costs no extra Sarvam credits. Use preloadSpeak() to warm
// lines before they are tapped, and playSpeak() for one-call playback.
//
// Credits guard (client side): any 402 flips a local flag; apiSpeak then
// short-circuits to the demo fallback without even hitting /api/speak until
// apiStatus() reports the server breaker was reset. Transcribe/translate/
// lesson still go to the server, whose breaker answers instantly with demo
// fallbacks and makes no upstream call.

import { base64ToBlob, convertToWav16k, playBlob, speakText } from "./audio";

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  demo: boolean;
  creditsFinished?: boolean;
  data: T;
}

export type VoiceProfile = "ammamma" | "grandchild" | "app" | "teacher";

/**
 * Client playback hints per profile. Live Bulbul audio already carries the
 * server-side pitch/pace, so playbackRate stays 1 (no double-slowing).
 * demoRate/demoPitch shape the speechSynthesis fallback only; note the
 * shared speakText helper (lib/audio.ts) accepts rate but not pitch, so
 * demoPitch is currently informational — live voice is unaffected.
 */
export const VOICE_PLAYBACK: Record<VoiceProfile, { playbackRate: number; demoRate: number; demoPitch: number }> = {
  ammamma: { playbackRate: 1, demoRate: 0.82, demoPitch: 0.7 },
  grandchild: { playbackRate: 1, demoRate: 1.05, demoPitch: 1.15 },
  app: { playbackRate: 1, demoRate: 0.95, demoPitch: 1.0 },
  teacher: { playbackRate: 1, demoRate: 0.62, demoPitch: 0.95 },
};

let clientCreditsExhausted = false;

/** Per-step client timeouts: a slow step fails with Retry instead of
 *  hanging in "Sending" forever. Callers may also pass an AbortSignal
 *  (Cancel button) which aborts immediately. */
export const API_TIMEOUTS = { status: 5000, transcribe: 15000, translate: 10000, lesson: 12000, speak: 12000 } as const;

export function isAbortError(e: unknown): boolean {
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
}

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (timedOut) {
      const err = new Error("That took too long. Your message is safe — tap Retry.");
      err.name = "TimeoutError";
      throw err;
    }
    if (signal?.aborted) {
      const err = new Error("Cancelled");
      err.name = "AbortError";
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
export function isClientCreditsExhausted(): boolean {
  return clientCreditsExhausted;
}

async function parse<T>(res: Response): Promise<ApiResult<T>> {
  const data = (await res.json().catch(() => ({}))) as T & {
    demo?: boolean;
    error?: string;
    creditsExhausted?: boolean;
  };
  if (res.status === 402 || data.creditsExhausted) clientCreditsExhausted = true;
  return {
    ok: res.ok,
    status: res.status,
    demo: Boolean(data.demo),
    creditsFinished: res.status === 402 || Boolean(data.creditsExhausted),
    data,
  };
}

export interface ApiStatus {
  live: boolean;
  demo: boolean;
  keyConfigured: boolean;
  creditsExhausted: boolean;
  creditsExhaustedAt: string | null;
  resetHint: string | null;
  usage: Record<string, unknown> | null;
  voice: Record<string, unknown> | null;
}

export async function apiStatus(): Promise<ApiStatus> {
  const fallback: ApiStatus = {
    live: false, demo: true, keyConfigured: false, creditsExhausted: false,
    creditsExhaustedAt: null, resetHint: null, usage: null, voice: null,
  };
  try {
    const res = await fetchWithTimeout("/api/status", { cache: "no-store" }, API_TIMEOUTS.status);
    const data = await res.json().catch(() => ({}));
    const status: ApiStatus = {
      live: Boolean(data.live),
      demo: data.demo !== undefined ? Boolean(data.demo) : !data.live,
      keyConfigured: Boolean(data.keyConfigured),
      creditsExhausted: Boolean(data.creditsExhausted),
      creditsExhaustedAt: data.creditsExhaustedAt ?? null,
      resetHint: data.resetHint ?? null,
      usage: data.usage ?? null,
      voice: data.voice ?? null,
    };
    // Server is the source of truth: a reset breaker clears the local flag.
    clientCreditsExhausted = status.creditsExhausted;
    return status;
  } catch { return fallback; }
}

export async function apiTranscribe(blob: Blob | null, languageCode: "te-IN" | "en-IN", filename: string, signal?: AbortSignal) {
  const fd = new FormData();
  if (blob) {
    // Saaras live rejected browser WebM/Opus with 400 but accepts WAV:
    // send a 16 kHz mono PCM WAV copy; original stays for playback/storage.
    const wav = await convertToWav16k(blob).catch(() => null);
    if (wav) fd.append("file", wav, "voice.wav");
    else fd.append("file", blob, filename);
  }
  fd.append("language_code", languageCode);
  fd.append("mode", "transcribe");
  const res = await fetchWithTimeout("/api/transcribe", { method: "POST", body: fd }, API_TIMEOUTS.transcribe, signal);
  return parse<{ transcript?: string; language_code?: string; error?: string }>(res);
}

export async function apiTranslate(text: string, source: "te-IN" | "en-IN", target: "te-IN" | "en-IN", signal?: AbortSignal) {
  const res = await fetchWithTimeout("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, source, target }),
  }, API_TIMEOUTS.translate, signal);
  return parse<{ translatedText?: string; error?: string }>(res);
}

export async function apiLesson(sentence: string, learner: "ammamma" | "grandchild", signal?: AbortSignal) {
  const res = await fetchWithTimeout("/api/lesson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sentence, learner }),
  }, API_TIMEOUTS.lesson, signal);
  return parse<{ word?: string; transliteration?: string; meaning?: string; options?: string[]; error?: string }>(res);
}

// ---- speak audio cache (hash of profile+language+text) ----

export interface SpeakData {
  audioBase64?: string | null;
  text?: string;
  profile?: VoiceProfile;
  voice?: { model: string; speaker: string; pitch: number; pace: number };
  demo?: boolean;
  creditsExhausted?: boolean;
  resetHint?: string;
  error?: string;
  cached?: boolean;
}

interface CacheEntry {
  key: string;
  text: string;
  language: string;
  profile: VoiceProfile;
  audioBase64: string;
  blob: Blob | null;
  bytesApprox: number;
  lastUsed: number;
}

const MAX_CACHE_ENTRIES = 40;
const MAX_CACHE_BASE64_CHARS = 12_000_000; // ~9 MB of WAV, session-only
const speakCache = new Map<string, CacheEntry>();
const speakInFlight = new Map<string, Promise<ApiResult<SpeakData>>>();

/** FNV-1a hash; entry also stores the text so a collision can never serve wrong audio. */
export function speakCacheKey(text: string, language: string, profile: VoiceProfile): string {
  const s = `${profile}|${language}|${text}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${profile}:${language}:${text.length}:${h.toString(16)}`;
}

function cacheGet(text: string, language: string, profile: VoiceProfile): CacheEntry | null {
  const entry = speakCache.get(speakCacheKey(text, language, profile));
  if (!entry || entry.text !== text || entry.language !== language || entry.profile !== profile) return null;
  entry.lastUsed = Date.now();
  return entry;
}

function cachePut(text: string, language: string, profile: VoiceProfile, audioBase64: string) {
  const key = speakCacheKey(text, language, profile);
  speakCache.set(key, {
    key, text, language, profile, audioBase64, blob: null,
    bytesApprox: audioBase64.length, lastUsed: Date.now(),
  });
  // LRU eviction by entry count and total size.
  let total = [...speakCache.values()].reduce((n, e) => n + e.bytesApprox, 0);
  while (speakCache.size > MAX_CACHE_ENTRIES || total > MAX_CACHE_BASE64_CHARS) {
    let oldest: CacheEntry | null = null;
    for (const e of speakCache.values()) if (!oldest || e.lastUsed < oldest.lastUsed) oldest = e;
    if (!oldest || oldest.key === key) break;
    total -= oldest.bytesApprox;
    speakCache.delete(oldest.key);
  }
}

export function speakCacheStats(): { entries: number; base64Chars: number } {
  return {
    entries: speakCache.size,
    base64Chars: [...speakCache.values()].reduce((n, e) => n + e.bytesApprox, 0),
  };
}

export function clearSpeakCache(): void {
  speakCache.clear();
}

export async function apiSpeak(
  text: string,
  language: "te-IN" | "en-IN",
  profile: VoiceProfile = "ammamma",
  signal?: AbortSignal,
): Promise<ApiResult<SpeakData>> {
  const hit = cacheGet(text, language, profile);
  if (hit) {
    return {
      ok: true, status: 200, demo: false, creditsFinished: false,
      data: { audioBase64: hit.audioBase64, text, profile, cached: true },
    };
  }
  if (clientCreditsExhausted) {
    // Credits guard: no request at all; caller falls back to demo voice.
    return {
      ok: false, status: 402, demo: true, creditsFinished: true,
      data: { audioBase64: null, text, profile, demo: true, creditsExhausted: true, error: "Sarvam credits finished" },
    };
  }
  const key = speakCacheKey(text, language, profile);
  const pending = speakInFlight.get(key);
  if (pending) {
    if (!signal) return pending;
    // Shared in-flight request keeps running for other callers; this
    // caller can still cancel its own wait.
    return Promise.race([pending, new Promise<never>((_, reject) => {
      const fail = () => { const e = new Error("Cancelled"); e.name = "AbortError"; reject(e); };
      if (signal.aborted) fail();
      else signal.addEventListener("abort", fail, { once: true });
    })]);
  }

  const request = (async (): Promise<ApiResult<SpeakData>> => {
    try {
      const res = await fetchWithTimeout("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language, profile }),
      }, API_TIMEOUTS.speak, signal);
      const result = await parse<SpeakData>(res);
      if (result.ok && result.data.audioBase64) {
        cachePut(text, language, profile, result.data.audioBase64);
      }
      return result;
    } finally {
      speakInFlight.delete(key);
    }
  })();
  speakInFlight.set(key, request);
  return request;
}

/**
 * Warm the cache for lines likely to be played next (lesson word, help
 * text, seeded chapters). Fire-and-forget safe: resolves to how many lines
 * now have cached live audio; never throws, never retries a 402.
 */
export async function preloadSpeak(
  lines: Array<{ text: string; language: "te-IN" | "en-IN"; profile?: VoiceProfile }>,
): Promise<number> {
  let ready = 0;
  for (const line of lines) {
    if (!line.text.trim()) continue;
    const profile = line.profile ?? "ammamma";
    if (cacheGet(line.text, line.language, profile)) { ready++; continue; }
    if (clientCreditsExhausted) break;
    const res = await apiSpeak(line.text, line.language, profile).catch(() => null);
    if (res?.ok && res.data.audioBase64) ready++;
    if (res?.creditsFinished) break;
  }
  return ready;
}

/** Cached live-audio blob for a line, fetching (once) if needed. Null in demo/credits mode. */
export async function apiSpeakBlob(
  text: string,
  language: "te-IN" | "en-IN",
  profile: VoiceProfile = "ammamma",
): Promise<Blob | null> {
  const hit = cacheGet(text, language, profile);
  if (hit) {
    if (!hit.blob) hit.blob = base64ToBlob(hit.audioBase64);
    return hit.blob;
  }
  const res = await apiSpeak(text, language, profile).catch(() => null);
  if (!res?.ok || !res.data.audioBase64) return null;
  const entry = cacheGet(text, language, profile);
  if (entry) {
    if (!entry.blob) entry.blob = base64ToBlob(entry.audioBase64);
    return entry.blob;
  }
  return base64ToBlob(res.data.audioBase64);
}

/**
 * One-call smooth playback: cached Bulbul blob when live, labelled
 * speechSynthesis demo voice (slower for ammamma) otherwise.
 * Returns "live" | "demo" so callers can label the voice honestly.
 */
export async function playSpeak(
  playbackKey: string,
  text: string,
  language: "te-IN" | "en-IN",
  profile: VoiceProfile = "ammamma",
): Promise<"live" | "demo"> {
  const blob = await apiSpeakBlob(text, language, profile).catch(() => null);
  if (blob) {
    await playBlob(playbackKey, blob, VOICE_PLAYBACK[profile].playbackRate);
    return "live";
  }
  await speakText(playbackKey, text, language, VOICE_PLAYBACK[profile].demoRate);
  return "demo";
}
