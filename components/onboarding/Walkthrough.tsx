"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CaretLeft, CaretRight, Check, X } from "@phosphor-icons/react";
import { JasmineBud, JasmineFlower } from "../design/Identity";

/**
 * First-run guided walkthrough: 5 steps, ~30 seconds, skippable.
 * welcome -> mic -> translation -> lesson -> Katha.
 *
 * - Shows once: localStorage flag (default "ak-walkthrough-seen-v1"),
 *   set on Skip, Done, or Esc. `forceOpen` replays it (e.g. Safety/Help).
 * - Spotlight: each step may name a `target` CSS selector; the matching
 *   element is ringed and the tooltip card sits next to it. If the target
 *   is not on screen, the card is centred — the tour never breaks.
 *   AppShell should tag real UI with data-tour="mic" | "translation" |
 *   "lesson" | "katha" and switch tabs in `onStepChange`.
 * - Reduced motion: honoured via matchMedia (no slide/fade) on top of the
 *   global prefers-reduced-motion rules in globals.css.
 */

export interface WalkthroughStep {
  id: "welcome" | "mic" | "translation" | "lesson" | "katha" | string;
  title: string;
  body: string;
  telugu?: string;
  /** CSS selector to spotlight, e.g. '[data-tour="mic"]'. */
  target?: string;
}

export const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: "welcome",
    title: "Welcome to Ammamma Katha",
    body: "Talk to Ammamma by voice note, learn her language from her own words, and keep her stories. This takes 30 seconds — skip any time.",
    telugu: "అమ్మమ్మ కథకు స్వాగతం",
  },
  {
    id: "mic",
    title: "Tap the mic, just talk",
    body: "No typing needed. Tap the mic, speak in your language, tap Done. Ammamma hears it in Telugu, in an app voice.",
    telugu: "మైక్ నొక్కి మాట్లాడండి",
    target: '[data-tour="mic"]',
  },
  {
    id: "translation",
    title: "Every note, translated",
    body: "Her Telugu voice note arrives with the words written out and translated into English, so nothing she says is lost.",
    telugu: "ప్రతి మాటకు అనువాదం",
    target: '[data-tour="translation"]',
  },
  {
    id: "lesson",
    title: "One word becomes a lesson",
    body: "Each note teaches one word from what she actually said — hear it, choose its meaning, say it back. One minute a day keeps the streak.",
    telugu: "ఒక మాట, ఒక పాఠం",
    target: '[data-tour="lesson"]',
  },
  {
    id: "katha",
    title: "Her words become her Katha",
    body: "Notes gather into story chapters — her childhood home, her food, her life — saved in her own voice for the family.",
    telugu: "ఆమె మాటలే ఆమె కథ",
    target: '[data-tour="katha"]',
  },
];

export const WALKTHROUGH_STORAGE_KEY = "ak-walkthrough-seen-v1";

/** Clear the seen flag so the walkthrough shows again next mount. */
export function resetWalkthrough(storageKey: string = WALKTHROUGH_STORAGE_KEY) {
  try { localStorage.removeItem(storageKey); } catch { /* noop */ }
}

export interface WalkthroughProps {
  steps?: WalkthroughStep[];
  storageKey?: string;
  /** Replay even if already seen (Help button). */
  forceOpen?: boolean;
  /** Called on Skip, Done, or Esc — after the seen flag is written. */
  onDone?: () => void;
  /** Fired as each step shows; AppShell can switch tabs so targets exist. */
  onStepChange?: (step: WalkthroughStep, index: number) => void;
}

interface Rect { top: number; left: number; width: number; height: number }

export function Walkthrough({
  steps = WALKTHROUGH_STEPS,
  storageKey = WALKTHROUGH_STORAGE_KEY,
  forceOpen = false,
  onDone,
  onStepChange,
}: WalkthroughProps) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (forceOpen) { setIndex(0); setOpen(true); return; }
    try {
      if (!localStorage.getItem(storageKey)) setOpen(true);
    } catch { setOpen(true); }
  }, [forceOpen, storageKey]);

  const finish = useCallback(() => {
    try { localStorage.setItem(storageKey, new Date().toISOString()); } catch { /* noop */ }
    setOpen(false);
    onDone?.();
  }, [storageKey, onDone]);

  // Spotlight target for the current step; recompute on resize/scroll.
  useEffect(() => {
    if (!open || !step) return;
    onStepChange?.(step, index);
    const measure = () => {
      if (!step.target) { setRect(null); return; }
      const el = document.querySelector(step.target);
      if (!el) { setRect(null); return; }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) { setRect(null); return; }
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    // Let AppShell switch tabs first, then measure.
    const t = setTimeout(measure, 60);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, index]);

  useEffect(() => {
    if (!open) return;
    nextRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") setIndex((i) => Math.min(i + 1, steps.length - 1));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish, steps.length]);

  if (!open || !step) return null;

  // Tooltip placement: below the spotlight if there is room, else above;
  // centred card when there is no target on screen.
  const cardWidth = Math.min(400, typeof window !== "undefined" ? window.innerWidth - 32 : 400);
  let cardStyle: React.CSSProperties;
  if (rect) {
    const below = rect.top + rect.height + 220 < window.innerHeight;
    cardStyle = {
      position: "fixed",
      width: cardWidth,
      left: Math.max(16, Math.min(rect.left + rect.width / 2 - cardWidth / 2, window.innerWidth - cardWidth - 16)),
      ...(below
        ? { top: rect.top + rect.height + 14 }
        : { bottom: window.innerHeight - rect.top + 14 }),
    };
  } else {
    cardStyle = {
      position: "fixed",
      width: cardWidth,
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)",
    };
  }

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true"
      aria-label={`Walkthrough, step ${index + 1} of ${steps.length}: ${step.title}`}>
      {/* Dim layer; with a spotlight, the cutout is a huge box-shadow ring. */}
      {rect ? (
        <div aria-hidden className="fixed rounded-[18px] border-[3px] border-white pointer-events-none"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: "0 0 0 9999px rgba(23, 35, 29, 0.62)",
            transition: reducedMotion ? "none" : "top 260ms ease, left 260ms ease, width 260ms ease, height 260ms ease",
          }} />
      ) : (
        <div aria-hidden className="absolute inset-0" style={{ background: "rgba(23, 35, 29, 0.62)" }} />
      )}

      <div style={cardStyle}
        className={`bg-white rounded-[22px] px-5 py-4 shadow-xl ${reducedMotion ? "" : "ak-fade-in"}`}
        key={step.id}>
        <div className="flex items-start gap-2">
          <p className="flex-1 text-[13px] font-extrabold text-golddeep leading-[1.42]">
            Step {index + 1} of {steps.length}
          </p>
          <button onClick={finish} aria-label="Skip walkthrough"
            className="w-11 h-11 -mt-2 -mr-2 rounded-full bg-paper flex items-center justify-center shrink-0">
            <X size={19} weight="bold" color="#17231d" aria-hidden />
          </button>
        </div>
        <h2 className="text-[23px] font-extrabold text-maroon leading-[1.42]">{step.title}</h2>
        {step.telugu && (
          <p lang="te" className="text-[16px] font-bold text-forest leading-[1.42]">{step.telugu}</p>
        )}
        <p className="text-[16px] font-medium text-ink leading-[1.42] mt-1">{step.body}</p>

        <div className="flex items-center justify-center gap-1.5 mt-3" aria-hidden>
          {steps.map((s, i) => (
            <span key={s.id} className={i === index && !reducedMotion ? "ak-bloom inline-block" : "inline-block"}>
              {i <= index ? <JasmineFlower size={20} /> : <JasmineBud size={20} />}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 mt-3">
          <button onClick={finish}
            className="text-muted font-bold text-[16px] leading-[1.28] underline min-h-[52px] px-2">
            Skip
          </button>
          <span className="flex-1" />
          {index > 0 && (
            <button onClick={() => setIndex(index - 1)}
              className="bg-white text-forest font-bold text-[16px] leading-[1.28] rounded-[18px] px-4 py-3 min-h-[52px] border-2 border-forest flex items-center gap-1">
              <CaretLeft size={18} weight="bold" aria-hidden /> Back
            </button>
          )}
          <button ref={nextRef}
            onClick={() => (last ? finish() : setIndex(index + 1))}
            className="bg-maroon text-white font-bold text-[17px] leading-[1.28] rounded-[18px] px-5 py-3 min-h-[52px] flex items-center gap-1">
            {last ? (
              <><Check size={19} weight="bold" aria-hidden /> Start talking</>
            ) : (
              <>Next <CaretRight size={18} weight="bold" aria-hidden /></>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
