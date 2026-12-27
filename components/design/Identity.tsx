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
/* Interactive garland                                                 */
/*                                                                     */
/* The real garland.svg strip is sliced into vertical segments, each   */
/* a pendulum hung from the top edge, spring-coupled to its            */
/* neighbours so a touch sends a wave along the strand instead of      */
/* moving it as one rigid bar. Pointer velocity (hover, touch or       */
/* drag) injects angular impulse with a gaussian falloff around the    */
/* pointer; dragging pulls the nearby segments with the finger and     */
/* releasing flings them. Transform-only writes straight to the DOM    */
/* nodes from one rAF loop that stops once the strand settles, so it   */
/* costs nothing at rest and holds 60fps while swinging.               */
/* ------------------------------------------------------------------ */

const SEGMENTS = 9;
const STIFFNESS = 95;   // pendulum restoring accel per radian (~1.55 Hz)
const DAMPING = 2.9;   // light damping: several visible swings, then rest
const COUPLING = 55;    // neighbour spring: wave travel along the strand
const MAX_ANGLE = 0.3;  // radians, hard clamp so it never looks broken

export function BorderBand({ dropKey = 0, compact = false }: { dropKey?: number; compact?: boolean }) {
  void compact;
  const segRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const angle = useRef<number[]>(Array(SEGMENTS).fill(0));
  const vel = useRef<number[]>(Array(SEGMENTS).fill(0));
  const raf = useRef<number>(0);
  const lastT = useRef<number>(0);
  const pointer = useRef<{ id: number; x: number; y: number; t: number; down: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const apply = useCallback(() => {
    for (let i = 0; i < SEGMENTS; i++) {
      const el = segRefs.current[i];
      if (!el) continue;
      const a = angle.current[i];
      if (a === 0) { el.style.transform = ""; continue; }
      const deg = (a * 180) / Math.PI;
      const sag = Math.abs(a) * 7; // strand dips a little as it swings out
      el.style.transform = `translateY(${sag.toFixed(2)}px) rotate(${deg.toFixed(3)}deg) skewX(${(deg * 0.32).toFixed(3)}deg)`;
    }
  }, []);

  const step = useCallback((t: number) => {
    const dt = Math.min(0.033, Math.max(0.001, (t - lastT.current) / 1000 || 0.016));
    lastT.current = t;
    const a = angle.current, v = vel.current;
    // Two substeps keep the stiff neighbour spring stable at 60fps.
    for (let s = 0; s < 2; s++) {
      const h = dt / 2;
      const acc = new Array<number>(SEGMENTS);
      for (let i = 0; i < SEGMENTS; i++) {
        const left = i > 0 ? a[i - 1] : a[i];
        const right = i < SEGMENTS - 1 ? a[i + 1] : a[i];
        acc[i] = -STIFFNESS * a[i] - DAMPING * v[i] + COUPLING * ((left + right) / 2 - a[i]);
      }
      for (let i = 0; i < SEGMENTS; i++) {
        v[i] += acc[i] * h;
        a[i] = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, a[i] + v[i] * h));
      }
    }
    apply();
    const energy = Math.max(...a.map((x, i) => Math.abs(x) + Math.abs(v[i]) * 0.12));
    if (energy > 0.006 || pointer.current?.down) {
      raf.current = requestAnimationFrame(step);
    } else {
      raf.current = 0;
      angle.current.fill(0);
      vel.current.fill(0);
      apply();
    }
  }, [apply]);

  const startLoop = useCallback(() => {
    if (!raf.current) {
      lastT.current = performance.now();
      raf.current = requestAnimationFrame(step);
    }
  }, [step]);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  /** Angular impulse around pointer x, gaussian falloff along the strand. */
  const impulse = useCallback((clientX: number, dx: number, strength: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const px = clientX - rect.left;
    const spread = rect.width * 0.17;
    const kick = Math.max(-48, Math.min(48, dx)) * strength;
    for (let i = 0; i < SEGMENTS; i++) {
      const cx = ((i + 0.5) / SEGMENTS) * rect.width;
      const falloff = Math.exp(-(((px - cx) / spread) ** 2));
      vel.current[i] += kick * falloff;
    }
    startLoop();
  }, [startLoop]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (reducedMotion()) return;
    pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), down: true };
    e.currentTarget.setPointerCapture(e.pointerId);
    impulse(e.clientX, e.pointerType === "touch" ? 16 : 10, 0.011);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (reducedMotion()) return;
    const p = pointer.current;
    const now = performance.now();
    if (!p || p.id !== e.pointerId) {
      // Hover brush (mouse/pen, no button): a light stroke sets it swaying.
      if (e.pointerType === "mouse" || e.pointerType === "pen") {
        pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now, down: false };
      }
      return;
    }
    const dx = e.clientX - p.x;
    const dt = Math.max(1, now - p.t);
    p.x = e.clientX; p.y = e.clientY; p.t = now;
    if (Math.abs(dx) < 0.5) return;
    if (p.down) {
      // Drag: nearby segments follow the finger, velocity is kept so
      // releasing flings the strand like a real hanging garland.
      const rect = wrapRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0) {
        const px = e.clientX - rect.left;
        const spread = rect.width * 0.2;
        for (let i = 0; i < SEGMENTS; i++) {
          const cx = ((i + 0.5) / SEGMENTS) * rect.width;
          const falloff = Math.exp(-(((px - cx) / spread) ** 2));
          angle.current[i] = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE,
            angle.current[i] + (dx / rect.width) * 1.5 * falloff));
          vel.current[i] = vel.current[i] * 0.35 + ((dx / dt) * 1000 / rect.width) * 1.5 * falloff * 0.65;
        }
        apply();
        startLoop();
      }
    } else {
      impulse(e.clientX, dx, 0.009);
    }
  }

  function endPointer(e: React.PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id === e.pointerId) {
      const wasDown = pointer.current.down;
      pointer.current = null;
      if (wasDown) startLoop(); // release: physics takes over with kept velocity
    }
  }

  return (
    <div ref={wrapRef}
      className="ak-garland relative h-[44px] w-full max-w-full shrink-0 select-none overflow-hidden cursor-grab active:cursor-grabbing"
      style={{ touchAction: "pan-y" }}
      aria-hidden
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={endPointer}>
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <span key={i}
          ref={(el) => { segRefs.current[i] = el; }}
          className="absolute top-0 block h-[44px] overflow-hidden"
          style={{
            left: `${(i / SEGMENTS) * 100}%`,
            width: `${100 / SEGMENTS}%`,
            transformOrigin: "50% 0%",
            willChange: "transform",
          }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/figma/garland.svg" alt="" draggable={false}
            className="absolute top-0 block h-[44px] max-w-none pointer-events-none"
            style={{ width: `${SEGMENTS * 100}%`, left: `${-i * 100}%` }} />
        </span>
      ))}
      {dropKey > 0 && (
        <span key={dropKey} className="ak-flower-drop absolute left-1/2 top-0 -translate-x-1/2 pointer-events-none z-10">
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
export function LiveBindi({ live }: { live: boolean | null }) {
  const label = live === true
    ? "Live — Sarvam APIs connected"
    : live === false
      ? "Sample replies — no live APIs"
      : "Checking connection…";
  return (
    <span role="img" aria-label={label} title={label}
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={live === true
        ? { background: "#b91c1c", boxShadow: "0 0 0 2.5px rgba(185,28,28,0.18)" }
        : live === false
          ? { background: "transparent", border: "1.5px solid rgba(185,28,28,0.55)" }
          : { background: "rgba(185,28,28,0.35)" }} />
  );
}

/**
 * Very small uno-reverse style demo switch-view button, meant to sit
 * beside the bindi dot in the bottom area of a chat screen.
 */
export function SwitchViewButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line/70 bg-white/70 text-muted transition hover:text-maroon hover:border-maroon/40 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
      <ArrowsCounterClockwise size={13} weight="bold" aria-hidden />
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
