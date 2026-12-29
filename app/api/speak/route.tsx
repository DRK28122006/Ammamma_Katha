import { NextResponse } from "next/server";
import {
  sarvamFetch,
  sarvamKey,
  upstreamErrorBody,
  resolveVoiceProfile,
  resolveTtsAttempts,
  ttsTierLabel,
  TTS_FALLBACK_STATUSES,
  shapeSpeechText,
  speechPreprocessing,
  getSarvamGuardStatus,
  CREDITS_RESET_HINT,
  INPUT_CAPS,
  rateLimitGate,
  readJsonBody,
} from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// Bulbul TTS: POST https://api.sarvam.ai/text-to-speech
// Voice profiles (lib/server-sarvam.ts VOICE_SETTINGS): body.profile (also
// accepted as voiceProfile / voice) is "ammamma" | "grandchild" | "app" |
// "teacher" | "katha"; missing/unknown defaults to "ammamma". The profile
// is resolved WITH the language, so English lines get the English variant
// (aparna_en_companion), never the Telugu persona at a borrowed pace.
// Defaults are verified bulbul:v4-flash personas only: ammamma Telugu
// kavitha_te_conversation at pace 1.0 (continuous conversation), katha /
// teacher kavitha_te_narration at pace 0.85, grandchild tarun_te_narration
// / aparna_en_companion, app pooja_te_conversation / aparna_en_companion.
// Speaker IDs are NOT shared across Bulbul models; always pass model+speaker.
//
// Fallback chain (resolveTtsAttempts): beta model from the
// SARVAM_BETA_TTS_MODEL env secret ONLY (if set; value never logged or
// returned — no beta ID is verified or invented in this repo, access is
// by email, see docs/BETA-MODELS.md) -> bulbul:v4-flash persona ->
// bulbul:v3 documented speaker. Step down ONLY on 400/404/422 (invalid
// model/speaker shape). Never on 402: credits are org-wide, the breaker
// trips, and retrying on another model would just burn attempts. 403 /
// 429 / 5xx also stop here (sarvamFetch already retried 429/5xx).
//
// Param is language_code (not target_language_code). Telugu in native
// script. Text is shaped for flowing sentence prosody (shapeSpeechText:
// punctuation spacing normalised, meaning untouched, never chopped
// word-by-word) and returned as spokenText so captions/debug show exactly
// what was voiced. voice.profileKey carries the cache version + exact
// settings: cache audio by profileKey, never by role alone, or an old
// voice can be replayed. voiceUsed reports the tier that actually spoke
// (beta unnamed). Response audios[0] is base64 WAV (handle
// audios[0].audio shape too). Demo fallback (no key, or credits breaker
// open): audioBase64 null with demo:true; client uses labelled
// speechSynthesis. Credits-finished also returns HTTP 402 so the client
// shows the credits banner — and, once the breaker is open, sarvamFetch
// makes NO upstream call at all.
const TTS_LANGUAGES = new Set([
  "hi-IN", "en-IN", "bn-IN", "gu-IN", "kn-IN", "mr-IN",
  "pa-IN", "ta-IN", "te-IN", "ml-IN", "od-IN",
]);

export async function POST(request: Request) {
  const { body, tooLarge } = await readJsonBody(request);
  if (tooLarge) {
    return NextResponse.json(
      { demo: true, audioBase64: null, error: "Text too large" },
      { status: 413 },
    );
  }
  const text: string = (typeof body.text === "string" ? body.text : "").slice(0, INPUT_CAPS.speakChars);
  const spokenText = shapeSpeechText(text).slice(0, INPUT_CAPS.speakChars);
  const language: string = TTS_LANGUAGES.has(body.language) ? body.language : "te-IN";
  const voice = resolveVoiceProfile(body.profile ?? body.voiceProfile ?? body.voice, language);
  const apiKey = sarvamKey();
  const base = { text, spokenText, profile: voice.profile, profileKey: voice.profileKey, voice };

  if (!spokenText.trim()) return NextResponse.json({ audioBase64: null, ...base });
  const gate = rateLimitGate(request, "speak");
  if (gate && !gate.allowed) {
    return NextResponse.json(
      { demo: true, rateLimited: true, retryAfterSec: gate.retryAfterSec,
        error: "Too many voice requests — wait a moment", audioBase64: null, ...base },
      { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } },
    );
  }
  if (!apiKey) {
    return NextResponse.json({ demo: true, audioBase64: null, ...base });
  }
  if (getSarvamGuardStatus().creditsExhausted) {
    return NextResponse.json(
      {
        demo: true,
        creditsExhausted: true,
        error: "Sarvam credits finished",
        resetHint: CREDITS_RESET_HINT,
        audioBase64: null,
        ...base,
      },
      { status: 402 },
    );
  }

  const attempts = resolveTtsAttempts(voice);
  let lastStatus = 502;
  let lastData: unknown = {};
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    const res = await sarvamFetch("/text-to-speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: spokenText,
        language_code: language,
        model: attempt.model,
        speaker: attempt.speaker,
        pitch: voice.pitch,
        pace: voice.pace,
        temperature: voice.temperature,
        loudness: voice.loudness,
        speech_sample_rate: voice.sampleRate,
        output_audio_codec: "wav",
        enable_preprocessing: speechPreprocessing(spokenText, language),
      }),
    }, apiKey);
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const first = Array.isArray(data.audios) ? data.audios[0] : null;
      const audioBase64 = typeof first === "string" ? first : first?.audio ?? null;
      return NextResponse.json({
        audioBase64,
        voiceUsed: {
          tier: attempt.tier,
          model: ttsTierLabel(attempt),
          speaker: attempt.speaker,
        },
        ...base,
      });
    }
    lastStatus = res.status;
    lastData = data;
    const canStepDown = TTS_FALLBACK_STATUSES.has(res.status) && i < attempts.length - 1;
    if (!canStepDown) break;
    // 400/404/422 only: wrong model/speaker shape for this tier. Log the
    // tier label, never the beta model value, then try the next tier.
    console.error(
      `[sarvam] TTS ${ttsTierLabel(attempt)}/${attempt.speaker} rejected (${res.status}); ` +
      `falling back to ${ttsTierLabel(attempts[i + 1])}/${attempts[i + 1].speaker}`,
    );
  }
  return NextResponse.json(
    { ...upstreamErrorBody("Speech", lastStatus, lastData), audioBase64: null, ...base },
    { status: lastStatus },
  );
}
