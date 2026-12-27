#!/usr/bin/env node
// Live Sarvam smoke test — verifies each API with YOUR key, never prints it.
// Usage (cmd):  set SARVAM_API_KEY=your_key_here && node scripts/smoke-sarvam.mjs
//   or put SARVAM_API_KEY=... in .env.local and run: node scripts/smoke-sarvam.mjs
// Checks: Mayura translate, Bulbul TTS, Saaras STT (round-trips the TTS audio),
// Sarvam 105B lesson JSON. Exit code 0 only if all four pass.
//
// Ear-test the grandmother voice (Bulbul only, saves WAVs to listen to):
//   node scripts/smoke-sarvam.mjs --voice
// Writes scripts/voice-samples/*.wav: neutral priya vs the ammamma default
// (priya pitch -0.2 pace 0.85) vs neha with ammamma params vs deeper/slower
// priya. Play them, pick one, then set it in .env.local if it is not the
// default: SARVAM_VOICE_AMMAMMA_SPEAKER / _PITCH / _PACE (see
// lib/server-sarvam.ts VOICE_PROFILES — keep the constants below in sync).
// A 402 stops the run immediately: credits finished, never retry.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";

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

// Ammamma voice config — mirror of lib/server-sarvam.ts VOICE_PROFILES.ammamma
// (documented: bulbul:v3 Telugu female priya/neha; pitch -0.5..0.5; pace 0.5..2.0).
const AMMAMMA = {
  model: "bulbul:v3",
  speaker: process.env.SARVAM_VOICE_AMMAMMA_SPEAKER || "priya",
  pitch: Number(process.env.SARVAM_VOICE_AMMAMMA_PITCH ?? -0.2),
  pace: Number(process.env.SARVAM_VOICE_AMMAMMA_PACE ?? 0.85),
};
const VOICE_LINE = "అప్పుడు మీకు కరెంటు ఉండేదా? మా చిన్నప్పుడు ఇంట్లో దీపం వెలిగించేవాళ్ళం.";

async function bulbul(text, { speaker, pitch, pace }) {
  const res = await fetch(`${BASE}/text-to-speech`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ text, language_code: "te-IN", model: AMMAMMA.model, speaker, pitch, pace }),
  });
  const data = await res.json().catch(() => ({}));
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const b64 = typeof first === "string" ? first : first?.audio;
  return { status: res.status, wav: res.ok && b64 ? Buffer.from(b64, "base64") : null };
}

if (process.argv.includes("--voice")) {
  const variants = [
    ["1-priya-neutral", { speaker: "priya", pitch: 0, pace: 1.0 }],
    ["2-ammamma-default", { speaker: AMMAMMA.speaker, pitch: AMMAMMA.pitch, pace: AMMAMMA.pace }],
    ["3-neha-ammamma-params", { speaker: "neha", pitch: AMMAMMA.pitch, pace: AMMAMMA.pace }],
    ["4-priya-deeper-slower", { speaker: "priya", pitch: -0.35, pace: 0.8 }],
  ];
  mkdirSync("scripts/voice-samples", { recursive: true });
  console.log(`Line: ${VOICE_LINE}`);
  for (const [name, cfg] of variants) {
    try {
      const { status, wav } = await bulbul(VOICE_LINE, cfg);
      if (status === 402) { report(name, false, "credits finished (402) — stopping, top up credits first"); break; }
      if (wav) writeFileSync(`scripts/voice-samples/${name}.wav`, wav);
      report(name, Boolean(wav), wav
        ? `scripts/voice-samples/${name}.wav (${wav.length} bytes, speaker=${cfg.speaker} pitch=${cfg.pitch} pace=${cfg.pace})`
        : hint(status));
    } catch (e) { report(name, false, String(e)); }
  }
  console.log(failures === 0
    ? "\nPlay the WAVs in scripts/voice-samples and pick the oldest-sounding grandmother."
    : `\n${failures} voice variant(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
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
      model: AMMAMMA.model,
      speaker: AMMAMMA.speaker,
      pitch: AMMAMMA.pitch,
      pace: AMMAMMA.pace,
    }),
  });
  const data = await res.json().catch(() => ({}));
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const b64 = typeof first === "string" ? first : first?.audio;
  if (res.ok && b64) wav = Buffer.from(b64, "base64");
  report(`Bulbul TTS ammamma (${AMMAMMA.model}/${AMMAMMA.speaker} pitch=${AMMAMMA.pitch} pace=${AMMAMMA.pace})`, Boolean(wav), wav ? `${wav.length} bytes WAV` : hint(res.status));
} catch (e) { report("Bulbul TTS ammamma", false, String(e)); }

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
