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

// ---- unified playback controller: one thing plays at a time ----
//
// Every play / claim / stop bumps a generation counter. A caller that must
// await something (TTS fetch, IndexedDB read) before it has audio claims
// playback FIRST with claimPlayback(key) — synchronously, before the await —
// and then hands the claim to playBlob/speakText (or claim.playBlob /
// claim.speak). If the user stopped, toggled the same key off, or started
// something else while the fetch was pending, the claim is stale and the
// late audio is dropped instead of resurrecting. PlayButton does this for
// you; direct callers with an await in between must do it themselves.
//
// State: subscribePlayback emits PlaybackState, or null when idle.
// phase is "loading" (claimed, audio not audible yet), "playing" or
// "paused"; "idle" is the phase PlayButton derives for a key that is not
// the current one. `playing` is kept for existing callers and is exactly
// phase === "playing".

export type PlaybackPhase = "idle" | "loading" | "playing" | "paused";

export interface PlaybackState {
  key: string;
  phase: Exclude<PlaybackPhase, "idle">;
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
let gainNode: GainNode | null = null;
let sourceNode: MediaElementAudioSourceNode | null = null;

let generation = 0;
type SessionKind = "pending" | "blob" | "speak";
interface Session {
  key: string;
  gen: number;
  kind: SessionKind;
  /** Resolves the playBlob/speakText promise once, when playback ends,
   *  is stopped, or is superseded. Null until audio actually starts. */
  settle: ((ok: boolean) => void) | null;
  /** speechSynthesis progress bookkeeping (paused time excluded). */
  speakStartedAt: number;
  speakPausedAccumMs: number;
  speakPauseStart: number;
  speakTick: ReturnType<typeof setInterval> | null;
}
let session: Session | null = null;

function notify() { listeners.forEach((l) => l(current)); }
export function subscribePlayback(l: Listener): () => void {
  listeners.add(l);
  l(current);
  return () => { listeners.delete(l); };
}

export function getPlaybackState(): PlaybackState | null { return current; }
export function currentPlaybackKey(): string | null { return current?.key ?? null; }

function setPhase(phase: PlaybackState["phase"]) {
  if (!current) return;
  current = { ...current, phase, playing: phase === "playing" };
  notify();
}

function stopAmplitude() {
  cancelAnimationFrame(raf);
  if (synthTimer) { clearInterval(synthTimer); synthTimer = null; }
  emitAmplitude(0);
}

function trackAmplitude(gen: number) {
  if (!analyser || !audioEl) return;
  cancelAnimationFrame(raf);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const loop = () => {
    if (session?.gen !== gen || !audioEl || audioEl.paused) { emitAmplitude(0); return; }
    analyser!.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    emitAmplitude(Math.min(1, sum / data.length / 90));
    raf = requestAnimationFrame(loop);
  };
  loop();
}

function startSynthAmplitude() {
  if (synthTimer) clearInterval(synthTimer);
  synthTimer = setInterval(() => emitAmplitude(0.25 + Math.random() * 0.65), 140);
}

/** Tear down whatever session exists (if any) and invalidate its claim.
 *  Does not notify; callers set the next state and notify once. */
function teardownSession(ok: boolean) {
  generation++;
  const s = session;
  session = null;
  if (s?.speakTick) clearInterval(s.speakTick);
  if (audioEl) {
    audioEl.onended = null;
    audioEl.onerror = null;
    audioEl.ontimeupdate = null;
    audioEl.onplaying = null;
    audioEl.onpause = null;
    audioEl.pause();
  }
  if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  stopAmplitude();
  current = null;
  s?.settle?.(ok);
}

/** Stop everything now: audible audio, a paused note, and any pending
 *  claim whose fetch has not landed yet (it can never start after this). */
export function stopPlayback() {
  teardownSession(false);
  notify();
}

/** Alias with the name callers reach for first. Same as stopPlayback. */
export const stopAllAudio = stopPlayback;

export interface PlaybackClaim {
  key: string;
  generation: number;
  /** False once stopped, toggled off, or superseded by another claim. */
  isCurrent(): boolean;
  /** Play a blob under this claim. Resolves true when it played to the
   *  end, false if the claim was already stale or playback failed/was
   *  stopped. A stale claim never makes a sound. */
  playBlob(blob: Blob, rate?: number): Promise<boolean>;
  /** Speak under this claim. Same resolution contract as playBlob. */
  speak(text: string, lang: "te-IN" | "en-IN", rate?: number): Promise<boolean>;
  /** Cancel this claim if it is still the current one (fetch failed etc). */
  cancel(): void;
}

/**
 * Claim the single playback slot for `key`, synchronously, before any
 * await. Stops whatever was playing/paused/loading and publishes
 * phase "loading" for `key` immediately, so the tapped button can show a
 * spinner and a second tap (toggle/stop) cancels the pending fetch.
 */
export function claimPlayback(key: string): PlaybackClaim {
  teardownSession(false);
  const gen = generation;
  session = {
    key, gen, kind: "pending", settle: null,
    speakStartedAt: 0, speakPausedAccumMs: 0, speakPauseStart: 0, speakTick: null,
  };
  current = { key, phase: "loading", playing: false, progress: 0, duration: 0 };
  notify();
  const claim: PlaybackClaim = {
    key,
    generation: gen,
    isCurrent: () => session?.gen === gen,
    playBlob: (blob, rate = 1) => playBlob(key, blob, rate, claim),
    speak: (text, lang, rate = 1) => speakText(key, text, lang, rate, claim),
    cancel: () => { if (session?.gen === gen) stopPlayback(); },
  };
  return claim;
}

/** Resolve a claim argument to a live session, claiming fresh if none was
 *  passed. Returns null when a passed claim is stale: caller must no-op. */
function sessionFor(key: string, claim?: PlaybackClaim): Session | null {
  if (!claim) {
    claimPlayback(key);
    return session;
  }
  if (claim.key !== key || session?.gen !== claim.generation || session.kind !== "pending") {
    return null;
  }
  return session;
}

function endSession(s: Session, ok: boolean) {
  if (session?.gen !== s.gen) { s.settle?.(ok); return; }
  teardownSession(ok);
  notify();
}

// ---- louder toggle: GainNode boost for blob playback, persisted ----
// speechSynthesis has no gain above volume 1, so speakText is unaffected;
// recorded notes and Sarvam TTS blobs (the quiet ones) get the boost. A
// compressor after the gain acts as a limiter so the boost does not clip.

const LOUDER_KEY = "ak-louder-v1";
const LOUDER_GAIN = 1.75;
let louder: boolean | null = null;
const louderListeners = new Set<(on: boolean) => void>();

export function isLouder(): boolean {
  if (louder === null) {
    try {
      louder = typeof localStorage !== "undefined" && localStorage.getItem(LOUDER_KEY) === "1";
    } catch { louder = false; }
  }
  return louder;
}

export function setLouder(on: boolean) {
  louder = on;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(LOUDER_KEY, on ? "1" : "0");
  } catch { /* in-memory only */ }
  applyGain();
  louderListeners.forEach((l) => l(on));
}

export function subscribeLouder(l: (on: boolean) => void): () => void {
  louderListeners.add(l);
  l(isLouder());
  return () => { louderListeners.delete(l); };
}

function applyGain() {
  if (!audioCtx || !gainNode) return;
  gainNode.gain.setTargetAtTime(isLouder() ? LOUDER_GAIN : 1, audioCtx.currentTime, 0.03);
}

/** Wire element -> analyser (mouth) -> gain (louder) -> limiter -> out,
 *  once. If WebAudio is unavailable the element plays direct at volume 1
 *  and louder is a no-op for that session. */
function ensureGraph(a: HTMLAudioElement) {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      gainNode = audioCtx.createGain();
      const limiter = audioCtx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      sourceNode = audioCtx.createMediaElementSource(a);
      sourceNode.connect(analyser);
      analyser.connect(gainNode);
      gainNode.connect(limiter);
      limiter.connect(audioCtx.destination);
      applyGain();
    }
    void audioCtx.resume().catch(() => undefined);
  } catch { /* amplitude/louder optional; element still plays */ }
}

/**
 * Play a blob. Resolves true when it played to the end, false when it was
 * stopped/superseded/failed. Existing callers that ignore the result are
 * unaffected. Pass a claim taken before an await to make a late blob
 * harmless; without one, the slot is claimed synchronously here.
 */
export function playBlob(key: string, blob: Blob, rate = 1, claim?: PlaybackClaim): Promise<boolean> {
  const s = sessionFor(key, claim);
  if (!s) return Promise.resolve(false);
  s.kind = "blob";
  if (!audioEl) audioEl = new Audio();
  const a = audioEl;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  a.src = objectUrl;
  a.playbackRate = rate;
  ensureGraph(a);
  const alreadyLoading = current?.key === key && current.phase === "loading";
  current = { key, phase: "loading", playing: false, progress: 0, duration: 0 };
  if (!alreadyLoading) notify();

  return new Promise<boolean>((resolve) => {
    s.settle = resolve;
    let lastNotify = 0;
    a.ontimeupdate = () => {
      if (session?.gen !== s.gen || !current) return;
      const now = performance.now();
      if (now - lastNotify < 240 && !a.paused) return;
      lastNotify = now;
      current = {
        ...current,
        progress: a.duration ? a.currentTime / a.duration : 0,
        duration: a.duration || 0,
      };
      notify();
    };
    a.onplaying = () => {
      if (session?.gen !== s.gen) return;
      if (current?.phase !== "playing") setPhase("playing");
      trackAmplitude(s.gen);
    };
    a.onpause = () => {
      // External pause (call, another app) or our own pausePlayback.
      if (session?.gen !== s.gen || a.ended) return;
      stopAmplitude();
      if (current?.phase === "playing") setPhase("paused");
    };
    a.onended = () => endSession(s, true);
    a.onerror = () => endSession(s, false);
    a.play().then(
      () => {
        // Stopped/superseded while starting: do NOT pause here. The
        // element is shared, so by the time this late resolution lands a
        // newer session may own it — pausing would kill the new note.
        // Teardown already paused the element when this session ended.
        if (session?.gen !== s.gen) return;
        if (current?.phase === "loading") setPhase("playing");
        trackAmplitude(s.gen);
      },
      () => endSession(s, false),
    );
  });
}

/**
 * Demo app voice: browser speechSynthesis, always labelled App voice in UI.
 * Resolves true when it spoke to the end, false if unavailable, stopped,
 * superseded, or the claim was stale.
 */
export function speakText(
  key: string, text: string, lang: "te-IN" | "en-IN", rate = 1, claim?: PlaybackClaim,
): Promise<boolean> {
  const s = sessionFor(key, claim);
  if (!s) return Promise.resolve(false);
  if (typeof speechSynthesis === "undefined") { endSession(s, false); return Promise.resolve(false); }
  s.kind = "speak";
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = rate === 1 ? 0.95 : rate;
  u.volume = 1;
  const voices = speechSynthesis.getVoices();
  const voice = voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  const estSec = Math.max(1.5, text.length / 14);
  s.speakStartedAt = Date.now();
  s.speakPausedAccumMs = 0;
  s.speakPauseStart = 0;
  current = { key, phase: "playing", playing: true, progress: 0, duration: estSec };
  notify();
  startSynthAmplitude();
  s.speakTick = setInterval(() => {
    if (session?.gen !== s.gen || !current || current.phase !== "playing") return;
    const elapsed = (Date.now() - s.speakStartedAt - s.speakPausedAccumMs) / 1000;
    current = { ...current, progress: Math.min(0.98, elapsed / estSec) };
    notify();
  }, 200);
  return new Promise<boolean>((resolve) => {
    s.settle = resolve;
    u.onend = () => endSession(s, true);
    u.onerror = () => endSession(s, false);
    speechSynthesis.speak(u);
  });
}

/** Pause the current note. A still-loading claim cannot pause, so pausing
 *  cancels it — the pending fetch can never start after this. */
export function pausePlayback() {
  if (!session || !current) return;
  if (current.phase === "loading") { stopPlayback(); return; }
  if (current.phase !== "playing") return;
  if (session.kind === "blob" && audioEl && !audioEl.paused) audioEl.pause();
  if (session.kind === "speak" && typeof speechSynthesis !== "undefined" && speechSynthesis.speaking) {
    speechSynthesis.pause();
    session.speakPauseStart = Date.now();
  }
  stopAmplitude();
  setPhase("paused");
}

export function resumePlayback() {
  if (!session || !current || current.phase !== "paused") return;
  const s = session;
  if (s.kind === "blob" && audioEl && audioEl.src) {
    ensureGraph(audioEl);
    audioEl.play().then(
      () => { if (session?.gen === s.gen) trackAmplitude(s.gen); },
      () => { if (session?.gen === s.gen) setPhase("paused"); },
    );
    setPhase("playing");
    return;
  }
  if (s.kind === "speak" && typeof speechSynthesis !== "undefined") {
    if (s.speakPauseStart) s.speakPausedAccumMs += Date.now() - s.speakPauseStart;
    s.speakPauseStart = 0;
    speechSynthesis.resume();
    startSynthAmplitude();
    setPhase("playing");
  }
}

/**
 * Tap behaviour for a blob note: same key playing -> pause, paused ->
 * resume, still loading -> cancel; any other key (or idle) -> play this
 * one, stopping whatever else was on. Resolves like playBlob; a pause or
 * cancel resolves false immediately.
 */
export function toggleBlob(key: string, blob: Blob, rate = 1): Promise<boolean> {
  if (session?.key === key && current) {
    if (current.phase === "loading") { stopPlayback(); return Promise.resolve(false); }
    if (session.kind === "blob") {
      if (current.phase === "playing") { pausePlayback(); return Promise.resolve(false); }
      resumePlayback();
      return Promise.resolve(true);
    }
    // Same key but speaking: fall through and replace it with the blob.
  }
  return playBlob(key, blob, rate);
}

/** Tap behaviour for app voice. Same contract as toggleBlob. */
export function toggleSpeak(
  key: string, text: string, lang: "te-IN" | "en-IN", rate = 1,
): Promise<boolean> {
  if (session?.key === key && current) {
    if (current.phase === "loading") { stopPlayback(); return Promise.resolve(false); }
    if (session.kind === "speak") {
      if (current.phase === "playing") { pausePlayback(); return Promise.resolve(false); }
      resumePlayback();
      return Promise.resolve(true);
    }
    // Same key but a blob: fall through and replace it with speech.
  }
  return speakText(key, text, lang, rate);
}

export function setPlaybackRate(rate: number) {
  if (audioEl) audioEl.playbackRate = rate;
}

/** Tap-to-seek on a waveform: fraction 0..1 of the current blob note. */
export function seekPlayback(fraction: number): boolean {
  if (!audioEl || !audioEl.duration || !current || session?.kind !== "blob") return false;
  if (current.phase === "loading") return false;
  const f = Math.min(0.99, Math.max(0, fraction));
  audioEl.currentTime = f * audioEl.duration;
  current = { ...current, progress: f };
  notify();
  return true;
}
