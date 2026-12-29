"use client";

// Streak / XP / freeze pills with hand-drawn custom SVG icons
// (flame, star, snowflake — no emoji, no icon font).
// Values are exactly the real state passed in by the caller: a fresh
// learner starts at 0 / 0 / 0 and nothing here invents a head start.

export function FlameIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {/* outer flame */}
      <path
        d="M12 2.2c.6 3.1-.9 4.9-2.4 6.6C8.2 10.4 7 12 7 14.1A5.2 5.2 0 0 0 12.2 19.4 5.4 5.4 0 0 0 17.6 14c0-1.9-.8-3.4-1.7-4.9-.3 1-.9 1.8-1.8 2.3.3-3-.6-6.2-2.1-9.2Z"
        fill="#7a1e3a"
      />
      {/* inner flame */}
      <path
        d="M12.1 21.6a3.4 3.4 0 0 1-3.4-3.5c0-1.4.8-2.4 1.6-3.4.7-.9 1.4-1.8 1.7-3.1 1.2 1.2 3.5 3.3 3.5 6.3a3.4 3.4 0 0 1-3.4 3.7Z"
        fill="#f2b52e"
      />
    </svg>
  );
}

export function StarIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.4l-5.8 3 1.1-6.4L2.6 9.4l6.5-.9L12 2.6Z"
        fill="#7a4f00"
        stroke="#6b4500"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path d="M12 5.4l1.7 3.5L12 17.4l-1.7-8.5L12 5.4Z" fill="#ffebba" opacity="0.85" />
    </svg>
  );
}

export function SnowflakeIcon({ size = 18 }: { size?: number }) {
  // Six arms, each with two chevron branches, drawn as strokes.
  const arms = [0, 60, 120, 180, 240, 300];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g stroke="#154a75" strokeWidth="1.9" strokeLinecap="round" fill="none">
        {arms.map((deg) => (
          <g key={deg} transform={`rotate(${deg} 12 12)`}>
            <path d="M12 12V3.2" />
            <path d="M12 6.4 9.6 4.2" />
            <path d="M12 6.4l2.4-2.2" />
            <path d="M12 9.6 10.1 7.9" />
            <path d="M12 9.6l1.9-1.7" />
          </g>
        ))}
        <circle cx="12" cy="12" r="1.6" fill="#154a75" stroke="none" />
      </g>
    </svg>
  );
}

export function StatPills({ streak, xp, freeze }: { streak: number; xp: number; freeze: number }) {
  // Real passed state only, clamped for display sanity; 0 stays 0.
  const s = Math.max(0, Math.floor(streak) || 0);
  const x = Math.max(0, Math.floor(xp) || 0);
  const f = Math.max(0, Math.floor(freeze) || 0);
  // Text wraps instead of clipping: on a narrow phone each pill is
  // ~100px, so "12 day streak" must be free to break over two lines.
  const pill =
    "rounded-[20px] px-2 py-2 min-h-[48px] flex items-center justify-center gap-1.5 min-w-0 text-center";
  const icon = "shrink-0 inline-flex";
  const text = "min-w-0 [overflow-wrap:anywhere]";
  return (
    <div className="grid grid-cols-3 gap-2 w-full text-[13px] sm:text-[14px] font-bold leading-[1.35]">
      <span className={`${pill} bg-peach`} aria-label={`${s} day learning streak`}>
        <span className={icon}><FlameIcon /></span>
        <span className={text}>{s} days</span>
      </span>
      <span className={`${pill} bg-palegreen`} aria-label={`${x} experience points`}>
        <span className={icon}><StarIcon /></span>
        <span className={text}>{x} XP</span>
      </span>
      <span className={`${pill} bg-appvoice`} aria-label={`${f} streak freezes left`}>
        <span className={icon}><SnowflakeIcon /></span>
        <span className={text}>{f} freeze{f === 1 ? "" : "s"}</span>
      </span>
    </div>
  );
}
