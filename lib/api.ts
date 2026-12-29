// Client calls to our own /api routes (key stays server-side).
// Every response carries demo:true when no SARVAM_API_KEY is configured, and
// creditsExhausted:true (HTTP 402) when Sarvam credits are finished.
//
// Voice: apiSpeak(text, language, profile) with profile
// "ammamma" (default, older grandmother) | "grandchild" | "app". The server
// maps profiles to Bulbul speaker/pitch/pace (lib/server-sarvam.ts).
//
// Smooth playback: speak audio is cached by profileKey+language+text,
// where profileKey comes from the /api/speak response (voice cache version
// + exact speaker/pitch/pace/temperature), never by role alone — so audio
// from an old voice can never be replayed after a voice change. In-flight
// requests are de-duplicated, replaying / preloading a line is instant and
// costs no extra Sarvam credits. Use preloadSpeak() to warm lines before
// they are tapped, and playSpeak() for one-call playback (it claims the
// playback slot synchronously, before the fetch, so a stop / second tap /
// another line starting while the fetch is pending drops the late audio
// instead of resurrecting it).
//
// Credits guard (client side): any 402 flips a local flag; apiSpeak then
// short-circuits to the demo fallback without even hitting /api/speak until
// apiStatus() reports the server breaker was reset. Transcribe/translate/
// lesson still go to the server, whose breaker answers instantly with demo
// fallbacks and makes no upstream call.

import { base64ToBlob, claimPlayback, convertToWav16k, type PlaybackClaim } from "./audio";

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
  // Teacher demo rate matches the live Bulbul teacher pace (0.85): slow
  // enough to model, fast enough to keep one sentence flowing. The old
  // 0.62 chopped carrier phrases into word... word... word.
  teacher: { playbackRate: 1, demoRate: 0.85, demoPitch: 0.95 },
};

let clientCreditsExhausted = false;

/** Per-step client timeouts: a slow step fails with Retry instead of
 *  hanging in "Sending" forever. Callers may also pass an AbortSignal
 *  (Cancel button) which aborts immediately. */
export const API_TIMEOUTS = { status: 5000, transcribe: 15000, translate: 10000, lesson: 12000, speak: 12000 } as const;

export function isAbortError(e: unknown): boolean {
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
}

function abortError(): Error {
  const err = new Error("Cancelled");
  err.name = "AbortError";
  return err;
}

function timeoutError(): Error {
  const err = new Error("That took too long. Your message is safe — tap Retry.");
  err.name = "TimeoutError";
  return err;
}

/**
 * Run `run` under a hard deadline plus the caller's cancel signal. The
 * deadline covers the WHOLE operation (including reading a response body),
 * not just the fetch headers: whichever fires first aborts the underlying
 * fetch and rejects the caller immediately, even if the body stream hangs.
 */
async function runWithTimeout<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (signal?.aborted) throw abortError();
  const ctrl = new AbortController();
  let rejectRace: (e: Error) => void = () => undefined;
  const race = new Promise<never>((_, reject) => { rejectRace = reject; });
  const timer = setTimeout(() => { ctrl.abort(); rejectRace(timeoutError()); }, timeoutMs);
  const onAbort = () => { ctrl.abort(); rejectRace(abortError()); };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([run(ctrl.signal), race]);
  } catch (e) {
    // A fetch aborted by our own timer/signal surfaces as a generic
    // AbortError; normalise so callers can tell timeout from cancel.
    if (signal?.aborted) throw abortError();
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Race an already-running promise against a cancel signal (shared work
 *  keeps running for other callers; this caller just stops waiting). */
function withCallerAbort<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return pending;
  if (signal.aborted) return Promise.reject(abortError());
  return Promise.race([pending, new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(abortError()), { once: true });
  })]);
}

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  return runWithTimeout(timeoutMs, signal, (sig) => fetch(url, { ...init, signal: sig }));
}

export interface JsonResponse<T> { ok: boolean; status: number; data: T }

/**
 * fetchWithTimeout + JSON body, with the deadline/cancel covering the body
 * read too. Prefer this over fetchWithTimeout-then-res.json(), whose body
 * read would otherwise hang past the timeout and ignore Cancel.
 */
export async function fetchJsonWithTimeout<T>(
  url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal,
): Promise<JsonResponse<T>> {
  return runWithTimeout(timeoutMs, signal, async (sig) => {
    const res = await fetch(url, { ...init, signal: sig });
    const data = (await res.json().catch(() => ({}))) as T;
    return { ok: res.ok, status: res.status, data };
  });
}

export function isClientCreditsExhausted(): boolean {
  return clientCreditsExhausted;
}

function parseResult<T>(status: number, ok: boolean, data: T): ApiResult<T> {
  const d = data as T & { demo?: boolean; creditsExhausted?: boolean };
  if (status === 402 || d.creditsExhausted) clientCreditsExhausted = true;
  return {
    ok,
    status,
    demo: Boolean(d.demo),
    creditsFinished: status === 402 || Boolean(d.creditsExhausted),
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

export async function apiStatus(signal?: AbortSignal): Promise<ApiStatus> {
  const fallback: ApiStatus = {
    live: false, demo: true, keyConfigured: false, creditsExhausted: false,
    creditsExhaustedAt: null, resetHint: null, usage: null, voice: null,
  };
  try {
    const { data } = await fetchJsonWithTimeout<Record<string, any>>(
      "/api/status", { cache: "no-store" }, API_TIMEOUTS.status, signal,
    );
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
  } catch (e) {
    // A caller cancel must not resolve with the fallback and overwrite
    // fresher state; a timeout/network failure still degrades to demo.
    if (signal?.aborted && isAbortError(e)) throw e;
    return fallback;
  }
}

export async function apiTranscribe(blob: Blob | null, languageCode: "te-IN" | "en-IN", filename: string, signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
  const startedAt = Date.now();
  const fd = new FormData();
  if (blob) {
    // Saaras live rejected browser WebM/Opus with 400 but accepts WAV:
    // send a 16 kHz mono PCM WAV copy; original stays for playback/storage.
    // Conversion shares the transcribe deadline and honours Cancel: a hung
    // decode must not hang in "Sending" forever.
    const wav = await runWithTimeout(API_TIMEOUTS.transcribe, signal, () =>
      convertToWav16k(blob).catch(() => null),
    );
    if (signal?.aborted) throw abortError();
    if (wav) fd.append("file", wav, "voice.wav");
    else fd.append("file", blob, filename);
  }
  fd.append("language_code", languageCode);
  fd.append("mode", "transcribe");
  const remaining = API_TIMEOUTS.transcribe - (Date.now() - startedAt);
  if (remaining <= 0) throw timeoutError();
  const { ok, status, data } = await fetchJsonWithTimeout<{ transcript?: string; language_code?: string; error?: string }>(
    "/api/transcribe", { method: "POST", body: fd }, remaining, signal,
  );
  return parseResult(status, ok, data);
}

export async function apiTranslate(rawText: string, source: "te-IN" | "en-IN", target: "te-IN" | "en-IN", signal?: AbortSignal) {
  const text = rawText.slice(0, 2000); // matches server INPUT_CAPS.translateChars
  const { ok, status, data } = await fetchJsonWithTimeout<{ translatedText?: string; error?: string }>("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, source, target }),
  }, API_TIMEOUTS.translate, signal);
  return parseResult(status, ok, data);
}

export async function apiLesson(rawSentence: string, learner: "ammamma" | "grandchild", signal?: AbortSignal) {
  const sentence = rawSentence.slice(0, 1000); // matches server INPUT_CAPS.lessonChars
  const { ok, status, data } = await fetchJsonWithTimeout<{ word?: string; transliteration?: string; meaning?: string; options?: string[]; error?: string }>("/api/lesson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sentence, learner }),
  }, API_TIMEOUTS.lesson, signal);
  return parseResult(status, ok, data);
}

// ---- speak audio cache (profileKey + language + text) ----

export interface SpeakData {
  audioBase64?: string | null;
  text?: string;
  /** Exactly what the server voiced (prosody-shaped); demo voice speaks
   *  this too, so both voices keep one continuous sentence. */
  spokenText?: string;
  profile?: VoiceProfile;
  /** Cache identity from the response: voice cache version + role +
   *  language + exact speaker/pitch/pace/temperature. */
  profileKey?: string;
  voice?: {
    model: string; speaker: string; pitch: number; pace: number;
    temperature?: number; profileKey?: string; cacheVersion?: string;
  };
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
  profileKey: string | null;
  spokenText?: string;
  voice?: SpeakData["voice"];
  audioBase64: string;
  blob: Blob | null;
  bytesApprox: number;
  lastUsed: number;
}

const MAX_CACHE_ENTRIES = 40;
const MAX_CACHE_BASE64_CHARS = 12_000_000; // ~9 MB of WAV, session-only
const speakCache = new Map<string, CacheEntry>();
const speakInFlight = new Map<string, Promise<ApiResult<SpeakData>>>();
/** Latest profileKey the server reported per profile+language. Once known,
 *  only audio recorded under that exact voice is ever served again. */
const knownProfileKeys = new Map<string, string>();

function profileSlot(language: string, profile: VoiceProfile): string {
  return `${profile}|${language}`;
}

/**
 * FNV-1a hash of profileKey+profile+language+text; the entry also stores
 * the text/profileKey so a collision can never serve wrong audio. Before
 * the first response for a profile+language the profileKey is unresolved,
 * which simply means "no cache hit yet" — the first response teaches it.
 */
export function speakCacheKey(
  text: string, language: string, profile: VoiceProfile, profileKey?: string | null,
): string {
  const resolved = profileKey ?? knownProfileKeys.get(profileSlot(language, profile)) ?? "unresolved";
  const s = `${resolved}|${profile}|${language}|${text}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${profile}:${language}:${text.length}:${h.toString(16)}`;
}

function cacheGet(text: string, language: string, profile: VoiceProfile): CacheEntry | null {
  const known = knownProfileKeys.get(profileSlot(language, profile));
  if (!known) return null; // voice identity not learned yet: never guess
  const entry = speakCache.get(speakCacheKey(text, language, profile, known));
  if (!entry || entry.text !== text || entry.language !== language ||
      entry.profile !== profile || entry.profileKey !== known) return null;
  entry.lastUsed = Date.now();
  return entry;
}

/** Record the voice identity a response carried. If it changed (voice
 *  retuned / cache version bumped), every entry recorded under the old
 *  voice for that profile+language is evicted immediately, so stale audio
 *  can never be replayed even for lines cached minutes earlier. */
function learnProfileKey(language: string, profile: VoiceProfile, profileKey: string | undefined) {
  if (!profileKey) return;
  const slot = profileSlot(language, profile);
  if (knownProfileKeys.get(slot) === profileKey) return;
  knownProfileKeys.set(slot, profileKey);
  for (const [key, entry] of speakCache) {
    if (entry.profile === profile && entry.language === language && entry.profileKey !== profileKey) {
      speakCache.delete(key);
    }
  }
}

function cachePut(
  text: string, language: string, profile: VoiceProfile,
  audioBase64: string, data: SpeakData,
) {
  const profileKey = data.profileKey ?? data.voice?.profileKey ??
    knownProfileKeys.get(profileSlot(language, profile)) ?? null;
  const key = speakCacheKey(text, language, profile, profileKey);
  speakCache.set(key, {
    key, text, language, profile, profileKey,
    spokenText: data.spokenText, voice: data.voice,
    audioBase64, blob: null,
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
  // knownProfileKeys stays: the voice identity is still known, so the next
  // fetch re-caches under the same profileKey instead of guessing.
}

export async function apiSpeak(
  rawText: string,
  language: "te-IN" | "en-IN",
  profile: VoiceProfile = "ammamma",
  signal?: AbortSignal,
): Promise<ApiResult<SpeakData>> {
  const text = rawText.slice(0, 2500); // matches server INPUT_CAPS.speakChars
  if (signal?.aborted) throw abortError();
  const hit = cacheGet(text, language, profile);
  if (hit) {
    return {
      ok: true, status: 200, demo: false, creditsFinished: false,
      data: {
        audioBase64: hit.audioBase64, text, spokenText: hit.spokenText,
        profile, profileKey: hit.profileKey ?? undefined, voice: hit.voice,
        cached: true,
      },
    };
  }
  if (clientCreditsExhausted) {
    // Credits guard: no request at all; caller falls back to demo voice.
    return {
      ok: false, status: 402, demo: true, creditsFinished: true,
      data: { audioBase64: null, text, profile, demo: true, creditsExhausted: true, error: "Sarvam credits finished" },
    };
  }
  // De-duplicate by line, not by cache key: the request itself returns the
  // current profileKey, so two callers racing before it is known still
  // share one paid call.
  const flightKey = `${profile}\0${language}\0${text}`;
  let pending = speakInFlight.get(flightKey);
  if (!pending) {
    // The shared request deliberately carries NO caller signal: one caller
    // cancelling must not kill the fetch (or the cache warm) for the
    // others. It is still bounded by the speak timeout, and each caller
    // below races its own cancel signal against the shared promise.
    pending = (async (): Promise<ApiResult<SpeakData>> => {
      try {
        const { ok, status, data } = await fetchJsonWithTimeout<SpeakData>("/api/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language, profile }),
        }, API_TIMEOUTS.speak);
        const result = parseResult(status, ok, data);
        // Learn the voice identity from EVERY response (demo/402 carry it
        // too), evicting old-voice audio before anything new is cached.
        // Legacy fallback: a server that sends no profileKey gets a stable
        // synthetic identity so caching still works; the first real
        // profileKey evicts those entries via learnProfileKey.
        learnProfileKey(language, profile,
          data.profileKey ?? data.voice?.profileKey ?? `legacy:${profile}:${language}`);
        if (result.ok && data.audioBase64) {
          cachePut(text, language, profile, data.audioBase64, data);
        }
        return result;
      } finally {
        speakInFlight.delete(flightKey);
      }
    })();
    speakInFlight.set(flightKey, pending);
  }
  return withCallerAbort(pending, signal);
}

/**
 * Warm the cache for lines likely to be played next (lesson word, help
 * text, seeded chapters). Fire-and-forget safe: resolves to how many lines
 * now have cached live audio; never throws, never retries a 402. Pass a
 * signal to stop warming further lines (e.g. the screen unmounted); a line
 * already in flight still lands in the cache.
 */
export async function preloadSpeak(
  lines: Array<{ text: string; language: "te-IN" | "en-IN"; profile?: VoiceProfile }>,
  signal?: AbortSignal,
): Promise<number> {
  let ready = 0;
  // Hard cap: preloading is speculative spend, never warm more than a
  // screenful of lines per call.
  for (const line of lines.slice(0, 12)) {
    if (signal?.aborted) break;
    if (!line.text.trim()) continue;
    const profile = line.profile ?? "ammamma";
    if (cacheGet(line.text, line.language, profile)) { ready++; continue; }
    if (clientCreditsExhausted) break;
    const res = await apiSpeak(line.text, line.language, profile, signal).catch(() => null);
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
  signal?: AbortSignal,
): Promise<Blob | null> {
  const hit = cacheGet(text, language, profile);
  if (hit) {
    if (!hit.blob) hit.blob = base64ToBlob(hit.audioBase64);
    return hit.blob;
  }
  const res = await apiSpeak(text, language, profile, signal).catch((e) => {
    if (signal?.aborted && isAbortError(e)) throw e;
    return null;
  });
  if (!res?.ok || !res.data.audioBase64) return null;
  const entry = cacheGet(text, language, profile);
  if (entry) {
    if (!entry.blob) entry.blob = base64ToBlob(entry.audioBase64);
    return entry.blob;
  }
  return base64ToBlob(res.data.audioBase64);
}

/**
 * Light prosody shaping for the demo voice when no server spokenText is
 * available: one continuous sentence, never word-by-word. Only spacing /
 * punctuation presentation is normalised — words and sentence boundaries
 * are untouched, and a bare fragment gains a final full stop so the last
 * word lands instead of clipping.
 */
export function continuousSpeechText(raw: string): string {
  let text = String(raw ?? "")
    .replace(/\.{3,}/g, "\u2026")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;:%])/g, "$1")
    .replace(/([,;:])(\s*)/g, (m: string, punct: string, _sp: string, offset: number, whole: string) =>
      /\d/.test(whole[offset - 1] ?? "") && /\d/.test(whole[offset + 1] ?? "") ? m : `${punct} `)
    .replace(/\s+/g, " ")
    .trim();
  if (text && !/[.!?\u2026"']$/.test(text)) text += ".";
  return text;
}

/**
 * One-call smooth playback: cached Bulbul blob when live, labelled
 * speechSynthesis demo voice otherwise. The whole line is voiced as ONE
 * continuous sentence in both paths (server spokenText for demo too).
 *
 * Fetch-then-play safety: the playback slot is claimed synchronously,
 * before any await (or pass the claim a PlayButton already took). If the
 * user stops, toggles off, or starts another line while the fetch is
 * pending, the late audio is dropped, never resurrected.
 * Returns "live" | "demo" so callers can label the voice honestly; when
 * the claim was superseded nothing plays and "demo" is returned.
 */
export async function playSpeak(
  playbackKey: string,
  text: string,
  language: "te-IN" | "en-IN",
  profile: VoiceProfile = "ammamma",
  claim?: PlaybackClaim,
): Promise<"live" | "demo"> {
  const slot = claim ?? claimPlayback(playbackKey);
  if (!slot.isCurrent()) return "demo";
  const res = await apiSpeak(text, language, profile).catch(() => null);
  if (!slot.isCurrent()) return "demo"; // stopped/superseded during fetch
  if (res?.ok && res.data.audioBase64) {
    const entry = cacheGet(text, language, profile);
    const blob = entry
      ? (entry.blob ??= base64ToBlob(entry.audioBase64))
      : base64ToBlob(res.data.audioBase64);
    await slot.playBlob(blob, VOICE_PLAYBACK[profile].playbackRate);
    return "live";
  }
  await slot.speak(
    continuousSpeechText(res?.data.spokenText ?? text),
    language,
    VOICE_PLAYBACK[profile].demoRate,
  );
  return "demo";
}
