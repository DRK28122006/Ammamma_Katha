"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowsCounterClockwise } from "@phosphor-icons/react";

/**
 * Real Figma assets (public/figma/): saree border + jasmine garland band,
 * Ammamma / grandson cartoon avatars, open jasmine flower and bud.
 */

export function JasmineFlower({ size = 22, open = true, className = "" }: {
  size?: number; open?: boolean; className?: string;
}) {
  if (!open) return <JasmineBud size={size} className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/figma/flower-open.svg" alt="" aria-hidden width={size} height={size}
      className={`shrink-0 select-none ${className}`} draggable={false} />
  );
}

export function JasmineBud({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/figma/flower-bud.svg" alt="" aria-hidden width={size} height={size}
      className={`shrink-0 select-none ${className}`} draggable={false} />
  );
}

/* ------------------------------------------------------------------ */
/* Garland — built from individual, inspectable components:            */
/*   GarlandBorder    static saree band (never moves)                  */
/*   GarlandStringSwag one hanging catenary scallop + its flowers      */
/*   GarlandJasmine / GarlandMarigold / GarlandLeaf / GarlandBud       */
/*   GarlandTiePoint  knot where a swag ties under the border          */
/* BorderBand composes them: border fixed on top, swags hung below it  */
/* between tie points, only flowers+string swing (gentle pendulum per  */
/* scallop, spring-coupled so a touch ripples along the strand).       */
/* Standalone copies of each piece: public/figma/garland/*.svg         */
/* ------------------------------------------------------------------ */

const MAX_SWAGS = 24;
/* Garland physics, in belly-displacement px per swag (not angle):
   a soft ~0.85Hz pendulum, lightly damped, spring-coupled so a touch
   ripples along the strand and settles in ~3s with no snap. Dragging
   switches to a critically-damped follow spring so the flowers track
   the finger 1:1 without fighting it; release keeps finger velocity. */
const OMEGA = 2 * Math.PI * 0.85;
const STIFFNESS = OMEGA * OMEGA; // ~28.5 /s^2
const DAMPING = 2 * 0.13 * OMEGA; // zeta 0.13
const COUPLING = 14;
const DRAG_STIFFNESS = 260;
const DRAG_DAMPING = 2 * Math.sqrt(DRAG_STIFFNESS); // critically damped
const MAX_SWAY = 19; // px; soft limit (extra spring), never a hard clamp
const STEP_H = 1 / 240; // fixed physics timestep, accumulator-driven

/** One jasmine flower, centred on (0,0), ~24px across at scale 1. */
export function GarlandJasmine({ x = 0, y = 0, scale = 1, rotate = 0 }: {
  x?: number; y?: number; scale?: number; rotate?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx="0" cy="-6.4" rx="4.7" ry="7.2"
          transform={`rotate(${a})`} fill="#FFF9EA" stroke="#4E7A52" strokeWidth="1.4" />
      ))}
      <circle r="3.4" fill="#F2B52E" />
      <circle r="1.2" fill="#C95E12" />
    </g>
  );
}

/** One marigold, centred on (0,0), ~26px across at scale 1. */
export function GarlandMarigold({ x = 0, y = 0, scale = 1, rotate = 0 }: {
  x?: number; y?: number; scale?: number; rotate?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`}>
      {Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2;
        return <circle key={`o${i}`} cx={(Math.cos(a) * 6.1).toFixed(2)} cy={(Math.sin(a) * 6.1).toFixed(2)}
          r="4.3" fill="#E07B24" stroke="#C95E12" strokeWidth="0.6" />;
      })}
      {Array.from({ length: 7 }, (_, i) => {
        const a = (i / 7) * Math.PI * 2 + 0.4;
        return <circle key={`i${i}`} cx={(Math.cos(a) * 3.4).toFixed(2)} cy={(Math.sin(a) * 3.4).toFixed(2)}
          r="3" fill="#F2992E" />;
      })}
      <circle r="3.2" fill="#F2B52E" />
      <circle cx="-1" cy="-0.8" r="0.8" fill="#C95E12" />
      <circle cx="1.2" cy="0.9" r="0.8" fill="#C95E12" />
    </g>
  );
}

/** One mango leaf, stem at (0,0), tip pointing +x, ~20px long. */
export function GarlandLeaf({ x = 0, y = 0, scale = 1, rotate = 0, flip = false }: {
  x?: number; y?: number; scale?: number; rotate?: number; flip?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${flip ? -scale : scale} ${scale})`}>
      <path d="M0 0 C5 -7.5 13 -9.5 20 -3 C14 3.5 5.5 4 0 0 Z"
        fill="#2F7A44" stroke="#1E5C31" strokeWidth="0.8" />
      <path d="M1.5 -0.4 C7 -2.6 13 -3.2 18.5 -3" fill="none" stroke="#7FB069" strokeWidth="1" />
    </g>
  );
}

/** One jasmine bud, centred on (0,0). */
export function GarlandBud({ x = 0, y = 0, scale = 1, rotate = 0 }: {
  x?: number; y?: number; scale?: number; rotate?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`}>
      <path d="M0 -8 C4.5 -4 5.5 2 0 8 C-5.5 2 -4.5 -4 0 -8 Z"
        fill="#FFF3D6" stroke="#4E7A52" strokeWidth="1.4" />
      <path d="M-3.4 4.6 Q0 1.8 3.4 4.6 L0 8 Z" fill="#2F7A44" />
    </g>
  );
}

/** Knot where a swag ties under the border: leaf sprig + wrapped bead. */
export function GarlandTiePoint({ x = 0, y = 0, scale = 1 }: {
  x?: number; y?: number; scale?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <GarlandLeaf x={-2} y={-1} scale={0.62} rotate={142} />
      <GarlandLeaf x={2} y={-1} scale={0.62} rotate={38} />
      <circle r="5" fill="#7A1E3A" stroke="#F2B52E" strokeWidth="1.6" />
      <path d="M-5 -1.6 Q0 1.4 5 -1.6 M-5 1.8 Q0 4.6 5 1.8" fill="none"
        stroke="#F2B52E" strokeWidth="1.1" />
    </g>
  );
}

/** Static saree border: maroon band, gold line, full triangles fitted
 *  exactly across the width (no half triangles clipped at the edges). */
export function GarlandBorder({ width, height = 24 }: { width: number; height?: number }) {
  const bandH = height * 0.46;
  const goldH = height * 0.125;
  const triTop = bandH + goldH;
  const n = Math.max(4, Math.round(width / 26));
  const tw = width / n;
  return (
    <g className="ak-garland-border">
      <rect width={width} height={bandH} fill="#7A1E3A" />
      <rect y={bandH} width={width} height={goldH} fill="#F2B52E" />
      {Array.from({ length: n }, (_, i) => (
        <path key={i}
          d={`M${(i * tw).toFixed(1)} ${triTop.toFixed(1)} H${((i + 1) * tw).toFixed(1)} L${((i + 0.5) * tw).toFixed(1)} ${height} Z`}
          fill="#7A1E3A" />
      ))}
    </g>
  );
}

type SwagItem = { t: number; kind: "jasmine" | "marigold" | "leaf" | "bud"; scale: number; rotate: number };

/** Flower/leaf arrangement along one swag; varies a little per scallop
 *  so the strand reads hand-strung, not wallpaper. */
function swagItems(scallop: number): SwagItem[] {
  const v = [0, -7, 5, -4, 8, -6, 3][scallop % 7];
  const centre: SwagItem["kind"] = scallop % 2 === 0 ? "jasmine" : "marigold";
  const side: SwagItem["kind"] = scallop % 2 === 0 ? "marigold" : "jasmine";
  return [
    { t: 0.14, kind: side, scale: 0.9, rotate: v },
    { t: 0.23, kind: "leaf", scale: 0.8, rotate: 42 + v },
    { t: 0.33, kind: centre === "jasmine" ? "marigold" : "jasmine", scale: 0.98, rotate: -v },
    { t: 0.5, kind: centre, scale: 1.12, rotate: v / 2 },
    { t: 0.67, kind: centre === "jasmine" ? "marigold" : "jasmine", scale: 0.96, rotate: v },
    { t: 0.77, kind: "leaf", scale: 0.8, rotate: 138 - v },
    { t: 0.86, kind: scallop % 3 === 2 ? "bud" : side, scale: 0.86, rotate: -v },
  ];
}

/** One hanging swag: double string on a catenary-like curve between two
 *  tie points, flowers/leaves strung along it, all fully below the
 *  border triangles so nothing is half-hidden. */
export function GarlandStringSwag({ x0, x1, tieY, sag, scallop = 0, scale = 1 }: {
  x0: number; x1: number; tieY: number; sag: number; scallop?: number; scale?: number;
}) {
  const cx = (x0 + x1) / 2;
  const ctrlY = tieY + sag * 2; // quadratic Bezier: belly reaches tieY+sag
  const point = (t: number) => ({
    x: (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1,
    y: (1 - t) * (1 - t) * tieY + 2 * (1 - t) * t * ctrlY + t * t * tieY,
  });
  const d = `M${x0} ${tieY} Q${cx} ${ctrlY} ${x1} ${tieY}`;
  return (
    <g className="ak-garland-swag">
      <path d={d} fill="none" stroke="#14523B" strokeWidth="2.4" strokeLinecap="round" />
      <path d={d} fill="none" stroke="#7FB069" strokeWidth="0.9" strokeLinecap="round"
        transform="translate(0 1.6)" opacity="0.75" />
      {swagItems(scallop).map((item, i) => {
        const p = point(item.t);
        const s = item.scale * scale;
        if (item.kind === "leaf") {
          return <GarlandLeaf key={i} x={p.x} y={p.y} scale={s} rotate={item.rotate} />;
        }
        if (item.kind === "marigold") {
          return <GarlandMarigold key={i} x={p.x} y={p.y} scale={s} rotate={item.rotate} />;
        }
        if (item.kind === "bud") {
          return <GarlandBud key={i} x={p.x} y={p.y} scale={s} rotate={item.rotate + 140} />;
        }
        return <GarlandJasmine key={i} x={p.x} y={p.y} scale={s} rotate={item.rotate} />;
      })}
    </g>
  );
}

export function BorderBand({ dropKey = 0, compact = false }: { dropKey?: number; compact?: boolean }) {
  const height = compact ? 64 : 76;
  const borderH = compact ? 22 : 24;
  const tieY = borderH + 3;
  const sag = compact ? 23 : 29;
  const flowerScale = compact ? 0.85 : 0.95;
  const [width, setWidth] = useState(390);
  // Each swag is its own composited layer (div + CSS transform), so a
  // frame only moves layers on the GPU — no SVG repaint, no layout.
  const swagRefs = useRef<(HTMLDivElement | null)[]>([]);
  const x = useRef(new Float32Array(MAX_SWAGS)); // belly displacement, px
  const v = useRef(new Float32Array(MAX_SWAGS)); // px/s
  const target = useRef(new Float32Array(MAX_SWAGS)); // drag follow target, px
  const falloff = useRef(new Float32Array(MAX_SWAGS));
  const acc = useRef(new Float32Array(MAX_SWAGS));
  const applied = useRef(new Float32Array(MAX_SWAGS).fill(NaN));
  const raf = useRef(0);
  const lastT = useRef(0);
  const accum = useRef(0);
  const pointer = useRef<{
    id: number; startX: number; lastX: number; lastT: number;
    velX: number; down: boolean; rectLeft: number; lastHover: number;
  } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Scallops ~135px wide: 3 on a phone, repeating across a laptop.
  // First/last ties inset from the edges — no flower is ever clipped.
  const inset = 16;
  const swags = Math.max(2, Math.min(MAX_SWAGS, Math.round(width / 135)));
  const swagW = (width - inset * 2) / swags;
  const tieX = (i: number) => inset + i * swagW;
  const geom = useRef({ swags, swagW });
  geom.current = { swags, swagW };

  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth((prev) => (Math.abs(prev - w) > 2 ? w : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const apply = useCallback(() => {
    const { swags: n } = geom.current;
    for (let i = 0; i < n; i++) {
      const el = swagRefs.current[i];
      if (!el) continue;
      const xi = x.current[i];
      if (Math.abs(xi - applied.current[i]) < 0.01) continue;
      applied.current[i] = xi;
      el.style.transform =
        `translate3d(${(xi * 0.55).toFixed(2)}px,0,0) rotate(${(xi * 0.11).toFixed(3)}deg)`;
    }
  }, []);

  const step = useCallback((t: number) => {
    const frameDt = Math.min(0.05, Math.max(0, (t - lastT.current) / 1000));
    lastT.current = t;
    accum.current += frameDt;
    const { swags: n } = geom.current;
    const dragging = !!pointer.current?.down;
    const xs = x.current, vs = v.current, ac = acc.current;
    // Fixed-timestep integration: identical motion at 60/90/120Hz and
    // no instability or jitter when a frame runs long.
    while (accum.current >= STEP_H) {
      accum.current -= STEP_H;
      for (let i = 0; i < n; i++) {
        const left = i > 0 ? xs[i - 1] : xs[i];
        const right = i < n - 1 ? xs[i + 1] : xs[i];
        let a: number;
        if (dragging) {
          a = DRAG_STIFFNESS * (target.current[i] - xs[i]) - DRAG_DAMPING * vs[i]
            + COUPLING * 0.5 * ((left + right) / 2 - xs[i]);
        } else {
          a = -STIFFNESS * xs[i] - DAMPING * vs[i]
            + COUPLING * ((left + right) / 2 - xs[i]);
          const over = Math.abs(xs[i]) - MAX_SWAY;
          if (over > 0) a -= Math.sign(xs[i]) * over * 220; // soft limit
        }
        ac[i] = a;
      }
      for (let i = 0; i < n; i++) {
        vs[i] += ac[i] * STEP_H;
        xs[i] += vs[i] * STEP_H;
      }
    }
    apply();
    let energy = 0;
    for (let i = 0; i < n; i++) {
      energy = Math.max(energy, Math.abs(xs[i]) + Math.abs(vs[i]) * 0.08);
    }
    if (dragging || energy > 0.05) {
      raf.current = requestAnimationFrame(step);
    } else {
      // Fully settled: clear transforms (sub-0.05px, invisible) and
      // stop the loop so an idle garland costs nothing.
      raf.current = 0;
      accum.current = 0;
      xs.fill(0); vs.fill(0);
      for (let i = 0; i < n; i++) {
        applied.current[i] = NaN;
        const el = swagRefs.current[i];
        if (el) { el.style.transform = ""; el.style.willChange = ""; }
      }
    }
  }, [apply]);

  const startLoop = useCallback(() => {
    if (!raf.current) {
      lastT.current = performance.now();
      accum.current = 0;
      const { swags: n } = geom.current;
      for (let i = 0; i < n; i++) {
        const el = swagRefs.current[i];
        if (el) el.style.willChange = "transform";
      }
      raf.current = requestAnimationFrame(step);
    }
  }, [step]);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  const setFalloff = useCallback((px: number) => {
    const { swags: n, swagW: w } = geom.current;
    const sigma = w * 0.95;
    for (let i = 0; i < n; i++) {
      const cx = inset + i * w + w / 2;
      falloff.current[i] = Math.exp(-(((px - cx) / sigma) ** 2));
    }
  }, []);

  const impulse = useCallback((px: number, velPxPerSec: number) => {
    setFalloff(px);
    const { swags: n } = geom.current;
    const kick = Math.max(-260, Math.min(260, velPxPerSec));
    for (let i = 0; i < n; i++) v.current[i] += kick * falloff.current[i];
    startLoop();
  }, [setFalloff, startLoop]);

  // Gentle sway on first appearance, like a door garland settling.
  useEffect(() => {
    if (reducedMotion()) return;
    const t = setTimeout(() => {
      const w = wrapRef.current?.getBoundingClientRect().width ?? 390;
      impulse(w * 0.36, 58);
    }, 650);
    return () => clearTimeout(t);
  }, [impulse]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (reducedMotion()) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    const rectLeft = rect?.left ?? 0;
    pointer.current = {
      id: e.pointerId, startX: e.clientX, lastX: e.clientX,
      lastT: e.timeStamp, velX: 0, down: true, rectLeft, lastHover: 0,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setFalloff(e.clientX - rectLeft);
    // Grabbing the strand: follow targets start from where the flowers
    // already are, so there is no jump on touch.
    const { swags: n } = geom.current;
    for (let i = 0; i < n; i++) target.current[i] = x.current[i];
    startLoop();
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (reducedMotion()) return;
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) {
      // Mouse/pen hover brush: a soft, throttled nudge. Rect is read
      // once when the pointer first appears, never per move.
      if (e.pointerType === "mouse" || e.pointerType === "pen") {
        const rect = wrapRef.current?.getBoundingClientRect();
        pointer.current = {
          id: e.pointerId, startX: e.clientX, lastX: e.clientX,
          lastT: e.timeStamp, velX: 0, down: false,
          rectLeft: rect?.left ?? 0, lastHover: 0,
        };
      }
      return;
    }
    const dt = Math.max(1, e.timeStamp - p.lastT);
    const dx = e.clientX - p.lastX;
    // Smoothed finger velocity (px/s) for the release fling.
    p.velX = p.velX * 0.65 + ((dx / dt) * 1000) * 0.35;
    p.lastX = e.clientX;
    p.lastT = e.timeStamp;
    if (p.down) {
      // 1:1 follow: target displacement = finger travel from grab,
      // weighted by distance from the grab point. The critically
      // damped spring in step() does the smoothing — pointermove
      // itself touches no DOM and reads no layout.
      const travel = e.clientX - p.startX;
      const { swags: n } = geom.current;
      for (let i = 0; i < n; i++) {
        const want = travel * 0.5 * (0.3 + 0.7 * falloff.current[i]);
        target.current[i] = Math.max(-MAX_SWAY - 3, Math.min(MAX_SWAY + 3, want));
      }
      startLoop();
    } else if (e.timeStamp - p.lastHover > 90 && Math.abs(dx) > 2) {
      p.lastHover = e.timeStamp;
      impulse(e.clientX - p.rectLeft, dx * 2.4);
    }
  }

  function endPointer(e: React.PointerEvent<HTMLDivElement>) {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    pointer.current = null;
    if (p.down) {
      // Release: hand the finger's velocity to the strand (blended
      // with its current velocity) so a fling carries through and a
      // slow release just settles — no snap either way.
      const { swags: n } = geom.current;
      const fling = Math.max(-300, Math.min(300, p.velX * 0.55));
      for (let i = 0; i < n; i++) {
        v.current[i] = v.current[i] * 0.35
          + fling * (0.25 + 0.75 * falloff.current[i]) * 0.65;
      }
      startLoop();
    }
  }

  return (
    <div ref={wrapRef}
      className="ak-garland relative z-0 isolate w-full max-w-full shrink-0 select-none overflow-hidden cursor-grab active:cursor-grabbing"
      style={{ height, touchAction: "pan-y" }}
      aria-hidden
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={endPointer}>
      {/* Swinging swags first (flowers + string only), one composited
          layer each… */}
      {Array.from({ length: swags }, (_, i) => (
        <div key={i} ref={(el) => { swagRefs.current[i] = el; }}
          className="ak-garland-swag-wrap absolute top-0"
          style={{
            left: tieX(i), width: swagW, height,
            transformOrigin: `50% ${tieY}px`,
          }}>
          <svg className="block h-full w-full overflow-visible"
            viewBox={`0 0 ${swagW} ${height}`} preserveAspectRatio="none" aria-hidden>
            <GarlandStringSwag x0={0} x1={swagW} tieY={tieY}
              sag={sag} scallop={i} scale={flowerScale} />
          </svg>
        </div>
      ))}
      {/* …static saree border above them, never transformed, with fixed
          tie knots covering the string ends. */}
      <svg className="absolute inset-0 block h-full w-full"
        viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
        <GarlandBorder width={width} height={borderH} />
        {Array.from({ length: swags + 1 }, (_, i) => (
          <GarlandTiePoint key={i} x={tieX(i)} y={tieY} scale={compact ? 0.9 : 1} />
        ))}
      </svg>
      {dropKey > 0 && (
        <span key={dropKey} className="ak-flower-drop absolute left-1/2 top-0 -translate-x-1/2 pointer-events-none z-30">
          <JasmineFlower size={26} />
        </span>
      )}
    </div>
  );
}

/** Three jasmine buds pulsing in turn while a note is translating. */
export function TranslatingBuds({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5" role="status" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="ak-bud-pulse inline-block" style={{ animationDelay: `${i * 180}ms` }}>
          <JasmineBud size={20} />
        </span>
      ))}
      <span>{label}</span>
    </span>
  );
}

/**
 * Tiny red bindi dot that quietly carries the live/demo state instead of
 * a text label. Solid red = live Sarvam APIs; hollow faded ring = demo
 * mode; pale = still checking. The words live in title/aria-label only.
 */
export function LiveBindi({ live, showLabel = false }: { live: boolean | null; showLabel?: boolean }) {
  const label = live === true
    ? "Live — connected"
    : live === false
      ? "Sample replies — no live APIs"
      : "Checking connection…";
  const dot = (
    <span role="img" aria-label={label} title={label}
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={live === true
        ? { background: "#b91c1c", boxShadow: "0 0 0 2.5px rgba(185,28,28,0.18)" }
        : live === false
          ? { background: "transparent", border: "1.5px solid rgba(185,28,28,0.55)" }
          : { background: "rgba(185,28,28,0.35)" }} />
  );
  if (!showLabel) return dot;
  return (
    <span className="inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-full border border-line/70 bg-white/80 px-2.5 sm:px-3 text-[14px] font-extrabold text-muted" title={label}>
      {dot}{live === true ? "Live" : live === false ? "Demo" : "Checking…"}
    </span>
  );
}

/**
 * Very small uno-reverse style demo switch-view button, meant to sit
 * beside the bindi dot in the bottom area of a chat screen.
 */
export function SwitchViewButton({ onClick, label, text }: { onClick: () => void; label: string; text?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="inline-flex min-h-[56px] min-w-0 shrink items-center gap-1.5 whitespace-nowrap rounded-full border border-line/70 bg-white/80 px-3 sm:px-4 text-[14px] sm:text-[15px] font-extrabold text-muted transition hover:text-maroon active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
      <ArrowsCounterClockwise size={18} weight="bold" aria-hidden />
      {text ?? "Switch view"}
    </button>
  );
}

/**
 * Real Figma avatar. While `talking`, playback amplitude drives a subtle
 * scale/bob (transform only); `smile` gives a gentle settle scale.
 */
export function CartoonAvatar({ role, size = 56, talking = false, smile = false }: {
  role: "ammamma" | "grandchild";
  size?: number;
  talking?: boolean;
  smile?: boolean;
}) {
  const [amp, setAmp] = useState(0);
  useEffect(() => {
    if (!talking) { setAmp(0); return; }
    const onAmp = (e: Event) => setAmp((e as CustomEvent<number>).detail || 0);
    window.addEventListener("puppet-amplitude", onAmp);
    return () => window.removeEventListener("puppet-amplitude", onAmp);
  }, [talking]);
  const ammamma = role === "ammamma";
  const transform = talking
    ? `translateY(${(-amp * 3).toFixed(2)}px) scale(${(1 + amp * 0.045).toFixed(3)})`
    : smile ? "scale(1.01)" : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={ammamma ? "/figma/ammamma.svg" : "/figma/grandson.svg"}
      alt={ammamma ? "Ammamma" : "Grandchild"} width={size} height={size}
      draggable={false}
      className="shrink-0 select-none"
      style={{ width: size, height: size, transform, transition: "transform 90ms ease-out", willChange: talking ? "transform" : undefined }} />
  );
}
