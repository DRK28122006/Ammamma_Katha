"use client";

import { useEffect, useState } from "react";
import { CircleNotch, Pause, Play } from "@phosphor-icons/react";
import {
  claimPlayback, getPlaybackState, pausePlayback, resumePlayback, stopAllAudio, subscribePlayback,
  type PlaybackClaim, type PlaybackPhase, type PlaybackState,
} from "../../lib/audio";

/**
 * The one play/pause button for every voice note, lesson word and app-voice
 * line. It subscribes to the unified controller (lib/audio.ts), so at most
 * one button in the app shows pause/spinner at a time, and tapping another
 * button stops this one.
 *
 * Tap behaviour by phase for this button's key:
 *   idle    -> claim the slot synchronously, then call onPlay(claim)
 *   loading -> cancel the pending claim (a late fetch can never start)
 *   playing -> pause
 *   paused  -> resume
 *
 * onPlay receives the claim taken before any await, so fetch-then-play is
 * safe without extra bookkeeping:
 *
 *   <PlayButton playbackKey={`msg-${id}`} lang="te" onPlay={async (claim) => {
 *     const blob = await fetchTts(...);          // spinner shows meanwhile
 *     await claim.playBlob(blob);                // no-op if tapped off
 *   }} />
 *
 * Already-have-audio cases are one line: onPlay={(c) => c.playBlob(blob)}
 * or onPlay={(c) => c.speak(text, "te-IN")}. If onPlay throws/rejects while
 * its claim is still current, the claim is cancelled (back to idle).
 */

const LABELS = {
  en: {
    idle: "Play",
    loading: "Loading, tap to stop",
    playing: "Pause",
    paused: "Resume",
  },
  te: {
    idle: "వినండి",
    loading: "వస్తోంది, ఆపడానికి నొక్కండి",
    playing: "ఆపండి",
    paused: "కొనసాగించండి",
  },
} as const;

export interface PlayButtonProps {
  /** Unique key for this note/line, e.g. `msg-${id}`. Same key = same audio. */
  playbackKey: string;
  /** Called on tap from idle, with the playback slot already claimed. */
  onPlay: (claim: PlaybackClaim) => void | Promise<unknown>;
  /** Aria-label language. Default "en". */
  lang?: "en" | "te";
  /** What this plays, appended to the aria label, e.g. "Ammamma's voice note". */
  label?: string;
  /** Diameter in px. Clamped to a 56px minimum touch target. Default 56. */
  size?: number;
  /** Extra classes; appended last so bg/text colour can be overridden. */
  className?: string;
}

export function PlayButton({
  playbackKey, onPlay, lang = "en", label, size = 56, className = "",
}: PlayButtonProps) {
  const [pb, setPb] = useState<PlaybackState | null>(null);
  useEffect(() => subscribePlayback(setPb), []);

  const phase: PlaybackPhase = pb?.key === playbackKey ? pb.phase : "idle";
  const px = Math.max(56, size);
  const ariaLabel = label ? `${LABELS[lang][phase]}: ${label}` : LABELS[lang][phase];

  const onClick = () => {
    // Read the controller synchronously, not the rendered phase: a fast
    // second tap can land before React re-renders, and acting on the
    // stale "idle" would claim again and re-run onPlay (double fetch)
    // instead of toggling the pending claim off.
    const now = getPlaybackState();
    const livePhase: PlaybackPhase = now?.key === playbackKey ? now.phase : "idle";
    if (livePhase === "playing") { pausePlayback(); return; }
    if (livePhase === "paused") { resumePlayback(); return; }
    if (livePhase === "loading") { stopAllAudio(); return; }
    // Claim BEFORE onPlay runs, so any await inside it is covered: a stop,
    // a second tap, or another button starting makes this claim stale and
    // the late audio is dropped by the controller.
    const claim = claimPlayback(playbackKey);
    try {
      // Synchronous start keeps the tap's user-activation for immediate play.
      void Promise.resolve(onPlay(claim)).catch(() => claim.cancel());
    } catch {
      claim.cancel();
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={phase === "playing"}
      data-phase={phase}
      style={{ width: px, height: px, minWidth: 56, minHeight: 56 }}
      className={
        "shrink-0 rounded-full bg-maroon text-white flex items-center justify-center " +
        "transition hover:opacity-90 active:scale-95 " +
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/60 " +
        className
      }
    >
      {phase === "loading" ? (
        <CircleNotch size={24} weight="bold" aria-hidden className="motion-safe:animate-spin" />
      ) : phase === "playing" ? (
        <Pause size={22} weight="fill" aria-hidden />
      ) : (
        <Play size={22} weight="fill" aria-hidden />
      )}
    </button>
  );
}

export default PlayButton;
