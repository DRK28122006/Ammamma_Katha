#!/usr/bin/env node
// Live Sarvam smoke test — verifies each API with YOUR key, never prints it.
// Usage (cmd):  set SARVAM_API_KEY=your_key_here && node scripts/smoke-sarvam.mjs
//   or put SARVAM_API_KEY=... in .env.local and run: node scripts/smoke-sarvam.mjs
// Checks: Mayura translate, Bulbul TTS, Saaras STT (round-trips the TTS audio),
// Sarvam 105B lesson JSON. Exit code 0 only if all four pass.
//
// Ear-test the voices (Bulbul only, full sentences, saves WAVs to listen to):
//   node scripts/smoke-sarvam.mjs --ear-test            plan + cost, ZERO calls
//   node scripts/smoke-sarvam.mjs --ear-test --confirm  run it (max 18 calls)
// Elder/katha/child/app/teacher lines in Telugu AND English: verified
// bulbul:v4-flash persona defaults vs documented bulbul:v3 fallback
// speakers (incl. simran/roopa maturity candidates). Writes
// scripts/voice-samples/*.wav plus manifest.json with exact settings per
// file. Hard guards: never more than 18 calls, never above --max-rupees
// (default 5, est. bulbul:v4-flash Rs 2/1000 chars, bulbul:v3 Rs 3/1000,
// excl. GST), 402/403 stops immediately, and nothing is called without
// --confirm. The beta model (SARVAM_BETA_TTS_MODEL, env-only secret) is
// deliberately NOT ear-tested here: its price/speaker rules are unknown
// until the access email says so, so it cannot be cost-guarded — see
// docs/BETA-MODELS.md. Pick a winner, then set it in .env.local if it is
// not the default, e.g. SARVAM_VOICE_AMMAMMA_SPEAKER / _PITCH / _PACE /
// _TEMPERATURE (see lib/server-sarvam.ts VOICE_SETTINGS — keep the
// constants below in sync). --voice is kept as an alias.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";

let key = process.env.SARVAM_API_KEY;
if (!key && existsSync(".env.local")) {
  const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((l) => l.startsWith("SARVAM_API_KEY="));
  if (line) key = line.slice("SARVAM_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
}
const EAR_TEST = process.argv.includes("--ear-test") || process.argv.includes("--voice");
const EAR_CONFIRMED = process.argv.includes("--confirm");
if (!key && !(EAR_TEST && !EAR_CONFIRMED)) {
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

// Voice config mirror of lib/server-sarvam.ts VOICE_SETTINGS (verified
// bulbul:v4-flash personas only; pitch 0 on the new voices; ammamma pace
// 1.0 continuous, katha/teacher narration pace 0.85). Keep in sync when
// defaults change. Env speaker override accepts verified personas only.
const V4_PERSONAS = [
  "kavitha_te_conversation", "kavitha_te_narration", "pooja_te_conversation",
  "tarun_te_narration", "aparna_en_companion",
];
const envSpeaker = (process.env.SARVAM_VOICE_AMMAMMA_SPEAKER || "").trim().toLowerCase();
const AMMAMMA = {
  model: "bulbul:v4-flash",
  speaker: V4_PERSONAS.includes(envSpeaker) ? envSpeaker : "kavitha_te_conversation",
  pitch: Number(process.env.SARVAM_VOICE_AMMAMMA_PITCH ?? 0),
  pace: Number(process.env.SARVAM_VOICE_AMMAMMA_PACE ?? 1.0),
  temperature: Number(process.env.SARVAM_VOICE_AMMAMMA_TEMPERATURE ?? 0.5),
};
const VOICE_CACHE_VERSION = "voice-v4-2026-12-28";
// List price excl. GST, for the estimate guard only (not billing).
const RUPEES_PER_1000 = { "bulbul:v4-flash": 2, "bulbul:v3": 3 };
// Full flowing sentences only — prosody cannot be judged word-by-word.
// Commas/periods/question marks are the pause/intonation shaping.
const LINES = {
  elderTe: "అప్పుడు మీకు కరెంటు ఉండేదా? మా చిన్నప్పుడు, సాయంత్రం అయ్యేసరికి ఇంట్లో దీపం వెలిగించేవాళ్ళం, అమ్మ అందరినీ దగ్గరకు పిలిచి కథలు చెప్పేది.",
  elderEn: "In the evening, when the lamp was lit, Mother would call us close and tell us stories, and we would listen without saying a word.",
  kathaTe: "ఆ రోజుల్లో మా ఇల్లు మట్టి గోడలతో ఉండేది, వర్షం వస్తే పైకప్పు నుంచి నీళ్ళు కారేవి, అయినా అమ్మ నవ్వుతూ అందరికీ వేడి అన్నం వడ్డించేది.",
  kathaEn: "In those days our house had mud walls, and when it rained the roof would drip, yet Mother would smile and serve everyone hot rice.",
  childTe: "అమ్మమ్మా, ఈరోజు నేను మీ కోసం ఒక చిన్న కథ రాశాను, రేపు ఉదయం మనం కలిసి చదువుదామా?",
  childEn: "Ammamma, I wrote a small story for you today, shall we read it together tomorrow morning?",
  appTe: "మీ వాయిస్ నోట్ అందినది, అనువాదం సిద్ధంగా ఉంది, వినడానికి ప్లే నొక్కండి.",
  appEn: "Your voice note has arrived, the translation is ready, tap play to listen.",
  // Letters are the one exception: three-zooms carrier, comma-joined.
  teacherTe: "అమ్మ, అమ్మలో అ, అమ్మ. కథ, కథలో క, కథ.",
  teacherEn: "Listen carefully, the word is lamp, lamp. Now you try it slowly, lamp.",
};

async function bulbul(text, { language = "te-IN", model = AMMAMMA.model, speaker, pitch, pace, temperature }) {
  const res = await fetch(`${BASE}/text-to-speech`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      text, language_code: language, model, speaker, pitch, pace,
      temperature, loudness: 1.0, speech_sample_rate: 24000,
      output_audio_codec: "wav",
      enable_preprocessing: language === "en-IN" || /[0-9A-Za-z]/.test(text),
    }),
  });
  const data = await res.json().catch(() => ({}));
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const b64 = typeof first === "string" ? first : first?.audio;
  return { status: res.status, wav: res.ok && b64 ? Buffer.from(b64, "base64") : null };
}

if (EAR_TEST) {
  // Verified v4 defaults first (the shipped voices), then the v3
  // fallback speakers as controls/candidates. simran ("Rich & Mature")
  // and roopa ("Gentle & Soothing") are documented bulbul:v3 speakers
  // but NOT Telugu/English-recommended: audition-only, never defaults
  // until a human ear picks one. No invented speaker IDs. Full
  // sentences only — flow cannot be judged word-by-word.
  const V4 = "bulbul:v4-flash";
  const V3 = "bulbul:v3";
  const plan = [
    ["01-ammamma-te-v4-kavitha-conversation", LINES.elderTe, { language: "te-IN", model: V4, speaker: AMMAMMA.speaker, pitch: AMMAMMA.pitch, pace: AMMAMMA.pace, temperature: AMMAMMA.temperature }],
    ["02-katha-te-v4-kavitha-narration", LINES.kathaTe, { language: "te-IN", model: V4, speaker: "kavitha_te_narration", pitch: 0, pace: 0.85, temperature: 0.48 }],
    ["03-ammamma-te-v4-pooja-conversation", LINES.elderTe, { language: "te-IN", model: V4, speaker: "pooja_te_conversation", pitch: 0, pace: 1.0, temperature: 0.5 }],
    ["04-ammamma-te-v4-kavitha-narration-pace100", LINES.elderTe, { language: "te-IN", model: V4, speaker: "kavitha_te_narration", pitch: 0, pace: 1.0, temperature: 0.5 }],
    ["05-grandchild-te-v4-tarun-narration", LINES.childTe, { language: "te-IN", model: V4, speaker: "tarun_te_narration", pitch: 0, pace: 1.02, temperature: 0.56 }],
    ["06-app-te-v4-pooja-conversation", LINES.appTe, { language: "te-IN", model: V4, speaker: "pooja_te_conversation", pitch: 0, pace: 1.0, temperature: 0.42 }],
    ["07-teacher-te-v4-kavitha-narration", LINES.teacherTe, { language: "te-IN", model: V4, speaker: "kavitha_te_narration", pitch: 0, pace: 0.85, temperature: 0.34 }],
    ["08-ammamma-en-v4-aparna-companion", LINES.elderEn, { language: "en-IN", model: V4, speaker: "aparna_en_companion", pitch: 0, pace: 1.0, temperature: 0.5 }],
    ["09-katha-en-v4-aparna-companion", LINES.kathaEn, { language: "en-IN", model: V4, speaker: "aparna_en_companion", pitch: 0, pace: 0.85, temperature: 0.48 }],
    ["10-grandchild-en-v4-aparna-companion", LINES.childEn, { language: "en-IN", model: V4, speaker: "aparna_en_companion", pitch: 0, pace: 1.02, temperature: 0.56 }],
    ["11-app-en-v4-aparna-companion", LINES.appEn, { language: "en-IN", model: V4, speaker: "aparna_en_companion", pitch: 0, pace: 1.0, temperature: 0.42 }],
    ["12-teacher-en-v4-aparna-companion", LINES.teacherEn, { language: "en-IN", model: V4, speaker: "aparna_en_companion", pitch: 0, pace: 0.85, temperature: 0.34 }],
    ["13-ammamma-te-v3-neha-fallback-control", LINES.elderTe, { language: "te-IN", model: V3, speaker: "neha", pitch: -0.08, pace: 0.92, temperature: 0.48 }],
    ["14-ammamma-te-v3-simran-candidate", LINES.elderTe, { language: "te-IN", model: V3, speaker: "simran", pitch: 0, pace: 0.95, temperature: 0.5 }],
    ["15-ammamma-te-v3-roopa-candidate", LINES.elderTe, { language: "te-IN", model: V3, speaker: "roopa", pitch: 0, pace: 0.95, temperature: 0.5 }],
    ["16-ammamma-en-v3-ishita-fallback-control", LINES.elderEn, { language: "en-IN", model: V3, speaker: "ishita", pitch: -0.06, pace: 0.97, temperature: 0.48 }],
    ["17-grandchild-te-v3-priya-fallback-control", LINES.childTe, { language: "te-IN", model: V3, speaker: "priya", pitch: 0.03, pace: 1.02, temperature: 0.56 }],
    ["18-teacher-te-v3-priya-fallback-control", LINES.teacherTe, { language: "te-IN", model: V3, speaker: "priya", pitch: -0.03, pace: 0.85, temperature: 0.34 }],
  ];
  const argNumber = (name, fallback) => {
    const raw = process.argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
    const n = raw === undefined ? fallback : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const HARD_MAX_CALLS = 18;
  const maxCalls = Math.min(HARD_MAX_CALLS, Math.floor(argNumber("--max-calls", HARD_MAX_CALLS) ?? 0));
  const maxRupees = argNumber("--max-rupees", 5);
  if (!maxCalls || !maxRupees || plan.length > HARD_MAX_CALLS) {
    console.error(`Stop guard: bad caps (max-calls=${maxCalls}, max-rupees=${maxRupees}, plan=${plan.length}). Nothing called.`);
    process.exit(2);
  }
  const run = plan.slice(0, maxCalls);
  const estRupees = (text, cfg) => (text.length / 1000) * (RUPEES_PER_1000[cfg.model] ?? 3);
  const totalChars = run.reduce((n, [, text]) => n + text.length, 0);
  const totalEst = run.reduce((n, [, text, cfg]) => n + estRupees(text, cfg), 0);
  console.log(`Ear test plan: ${run.length} Bulbul calls (hard max ${HARD_MAX_CALLS}), ${totalChars} chars, est. Rs ${totalEst.toFixed(2)} (cap Rs ${maxRupees}; v4-flash Rs 2/1k, v3 Rs 3/1k, excl. GST).`);
  for (const [name, text, cfg] of run) {
    console.log(`  ${name}: ${cfg.language} ${cfg.model}/${cfg.speaker} pitch=${cfg.pitch} pace=${cfg.pace} temp=${cfg.temperature} (${text.length} chars, est. Rs ${estRupees(text, cfg).toFixed(2)})`);
  }
  if (totalEst > maxRupees) {
    console.error("Stop guard: estimate exceeds --max-rupees. Nothing called. Raise the cap explicitly if intended.");
    process.exit(2);
  }
  if (!EAR_CONFIRMED) {
    console.log("\nDry run only — zero calls made, no credits spent.");
    console.log("Run for real: node scripts/smoke-sarvam.mjs --ear-test --confirm");
    process.exit(0);
  }
  mkdirSync("scripts/voice-samples", { recursive: true });
  const manifest = [];
  let spentChars = 0;
  let spentEst = 0;
  let stopped = null;
  for (const [name, text, cfg] of run) {
    // Stop guard before every call: caps are checked on estimate, so a
    // run can never drift past the approved calls/rupees mid-loop.
    if (manifest.length >= maxCalls || spentEst + estRupees(text, cfg) > maxRupees) {
      stopped = "cap reached before next call";
      break;
    }
    try {
      const { status, wav } = await bulbul(text, cfg);
      spentChars += text.length;
      spentEst += estRupees(text, cfg);
      if (status === 402 || status === 403) {
        report(name, false, status === 402 ? "credits finished (402) — stopping, top up first" : "key rejected (403) — stopping");
        stopped = `HTTP ${status}`;
        break;
      }
      if (wav) writeFileSync(`scripts/voice-samples/${name}.wav`, wav);
      manifest.push({ file: `${name}.wav`, text, ...cfg, chars: text.length, estRupees: Number(estRupees(text, cfg).toFixed(4)), ok: Boolean(wav), status });
      report(name, Boolean(wav), wav ? `scripts/voice-samples/${name}.wav (${wav.length} bytes)` : hint(status));
    } catch (e) { report(name, false, String(e)); }
  }
  writeFileSync("scripts/voice-samples/manifest.json", JSON.stringify({
    cacheVersion: VOICE_CACHE_VERSION, defaultModel: AMMAMMA.model,
    generatedAt: new Date().toISOString(), calls: manifest.length,
    chars: spentChars, estRupees: Number(spentEst.toFixed(2)),
    stopped, entries: manifest,
  }, null, 2));
  console.log(`\n${manifest.length} call(s), ${spentChars} chars, est. Rs ${spentEst.toFixed(2)}${stopped ? `, stopped: ${stopped}` : ""}.`);
  console.log("Play the WAVs in scripts/voice-samples (manifest.json has exact settings) and pick by ear.");
  process.exit(failures === 0 && !stopped ? 0 : 1);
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
      temperature: AMMAMMA.temperature,
      loudness: 1.0,
      speech_sample_rate: 24000,
      output_audio_codec: "wav",
    }),
  });
  const data = await res.json().catch(() => ({}));
  const first = Array.isArray(data.audios) ? data.audios[0] : null;
  const b64 = typeof first === "string" ? first : first?.audio;
  if (res.ok && b64) wav = Buffer.from(b64, "base64");
  report(`Bulbul TTS ammamma (${AMMAMMA.model}/${AMMAMMA.speaker} pitch=${AMMAMMA.pitch} pace=${AMMAMMA.pace} temp=${AMMAMMA.temperature})`, Boolean(wav), wav ? `${wav.length} bytes WAV` : hint(res.status));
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
