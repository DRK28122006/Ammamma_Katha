import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody } from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// Bulbul TTS (app voice): POST https://api.sarvam.ai/text-to-speech
// model=bulbul:v3 + speaker=priya (documented Telugu recommendation; speaker
// IDs are NOT shared across Bulbul models, always pass both explicitly).
// Param is language_code (not target_language_code). Telugu in native script.
// Response audios[0] is base64 WAV (handle audios[0].audio shape too).
// Demo fallback: no audio; client uses labelled speechSynthesis app voice.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const text: string = (body.text ?? "").slice(0, 2500);
  const language: string = body.language ?? "te-IN";
  const apiKey = sarvamKey();

  if (!text.trim()) return NextResponse.json({ audioBase64: null, text });
  if (!apiKey) {
    return NextResponse.json({ demo: true, audioBase64: null, text });
  }

  const res = await sarvamFetch("/text-to-speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: language,
      model: "bulbul:v3",
      speaker: "priya",
    }),
  }, apiKey);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      upstreamErrorBody("Speech", res.status, data),
      { status: res.status },
    );
  }
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const audioBase64 = typeof first === "string" ? first : first?.audio ?? null;
  return NextResponse.json({ audioBase64, text });
}
