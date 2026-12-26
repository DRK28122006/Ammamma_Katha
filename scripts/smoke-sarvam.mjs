#!/usr/bin/env node
// Live Sarvam smoke test — verifies each API with YOUR key, never prints it.
// Usage (cmd):  set SARVAM_API_KEY=your_key_here && node scripts/smoke-sarvam.mjs
//   or put SARVAM_API_KEY=... in .env.local and run: node scripts/smoke-sarvam.mjs
// Checks: Mayura translate, Bulbul TTS, Saaras STT (round-trips the TTS audio),
// Sarvam 105B lesson JSON. Exit code 0 only if all four pass.
import { readFileSync, existsSync } from "node:fs";

let key = process.env.SARVAM_API_KEY;
if (!key && existsSync(".env.local")) {
  const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((l) => l.startsWith("SARVAM_API_KEY="));
  if (line) key = line.slice("SARVAM_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
}
if (!key) {
  console.error("No key found. Set SARVAM_API_KEY or add it to .env.local, then re-run.");
  process.exit(2);
}
const BASE = "https://api.sarvam.ai";
const headers = { "api-subscription-key": key };
let failures = 0;
function report(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}
function hint(status) {
  if (status === 402) return "credits finished (402)";
  if (status === 403) return "key rejected (403) — check the key";
  if (status === 429) return "rate limited (429) — wait and retry";
  return `HTTP ${status}`;
}

// 1) Mayura translate en -> te
let telugu = "";
try {
  const res = await fetch(`${BASE}/translate`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      input: "Did you have electricity then?",
      source_language_code: "en-IN",
      target_language_code: "te-IN",
      model: "mayura:v1",
      mode: "modern-colloquial",
    }),
  });
  const data = await res.json().catch(() => ({}));
  telugu = data.translated_text ?? "";
  report("Mayura translate (mayura:v1)", res.ok && Boolean(telugu), res.ok ? telugu : hint(res.status));
} catch (e) { report("Mayura translate (mayura:v1)", false, String(e)); }

// 2) Bulbul TTS te (native script)
let wav = null;
try {
  const res = await fetch(`${BASE}/text-to-speech`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      text: telugu || "అప్పుడు మీకు కరెంటు ఉండేదా?",
      language_code: "te-IN",
      model: "bulbul:v3",
      speaker: "priya",
    }),
  });
  const data = await res.json().catch(() => ({}));
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const b64 = typeof first === "string" ? first : first?.audio;
  if (res.ok && b64) wav = Buffer.from(b64, "base64");
  report("Bulbul TTS (bulbul:v3/priya)", Boolean(wav), wav ? `${wav.length} bytes WAV` : hint(res.status));
} catch (e) { report("Bulbul TTS (bulbul:v3/priya)", false, String(e)); }

// 3) Saaras STT round-trip on the TTS audio
try {
  if (!wav) throw new Error("skipped, no TTS audio");
  const fd = new FormData();
  fd.append("file", new Blob([wav], { type: "audio/wav" }), "smoke.wav");
  fd.append("model", "saaras:v4");
  fd.append("mode", "transcribe");
  fd.append("language_code", "te-IN");
  const res = await fetch(`${BASE}/speech-to-text`, { method: "POST", headers, body: fd });
  const data = await res.json().catch(() => ({}));
  report("Saaras STT (saaras:v4)", res.ok && Boolean(data.transcript), res.ok ? data.transcript : hint(res.status));
} catch (e) { report("Saaras STT (saaras:v4)", false, String(e)); }

// 4) Sarvam 105B lesson JSON
try {
  const res = await fetch(`${BASE}/v2/chat/completions`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "sarvam-105b-conversations",
      max_tokens: 300,
      n: 1,
      temperature: 0.4,
      messages: [
        { role: "system", content: 'Pick ONE common Telugu word. Reply ONLY JSON: {"word":"<telugu>","transliteration":"<latin>","meaning":"<english>","options":["<correct>","<wrong>","<wrong>"]}' },
        { role: "user", content: "ఈరోజు పప్పు, అన్నం చేశాను" },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  let ok = false, detail = hint(res.status);
  if (res.ok) {
    try {
      const parsed = JSON.parse(String(data.choices?.[0]?.message?.content ?? "").replace(/```json|```/g, "").trim());
      ok = Boolean(parsed.word && parsed.meaning && Array.isArray(parsed.options) && parsed.options.length === 3);
      detail = ok ? `${parsed.word} = ${parsed.meaning}` : "bad JSON shape";
    } catch { detail = "unparseable lesson JSON"; }
  }
  report("Sarvam 105B lesson JSON", ok, detail);
} catch (e) { report("Sarvam 105B lesson JSON", false, String(e)); }

console.log(failures === 0 ? "\nAll 4 Sarvam APIs live and working." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
