// Server-only Sarvam helper. Key from SARVAM_API_KEY, never sent to browser.
// No retry burn: a paid POST is retried ONLY when it provably was not
// charged — one retry on 429 with a short Retry-After, and one retry on a
// connect-level failure (DNS/refused: request never reached Sarvam, e.g.
// transient ENOTFOUND seen live on first /api/speak). 5xx, timeouts and
// ambiguous network failures are surfaced immediately: the upstream may
// have processed (and charged) them, so retrying could double-charge.
// 402 credits / 403 key / 400 / 422 are likewise never retried. Every
// upstream attempt also has a hard timeout so a hung call cannot pile up.
//
// Credit-burn guard: every paid route passes rateLimitGate() (per-IP +
// global per-minute/hour caps, in-memory per instance) and a capped body
// read (readJsonBody / INPUT_CAPS) before any upstream call. The gate is
// skipped when no key is configured or the 402 breaker is open, because
// then no upstream call — and no charge — can happen anyway.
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
// Bulbul voice profiles — verified bulbul:v4-flash personas (28 Dec 2026)
// Evidence: hidden_files/voice-catalog-research.md + beta-models-research.md
// (official docs.sarvam.ai only). Verified persona IDs used here, and only
// these: kavitha_te_conversation, kavitha_te_narration,
// pooja_te_conversation, tarun_te_narration, aparna_en_companion.
// Speaker IDs are not shared across Bulbul models: always send model +
// speaker together. No v4 persona is documented as old/elderly, so maturity
// is judged by ear (see the ear test), never claimed from a descriptor.
// Flow comes from style + text, not pitch: conversation style at pace 1.0
// for continuous chat, narration style at pace 0.85 for Katha/teacher,
// pitch 0 on the new voices (the old v3 pitch-down habit is not carried
// over before hearing them natural), punctuation = pauses, native script
// for Telugu, no SSML. Documented params: pace 0.5..2.0 (default 1.0),
// pitch -0.5..0.5 (default 0), loudness 0.1..2.5 (default 1.0),
// temperature 0.01..1.0 (default 0.6), speech_sample_rate incl. 24000,
// enable_preprocessing normalises English words/numbers.
//
// Fallback chain (app/api/speak/route.tsx, via resolveTtsAttempts):
//   1. beta model from SARVAM_BETA_TTS_MODEL env ONLY, if set
//   2. bulbul:v4-flash + verified persona above
//   3. bulbul:v3 + documented speaker (fallbackSpeaker per profile)
// Step down ONLY on HTTP 400/404/422 (invalid model/speaker/access shape).
// Never on 402 (credits are org-wide; the breaker below handles it), and
// not on 403/429/5xx either — those are not "wrong model" signals.
// BETA SECRET RULE: no early-access model ID is verified in this repo and
// none is invented. Beta Testers access arrives by email; if that email
// gives an exact ID, it goes in SARVAM_BETA_TTS_MODEL as a deployment
// secret only — never committed, never logged, never returned to the
// browser (VoiceConfig.model stays the public bulbul:v4-flash, and
// profileKey carries only a beta on/off flag, not the value). Check the
// email's terms before naming any beta model in public material.
// See docs/BETA-MODELS.md.
//
// Tune by ear without a code change via env, per profile, e.g.:
//   SARVAM_VOICE_AMMAMMA_SPEAKER=kavitha_te_narration (verified v4 only)
//   SARVAM_VOICE_AMMAMMA_PITCH=0       (clamped to -0.1..0.08)
//   SARVAM_VOICE_AMMAMMA_PACE=1.0      (clamped to 0.8..1.1)
//   SARVAM_VOICE_AMMAMMA_TEMPERATURE=0.5 (clamped to 0.2..0.8)
// Compare candidates (full sentences, capped + cost-guarded) with:
//   node scripts/smoke-sarvam.mjs --ear-test            (plan + cost, 0 calls)
//   node scripts/smoke-sarvam.mjs --ear-test --confirm  (max 18 calls)
// ---------------------------------------------------------------------------

/** The only bulbul:v4-flash persona IDs verified for this app. */
export const BULBUL_V4_FLASH_PERSONAS = [
  "kavitha_te_conversation",
  "kavitha_te_narration",
  "pooja_te_conversation",
  "tarun_te_narration",
  "aparna_en_companion",
] as const;

export const BULBUL_V4_FLASH_MODEL = "bulbul:v4-flash";
export const BULBUL_V3_MODEL = "bulbul:v3";

/** Documented bulbul:v3 speakers (fallback tier only). */
export const BULBUL_V3_SPEAKERS = [
  "shubh", "aditya", "ritu", "priya", "neha", "rahul", "pooja", "rohan",
  "simran", "kavya", "amit", "dev", "ishita", "shreya", "ratan", "varun",
  "manan", "sumit", "roopa", "kabir", "aayan", "ashutosh", "advait", "anand",
  "tanya", "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani",
  "mohit", "kavitha", "rehan", "soham", "rupali",
] as const;

/**
 * Bump whenever speaker/pitch/pace/temperature defaults change. It is part
 * of every profileKey, so any cache keyed by profileKey (or by the profile
 * string a client stores) can never serve audio from the old voice.
 * v4 bump: v3 neha/ishita/priya defaults replaced by v4-flash personas.
 */
export const VOICE_CACHE_VERSION = "voice-v4-2026-12-28";

export type VoiceProfileName = "ammamma" | "grandchild" | "app" | "teacher" | "katha";
export type VoiceLanguage = "te-IN" | "en-IN";

export interface VoiceConfig {
  profile: VoiceProfileName;
  /** Cache identity: version + role + language + exact voice settings. */
  profileKey: string;
  cacheVersion: string;
  language: string;
  /** Public default model. The beta env value is NEVER exposed here. */
  model: typeof BULBUL_V4_FLASH_MODEL;
  /** Verified bulbul:v4-flash persona ID. */
  speaker: string;
  /** Documented bulbul:v3 speaker for the last fallback tier. */
  fallbackModel: typeof BULBUL_V3_MODEL;
  fallbackSpeaker: string;
  /** True when SARVAM_BETA_TTS_MODEL is set (value withheld). */
  betaConfigured: boolean;
  /** Documented range -0.5..0.5; we stay within -0.1..0.08 (natural). */
  pitch: number;
  /** Documented range 0.5..2.0; we stay within 0.85..1.02 (flowing). */
  pace: number;
  /** Documented range 0.01..1.0, default 0.6. Lower = steadier. */
  temperature: number;
  /** Documented range 0.1..2.5, default 1.0. Left natural. */
  loudness: number;
  /** Documented REST sample rate; 24000 over the 22050 default. */
  sampleRate: number;
}

type VoiceSettings = Pick<
  VoiceConfig,
  "speaker" | "fallbackSpeaker" | "pitch" | "pace" | "temperature"
>;

/**
 * Distinct profile per role AND language, verified v4 personas only:
 * - ammamma: Telugu kavitha_te_conversation at pace 1.0 for continuous
 *   conversational flow; English aparna_en_companion at pace 1.0.
 * - katha / teacher: narration style (kavitha_te_narration / aparna
 *   companion for English) at pace 0.85 — story/letter flow, still
 *   sentence prosody, never word-by-word.
 * - grandchild: tarun_te_narration (Telugu) / aparna_en_companion
 *   (English), a touch livelier pace, pitch left natural.
 * - app: pooja_te_conversation / aparna_en_companion, neutral pace 1.0.
 * fallbackSpeaker = documented bulbul:v3 name (language-recommended
 * neha/priya/ishita; kavitha for Katha narration), used only if both
 * higher tiers reject the request shape (400/404/422).
 */
export const VOICE_SETTINGS: Record<VoiceProfileName, Record<VoiceLanguage, VoiceSettings>> = {
  ammamma: {
    "te-IN": { speaker: "kavitha_te_conversation", fallbackSpeaker: "neha", pitch: 0, pace: 1.0, temperature: 0.5 },
    "en-IN": { speaker: "aparna_en_companion", fallbackSpeaker: "ishita", pitch: 0, pace: 1.0, temperature: 0.5 },
  },
  grandchild: {
    "te-IN": { speaker: "tarun_te_narration", fallbackSpeaker: "priya", pitch: 0, pace: 1.02, temperature: 0.56 },
    "en-IN": { speaker: "aparna_en_companion", fallbackSpeaker: "ishita", pitch: 0, pace: 1.02, temperature: 0.56 },
  },
  app: {
    "te-IN": { speaker: "pooja_te_conversation", fallbackSpeaker: "priya", pitch: 0, pace: 1.0, temperature: 0.42 },
    "en-IN": { speaker: "aparna_en_companion", fallbackSpeaker: "ishita", pitch: 0, pace: 1.0, temperature: 0.42 },
  },
  teacher: {
    "te-IN": { speaker: "kavitha_te_narration", fallbackSpeaker: "priya", pitch: 0, pace: 0.85, temperature: 0.34 },
    "en-IN": { speaker: "aparna_en_companion", fallbackSpeaker: "ishita", pitch: 0, pace: 0.85, temperature: 0.34 },
  },
  katha: {
    "te-IN": { speaker: "kavitha_te_narration", fallbackSpeaker: "kavitha", pitch: 0, pace: 0.85, temperature: 0.48 },
    "en-IN": { speaker: "aparna_en_companion", fallbackSpeaker: "ishita", pitch: 0, pace: 0.85, temperature: 0.48 },
  },
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Beta model ID from env only. Server-internal: never log/return this. */
function betaTtsModel(): string | undefined {
  const raw = process.env.SARVAM_BETA_TTS_MODEL?.trim();
  if (!raw || raw === BULBUL_V4_FLASH_MODEL || raw === BULBUL_V3_MODEL) return undefined;
  return raw;
}

function buildVoiceConfig(
  profile: VoiceProfileName,
  language: string,
  settings: VoiceSettings,
): VoiceConfig {
  const pitch = clamp(settings.pitch, -0.1, 0.08);
  const pace = clamp(settings.pace, 0.8, 1.1);
  const temperature = clamp(settings.temperature, 0.2, 0.8);
  const betaConfigured = Boolean(betaTtsModel());
  return {
    profile,
    profileKey:
      `${VOICE_CACHE_VERSION}:${profile}:${language}:${BULBUL_V4_FLASH_MODEL}:${settings.speaker}` +
      `:p${pitch}:s${pace}:t${temperature}:beta${betaConfigured ? 1 : 0}`,
    cacheVersion: VOICE_CACHE_VERSION,
    language,
    model: BULBUL_V4_FLASH_MODEL,
    speaker: settings.speaker,
    fallbackModel: BULBUL_V3_MODEL,
    fallbackSpeaker: settings.fallbackSpeaker,
    betaConfigured,
    pitch,
    pace,
    temperature,
    loudness: 1.0,
    sampleRate: 24000,
  };
}

/** Telugu defaults per role (back-compat for /api/status and callers). */
export const VOICE_PROFILES: Record<VoiceProfileName, VoiceConfig> = {
  ammamma: buildVoiceConfig("ammamma", "te-IN", VOICE_SETTINGS.ammamma["te-IN"]),
  grandchild: buildVoiceConfig("grandchild", "te-IN", VOICE_SETTINGS.grandchild["te-IN"]),
  app: buildVoiceConfig("app", "te-IN", VOICE_SETTINGS.app["te-IN"]),
  teacher: buildVoiceConfig("teacher", "te-IN", VOICE_SETTINGS.teacher["te-IN"]),
  katha: buildVoiceConfig("katha", "te-IN", VOICE_SETTINGS.katha["te-IN"]),
};

export const DEFAULT_VOICE_PROFILE: VoiceProfileName = "ammamma";

export function isVoiceProfileName(v: unknown): v is VoiceProfileName {
  return (
    v === "ammamma" || v === "grandchild" || v === "app" ||
    v === "teacher" || v === "katha"
  );
}

/**
 * Resolve role + language to exact Bulbul settings, plus env tuning.
 * Unknown/missing role -> ammamma; English -> the English variant of the
 * role; any other Bulbul language uses the Telugu-variant settings with
 * that language_code (persona language tag is not a restriction, but
 * cross-language quality must be auditioned — see voice research).
 */
export function resolveVoiceProfile(name?: unknown, language?: unknown): VoiceConfig {
  const profile: VoiceProfileName = isVoiceProfileName(name) ? name : DEFAULT_VOICE_PROFILE;
  const lang = typeof language === "string" && language ? language : "te-IN";
  const variant: VoiceLanguage = lang === "en-IN" ? "en-IN" : "te-IN";
  const settings: VoiceSettings = { ...VOICE_SETTINGS[profile][variant] };

  const envPrefix = `SARVAM_VOICE_${profile.toUpperCase()}_`;
  const speaker = process.env[`${envPrefix}SPEAKER`]?.trim().toLowerCase();
  if (speaker && (BULBUL_V4_FLASH_PERSONAS as readonly string[]).includes(speaker)) {
    settings.speaker = speaker;
  } else if (speaker) {
    console.error(`[sarvam] ignoring ${envPrefix}SPEAKER="${speaker}": not a verified bulbul:v4-flash persona`);
  }
  const envNumber = (suffix: string): number | null => {
    const raw = process.env[`${envPrefix}${suffix}`];
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const pitch = envNumber("PITCH");
  if (pitch !== null) settings.pitch = pitch;
  const pace = envNumber("PACE");
  if (pace !== null) settings.pace = pace;
  const temperature = envNumber("TEMPERATURE");
  if (temperature !== null) settings.temperature = temperature;

  // buildVoiceConfig clamps pitch/pace/temperature to the natural band
  // and folds the final settings into profileKey so env tuning also
  // busts any profileKey-based audio cache.
  return buildVoiceConfig(profile, lang, settings);
}

export type TtsTier = "beta" | "v4-flash" | "v3";

export interface TtsAttempt {
  tier: TtsTier;
  /** Internal only for the beta tier — never log or return that value. */
  model: string;
  speaker: string;
}

/** Public label for a tier: beta stays unnamed by design. */
export function ttsTierLabel(attempt: TtsAttempt): string {
  return attempt.tier === "beta" ? "beta (env-only, name withheld)" : attempt.model;
}

/**
 * Ordered TTS attempts: beta (env-only, if set) -> bulbul:v4-flash ->
 * bulbul:v3 documented speaker. The beta attempt reuses the verified v4
 * persona speaker; if the beta model wants different speakers it will
 * reject with 400/404/422 and the chain steps down — that is the point
 * of the fallback. Callers must step down ONLY on 400/404/422, never
 * on 402 (credits) and not on 403/429/5xx.
 */
export function resolveTtsAttempts(voice: VoiceConfig): TtsAttempt[] {
  const attempts: TtsAttempt[] = [];
  const beta = betaTtsModel();
  if (beta) attempts.push({ tier: "beta", model: beta, speaker: voice.speaker });
  attempts.push({ tier: "v4-flash", model: BULBUL_V4_FLASH_MODEL, speaker: voice.speaker });
  attempts.push({ tier: "v3", model: BULBUL_V3_MODEL, speaker: voice.fallbackSpeaker });
  return attempts;
}

/** Step-down statuses for the TTS chain. 402 is deliberately absent. */
export const TTS_FALLBACK_STATUSES = new Set([400, 404, 422]);

/**
 * Shape text for natural sentence prosody WITHOUT changing meaning and
 * without chopping it into word-by-word fragments. Bulbul has no SSML, so
 * punctuation is the prosody control: commas = short flowing pause,
 * periods = sentence fall, question marks = rising intonation. This only
 * normalises spacing/punctuation the author already wrote (plus a final
 * full stop so the last sentence lands instead of trailing off); it never
 * inserts commas, splits sentences, or rewrites words.
 */
export function shapeSpeechText(raw: string): string {
  let text = String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u0964/g, ".") // danda -> sentence stop Bulbul paces on
    .replace(/\.{3,}/g, "\u2026") // "..." -> one ellipsis pause
    .replace(/([!?])[!?]+/g, "$1") // "!!" / "?!" -> single mark
    .replace(/\s*\n\s*/g, (_m: string, offset: number, whole: string) => {
      // Paragraph break: keep it a sentence boundary, not a chopped pause.
      const before = whole.slice(0, offset).trimEnd();
      return before && !/[.!?\u2026]$/.test(before) ? ". " : " ";
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.!?;:%])/g, "$1") // no space before punctuation
    // One flowing pause after , ; : — but never inside 1,000 or 5:30.
    .replace(/([,;:])(\s*)/g, (m: string, punct: string, _sp: string, offset: number, whole: string) =>
      /\d/.test(whole[offset - 1] ?? "") && /\d/.test(whole[offset + 1] ?? "") ? m : `${punct} `)
    .replace(/([.!?\u2026])\s+(?=[A-Za-z\u0C00-\u0C7F"'])/g, "$1 ")
    // Missing space after a sentence stop ("word.Next", Telugu included),
    // but never inside decimals/abbreviations like 3.5 or e.g.
    .replace(/([A-Za-z\u0C00-\u0C7F]{2,})([.!?])(?=[A-Z\u0C00-\u0C7F])/g, "$1$2 ")
    .replace(/\s+/g, " ")
    .trim();
  // Final intonation: a bare fragment gets a full stop so Bulbul ends the
  // sentence naturally instead of clipping the last word.
  if (text && !/[.!?\u2026"']$/.test(text)) text += ".";
  return text;
}

/**
 * enable_preprocessing normalises English words/numbers (documented).
 * Use it for English, and for Telugu lines carrying digits or Latin words;
 * leave pure native-script Telugu untouched.
 */
export function speechPreprocessing(text: string, language: string): boolean {
  return language === "en-IN" || /[0-9A-Za-z]/.test(text);
}

// ---------------------------------------------------------------------------
// Sarvam depth: caption-ready pipeline data (demo overlay / README source).
// Honest scope: exactly these four products, exactly these stages. The app
// voice is Bulbul TTS and is labelled as app voice in the UI; there is no
// voice cloning, and real family voice notes are the original recordings.
// ---------------------------------------------------------------------------

export interface SarvamPipelineCaption {
  product: string;
  model: string;
  stage: string;
  caption: string;
  honestNote: string;
}

export const SARVAM_PIPELINE_CAPTIONS: SarvamPipelineCaption[] = [
  {
    product: "Saaras",
    model: "saaras:v4",
    stage: "Hear",
    caption: "Saaras hears the voice note and writes it down.",
    honestNote: "Speech-to-text, transcribe mode, clips up to 30s; the original recording stays the real voice.",
  },
  {
    product: "Mayura",
    model: "mayura:v1",
    stage: "Translate",
    caption: "Mayura carries the words across Telugu and English.",
    honestNote: "Modern-colloquial translation, chunked at 1000 chars/request; meaning can still need a family check.",
  },
  {
    product: "Sarvam 105B",
    model: "sarvam-105b-conversations",
    stage: "Teach",
    caption: "Sarvam 105B turns her actual words into a one-minute lesson.",
    honestNote: "Lesson/letter JSON and the labelled AI Ammamma chat only; validated server-side, demo fallback when offline.",
  },
  {
    product: "Bulbul",
    model: "bulbul:v4-flash",
    stage: "Speak",
    caption: "Bulbul speaks the translation back, labelled app voice.",
    honestNote: "Verified v4-flash personas per role/language with a documented bulbul:v3 fallback; optional beta model is env-only and unnamed; no voice cloning, never passed off as her real voice.",
  },
];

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

// ---------------------------------------------------------------------------
// Rate limit + input caps (credit-burn guard for the public demo routes)
// ---------------------------------------------------------------------------

/** Server-side input caps. Legit app traffic is far below every cap:
 *  transcripts/messages <=1000 chars, one TTS line <=2500, a 30s 16kHz
 *  mono WAV is ~1MB. Anything bigger is sliced/rejected before upstream. */
export const INPUT_CAPS = {
  speakChars: 2500,
  translateChars: 2000, // => at most 2 Mayura chunks (1000 each) per request
  lessonChars: 1000,
  botMessageChars: 1000,
  botHistoryTurns: 8,
  botHistoryChars: 500,
  transcribeFileBytes: 6 * 1024 * 1024,
  transcribeBodyBytes: 8 * 1024 * 1024,
  jsonBodyBytes: 64 * 1024,
} as const;

export type PaidRoute = "speak" | "transcribe" | "translate" | "lesson" | "letter" | "bot";

/** Generous for a judge/family session, hard bound for a script. Global
 *  caps bound distributed burn; hourly caps bound a slow drip. In-memory
 *  per server instance (serverless: per warm instance), like the breaker. */
export const RATE_LIMITS: Record<PaidRoute, { perIpPerMin: number; globalPerMin: number; globalPerHour: number }> = {
  speak: { perIpPerMin: 30, globalPerMin: 90, globalPerHour: 300 },
  transcribe: { perIpPerMin: 12, globalPerMin: 36, globalPerHour: 150 },
  translate: { perIpPerMin: 30, globalPerMin: 90, globalPerHour: 300 },
  lesson: { perIpPerMin: 20, globalPerMin: 60, globalPerHour: 200 },
  letter: { perIpPerMin: 20, globalPerMin: 60, globalPerHour: 200 },
  bot: { perIpPerMin: 20, globalPerMin: 60, globalPerHour: 200 },
};

interface RateState { buckets: Map<string, number[]> }
const rateGlobal = globalThis as typeof globalThis & { __sarvamRate?: RateState };

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim() || "unknown";
  return request.headers.get("x-real-ip") || request.headers.get("cf-connecting-ip") || "unknown";
}

export interface RateLimitResult { allowed: boolean; retryAfterSec: number }

/**
 * Sliding-window check for one paid route. Returns null when no upstream
 * charge is possible (no key configured, or the 402 breaker is open), so
 * demo mode is never throttled. Only allowed requests consume budget.
 */
export function rateLimitGate(request: Request, route: PaidRoute): RateLimitResult | null {
  if (!sarvamKey() || guard().creditsExhausted) return null;
  if (!rateGlobal.__sarvamRate) rateGlobal.__sarvamRate = { buckets: new Map() };
  const buckets = rateGlobal.__sarvamRate.buckets;
  const now = Date.now();
  const limits = RATE_LIMITS[route];
  const checks: Array<{ key: string; windowMs: number; max: number }> = [
    { key: `${route}|ip|${clientIp(request)}`, windowMs: 60_000, max: limits.perIpPerMin },
    { key: `${route}|global`, windowMs: 60_000, max: limits.globalPerMin },
    { key: `${route}|global-hour`, windowMs: 3_600_000, max: limits.globalPerHour },
  ];
  let retryAfterSec = 0;
  for (const c of checks) {
    const kept = (buckets.get(c.key) ?? []).filter((t) => now - t < c.windowMs);
    buckets.set(c.key, kept);
    if (kept.length >= c.max) {
      retryAfterSec = Math.max(retryAfterSec, Math.ceil((kept[0] + c.windowMs - now) / 1000));
    }
  }
  if (retryAfterSec > 0) return { allowed: false, retryAfterSec };
  for (const c of checks) buckets.get(c.key)!.push(now);
  // Bound memory: drop empty/expired buckets if many IPs have been seen.
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      const kept = v.filter((t) => now - t < 3_600_000);
      if (kept.length) buckets.set(k, kept); else buckets.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

/** Simple per-IP limiter for non-paid sensitive actions (breaker reset). */
export function actionRateLimit(request: Request, action: string, perMin: number): RateLimitResult {
  if (!rateGlobal.__sarvamRate) rateGlobal.__sarvamRate = { buckets: new Map() };
  const buckets = rateGlobal.__sarvamRate.buckets;
  const now = Date.now();
  const key = `action|${action}|${clientIp(request)}`;
  const kept = (buckets.get(key) ?? []).filter((t) => now - t < 60_000);
  if (kept.length >= perMin) {
    buckets.set(key, kept);
    return { allowed: false, retryAfterSec: Math.ceil((kept[0] + 60_000 - now) / 1000) };
  }
  kept.push(now);
  buckets.set(key, kept);
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Read a JSON body with a hard byte cap (Content-Length first, then the
 * actual text, so a lying/absent header cannot smuggle a huge body into
 * the parser or upstream). Returns {} for empty/invalid JSON, like the
 * routes' previous request.json().catch(() => ({})).
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number = INPUT_CAPS.jsonBodyBytes,
): Promise<{ body: Record<string, any>; tooLarge: boolean }> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return { body: {}, tooLarge: true };
  const text = await request.text().catch(() => "");
  if (text.length > maxBytes) return { body: {}, tooLarge: true };
  if (!text.trim()) return { body: {}, tooLarge: false };
  try {
    const parsed = JSON.parse(text);
    return { body: parsed && typeof parsed === "object" ? parsed : {}, tooLarge: false };
  } catch {
    return { body: {}, tooLarge: false };
  }
}

/** Connect-level failures: the request never reached Sarvam, so one retry
 *  cannot double-charge. Anything else (timeout, reset mid-response) is
 *  ambiguous and is NOT retried. */
const CONNECT_ERROR_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

function connectErrorCode(err: unknown): string | null {
  let e: unknown = err;
  for (let depth = 0; depth < 4 && e && typeof e === "object"; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = (e as { cause?: unknown }).cause;
  }
  return null;
}

const UPSTREAM_TIMEOUT_MS = 30_000;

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

  // At most ONE retry, and only when the first attempt provably was not
  // charged: 429 (rejected, with a short Retry-After) or a connect-level
  // failure (never reached Sarvam). 5xx/timeout/ambiguous network errors
  // surface at once — retrying a paid POST that may have been processed
  // is exactly how credits double-burn.
  let retried = false;
  for (;;) {
    const req = typeof init === "function" ? init() : init;
    let res: Response;
    g.upstreamAttempts++;
    g.attemptTimestamps.push(Date.now());
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
    const onCallerAbort = () => ctrl.abort();
    req.signal?.addEventListener("abort", onCallerAbort, { once: true });
    try {
      res = await fetch(`${SARVAM_BASE}${path}`, {
        ...req,
        signal: ctrl.signal,
        headers: { ...(req.headers ?? {}), "api-subscription-key": key },
      });
    } catch (err) {
      const code = connectErrorCode(err);
      if (!retried && code && CONNECT_ERROR_CODES.has(code)) {
        retried = true;
        console.error(`[sarvam] connect error ${code} on ${path} (never reached Sarvam), retrying once`);
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      console.error(`[sarvam] network error on ${path}, not retried (may have been charged):`, err instanceof Error ? err.message : err);
      recordOutcome(502);
      return new Response(
        JSON.stringify({ error: { message: `Network error reaching Sarvam: ${err instanceof Error ? err.message : "fetch failed"}` } }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    } finally {
      clearTimeout(timer);
      req.signal?.removeEventListener("abort", onCallerAbort);
    }
    if (res.status === 402) {
      // Credits empty: trip the breaker, surface immediately, never retry.
      tripCreditsBreaker(path);
      recordOutcome(402);
      return res;
    }
    if (res.status === 429 && !retried) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000;
      if (waitMs <= 2000) {
        retried = true;
        console.error(`[sarvam] 429 on ${path}, one retry after ${waitMs}ms`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      // Long Retry-After: surface now; the route's demo fallback answers
      // instead of holding the request (and a second paid attempt) open.
    }
    recordOutcome(res.status);
    return res;
  }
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
