// IndexedDB audio storage + single playback manager with amplitude events
// (drives puppet mouth) + speechSynthesis fallback for demo app voice.

import { downmixToMono, resampleMono, encodeWavPcm16, TARGET_SAMPLE_RATE } from "./wav.mjs";

/**
 * Convert a recorded blob (WebM/Opus, MP4/AAC, ...) to 16 kHz mono 16-bit
 * PCM WAV for Saaras, which rejected browser MediaRecorder audio with 400
 * live while accepting WAV. Original blob is kept by callers for
 * playback/IndexedDB. Returns null if decoding fails (caller falls back
 * to sending the original).
 */
export async function convertToWav16k(blob: Blob): Promise<Blob | null> {
  try {
    const AC = window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    try {
      const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
      const channels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
      const mono = downmixToMono(channels);
      const resampled = resampleMono(mono, decoded.sampleRate, TARGET_SAMPLE_RATE);
      if (!resampled.length) return null;
      return new Blob([encodeWavPcm16(resampled, TARGET_SAMPLE_RATE)], { type: "audio/wav" });
    } finally {
      void ctx.close().catch(() => undefined);
    }
  } catch {
    return null;
  }
}

const DB_NAME = "ammamma-katha-audio";
const STORE = "blobs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putAudio(id: string, blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch { /* storage unavailable: audio stays session-only */ }
}

export async function getAudio(id: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(id);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return blob;
  } catch { return null; }
}

export async function clearAudio(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch { /* noop */ }
}

export function base64ToBlob(b64: string, type = "audio/wav"): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// ---- amplitude events for puppet mouth ----
export function emitAmplitude(level: number) {
  window.dispatchEvent(new CustomEvent("puppet-amplitude", { detail: level }));
}

// ---- playback manager: one thing plays at a time ----
export interface PlaybackState {
  key: string;
  playing: boolean;
  progress: number; // 0..1
  duration: number;
}

type Listener = (s: PlaybackState | null) => void;
const listeners = new Set<Listener>();
let current: PlaybackState | null = null;
let audioEl: HTMLAudioElement | null = null;
let objectUrl: string | null = null;
let raf = 0;
let synthTimer: ReturnType<typeof setInterval> | null = null;
let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let sourceNode: MediaElementAudioSourceNode | null = null;

function notify() { listeners.forEach((l) => l(current)); }
export function subscribePlayback(l: Listener): () => void {
  listeners.add(l);
  l(current);
  return () => { listeners.delete(l); };
}

function stopAmplitude() {
  cancelAnimationFrame(raf);
  if (synthTimer) { clearInterval(synthTimer); synthTimer = null; }
  emitAmplitude(0);
}

function trackAmplitude() {
  if (!analyser || !audioEl) return;
  const data = new Uint8Array(analyser.frequencyBinCount);
  const loop = () => {
    if (!audioEl || audioEl.paused) { emitAmplitude(0); return; }
    analyser!.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    emitAmplitude(Math.min(1, sum / data.length / 90));
    raf = requestAnimationFrame(loop);
  };
  loop();
}

export function stopPlayback() {
  if (audioEl) { audioEl.pause(); }
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  stopAmplitude();
  current = null;
  notify();
}

export function pausePlayback() {
  if (audioEl && !audioEl.paused) audioEl.pause();
  if (typeof speechSynthesis !== "undefined" && speechSynthesis.speaking) speechSynthesis.pause();
  stopAmplitude();
  if (current) { current = { ...current, playing: false }; notify(); }
}

export function resumePlayback() {
  if (audioEl && audioEl.src && audioEl.paused && current) {
    void audioEl.play().catch(() => undefined);
    trackAmplitude();
    current = { ...current, playing: true };
    notify();
    return;
  }
  if (typeof speechSynthesis !== "undefined" && speechSynthesis.paused) {
    speechSynthesis.resume();
    startSynthAmplitude();
    if (current) { current = { ...current, playing: true }; notify(); }
  }
}

function startSynthAmplitude() {
  if (synthTimer) clearInterval(synthTimer);
  synthTimer = setInterval(() => emitAmplitude(0.25 + Math.random() * 0.65), 140);
}

/** Play a blob. Resolves when playback ends (or is stopped). */
export function playBlob(key: string, blob: Blob, rate = 1): Promise<void> {
  stopPlayback();
  return new Promise((resolve) => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(blob);
    if (!audioEl) audioEl = new Audio();
    const a = audioEl;
    a.src = objectUrl;
    a.playbackRate = rate;
    // Wire analyser once per element for mouth sync.
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtx = new AC();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        sourceNode = audioCtx.createMediaElementSource(a);
        sourceNode.connect(analyser);
        analyser.connect(audioCtx.destination);
      }
      void audioCtx.resume();
    } catch { /* amplitude optional */ }
    current = { key, playing: true, progress: 0, duration: 0 };
    notify();
    let lastNotify = 0;
    a.ontimeupdate = () => {
      const now = performance.now();
      if (now - lastNotify < 240 && !a.paused) return;
      lastNotify = now;
      if (current?.key === key) {
        current = { key, playing: !a.paused, progress: a.duration ? a.currentTime / a.duration : 0, duration: a.duration || 0 };
        notify();
      }
    };
    a.onended = () => { stopAmplitude(); if (current?.key === key) { current = null; notify(); } resolve(); };
    a.onerror = () => { stopAmplitude(); if (current?.key === key) { current = null; notify(); } resolve(); };
    void a.play().then(trackAmplitude).catch(() => { current = null; notify(); resolve(); });
  });
}

/**
 * Demo app voice: browser speechSynthesis, always labelled App voice in UI.
 * Returns false if TTS unavailable (caller animates waveform instead).
 */
export function speakText(key: string, text: string, lang: "te-IN" | "en-IN", rate = 1): Promise<boolean> {
  stopPlayback();
  if (typeof speechSynthesis === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate === 1 ? 0.95 : rate;
    const voices = speechSynthesis.getVoices();
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
    if (voice) u.voice = voice;
    const estSec = Math.max(1.5, text.length / 14);
    const started = Date.now();
    current = { key, playing: true, progress: 0, duration: estSec };
    notify();
    startSynthAmplitude();
    const tick = setInterval(() => {
      if (current?.key === key) {
        current = { ...current, progress: Math.min(0.98, (Date.now() - started) / 1000 / estSec) };
        notify();
      }
    }, 200);
    const done = (ok: boolean) => {
      clearInterval(tick);
      stopAmplitude();
      if (current?.key === key) { current = null; notify(); }
      resolve(ok);
    };
    u.onend = () => done(true);
    u.onerror = () => done(false);
    speechSynthesis.speak(u);
  });
}

export function setPlaybackRate(rate: number) {
  if (audioEl) audioEl.playbackRate = rate;
}

/** Tap-to-seek on a waveform: fraction 0..1 of the current note. */
export function seekPlayback(fraction: number): boolean {
  if (!audioEl || !audioEl.duration || !current) return false;
  audioEl.currentTime = Math.min(0.99, Math.max(0, fraction)) * audioEl.duration;
  current = { ...current, progress: Math.min(0.99, Math.max(0, fraction)) };
  notify();
  return true;
}

export function currentPlaybackKey(): string | null {
  return current?.key ?? null;
}
