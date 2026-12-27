import { NextResponse } from "next/server";
import {
  sarvamFetch,
  sarvamKey,
  upstreamErrorBody,
  resolveVoiceProfile,
  getSarvamGuardStatus,
  CREDITS_RESET_HINT,
} from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// Bulbul TTS: POST https://api.sarvam.ai/text-to-speech
// Voice profiles (lib/server-sarvam.ts VOICE_PROFILES): body.profile (also
// accepted as voiceProfile / voice) is "ammamma" | "grandchild" | "app";
// missing/unknown defaults to "ammamma" (older grandmother: bulbul:v3 +
// priya, documented Telugu female, pitch -0.2, pace 0.85 — pitch/pace are
// documented Bulbul params, ranges -0.5..0.5 / 0.5..2.0; no v3 speaker age
// is documented, so aging is done with pitch/pace, not an invented speaker).
// Speaker IDs are NOT shared across Bulbul models, always pass model+speaker.
// Param is language_code (not target_language_code). Telugu in native script.
// Response audios[0] is base64 WAV (handle audios[0].audio shape too).
// Demo fallback (no key, or credits breaker open): audioBase64 null with
// demo:true; client uses labelled speechSynthesis. Credits-finished also
// returns HTTP 402 so the client shows the credits banner — and, once the
// breaker is open, sarvamFetch makes NO upstream call at all.
const TTS_LANGUAGES = new Set([
  "hi-IN", "en-IN", "bn-IN", "gu-IN", "kn-IN", "mr-IN",
  "pa-IN", "ta-IN", "te-IN", "ml-IN", "od-IN",
]);

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const text: string = String(body.text ?? "").slice(0, 2500);
  const language: string = TTS_LANGUAGES.has(body.language) ? body.language : "te-IN";
  const voice = resolveVoiceProfile(body.profile ?? body.voiceProfile ?? body.voice);
  const apiKey = sarvamKey();

  if (!text.trim()) return NextResponse.json({ audioBase64: null, text, profile: voice.profile, voice });
  if (!apiKey) {
    return NextResponse.json({ demo: true, audioBase64: null, text, profile: voice.profile, voice });
  }
  if (getSarvamGuardStatus().creditsExhausted) {
    return NextResponse.json(
      {
        demo: true,
        creditsExhausted: true,
        error: "Sarvam credits finished",
        resetHint: CREDITS_RESET_HINT,
        audioBase64: null,
        text,
        profile: voice.profile,
        voice,
      },
      { status: 402 },
    );
  }

  const res = await sarvamFetch("/text-to-speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: language,
      model: voice.model,
      speaker: voice.speaker,
      pitch: voice.pitch,
      pace: voice.pace,
    }),
  }, apiKey);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { ...upstreamErrorBody("Speech", res.status, data), audioBase64: null, text, profile: voice.profile, voice },
      { status: res.status },
    );
  }
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const audioBase64 = typeof first === "string" ? first : first?.audio ?? null;
  return NextResponse.json({ audioBase64, text, profile: voice.profile, voice });
}
