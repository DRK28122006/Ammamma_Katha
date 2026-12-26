"use client";

import { useEffect, useState } from "react";

// Layered paper-puppet: jointed arms with visible joint discs, head tilt,
// mouth opens while voice plays, celebrate arms-up. Flat shapes, palette only.
export function Puppet({ mood = "idle", role = "ammamma", size = 120 }: {
  mood?: "idle" | "talking" | "listening" | "celebrate";
  role?: "ammamma" | "grandchild";
  size?: number;
}) {
  const main = role === "ammamma" ? "#7B2D26" : "#146B66";
  const accent = "#E9A13B";
  const armL = mood === "celebrate" ? -140 : mood === "talking" ? -35 : -15;
  const armR = mood === "celebrate" ? 140 : mood === "talking" ? 35 : 15;
  const tilt = mood === "listening" ? 5 : mood === "talking" ? -3 : 0;
  // Mouth syncs to real playing-audio amplitude (lib/audio.ts events).
  const [amp, setAmp] = useState(0);
  useEffect(() => {
    const onAmp = (e: Event) => setAmp((e as CustomEvent<number>).detail || 0);
    window.addEventListener("puppet-amplitude", onAmp);
    return () => window.removeEventListener("puppet-amplitude", onAmp);
  }, []);
  const mouthRy = mood === "talking" ? 1.6 + amp * 5 : 2.2;
  return (
    <svg width={size} height={size * 1.25} viewBox="0 0 120 150" role="img"
      aria-label={role === "ammamma" ? "Ammamma puppet" : "Grandchild puppet"}
      className={mood === "idle" ? "animate-[bob_3s_ease-in-out_infinite]" : ""}>
      <ellipse cx="60" cy="142" rx="34" ry="6" fill="#2E2118" opacity="0.12" />
      <path d="M32 148 L42 92 L78 92 L88 148 Z" fill={main} />
      <path d="M42 92 L78 92 L82 112 L38 112 Z" fill={accent} opacity="0.85" />
      <g style={{ transform: `rotate(${armL}deg)`, transformOrigin: "44px 96px", transition: "transform .4s" }}>
        <rect x="38" y="94" width="11" height="34" rx="5.5" fill={main} />
        <circle cx="43.5" cy="112" r="5" fill="#FFF6E3" stroke="#2E2118" strokeWidth="1.6" />
        <circle cx="43.5" cy="130" r="6" fill="#E8B98A" />
      </g>
      <g style={{ transform: `rotate(${armR}deg)`, transformOrigin: "76px 96px", transition: "transform .4s" }}>
        <rect x="71" y="94" width="11" height="34" rx="5.5" fill={main} />
        <circle cx="76.5" cy="112" r="5" fill="#FFF6E3" stroke="#2E2118" strokeWidth="1.6" />
        <circle cx="76.5" cy="130" r="6" fill="#E8B98A" />
      </g>
      <circle cx="44" cy="96" r="6" fill="#FFF6E3" stroke="#2E2118" strokeWidth="1.6" />
      <circle cx="76" cy="96" r="6" fill="#FFF6E3" stroke="#2E2118" strokeWidth="1.6" />
      <g style={{ transform: `rotate(${tilt}deg)`, transformOrigin: "60px 78px", transition: "transform .4s" }}>
        <circle cx="60" cy="56" r="27" fill="#E8B98A" />
        {role === "ammamma" ? (
          <>
            <path d="M33 54 a27 27 0 0 1 54 0 l0 -6 a27 20 0 0 0 -54 0 Z" fill="#D8D2C8" />
            <circle cx="60" cy="26" r="10" fill="#D8D2C8" />
            <circle cx="49" cy="56" r="8" fill="none" stroke="#2E2118" strokeWidth="2" />
            <circle cx="71" cy="56" r="8" fill="none" stroke="#2E2118" strokeWidth="2" />
            <line x1="57" y1="56" x2="63" y2="56" stroke="#2E2118" strokeWidth="2" />
            <circle cx="60" cy="44" r="3" fill="#B5442C" />
          </>
        ) : (
          <path d="M33 52 a27 27 0 0 1 54 0 l0 -8 a27 19 0 0 0 -54 0 Z" fill="#2E2118" />
        )}
        <circle cx="49" cy="56" r="2.6" fill="#2E2118" />
        <circle cx="71" cy="56" r="2.6" fill="#2E2118" />
        <ellipse cx="60" cy="70" rx="6" ry={mouthRy} fill="#7B2D26"
          style={{ transition: "all .07s" }} />
      </g>
    </svg>
  );
}
