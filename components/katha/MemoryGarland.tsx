"use client";

/**
 * Memory build-up visuals for Stories (Katha).
 *
 * A voice note is one flower. Flowers are strung, in the order they were
 * spoken, along a sagging jasmine string; a full string is a chapter.
 * Notes that have not happened yet are closed buds on the same string, so
 * "2 of 3 notes to next chapter" is visible before it is read.
 *
 * Pure SVG + CSS transforms (no layout animation), sized by viewBox so it
 * fits a 390px phone and scales up inside the 430px column. All motion is
 * disabled under prefers-reduced-motion (see KathaStyles).
 */

export type GarlandItem = {
  key: string;
  /** ammamma = white jasmine, grandchild = turmeric flower, bud = note still to come */
  kind: "ammamma" | "grandchild" | "bud";
  /** currently playing (or paused on this note) */
  active?: boolean;
  /** active note is paused: ring stays, dashed, so the place is not lost */
  paused?: boolean;
  /** already played in this run */
  done?: boolean;
  label: string;
};

const W = 350;
const H = 104;
const X0 = 26;
const X1 = W - 26;
const Y_END = 20;
const Y_CTRL = 104; // quadratic control point; curve sags to ~62 in the middle

function pointOnString(t: number): { x: number; y: number } {
  const cx = W / 2;
  const mt = 1 - t;
  return {
    x: mt * mt * X0 + 2 * mt * t * cx + t * t * X1,
    y: mt * mt * Y_END + 2 * mt * t * Y_CTRL + t * t * Y_END,
  };
}

function FlowerShape({ kind, active, done, paused }: { kind: GarlandItem["kind"]; active?: boolean; done?: boolean; paused?: boolean }) {
  if (kind === "bud") {
    return (
      <g opacity={0.85}>
        <path d="M0,-11 C6,-4 7,4 0,11 C-7,4 -6,-4 0,-11 Z" fill="#dff0dc" stroke="#14523b" strokeWidth={1.6} strokeDasharray="3 2.4" />
        <path d="M0,-11 C1.5,-4 1.5,4 0,11" fill="none" stroke="#14523b" strokeWidth={1.1} opacity={0.55} />
      </g>
    );
  }
  const petal = kind === "ammamma" ? "#ffffff" : "#ffebba";
  const petalEdge = kind === "ammamma" ? "#b9c4bc" : "#7a4f00";
  const centre = kind === "ammamma" ? "#7a1e3a" : "#154a75";
  return (
    <g opacity={done || active ? 1 : 0.92}>
      {active && <circle r={19} fill="none" stroke="#7a1e3a" strokeWidth={2} strokeDasharray={paused ? "4 3" : undefined} className={paused ? undefined : "akk-ring"} />}
      {[0, 72, 144, 216, 288].map((deg) => (
        <ellipse key={deg} cx={0} cy={-8.5} rx={5.6} ry={8.5}
          fill={petal} stroke={petalEdge} strokeWidth={1.2}
          transform={`rotate(${deg})`} />
      ))}
      <circle r={4.6} fill={centre} />
      <circle r={1.7} fill="#ffebba" />
    </g>
  );
}

/** Small single flower/bead, e.g. on the vertical string beside each note card. */
export function FlowerBead({ kind, active = false, done = false, paused = false, size = 34 }: {
  kind: GarlandItem["kind"]; active?: boolean; done?: boolean; paused?: boolean; size?: number;
}) {
  return (
    <svg width={size} height={size} viewBox="-22 -22 44 44" aria-hidden
      className={`shrink-0 transition-transform duration-300 ${active ? "scale-125" : "scale-100"}`}>
      <FlowerShape kind={kind} active={active} done={done} paused={paused} />
    </svg>
  );
}

export function MemoryGarland({ items, onPick, ariaLabel, animateKey }: {
  items: GarlandItem[];
  /** Tap a flower to play from that note. Buds are never pickable. */
  onPick?: (index: number) => void;
  ariaLabel: string;
  /** Change to replay the stringing animation (e.g. chapter id). */
  animateKey?: string;
}) {
  // Dedupe by key (first wins): a duplicated sample/seeded note must never
  // string the same flower twice or collide React keys.
  const seenKeys = new Set<string>();
  const uniqueItems = items.filter((item) => {
    if (seenKeys.has(item.key)) return false;
    seenKeys.add(item.key);
    return true;
  });
  const n = Math.max(uniqueItems.length, 1);
  const flowerScale = n <= 5 ? 1 : n <= 8 ? 0.85 : 0.7;
  return (
    <svg key={animateKey} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={ariaLabel}
      className="block w-full h-auto max-w-[390px] mx-auto overflow-visible">
      {/* the string itself, drawn in left to right */}
      <path d={`M ${X0 - 12} ${Y_END - 6} Q ${W / 2} ${Y_CTRL} ${X1 + 12} ${Y_END - 6}`}
        fill="none" stroke="#14523b" strokeWidth={2.2} strokeLinecap="round"
        pathLength={1} className="akk-string" opacity={0.75} />
      <g className="akk-sway">
        {uniqueItems.map((item, i) => {
          const t = n === 1 ? 0.5 : i / (n - 1);
          const { x, y } = pointOnString(t);
          const pickable = !!onPick && item.kind !== "bud";
          return (
            <g key={item.key} transform={`translate(${x} ${y}) scale(${flowerScale})`}
              {...(pickable
                ? {
                    role: "button" as const,
                    tabIndex: 0,
                    "aria-label": item.label,
                    "aria-pressed": item.active ? !item.paused : undefined,
                    onClick: () => onPick(i),
                    onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(i); }
                    },
                    style: { cursor: "pointer" },
                  }
                : { "aria-hidden": true as const })}>
              <title>{item.label}</title>
              {/* generous invisible tap target around the flower */}
              <circle r={21} fill="transparent" />
              <g className="akk-pop" style={{ animationDelay: `${120 + i * 150}ms` }}>
                <g className={item.active && !item.paused ? "akk-active-flower" : undefined}>
                  <FlowerShape kind={item.kind} active={item.active} done={item.done} paused={item.paused} />
                </g>
              </g>
              <text y={30} textAnchor="middle" fontSize={11} fontWeight={700}
                fill={item.kind === "bud" ? "#4f5b55" : item.kind === "ammamma" ? "#7a1e3a" : "#154a75"}>
                {item.kind === "bud" ? "·" : i + 1}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** Progress string: `count` open flowers, then buds up to the chapter goal. */
export function ProgressGarland({ count, goal = 3, thread }: {
  count: number; goal?: number; thread?: string;
}) {
  const slots = Math.max(goal, count);
  const items: GarlandItem[] = Array.from({ length: slots }, (_, i) => ({
    key: `slot-${i}`,
    kind: i < count ? "ammamma" : "bud",
    done: i < count,
    label: i < count
      ? `Voice note ${i + 1}${thread ? ` in ${thread}` : ""}`
      : `Note ${i + 1} still to come`,
  }));
  return (
    <MemoryGarland items={items} animateKey={`progress-${thread ?? "next"}-${count}`}
      ariaLabel={`${Math.min(count, goal)} of ${goal} notes to the next chapter${thread ? ` in ${thread}` : ""}`} />
  );
}

/**
 * Keyframes for the katha visuals only (globals.css is outside this folder).
 * Transform/opacity only; everything stops under prefers-reduced-motion.
 */
export function KathaStyles() {
  return (
    <style>{`
      .akk-string { stroke-dasharray: 1; stroke-dashoffset: 1; animation: akk-draw 900ms cubic-bezier(.22,1,.36,1) forwards; }
      @keyframes akk-draw { to { stroke-dashoffset: 0; } }
      .akk-pop { transform-box: fill-box; transform-origin: center; animation: akk-pop 520ms cubic-bezier(.22,1.4,.36,1) both; }
      @keyframes akk-pop {
        0% { transform: scale(.2) rotate(-40deg); opacity: 0; }
        60% { transform: scale(1.18) rotate(8deg); opacity: 1; }
        100% { transform: scale(1) rotate(0deg); opacity: 1; }
      }
      .akk-sway { transform-box: fill-box; transform-origin: 50% 0%; animation: akk-sway 7s ease-in-out infinite; }
      @keyframes akk-sway { 0%,100% { transform: rotate(.5deg); } 50% { transform: rotate(-.5deg); } }
      .akk-active-flower { transform-box: fill-box; transform-origin: center; animation: akk-breathe 1.1s ease-in-out infinite; }
      @keyframes akk-breathe { 0%,100% { transform: scale(1.12); } 50% { transform: scale(1.3); } }
      .akk-ring { transform-box: fill-box; transform-origin: center; animation: akk-ring 1.1s ease-out infinite; }
      @keyframes akk-ring { 0% { transform: scale(.8); opacity: .9; } 100% { transform: scale(1.35); opacity: 0; } }
      .akk-unlock { animation: akk-unlock 700ms cubic-bezier(.22,1.3,.36,1) both; }
      @keyframes akk-unlock {
        0% { transform: scale(.82) translateY(14px); opacity: 0; }
        60% { transform: scale(1.04) translateY(-2px); opacity: 1; }
        100% { transform: scale(1) translateY(0); opacity: 1; }
      }
      .akk-lock-open { display: inline-block; transform-origin: 20% 80%; animation: akk-lock 800ms cubic-bezier(.22,1.3,.36,1) both; }
      @keyframes akk-lock { 0% { transform: rotate(-38deg) scale(.7); opacity: 0; } 55% { transform: rotate(10deg) scale(1.15); opacity: 1; } 100% { transform: rotate(0deg) scale(1); opacity: 1; } }
      .akk-petal { position: absolute; top: -6px; pointer-events: none; animation: akk-fall 1.6s ease-in both; }
      @keyframes akk-fall {
        0% { transform: translateY(0) rotate(0deg); opacity: 0; }
        15% { opacity: 1; }
        100% { transform: translateY(74px) rotate(160deg); opacity: 0; }
      }
      .akk-waiting { animation: akk-waiting 1.6s ease-in-out infinite; }
      @keyframes akk-waiting { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) {
        .akk-string, .akk-pop, .akk-sway, .akk-active-flower, .akk-ring,
        .akk-unlock, .akk-lock-open, .akk-petal, .akk-waiting {
          animation: none !important;
        }
        .akk-string { stroke-dashoffset: 0; }
        .akk-petal { display: none; }
      }
    `}</style>
  );
}
