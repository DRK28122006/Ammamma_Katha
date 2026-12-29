"use client";

import { useEffect, useRef, useState } from "react";
import type { TeluguLetter } from "./letters-data";

// Trace / write practice for one Telugu letter.
// - Trace mode: the letter is shown faint with guide lines, a start dot and
//   a direction arrow; the learner draws over it with finger or mouse.
// - Write mode: the guide fades out and the learner writes from memory.
// "Check" really scores the strokes: the guide glyph is rendered
// offscreen, its ink pixels are sampled, and we measure how much of that ink
// the learner's strokes covered (and how much stray ink fell outside it).
// This is shape coverage, not handwriting recognition — labelled as such.
// Clear wipes committed + in-progress strokes and the score; switching
// trace/write also starts a fresh page so neither mode leaks into the other.

type Point = { x: number; y: number };
type Stroke = Point[];

const SIZE = 300; // CSS px, square

function glyphFont(px: number) {
  return `800 ${px}px "Baloo Tammudu 2", system-ui, sans-serif`;
}

/** Sample points (0..1 space) where the guide glyph has ink. */
function sampleGuideInk(glyph: string): Point[] {
  const off = document.createElement("canvas");
  const S = 150;
  off.width = S;
  off.height = S;
  const ctx = off.getContext("2d");
  if (!ctx) return [];
  ctx.clearRect(0, 0, S, S);
  ctx.font = glyphFont(S * 0.62);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#000";
  ctx.fillText(glyph, S / 2, S / 2 + S * 0.02);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, S, S).data;
  } catch {
    return [];
  }
  const pts: Point[] = [];
  const step = 3;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      if (data[(y * S + x) * 4 + 3] > 90) pts.push({ x: x / S, y: y / S });
    }
  }
  return pts;
}

export function TraceCanvas({ letter, onScored }: {
  letter: TeluguLetter;
  onScored?: (score: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const currentRef = useRef<Stroke | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const [mode, setMode] = useState<"trace" | "write">("trace");
  const [strokeCount, setStrokeCount] = useState(0);
  const [result, setResult] = useState<{ score: number; note: string } | null>(null);

  // Fresh letter = fresh page.
  useEffect(() => {
    strokesRef.current = [];
    currentRef.current = null;
    activePointerRef.current = null;
    setStrokeCount(0);
    setResult(null);
    setMode("trace");
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [letter.id]);

  // The guide glyph must be drawn/sampled in the real display font, and
  // the backing store must follow devicePixelRatio changes (rotation,
  // zoom): redraw once fonts land and on resize, preserving strokes.
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => { if (live) redraw(); }).catch(() => undefined);
    const onResize = () => redraw();
    window.addEventListener("resize", onResize);
    return () => { live = false; window.removeEventListener("resize", onResize); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function redraw() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== SIZE * dpr) {
      canvas.width = SIZE * dpr;
      canvas.height = SIZE * dpr;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    // Ruled guides: headline, middle and baseline (dotted).
    ctx.save();
    ctx.strokeStyle = "rgba(21,74,117,0.28)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 7]);
    ctx.lineCap = "round";
    for (const y of [SIZE * 0.2, SIZE * 0.52, SIZE * 0.84]) {
      ctx.beginPath();
      ctx.moveTo(18, y);
      ctx.lineTo(SIZE - 18, y);
      ctx.stroke();
    }
    ctx.restore();

    // Guide glyph (trace mode only; write mode hides it).
    if (mode === "trace") {
      ctx.save();
      ctx.font = glyphFont(SIZE * 0.62);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(122,30,58,0.16)";
      ctx.fillText(letter.glyph, SIZE / 2, SIZE / 2 + SIZE * 0.02);
      ctx.strokeStyle = "rgba(122,30,58,0.35)";
      ctx.lineWidth = 1.2;
      ctx.strokeText(letter.glyph, SIZE / 2, SIZE / 2 + SIZE * 0.02);
      ctx.restore();

      // Stroke guide: start dot near the top curve + direction arrow.
      // Telugu letters generally begin at the top curve (talakattu) and
      // flow down/around — the dot marks where to begin.
      const sx = SIZE * 0.5;
      const sy = SIZE * 0.22;
      ctx.save();
      ctx.fillStyle = "#14523b";
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("1", sx, sy + 0.5);
      ctx.strokeStyle = "#14523b";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE * 0.5, SIZE * 0.3, -Math.PI * 0.42, -Math.PI * 0.12);
      ctx.stroke();
      const ax = SIZE / 2 + SIZE * 0.3 * Math.cos(-Math.PI * 0.12);
      const ay = SIZE * 0.5 + SIZE * 0.3 * Math.sin(-Math.PI * 0.12);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 9, ay - 2);
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 3, ay - 10);
      ctx.stroke();
      ctx.restore();
    }

    // Learner strokes.
    ctx.save();
    ctx.strokeStyle = "#7a1e3a";
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const all = currentRef.current
      ? [...strokesRef.current, currentRef.current]
      : strokesRef.current;
    for (const stroke of all) {
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0].x * SIZE, stroke[0].y * SIZE, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "#7a1e3a";
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      stroke.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x * SIZE, p.y * SIZE);
        else ctx.lineTo(p.x * SIZE, p.y * SIZE);
      });
      ctx.stroke();
    }
    ctx.restore();
  }

  useEffect(() => { redraw(); }); // keep canvas in sync with mode/result renders

  function pos(e: React.PointerEvent): Point | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }

  function onDown(e: React.PointerEvent) {
    // One drawing pointer at a time: a second finger/palm must not steal
    // or discard the stroke already in progress.
    if (!e.isPrimary || activePointerRef.current !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = pos(e);
    if (!p) return;
    e.preventDefault();
    activePointerRef.current = e.pointerId;
    try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* capture optional */ }
    currentRef.current = [p];
    setResult(null);
    redraw();
  }
  function onMove(e: React.PointerEvent) {
    if (!currentRef.current || e.pointerId !== activePointerRef.current) return;
    // Coalesced events keep fast strokes smooth instead of polygonal.
    const events = typeof e.nativeEvent.getCoalescedEvents === "function"
      ? e.nativeEvent.getCoalescedEvents()
      : [e.nativeEvent];
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    let changed = false;
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = {
        x: Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)),
      };
      const last = currentRef.current[currentRef.current.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) < 0.004) continue;
      currentRef.current.push(p);
      changed = true;
    }
    if (changed) redraw();
  }
  function endStroke(commit: boolean) {
    const stroke = currentRef.current;
    currentRef.current = null;
    const pointerId = activePointerRef.current;
    activePointerRef.current = null;
    if (pointerId !== null) {
      try { canvasRef.current?.releasePointerCapture(pointerId); } catch { /* already released */ }
    }
    // A single tap is a real dot stroke (Telugu letters have dots/curves
    // begun with a touch): keep and count it instead of discarding it.
    if (commit && stroke && stroke.length >= 1) {
      strokesRef.current = [...strokesRef.current, stroke];
      setStrokeCount(strokesRef.current.length);
    }
    redraw();
  }
  function onUp(e: React.PointerEvent) {
    if (e.pointerId !== activePointerRef.current) return;
    endStroke(true);
  }
  function onCancel(e: React.PointerEvent) {
    if (e.pointerId !== activePointerRef.current) return;
    endStroke(false); // interrupted gesture: discard the partial stroke
  }

  function undo() {
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    setResult(null);
    redraw();
  }

  /**
   * Clear really clears: committed strokes, a stroke still in progress
   * (pointer capture released so the finger can't keep drawing into the
   * fresh page), and the score — then the guide is redrawn on a blank page.
   */
  function clearAll() {
    strokesRef.current = [];
    currentRef.current = null;
    const pointerId = activePointerRef.current;
    activePointerRef.current = null;
    if (pointerId !== null) {
      try { canvasRef.current?.releasePointerCapture(pointerId); } catch { /* already released */ }
    }
    setStrokeCount(0);
    setResult(null);
    redraw();
  }

  function switchMode(next: "trace" | "write") {
    if (next === mode) return;
    setMode(next);
    // Fresh page per mode: traced strokes left visible would defeat
    // "write from memory", and memory strokes under the guide would
    // inflate the trace score.
    clearAll();
  }

  function check() {
    const ink = sampleGuideInk(letter.glyph);
    const drawn: Point[] = [
      ...strokesRef.current.flat(),
      ...(currentRef.current ?? []),
    ];
    if (!ink.length || drawn.length < 8) {
      setResult({ score: 0, note: "Draw first." });
      return;
    }
    // Coverage: share of guide-ink samples near a drawn point.
    const R = 0.055;
    const cell = R;
    const grid = new Map<string, Point[]>();
    for (const p of drawn) {
      const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
      const arr = grid.get(k) ?? [];
      arr.push(p);
      grid.set(k, arr);
    }
    const nearDrawn = (p: Point) => {
      const cx = Math.floor(p.x / cell);
      const cy = Math.floor(p.y / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const q of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
            if (Math.hypot(p.x - q.x, p.y - q.y) <= R) return true;
          }
        }
      }
      return false;
    };
    const covered = ink.filter(nearDrawn).length / ink.length;
    // Stray: share of drawn points far from any guide ink.
    const inkGrid = new Map<string, Point[]>();
    for (const p of ink) {
      const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
      const arr = inkGrid.get(k) ?? [];
      arr.push(p);
      inkGrid.set(k, arr);
    }
    const nearInk = (p: Point) => {
      const cx = Math.floor(p.x / cell);
      const cy = Math.floor(p.y / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const q of inkGrid.get(`${cx + dx},${cy + dy}`) ?? []) {
            if (Math.hypot(p.x - q.x, p.y - q.y) <= R) return true;
          }
        }
      }
      return false;
    };
    const stray = drawn.filter((p) => !nearInk(p)).length / drawn.length;
    // F1 of coverage and precision (1 - stray): covering the letter by
    // scribbling over the whole canvas scores low on precision and cannot
    // pass; only strokes that follow the shape score high on both.
    const precision = 1 - stray;
    const f1 = covered + precision > 0 ? (2 * covered * precision) / (covered + precision) : 0;
    const score = Math.max(0, Math.min(100, Math.round(f1 * 100)));
    const guideHint = "Once more, slowly.";
    const note =
      score >= 80 ? "Beautiful." :
      score >= 55 ? `Close! ${guideHint}` :
      score >= 30 ? "Getting there — start at the top." :
      (mode === "trace" ? "Trace over the faint letter." : "Try Trace once more.");
    setResult({ score, note });
    onScored?.(score);
  }

  const segBtn = (active: boolean) =>
    `flex-1 min-h-[56px] rounded-[14px] font-bold text-[15px] transition-opacity duration-200 ${
      active ? "bg-maroon text-white" : "bg-white text-ink opacity-70"
    }`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2" role="tablist" aria-label="Writing practice mode">
        <button role="tab" aria-selected={mode === "trace"} className={segBtn(mode === "trace")}
          onClick={() => switchMode("trace")}>
          Trace
        </button>
        <button role="tab" aria-selected={mode === "write"} className={segBtn(mode === "write")}
          onClick={() => switchMode("write")}>
          Write
        </button>
      </div>
      <p className="text-[14px] font-semibold leading-[1.42] text-muted">
        {mode === "trace" ? "Start at 1." : "From memory."}
      </p>
      <div className="mx-auto w-full max-w-[300px]">
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          role="img"
          aria-label={`Writing practice area for the Telugu letter ${letter.translit}. Draw with finger or mouse.`}
          className="w-full aspect-square rounded-[24px] bg-white border-2 border-line touch-none cursor-crosshair"
          style={{ transition: "opacity 240ms ease" }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
        />
      </div>
      <div className="flex gap-2">
        <button onClick={undo} disabled={strokeCount === 0}
          className="flex-1 min-h-[56px] rounded-[16px] bg-white border-2 border-line font-bold text-[15px] text-ink disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon disabled:border-golddeep/60">
          Undo
        </button>
        <button onClick={clearAll} disabled={strokeCount === 0 && !result}
          className="flex-1 min-h-[56px] rounded-[16px] bg-white border-2 border-line font-bold text-[15px] text-ink disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon disabled:border-golddeep/60">
          Clear
        </button>
        <button onClick={check}
          className="flex-[1.4] min-h-[56px] rounded-[16px] bg-forest text-white font-bold text-[15px]">
          Check my writing
        </button>
      </div>
      {result && (
        <p role="status" className="ak-page-in font-bold text-[16px] leading-[1.42] rounded-[18px] px-[18px] py-4 bg-palegreen text-forest">
          {result.score}% — {result.note}
          <span className="block text-[13px] font-medium text-ink mt-1">Shape check only.</span>
        </p>
      )}
    </div>
  );
}
