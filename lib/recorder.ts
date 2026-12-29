"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type RecorderState = "idle" | "recording" | "review" | "denied" | "tooshort";

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/wav",
];

export function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return MIME_CANDIDATES.find((m) => {
    try { return MediaRecorder.isTypeSupported(m); } catch { return false; }
  });
}

export function extForMime(mime: string): string {
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("wav")) return "wav";
  return "webm";
}

/**
 * Real MediaRecorder with live analyser levels, 25s hard cap auto-stop to
 * review, cancel, too-short and mic-denied states. Demo fallback: if mic is
 * unavailable/denied we surface "denied" so UI can offer demo send instead of
 * silently faking a recording.
 *
 * Race safety (generation token): every start / cancel / reset / unmount
 * bumps a generation counter, and every async callback (getUserMedia,
 * ondataavailable, onstop, timer, level loop) captures the generation it
 * belongs to and no-ops if a newer one has taken over. So:
 * - Cancel while the mic permission prompt is still pending: the stream
 *   that eventually arrives is stopped immediately, never recorded.
 * - Cancel, then start again before the old recorder's onstop fires: the
 *   stale onstop cannot resurrect the old blob as "review", flip state, or
 *   clean up (kill) the new recording's stream/timer.
 * - Double start: the second call joins the pending start instead of
 *   opening a second stream/recorder.
 * - Double stop / cap timer re-firing after stop(): stop is requested once
 *   per generation, so finish(null) can never flash "tooshort" before the
 *   real blob lands.
 * - Reset during recording/pending-start actually stops the mic (callers
 *   reset when switching letters/screens), instead of leaving it running
 *   and resurrecting "review" later.
 * - Unmount stops the recorder and revokes the review URL.
 */
export function useRecorder(maxSec = 25) {
  const [state, setState] = useState<RecorderState>("idle");
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [review, setReview] = useState<{ blob: Blob; dur: number; url: string } | null>(null);

  const generationRef = useRef(0);
  const stateRef = useRef<RecorderState>("idle");
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const stoppedAtRef = useRef(0);
  const stopRequestedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const reviewRef = useRef<{ blob: Blob; dur: number; url: string } | null>(null);
  /** Resolves the pending start() promptly when cancel/reset/unmount wins
   *  the race against getUserMedia, so callers awaiting start() don't act
   *  on a stale "started" long after the user cancelled. */
  const pendingStartRef = useRef<{ gen: number; settle: () => void } | null>(null);

  const setStateBoth = useCallback((next: RecorderState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const clearReview = useCallback(() => {
    if (reviewRef.current) URL.revokeObjectURL(reviewRef.current.url);
    reviewRef.current = null;
    setReview(null);
  }, []);

  /** Tear down timer/levels/mic for the CURRENT generation. Stale
   *  callbacks must check their generation before calling this, or they
   *  would kill a newer recording. */
  const cleanup = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    cancelAnimationFrame(rafRef.current);
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const settlePendingStart = useCallback((gen?: number) => {
    const pending = pendingStartRef.current;
    if (pending && (gen === undefined || pending.gen === gen)) {
      pendingStartRef.current = null;
      pending.settle();
    }
  }, []);

  /** Invalidate whatever is in flight and stop the mic. Shared by
   *  cancel/reset/unmount; returns the new (current) generation. */
  const invalidate = useCallback((): number => {
    const gen = ++generationRef.current;
    settlePendingStart();
    const rec = recRef.current;
    recRef.current = null;
    chunksRef.current = [];
    stopRequestedRef.current = false;
    if (rec && rec.state !== "inactive") {
      // Detach first: its onstop belongs to the dead generation and must
      // not finish() into the next one.
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try { rec.stop(); } catch { /* already stopping */ }
    }
    cleanup();
    return gen;
  }, [cleanup, settlePendingStart]);

  useEffect(() => () => {
    invalidate();
    if (reviewRef.current) URL.revokeObjectURL(reviewRef.current.url);
    reviewRef.current = null;
  }, [invalidate]);

  const finish = useCallback((gen: number, blob: Blob | null) => {
    if (gen !== generationRef.current) return; // stale recorder: ignore
    cleanup();
    recRef.current = null;
    const end = stoppedAtRef.current || Date.now();
    const dur = Math.max(0, (end - startedRef.current) / 1000);
    setSecs(0);
    if (!blob || dur < 1) {
      setStateBoth("tooshort");
      return;
    }
    clearReview();
    const next = { blob, dur: Math.round(dur), url: URL.createObjectURL(blob) };
    reviewRef.current = next;
    setReview(next);
    setStateBoth("review");
  }, [cleanup, clearReview, setStateBoth]);

  const stop = useCallback(() => {
    const gen = generationRef.current;
    const rec = recRef.current;
    if (!rec || stateRef.current !== "recording" || stopRequestedRef.current) return;
    stopRequestedRef.current = true;
    stoppedAtRef.current = Date.now();
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (rec.state !== "inactive") {
      try { rec.stop(); return; } catch { /* fall through to finish */ }
    }
    finish(gen, null);
  }, [finish]);

  const start = useCallback(async () => {
    // Already recording, or a start is still waiting on the mic prompt:
    // join it instead of opening a second stream/recorder.
    if (stateRef.current === "recording") return;
    if (pendingStartRef.current) {
      await new Promise<void>((resolve) => {
        const pending = pendingStartRef.current!;
        const settle = pending.settle;
        pending.settle = () => { settle(); resolve(); };
      });
      return;
    }

    const gen = ++generationRef.current;
    const isCurrent = () => gen === generationRef.current;
    clearReview();
    setLevels([]);
    setSecs(0);
    stopRequestedRef.current = false;
    stoppedAtRef.current = 0;

    let settleStart: () => void = () => undefined;
    const startSettled = new Promise<void>((resolve) => { settleStart = resolve; });
    pendingStartRef.current = { gen, settle: settleStart };

    let stream: MediaStream;
    try {
      const gum = navigator.mediaDevices.getUserMedia({ audio: true });
      // If cancel wins the race below, the mic stream may still arrive
      // afterwards: stop its tracks immediately so the mic never stays
      // live behind an idle UI.
      void gum.then(
        (late) => { if (!isCurrent()) late.getTracks().forEach((t) => t.stop()); },
        () => undefined,
      );
      stream = await Promise.race([
        gum,
        startSettled.then(() => { throw new Error("cancelled while starting"); }),
      ]);
    } catch (e) {
      settlePendingStart(gen);
      if (!isCurrent()) return; // cancelled/reset while prompting: stay silent
      void e;
      setStateBoth("denied");
      return;
    }
    if (!isCurrent()) {
      // Cancel won while the prompt was pending but the stream arrived
      // anyway (the race above normally catches this first).
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    settlePendingStart(gen);
    streamRef.current = stream;
    const mimeType = pickMimeType();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      cleanup();
      if (isCurrent()) setStateBoth("denied");
      return;
    }
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (isCurrent() && e.data.size) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      if (!isCurrent()) return;
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || mimeType || "audio/webm" });
      finish(gen, blob);
    };
    rec.onerror = () => {
      if (!isCurrent()) return;
      cleanup();
      recRef.current = null;
      setSecs(0);
      setStateBoth("idle");
    };
    recRef.current = rec;
    startedRef.current = Date.now();
    try {
      rec.start(250);
    } catch {
      cleanup();
      recRef.current = null;
      if (isCurrent()) setStateBoth("denied");
      return;
    }
    setStateBoth("recording");

    // Live waveform levels from analyser.
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let last = 0;
      const loop = (t: number) => {
        if (!isCurrent() || !streamRef.current) return; // cleanup closes ctx
        if (t - last > 120) {
          last = t;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const level = Math.min(1, sum / data.length / 80);
          setLevels((prev) => [...prev.slice(-27), level]);
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch { /* levels optional */ }

    timerRef.current = setInterval(() => {
      if (!isCurrent()) return;
      const s = (Date.now() - startedRef.current) / 1000;
      setSecs(Math.floor(s));
      if (s >= maxSec) stop();
    }, 200);
  }, [cleanup, clearReview, finish, maxSec, setStateBoth, settlePendingStart, stop]);

  const cancel = useCallback(() => {
    invalidate();
    clearReview();
    setStateBoth("idle");
    setSecs(0);
    setLevels([]);
  }, [clearReview, invalidate, setStateBoth]);

  const reset = useCallback(() => {
    // Same teardown as cancel: resetting while recording or while the mic
    // prompt is pending must stop the mic, not leave it running behind an
    // "idle" UI. Safe to call immediately before start().
    invalidate();
    clearReview();
    setStateBoth("idle");
    setSecs(0);
    setLevels([]);
  }, [clearReview, invalidate, setStateBoth]);

  // Keep the exposed setState in sync with the ref the race guards read.
  const setStateSynced = useCallback(
    (next: RecorderState | ((prev: RecorderState) => RecorderState)) => {
      setStateBoth(typeof next === "function" ? next(stateRef.current) : next);
    },
    [setStateBoth],
  );

  return { state, secs, levels, review, start, stop, cancel, reset, setState: setStateSynced };
}
