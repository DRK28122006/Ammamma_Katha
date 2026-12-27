"use client";

import { useEffect, useState } from "react";

/**
 * Original identity art for Ammamma Katha (27 Dec design handoff):
 * maroon/gold saree temple border + jasmine string band, cartoon avatars
 * (Ammamma: grey bun, glasses, maroon saree; grandchild: blue), and
 * jasmine flower / bud shapes for the word path. All inline SVG/CSS.
 */

export function JasmineFlower({ size = 22, open = true, className = "" }: {
  size?: number; open?: boolean; className?: string;
}) {
  if (!open) return <JasmineBud size={size} className={className} />;
  const petals = [0, 72, 144, 216, 288];
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden>
      {petals.map((deg) => (
        <ellipse key={deg} cx="20" cy="10.5" rx="6.4" ry="9.5" fill="#FFFDF6"
          stroke="#E3D3AE" strokeWidth="1.4"
          transform={`rotate(${deg} 20 20)`} />
      ))}
      <circle cx="20" cy="20" r="4.6" fill="#E9A13B" />
    </svg>
  );
}

export function JasmineBud({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden>
      <path d="M20 4 C27 12 29 20 26.5 28 C24.8 33.5 15.2 33.5 13.5 28 C11 20 13 12 20 4 Z"
        fill="#DCE8D2" stroke="#7FA36B" strokeWidth="1.6" />
      <path d="M20 8 C23.5 15 24 22 22.5 29" fill="none" stroke="#7FA36B" strokeWidth="1.4" />
      <path d="M13.5 29 C16 33 24 33 26.5 29 L24 35 L16 35 Z" fill="#4E7A3E" />
    </svg>
  );
}

/**
 * Saree temple border (maroon band, gold temple triangles) with a jasmine
 * string hanging below it. `dropKey` changing animates one flower dropping
 * onto the string (voice note sent, 600ms).
 */
export function BorderBand({ dropKey = 0, compact = false }: { dropKey?: number; compact?: boolean }) {
  const temples = Array.from({ length: 28 }, (_, i) => i);
  const jasmine = Array.from({ length: 18 }, (_, i) => i);
  return (
    <div className="relative shrink-0 select-none" aria-hidden>
      <svg className="block w-full" height={compact ? 30 : 38} viewBox="0 0 560 38" preserveAspectRatio="none">
        <rect x="0" y="0" width="560" height="22" fill="#7B2D26" />
        <rect x="0" y="0" width="560" height="3" fill="#C9962E" />
        <rect x="0" y="19" width="560" height="3" fill="#C9962E" />
        {temples.map((i) => (
          <g key={i} transform={`translate(${i * 20} 4)`}>
            <path d="M10 1 L16 12 L13.4 12 L13.4 15 L6.6 15 L6.6 12 L4 12 Z" fill="#E9A13B" />
            <circle cx="10" cy="8.6" r="1.7" fill="#7B2D26" />
          </g>
        ))}
        {/* jasmine string: sagging thread + hanging buds/flowers */}
        <path d="M0 24 Q 70 36 140 24 T 280 24 T 420 24 T 560 24" fill="none" stroke="#4E7A3E" strokeWidth="1.6" />
        {jasmine.map((i) => {
          const x = 16 + i * 31;
          const sag = 5.5 * Math.abs(Math.sin((x / 140) * Math.PI));
          const y = 25 + sag;
          return i % 3 === 1 ? (
            <g key={i} transform={`translate(${x - 7} ${y - 2}) scale(0.36)`}>
              {[0, 72, 144, 216, 288].map((deg) => (
                <ellipse key={deg} cx="20" cy="10.5" rx="6.4" ry="9.5" fill="#FFFDF6"
                  stroke="#E3D3AE" strokeWidth="2.4" transform={`rotate(${deg} 20 20)`} />
              ))}
              <circle cx="20" cy="20" r="4.6" fill="#E9A13B" />
            </g>
          ) : (
            <g key={i} transform={`translate(${x - 5} ${y - 1}) scale(0.28)`}>
              <path d="M20 4 C27 12 29 20 26.5 28 C24.8 33.5 15.2 33.5 13.5 28 C11 20 13 12 20 4 Z"
                fill="#FFFDF6" stroke="#C9B98A" strokeWidth="2.6" />
              <path d="M13.5 29 C16 33 24 33 26.5 29 L24 35 L16 35 Z" fill="#4E7A3E" />
            </g>
          );
        })}
      </svg>
      {dropKey > 0 && (
        <span key={dropKey} className="ak-flower-drop absolute left-1/2 top-0 -translate-x-1/2">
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
          <JasmineBud size={17} />
        </span>
      ))}
      <span>{label}</span>
    </span>
  );
}

/**
 * Original cartoon avatar. Mouth opens with real playback amplitude when
 * `talking`; `smile` for correct-answer / celebrate moments.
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
  const mouthRy = talking ? 1.4 + amp * 4.2 : smile ? 2.6 : 1.8;
  const ammamma = role === "ammamma";
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img"
      aria-label={ammamma ? "Ammamma" : "Grandchild"} className="shrink-0">
      <circle cx="50" cy="50" r="49" fill={ammamma ? "#FBE3C2" : "#D7E8F5"} />
      {/* shoulders / saree or shirt */}
      <path d="M14 100 C18 78 34 70 50 70 C66 70 82 78 86 100 Z" fill={ammamma ? "#7B2D26" : "#2F4B7C"} />
      {ammamma && <path d="M14 100 C20 82 34 73 48 71 L40 100 Z" fill="#C9962E" opacity="0.9" />}
      {ammamma && <path d="M62 72 C72 75 81 84 86 100 L74 100 C72 88 68 79 62 72Z" fill="#5C1F1A" />}
      {/* neck + face */}
      <rect x="44" y="60" width="12" height="12" rx="4" fill="#D99E67" />
      <ellipse cx="50" cy="44" rx="21" ry="23" fill="#E8B98A" />
      {ammamma ? (
        <>
          <circle cx="50" cy="18" r="9" fill="#D8D2C8" />
          <path d="M29 42 a21 23 0 0 1 42 0 l0 -7 a21 17 0 0 0 -42 0 Z" fill="#D8D2C8" />
          <circle cx="50" cy="33" r="2.8" fill="#B5442C" />
          <circle cx="41.5" cy="46" r="7" fill="none" stroke="#2E2118" strokeWidth="2" />
          <circle cx="58.5" cy="46" r="7" fill="none" stroke="#2E2118" strokeWidth="2" />
          <line x1="48.5" y1="46" x2="51.5" y2="46" stroke="#2E2118" strokeWidth="2" />
          <circle cx="29.5" cy="52" r="2.4" fill="#E9A13B" />
          <circle cx="70.5" cy="52" r="2.4" fill="#E9A13B" />
        </>
      ) : (
        <path d="M28.5 44 a21.5 23 0 0 1 43 0 c-3-7-9-10-21.5-10 C37.5 34 31.5 37 28.5 44 Z" fill="#2E2118" />
      )}
      <circle cx="41.5" cy="46" r="2.3" fill="#2E2118" />
      <circle cx="58.5" cy="46" r="2.3" fill="#2E2118" />
      {smile && !talking ? (
        <path d="M42 57 Q50 64 58 57" fill="none" stroke="#7B2D26" strokeWidth="2.6" strokeLinecap="round" />
      ) : (
        <ellipse cx="50" cy="58" rx="4.6" ry={mouthRy} fill="#7B2D26" style={{ transition: "all .07s" }} />
      )}
      <circle cx="36" cy="54" r="3.4" fill="#C65D7B" opacity="0.35" />
      <circle cx="64" cy="54" r="3.4" fill="#C65D7B" opacity="0.35" />
    </svg>
  );
}
