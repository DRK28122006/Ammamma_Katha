"use client";

import { CartoonAvatar } from "../design/Identity";

// Real Figma avatar with mood motion (transform/opacity only): talking bobs
// with playback amplitude via CartoonAvatar, celebrate lifts, listening tilts.
export function Puppet({ mood = "idle", role = "ammamma", size = 120 }: {
  mood?: "idle" | "talking" | "listening" | "celebrate";
  role?: "ammamma" | "grandchild";
  size?: number;
}) {
  const transform =
    mood === "celebrate" ? "translateY(-8px) scale(1.05)" :
    mood === "listening" ? "rotate(3deg)" : undefined;
  return (
    <span className={mood === "idle" ? "inline-block animate-[bob_3s_ease-in-out_infinite]" : "inline-block"}
      style={{ transform, transition: "transform 300ms ease-out" }}>
      <CartoonAvatar role={role} size={size} talking={mood === "talking"} smile={mood === "celebrate"} />
    </span>
  );
}
