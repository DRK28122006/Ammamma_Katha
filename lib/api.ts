// Client calls to our own /api routes (key stays server-side).
// Every response carries demo:true when no SARVAM_API_KEY is configured.

import { convertToWav16k } from "./audio";

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  demo: boolean;
  creditsFinished?: boolean;
  data: T;
}

async function parse<T>(res: Response): Promise<ApiResult<T>> {
  const data = (await res.json().catch(() => ({}))) as T & { demo?: boolean; error?: string };
  return {
    ok: res.ok,
    status: res.status,
    demo: Boolean(data.demo),
    creditsFinished: res.status === 402,
    data,
  };
}

export async function apiStatus(): Promise<{ live: boolean }> {
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    const data = await res.json().catch(() => ({ live: false }));
    return { live: Boolean(data.live) };
  } catch { return { live: false }; }
}

export async function apiTranscribe(blob: Blob | null, languageCode: "te-IN" | "en-IN", filename: string) {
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
  const res = await fetch("/api/transcribe", { method: "POST", body: fd });
  return parse<{ transcript?: string; language_code?: string; error?: string }>(res);
}

export async function apiTranslate(text: string, source: "te-IN" | "en-IN", target: "te-IN" | "en-IN") {
  const res = await fetch("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, source, target }),
  });
  return parse<{ translatedText?: string; error?: string }>(res);
}

export async function apiLesson(sentence: string, learner: "ammamma" | "grandchild") {
  const res = await fetch("/api/lesson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sentence, learner }),
  });
  return parse<{ word?: string; transliteration?: string; meaning?: string; options?: string[]; error?: string }>(res);
}

export async function apiSpeak(text: string, language: "te-IN" | "en-IN") {
  const res = await fetch("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language }),
  });
  return parse<{ audioBase64?: string | null; text?: string; error?: string }>(res);
}
