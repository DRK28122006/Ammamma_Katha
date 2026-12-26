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
 */
export function useRecorder(maxSec = 25) {
  const [state, setState] = useState<RecorderState>("idle");
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [review, setReview] = useState<{ blob: Blob; dur: number; url: string } | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef(0);
  const cancelledRef = useRef(false);

  const cleanup = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => () => {
    cleanup();
    if (review) URL.revokeObjectURL(review.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = useCallback((blob: Blob | null) => {
    cleanup();
    const dur = Math.max(0, (Date.now() - startedRef.current) / 1000);
    if (cancelledRef.current) { setState("idle"); setSecs(0); return; }
    if (!blob || dur < 1) {
      setState("tooshort");
      setSecs(0);
      return;
    }
    setReview({ blob, dur: Math.round(dur), url: URL.createObjectURL(blob) });
    setState("review");
  }, [cleanup]);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    else finish(null);
  }, [finish]);

  const start = useCallback(async () => {
    cancelledRef.current = false;
    setReview(null);
    setLevels([]);
    setSecs(0);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState("denied");
      return;
    }
    streamRef.current = stream;
    const mimeType = pickMimeType();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      cleanup();
      setState("denied");
      return;
    }
    chunksRef.current = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || mimeType || "audio/webm" });
      finish(blob);
    };
    recRef.current = rec;
    startedRef.current = Date.now();
    rec.start(250);
    setState("recording");

    // Live waveform levels from analyser.
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let last = 0;
      const loop = (t: number) => {
        if (!streamRef.current) { void ctx.close().catch(() => undefined); return; }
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
      const s = (Date.now() - startedRef.current) / 1000;
      setSecs(Math.floor(s));
      if (s >= maxSec) stop();
    }, 200);
  }, [cleanup, finish, maxSec, stop]);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    cleanup();
    if (review) URL.revokeObjectURL(review.url);
    setReview(null);
    setState("idle");
    setSecs(0);
    setLevels([]);
  }, [cleanup, review]);

  const reset = useCallback(() => {
    if (review) URL.revokeObjectURL(review.url);
    setReview(null);
    setState("idle");
    setSecs(0);
    setLevels([]);
  }, [review]);

  return { state, secs, levels, review, start, stop, cancel, reset, setState };
}
