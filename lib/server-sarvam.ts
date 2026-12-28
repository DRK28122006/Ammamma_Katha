// Server-only Sarvam helper. Key from SARVAM_API_KEY, never sent to browser.
// Retry ONLY 429/500/502/503 with backoff, plus ONE retry on a network-level
// failure (e.g. transient DNS ENOTFOUND seen live on first /api/speak).
// 402 credits / 403 key / 400 / 422 are surfaced immediately, never retried.
//
// Credits guard: the first upstream 402 (insufficient_quota_error — credits
// empty org-wide, retrying will not help; docs-speech.md §0/§5) trips a
// circuit breaker. While it is open, sarvamFetch returns a synthetic 402
// WITHOUT calling Sarvam, so every route (speak/transcribe/translate/lesson)
// falls back to its demo path instead of burning attempts. The breaker is
// cleared only by an explicit reset (POST /api/status {"resetCredits":true}
// after topping up), by the API key changing, or by a server restart.
// State lives on globalThis so Next dev HMR / per-route module copies share
// one breaker and one set of counters. Counters are in-memory since process
// start; they are a usage/rate guard for the demo, not billing records.

export const SARVAM_BASE = "https://api.sarvam.ai";

export function sarvamKey(): string | undefined {
  return process.env.SARVAM_API_KEY || undefined;
}

// ---------------------------------------------------------------------------
// Bulbul voice profiles
// Evidence (hidden_files/docs-speech.md §2, from docs.sarvam.ai):
// - bulbul:v3 has 37 named speakers; documented Telugu female: neha, priya.
//   No speaker age/maturity is documented for any v3 speaker, and exact
//   Telugu bulbul:v4-flash persona IDs were NOT captured (do not invent IDs;
//   speaker IDs are not shared across models). So the older-grandmother
//   voice keeps the already-live-tested documented Telugu female `priya`
//   and ages her with documented request params only:
//   pitch -0.5..0.5 (default 0), pace 0.5..2.0 (default 1.0).
// - Tune by ear without a code change via env (ammamma profile only):
//   SARVAM_VOICE_AMMAMMA_SPEAKER=neha  (must be a documented v3 speaker)
//   SARVAM_VOICE_AMMAMMA_PITCH=-0.3    (clamped to -0.5..0.5)
//   SARVAM_VOICE_AMMAMMA_PACE=0.8      (clamped to 0.5..2.0)
//   Compare candidates with: node scripts/smoke-sarvam.mjs --voice
// ---------------------------------------------------------------------------

export const BULBUL_V3_SPEAKERS = [
  "shubh", "aditya", "ritu", "priya", "neha", "rahul", "pooja", "rohan",
  "simran", "kavya", "amit", "dev", "ishita", "shreya", "ratan", "varun",
  "manan", "sumit", "roopa", "kabir", "aayan", "ashutosh", "advait", "anand",
  "tanya", "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani",
  "mohit", "kavitha", "rehan", "soham", "rupali",
] as const;

export type VoiceProfileName = "ammamma" | "grandchild" | "app" | "teacher";

export interface VoiceConfig {
  profile: VoiceProfileName;
  model: "bulbul:v3";
  speaker: string;
  /** Documented range -0.5..0.5, default 0. Lower = deeper/older. */
  pitch: number;
  /** Documented range 0.5..2.0, default 1.0. Lower = slower. */
  pace: number;
}

export const VOICE_PROFILES: Record<VoiceProfileName, VoiceConfig> = {
  // Older grandmother: deeper + slower than the neutral app voice.
  ammamma: { profile: "ammamma", model: "bulbul:v3", speaker: "priya", pitch: -0.2, pace: 0.85 },
  // Younger grandchild: slightly higher + a touch faster, same documented
  // Telugu female speaker (no documented child speaker exists in v3 list).
  grandchild: { profile: "grandchild", model: "bulbul:v3", speaker: "priya", pitch: 0.15, pace: 1.05 },
  // Neutral labelled app voice.
  app: { profile: "app", model: "bulbul:v3", speaker: "priya", pitch: 0, pace: 1.0 },
  // Teacher: slow, clear modelling for letters/words. Bare letters and
  // single words at normal pace are where TTS pronunciation goes wrong;
  // 0.62 pace in a carrier phrase is intelligible without sounding robotic.
  teacher: { profile: "teacher", model: "bulbul:v3", speaker: "priya", pitch: -0.05, pace: 0.62 },
};

export const DEFAULT_VOICE_PROFILE: VoiceProfileName = "ammamma";

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function isVoiceProfileName(v: unknown): v is VoiceProfileName {
  return v === "ammamma" || v === "grandchild" || v === "app" || v === "teacher";
}

/** Resolve a profile name (unknown/missing -> ammamma default) + env tuning. */
export function resolveVoiceProfile(name?: unknown): VoiceConfig {
  const profile: VoiceProfileName = isVoiceProfileName(name) ? name : DEFAULT_VOICE_PROFILE;
  const base = { ...VOICE_PROFILES[profile] };
  if (profile === "ammamma") {
    const speaker = process.env.SARVAM_VOICE_AMMAMMA_SPEAKER?.trim().toLowerCase();
    if (speaker && (BULBUL_V3_SPEAKERS as readonly string[]).includes(speaker)) {
      base.speaker = speaker;
    } else if (speaker) {
      console.error(`[sarvam] ignoring SARVAM_VOICE_AMMAMMA_SPEAKER="${speaker}": not a documented bulbul:v3 speaker`);
    }
    const pitch = Number(process.env.SARVAM_VOICE_AMMAMMA_PITCH);
    if (Number.isFinite(pitch) && process.env.SARVAM_VOICE_AMMAMMA_PITCH) {
      base.pitch = clamp(pitch, -0.5, 0.5);
    }
    const pace = Number(process.env.SARVAM_VOICE_AMMAMMA_PACE);
    if (Number.isFinite(pace) && process.env.SARVAM_VOICE_AMMAMMA_PACE) {
      base.pace = clamp(pace, 0.5, 2.0);
    }
  }
  base.pitch = clamp(base.pitch, -0.5, 0.5);
  base.pace = clamp(base.pace, 0.5, 2.0);
  return base;
}

// ---------------------------------------------------------------------------
// Credits circuit breaker + usage/rate counters
// ---------------------------------------------------------------------------

export const CREDITS_RESET_HINT =
  "Sarvam credits are finished (402). Top up in the Indus dashboard " +
  "(Settings → Billing), then reset the guard: POST /api/status " +
  '{"resetCredits":true} — or restart the server. Until then the app ' +
  "stays in demo mode and makes no live Sarvam calls.";

interface GuardState {
  startedAt: string;
  keyFingerprint: string | null;
  creditsExhausted: boolean;
  creditsExhaustedAt: string | null;
  creditsExhaustedPath: string | null;
  /** Logical sarvamFetch calls that reached upstream (retries excluded). */
  requests: number;
  /** Raw upstream attempts including retries. */
  upstreamAttempts: number;
  successes: number;
  failures: number;
  failuresByStatus: Record<string, number>;
  requestsByPath: Record<string, number>;
  /** Calls short-circuited by the open breaker (no upstream call made). */
  blockedByBreaker: number;
  lastRequestAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastStatus: number | null;
  /** Epoch ms of upstream attempts, pruned to the last hour. */
  attemptTimestamps: number[];
}

const guardGlobal = globalThis as typeof globalThis & { __sarvamGuard?: GuardState };

function guard(): GuardState {
  if (!guardGlobal.__sarvamGuard) {
    guardGlobal.__sarvamGuard = {
      startedAt: new Date().toISOString(),
      keyFingerprint: null,
      creditsExhausted: false,
      creditsExhaustedAt: null,
      creditsExhaustedPath: null,
      requests: 0,
      upstreamAttempts: 0,
      successes: 0,
      failures: 0,
      failuresByStatus: {},
      requestsByPath: {},
      blockedByBreaker: 0,
      lastRequestAt: null,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastStatus: null,
      attemptTimestamps: [],
    };
  }
  return guardGlobal.__sarvamGuard;
}

/** Non-reversible fingerprint so a key change can reset the breaker. */
function fingerprint(key: string): string {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0;
  return `${key.length}:${h.toString(16)}`;
}

function tripCreditsBreaker(path: string) {
  const g = guard();
  if (!g.creditsExhausted) {
    console.error(`[sarvam] 402 credits finished on ${path} — circuit breaker OPEN, live calls stopped. ${CREDITS_RESET_HINT}`);
  }
  g.creditsExhausted = true;
  g.creditsExhaustedAt = new Date().toISOString();
  g.creditsExhaustedPath = path;
}

/** Explicit reset after topping up credits. Returns whether it was open. */
export function resetCreditsBreaker(): boolean {
  const g = guard();
  const wasOpen = g.creditsExhausted;
  g.creditsExhausted = false;
  g.creditsExhaustedAt = null;
  g.creditsExhaustedPath = null;
  if (wasOpen) console.error("[sarvam] credits circuit breaker reset — live calls re-enabled");
  return wasOpen;
}

export interface SarvamGuardStatus {
  keyConfigured: boolean;
  /** True only when live calls will actually be attempted. */
  live: boolean;
  creditsExhausted: boolean;
  creditsExhaustedAt: string | null;
  creditsExhaustedPath: string | null;
  resetHint: string | null;
  usage: {
    since: string;
    requests: number;
    upstreamAttempts: number;
    successes: number;
    failures: number;
    failuresByStatus: Record<string, number>;
    requestsByPath: Record<string, number>;
    blockedByBreaker: number;
    requestsLastMinute: number;
    requestsLastHour: number;
    lastRequestAt: string | null;
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    lastStatus: number | null;
  };
}

export function getSarvamGuardStatus(): SarvamGuardStatus {
  const g = guard();
  const now = Date.now();
  g.attemptTimestamps = g.attemptTimestamps.filter((t) => now - t < 3_600_000);
  const keyConfigured = Boolean(sarvamKey());
  return {
    keyConfigured,
    live: keyConfigured && !g.creditsExhausted,
    creditsExhausted: g.creditsExhausted,
    creditsExhaustedAt: g.creditsExhaustedAt,
    creditsExhaustedPath: g.creditsExhaustedPath,
    resetHint: g.creditsExhausted ? CREDITS_RESET_HINT : null,
    usage: {
      since: g.startedAt,
      requests: g.requests,
      upstreamAttempts: g.upstreamAttempts,
      successes: g.successes,
      failures: g.failures,
      failuresByStatus: { ...g.failuresByStatus },
      requestsByPath: { ...g.requestsByPath },
      blockedByBreaker: g.blockedByBreaker,
      requestsLastMinute: g.attemptTimestamps.filter((t) => now - t < 60_000).length,
      requestsLastHour: g.attemptTimestamps.length,
      lastRequestAt: g.lastRequestAt,
      lastSuccessAt: g.lastSuccessAt,
      lastFailureAt: g.lastFailureAt,
      lastStatus: g.lastStatus,
    },
  };
}

function recordOutcome(status: number) {
  const g = guard();
  g.lastStatus = status;
  if (status >= 200 && status < 300) {
    g.successes++;
    g.lastSuccessAt = new Date().toISOString();
  } else {
    g.failures++;
    g.failuresByStatus[String(status)] = (g.failuresByStatus[String(status)] ?? 0) + 1;
    g.lastFailureAt = new Date().toISOString();
  }
}

const RETRYABLE = new Set([429, 500, 502, 503]); // 402 deliberately absent: never retry credits.

/**
 * `init` may be a factory so multipart bodies (FormData) can be rebuilt
 * fresh for a retry instead of reusing a consumed body.
 */
export async function sarvamFetch(
  path: string,
  init: RequestInit | (() => RequestInit),
  key: string,
): Promise<Response> {
  const g = guard();
  // A different key (e.g. topped-up account pasted into .env.local) clears
  // a breaker tripped under the old key.
  const fp = fingerprint(key);
  if (g.keyFingerprint !== fp) {
    if (g.keyFingerprint !== null && g.creditsExhausted) resetCreditsBreaker();
    g.keyFingerprint = fp;
  }
  if (g.creditsExhausted) {
    g.blockedByBreaker++;
    return new Response(
      JSON.stringify({
        error: { code: "insufficient_quota_error", message: "Sarvam credits finished (circuit breaker open; no live call made)" },
        creditsExhausted: true,
        demo: true,
        resetHint: CREDITS_RESET_HINT,
      }),
      { status: 402, headers: { "Content-Type": "application/json" } },
    );
  }

  g.requests++;
  g.requestsByPath[path] = (g.requestsByPath[path] ?? 0) + 1;
  g.lastRequestAt = new Date().toISOString();

  let last: Response | null = null;
  let networkRetried = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const req = typeof init === "function" ? init() : init;
    let res: Response;
    g.upstreamAttempts++;
    g.attemptTimestamps.push(Date.now());
    try {
      res = await fetch(`${SARVAM_BASE}${path}`, {
        ...req,
        headers: { ...(req.headers ?? {}), "api-subscription-key": key },
      });
    } catch (err) {
      // Transient network/DNS failure: retry once after a short backoff.
      if (!networkRetried) {
        networkRetried = true;
        console.error(`[sarvam] network error on ${path}, retrying once:`, err instanceof Error ? err.message : err);
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      console.error(`[sarvam] network error on ${path} after retry:`, err instanceof Error ? err.message : err);
      recordOutcome(502);
      return new Response(
        JSON.stringify({ error: { message: `Network error reaching Sarvam: ${err instanceof Error ? err.message : "fetch failed"}` } }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }
    if (res.status === 402) {
      // Credits empty: trip the breaker, surface immediately, never retry.
      tripCreditsBreaker(path);
      recordOutcome(402);
      return res;
    }
    if (!RETRYABLE.has(res.status)) {
      recordOutcome(res.status);
      return res;
    }
    last = res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 8000)
      : 600 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  if (last) recordOutcome(last.status);
  return last as Response;
}

export function errorLabel(status: number, what: string): string {
  if (status === 402) return "Sarvam credits finished";
  if (status === 403) return "Sarvam API key rejected (403) — check SARVAM_API_KEY in .env.local";
  return `${what} failed (${status})`;
}

/**
 * Extract a safe, diagnosable detail string from an upstream error body:
 * message/code/detail fields only, truncated. Never includes the API key
 * (the key is only ever sent as a request header, never echoed here).
 */
export function upstreamDetail(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  const err = (d.error && typeof d.error === "object" ? d.error : d) as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of ["code", "message", "detail", "error_message"]) {
    const val = err[field] ?? d[field];
    if (typeof val === "string" && val.trim()) parts.push(val.trim());
    else if (typeof val === "number") parts.push(String(val));
  }
  if (typeof d.error === "string" && d.error.trim()) parts.push(d.error.trim());
  const detail = [...new Set(parts)].join(" — ").slice(0, 300);
  return detail || undefined;
}

/** Log + build the JSON error body for a failed upstream Sarvam call. */
export function upstreamErrorBody(what: string, status: number, data: unknown) {
  const detail = upstreamDetail(data);
  console.error(`[sarvam] ${what} failed (${status})${detail ? `: ${detail}` : ""}`);
  return {
    error: errorLabel(status, what),
    status,
    ...(detail ? { detail } : {}),
    ...(status === 402 ? { creditsExhausted: true, demo: true, resetHint: CREDITS_RESET_HINT } : {}),
  };
}

/** Split text into <=max chunks on sentence/space boundaries (Mayura 1000). */
export function chunkText(text: string, max = 1000): string[] {
  if (text.length <= max) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("。", max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(". ", max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(" ", max);
    if (cut <= 0) cut = max;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
