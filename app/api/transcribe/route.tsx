import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody } from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// Saaras STT: POST https://api.sarvam.ai/speech-to-text (multipart)
// model=saaras:v4, mode=transcribe, language_code te-IN/en-IN, <=30s audio.
// Demo fallback (no key) returns a seeded sentence, clearly demo:true.
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const languageCode = (form?.get("language_code") as string) || "te-IN";
  const file = form?.get("file") as File | null;
  const apiKey = sarvamKey();

  if (!apiKey) {
    return NextResponse.json({
      demo: true,
      transcript: languageCode === "te-IN"
        ? "ఈరోజు పప్పు, అన్నం చేశాను. కొంచెం నెయ్యి వేస్తే వాసన ఇల్లంతా వస్తుంది."
        : "Save some for me, Ammamma! I will come on Sunday.",
      language_code: languageCode,
    });
  }
  if (!file || file.size === 0) {
    return NextResponse.json({ error: "No audio file received" }, { status: 400 });
  }

  // Client sends 16 kHz mono PCM WAV (voice.wav); factory rebuilds the
  // multipart body fresh if sarvamFetch retries a network failure.
  const makeBody = () => {
    const upstream = new FormData();
    upstream.append("file", file, file.name || "voice.wav");
    upstream.append("model", "saaras:v4");
    upstream.append("mode", "transcribe");
    upstream.append("language_code", languageCode);
    return { method: "POST", body: upstream };
  };

  const res = await sarvamFetch("/speech-to-text", makeBody, apiKey);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      upstreamErrorBody("Transcription", res.status, data),
      { status: res.status },
    );
  }
  return NextResponse.json({
    transcript: data.transcript ?? "",
    language_code: data.language_code ?? languageCode,
  });
}
