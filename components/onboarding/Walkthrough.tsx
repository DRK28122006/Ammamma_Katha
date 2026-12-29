"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CaretLeft, CaretRight, Check, Microphone, Play, Pause,
  ChatCircle, Heart, ShieldCheck, BookOpen, LockKey,
  ClockCountdown, PaperPlaneTilt, LinkSimple, SpeakerHigh,
  ArrowCounterClockwise,
} from "@phosphor-icons/react";
import { BorderBand, CartoonAvatar, JasmineBud, JasmineFlower } from "../design/Identity";
import { BilingualText } from "../design/BilingualText";
import {
  speakText, playBlob, pausePlayback, resumePlayback,
  stopPlayback, subscribePlayback, type PlaybackState,
} from "../../lib/audio";
import { useRecorder } from "../../lib/recorder";
import type { Role } from "../../lib/persistence";

/**
 * Interactive first-page walkthrough (v3): the user DOES each step.
 *
 *   intro promise (30s practice · nothing sent · skip anytime)
 *   -> whose phone is this? (two easy doors + a quiet AI link)
 *   -> branch by door, one action at a time, exact element ringed:
 *        talk : real mic -> hear own voice -> hear + translation
 *               -> lesson -> linking -> safety
 *        elder: real mic -> hear own voice -> hear + translation
 *               -> approve her story -> linking -> safety
 *        ai   : real mic -> hear own voice -> hear AI reply (labelled)
 *               -> lesson -> safety        (no linking needed)
 *
 * Rules held throughout: viewer's language first (BilingualText), no
 * grey dead buttons (a blocked Next is full colour and says why inside
 * the button; a completed step shows a full-colour check), Skip always
 * in the same place, Done/Next is what advances.
 */

export const WALKTHROUGH_STORAGE_KEY = "ak-walkthrough-seen-v1";
export function resetWalkthrough(storageKey: string = WALKTHROUGH_STORAGE_KEY) {
  try { localStorage.removeItem(storageKey); } catch { /* noop */ }
}

export type WalkthroughDoor = "talk" | "ai" | "elder";

export interface WalkthroughProps {
  storageKey?: string;
  forceOpen?: boolean;
  /** Fired when the walkthrough ends (finish or skip), with the chosen door if any. */
  onDone?: (door?: WalkthroughDoor) => void;
  /** Fired the moment a door is tapped, before the walkthrough ends. */
  onDoor?: (door: WalkthroughDoor) => void;
  onStepChange?: (step: { id: string }, index: number) => void;
  steps?: unknown;
}

type StepId = "intro" | "doors" | "mic" | "translation" | "lesson" | "approve" | "linking" | "safety";

function branchSteps(door: WalkthroughDoor | null): StepId[] {
  if (door === "elder") return ["intro", "doors", "mic", "translation", "approve", "linking", "safety"];
  if (door === "ai") return ["intro", "doors", "mic", "translation", "lesson", "safety"];
  return ["intro", "doors", "mic", "translation", "lesson", "linking", "safety"];
}

const STEP_COPY: Record<StepId, { en: string; te: string; bodyEn: string; bodyTe: string }> = {
  intro: {
    en: "Practice together", te: "కలిసి అభ్యాసం చేద్దాం",
    bodyEn: "Tap the real buttons.", bodyTe: "నిజమైన బటన్లు నొక్కండి.",
  },
  doors: {
    en: "Whose phone is this?", te: "ఇది ఎవరి ఫోన్?",
    bodyEn: "Tap one.", bodyTe: "ఒకటి నొక్కండి.",
  },
  mic: {
    en: "Tap mic, talk", te: "మైక్ నొక్కి మాట్లాడండి",
    bodyEn: "Nothing is sent.", bodyTe: "ఏమీ పంపబడదు.",
  },
  translation: {
    en: "Hear + read", te: "వినండి, చదవండి",
    bodyEn: "Written + translated.", bodyTe: "రాసి, అనువదించి వస్తుంది.",
  },
  lesson: {
    en: "One word, one lesson", te: "ఒక మాట, ఒక పాఠం",
    bodyEn: "What does deepam mean?", bodyTe: "దీపం అంటే ఏమిటి?",
  },
  approve: {
    en: "Her story, her choice", te: "ఆమె కథ, ఆమె నిర్ణయం",
    bodyEn: "Shared only if she says yes.", bodyTe: "అవును అంటేనే పంచుకుంటాం.",
  },
  linking: {
    en: "Link two phones", te: "రెండు ఫోన్‌లను కలపండి",
    bodyEn: "One code links both.", bodyTe: "ఒక కోడ్ రెండింటినీ కలుపుతుంది.",
  },
  safety: {
    en: "Only you two", te: "మీ ఇద్దరే",
    bodyEn: "Please read once.", bodyTe: "దయచేసి ఒకసారి చదవండి.",
  },
};

/** Ring + label on the exact next action. Nothing else is dimmed. */
function TapHere({ children, active, label = "Tap here" }: { children: React.ReactNode; active: boolean; label?: string }) {
  return (
    <div className={`relative rounded-[22px] ${active ? "ring-4 ring-golddeep/80 ring-offset-2 ring-offset-paper" : ""}`}>
      {active && (
        <span className="pointer-events-none absolute -top-3 left-4 z-10 whitespace-nowrap rounded-full bg-golddeep px-3 py-1 text-[13px] font-extrabold text-white shadow">
          {label} ↓
        </span>
      )}
      {children}
    </div>
  );
}

const OWN_KEY = "walkthrough-own";
const DEMO_KEY = "walkthrough-demo";
const HEAR_KEY = "walkthrough-translation";

export function Walkthrough({ storageKey = WALKTHROUGH_STORAGE_KEY, forceOpen = false, onDone, onDoor, onStepChange }: WalkthroughProps) {
  const [open, setOpen] = useState(false);
  const [booting, setBooting] = useState(true);
  const [index, setIndex] = useState(0);
  const [door, setDoor] = useState<WalkthroughDoor | null>(null);
  const [heardOwn, setHeardOwn] = useState(false);
  const [demoUsed, setDemoUsed] = useState(false);
  const [played, setPlayed] = useState(false);
  const [ttsFailed, setTtsFailed] = useState(false);
  const [micHearFailed, setMicHearFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [approved, setApproved] = useState<boolean | null>(null);
  const [linkAck, setLinkAck] = useState<"understand" | "later" | null>(null);
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const rec = useRecorder(25);
  const prevForce = useRef(false);

  const steps = useMemo(() => branchSteps(door), [door]);
  const stepId = steps[Math.min(index, steps.length - 1)];
  const last = index === steps.length - 1;
  const viewer: Role = door === "elder" ? "ammamma" : "grandchild";
  const copy = STEP_COPY[stepId];

  const resetAll = useCallback(() => {
    setIndex(0);
    setDoor(null);
    setHeardOwn(false);
    setDemoUsed(false);
    setPlayed(false);
    setTtsFailed(false);
    setMicHearFailed(false);
    setPicked(null);
    setApproved(null);
    setLinkAck(null);
    rec.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    setBooting(true);
    const t = setTimeout(() => setBooting(false), 2200);
    return () => clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (forceOpen && !prevForce.current) { resetAll(); setOpen(true); }
    prevForce.current = forceOpen;
    if (!forceOpen) {
      try { if (!localStorage.getItem(storageKey)) setOpen(true); } catch { setOpen(true); }
    }
  }, [forceOpen, storageKey, resetAll]);
  useEffect(() => subscribePlayback(setPb), []);
  // A step counts as heard only when its audio is actually playing on this
  // phone — a tap whose playback failed must not unlock Next as "heard".
  useEffect(() => {
    if (!pb?.playing) return;
    if (pb.key === OWN_KEY || pb.key === DEMO_KEY) setHeardOwn(true);
    if (pb.key === HEAR_KEY) { setPlayed(true); setTtsFailed(false); }
  }, [pb]);
  useEffect(() => { if (open) onStepChange?.({ id: stepId }, index); }, [open, index, stepId, onStepChange]);
  useEffect(() => () => stopPlayback(), []);

  const finish = useCallback(() => {
    stopPlayback();
    if (rec.state === "recording") rec.cancel();
    try { localStorage.setItem(storageKey, new Date().toISOString()); } catch { /* noop */ }
    setOpen(false);
    onDone?.(door ?? undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, onDone, door, rec.state]);

  function chooseDoor(next: WalkthroughDoor) {
    setDoor(next);
    onDoor?.(next);
  }

  const micDone = heardOwn || micHearFailed;
  const doneByStep: Record<StepId, boolean> = {
    intro: true,
    doors: door !== null,
    mic: micDone,
    translation: played || ttsFailed,
    lesson: picked === "Lamp",
    approve: approved !== null,
    linking: linkAck !== null,
    safety: true,
  };
  const canNext = doneByStep[stepId];

  const blockedReasonEn: Record<StepId, string> = {
    intro: "",
    doors: "↑ Tap one above",
    mic: rec.state === "recording"
      ? "↑ Tap DONE when finished"
      : rec.state === "review" || demoUsed
        ? "↑ Hear it first"
        : "↑ Tap the mic first",
    translation: "↑ Press Hear first",
    lesson: picked ? "↑ Try another answer" : "↑ Tap an answer",
    approve: "↑ Tap Yes or No",
    linking: "↑ Tap one button",
    safety: "",
  };
  const blockedReason: Record<StepId, string> = door === "elder" ? {
    intro: "", doors: "↑ ముందు ఒకటి నొక్కండి", mic: rec.state === "recording" ? "↑ మాట్లాడి DONE నొక్కండి" : rec.state === "review" ? "↑ ముందు మీ గొంతు వినండి" : "↑ ముందు మైక్ నొక్కి మాట్లాడండి",
    translation: "↑ ముందు వినండి నొక్కండి", lesson: "↑ ముందు జవాబు నొక్కండి", approve: "↑ ముందు అవును లేదా వద్దు నొక్కండి",
    linking: "↑ ముందు ఒక బటన్ నొక్కండి", safety: "",
  } : blockedReasonEn;
  const nextLabel =
    stepId === "intro" ? "Start"
    : stepId === "safety"
      ? door === "elder" ? "మాట్లాడటం మొదలుపెట్టండి"
        : door === "ai" ? "Start with AI Ammamma"
        : "Start talking"
    : door === "elder" ? "తర్వాత" : "Next";

  /* ---- Hear toggles: press plays, press again pauses, again resumes ---- */
  const isPlaying = (key: string) => pb?.key === key && pb.playing;
  const isPaused = (key: string) => pb?.key === key && !pb.playing;

  function toggleOwnVoice() {
    if (isPlaying(OWN_KEY)) { pausePlayback(); return; }
    if (isPaused(OWN_KEY)) { resumePlayback(); return; }
    if (!rec.review) return;
    void playBlob(OWN_KEY, rec.review.blob).then((ok) => {
      if (ok) setHeardOwn(true);
      else if (!isPlaying(OWN_KEY)) setMicHearFailed(true);
    });
  }
  function toggleDemoVoice() {
    if (isPlaying(DEMO_KEY)) { pausePlayback(); return; }
    if (isPaused(DEMO_KEY)) { resumePlayback(); return; }
    void speakText(DEMO_KEY, "Hello Ammamma, how are you? This is a demo note, not your voice.", "en-IN", 0.95)
      .then((ok) => { if (ok) setHeardOwn(true); else setMicHearFailed(true); });
  }
  function toggleHear() {
    if (isPlaying(HEAR_KEY)) { pausePlayback(); return; }
    if (isPaused(HEAR_KEY)) { resumePlayback(); return; }
    const elder = door === "elder";
    void speakText(
      HEAR_KEY,
      elder
        ? "నమస్కారం అమ్మమ్మా, మీరు ఎలా ఉన్నారు? సాయంత్రం కథ చెప్పండి."
        : "In the evening, lighting a lamp, Mother would tell us stories.",
      elder ? "te-IN" : "en-IN",
      0.95,
    ).then((ok) => { if (!ok) setTtsFailed(true); });
  }
  const hearLabel = (key: string, base: string, done: boolean) =>
    isPlaying(key) ? "Pause" : isPaused(key) ? "Hear again" : done ? `${base} again ✓` : base;

  if (!open) return null;
  if (booting) return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-paper" role="status" aria-label="Ammamma Katha is opening">
      <BorderBand />
      <div className="mx-auto flex min-h-[calc(100dvh-76px)] w-full max-w-[640px] items-center justify-center px-5">
        <div className="w-full max-w-[380px] rounded-[28px] border border-line/70 bg-white px-6 py-8 text-center shadow-sm">
          <div className="flex items-end justify-center gap-3" aria-hidden><CartoonAvatar role="ammamma" size={88} smile /><CartoonAvatar role="grandchild" size={70} smile /></div>
          <h1 className="mt-4 text-[32px] font-extrabold leading-[1.25] text-maroon">Ammamma Katha</h1>
          <p lang="te" className="text-[22px] font-extrabold leading-[1.45] text-ink">అమ్మమ్మ కథ</p>
          <div className="mx-auto mt-6 h-1.5 w-36 overflow-hidden rounded-full bg-line/60" aria-hidden>
            <div className="ak-boot-bar h-full w-1/2 rounded-full bg-maroon" />
          </div>
          <p className="mt-3 text-[15px] font-bold leading-[1.45] text-muted">Opening… · <span lang="te">తెరుస్తున్నాం…</span></p>
        </div>
      </div>
    </div>
  );

  // aria-modal must be true in practice: Tab cycles inside the practice
  // dialog only, never into the welcome doors hidden behind it.
  const trapTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const focusable = [...e.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input, textarea, [href], [tabindex]:not([tabindex="-1"])',
    )].filter((el) => el.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0];
    const lastEl = focusable[focusable.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (active === first || !e.currentTarget.contains(active))) {
      e.preventDefault(); lastEl.focus();
    } else if (!e.shiftKey && (active === lastEl || !e.currentTarget.contains(active))) {
      e.preventDefault(); first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-paper" role="dialog" aria-modal="true" onKeyDown={trapTab}
      aria-label={`Practice walkthrough, step ${index + 1} of ${steps.length}: ${copy.en}`}>
      <BorderBand />
      <div className="mx-auto flex min-h-[calc(100dvh-76px)] w-full max-w-[640px] flex-col px-4 pb-[calc(16px+var(--ak-safe-bottom,0px))] pt-3 sm:px-6">
        {/* Skip: same clean place on every step */}
        <div className="sticky top-0 z-20 -mx-1 flex items-center gap-2 bg-paper/95 px-1 py-1 backdrop-blur">
          <p className="min-w-0 flex-1 whitespace-nowrap text-[13px] font-extrabold uppercase tracking-wide text-golddeep sm:text-[15px]">
            {door === "elder" ? `అడుగు ${index + 1} / ${steps.length} · అభ్యాసం` : `Step ${index + 1} of ${steps.length} · Practice`}
          </p>
          <button type="button" onClick={finish}
            className="min-h-[56px] shrink-0 rounded-full bg-white px-4 text-[16px] font-extrabold text-maroon ring-2 ring-maroon/40 active:scale-95 sm:px-5 sm:text-[17px]">
            {door === "elder" ? <span lang="te">దాటవేయండి ✕</span> : door ? <>Skip ✕</> : <>Skip · <span lang="te">దాటవేయండి</span> ✕</>}
          </button>
        </div>
        <div className="mt-1 flex items-center justify-center gap-1.5" aria-hidden>
          {steps.map((s, i) => (
            <span key={s}>{i < index || (i === index && doneByStep[s]) ? <JasmineFlower size={22} /> : <JasmineBud size={22} />}</span>
          ))}
        </div>

        <div key={stepId} className={`ak-page-in mt-2 flex flex-1 flex-col ${stepId === "linking" || stepId === "safety" ? "justify-start" : "justify-center"}`}>
          <BilingualText viewer={viewer} center en={copy.en} te={copy.te}
            primaryClassName={`${stepId === "linking" || stepId === "lesson" || stepId === "safety" ? "text-[25px]" : "text-[29px]"} font-extrabold leading-[1.3] text-maroon`}
            secondaryClassName="text-[18px] font-extrabold leading-[1.45] text-forest" />
          <BilingualText viewer={viewer} center en={copy.bodyEn} te={copy.bodyTe} className="mx-auto mt-2 max-w-[500px]"
            primaryClassName="text-[17px] font-semibold leading-[1.45] text-ink"
            secondaryClassName="text-[14px] font-medium leading-[1.5] text-muted" />

          <div className={`flex flex-col gap-4 ${stepId === "linking" || stepId === "lesson" || stepId === "safety" ? "mt-4" : "mt-6"}`}>
            {stepId === "intro" && (
              <>
                <div className="flex items-end justify-center gap-3" aria-hidden>
                  <CartoonAvatar role="ammamma" size={84} smile /><CartoonAvatar role="grandchild" size={66} smile />
                </div>
                {[
                  { icon: ClockCountdown, en: "30 seconds", te: "30 సెకన్లు" },
                  { icon: PaperPlaneTilt, en: "Nothing sent", te: "ఏమీ పంపబడదు" },
                ].map((r) => (
                  <div key={r.en} className="flex items-center gap-3 rounded-[18px] bg-white px-4 py-3 ring-1 ring-line/60">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-forest text-white">
                      <r.icon size={24} weight="fill" aria-hidden />
                    </span>
                    <BilingualText en={r.en} te={r.te}
                      primaryClassName="text-[18px] font-extrabold leading-[1.4] text-ink"
                      secondaryClassName="text-[15px] font-semibold leading-[1.5] text-muted" />
                  </div>
                ))}
              </>
            )}

            {stepId === "doors" && (
              <>
                <div className="flex items-end justify-center gap-3" aria-hidden>
                  <CartoonAvatar role="ammamma" size={76} smile /><CartoonAvatar role="grandchild" size={60} smile />
                </div>
                <TapHere active={!door} label={door === "elder" ? "నొక్కండి · Tap one" : "Tap one · నొక్కండి"}>
                  <div className="flex flex-col gap-2.5 rounded-[22px] bg-white/60 p-2">
                    <button type="button" onClick={() => chooseDoor("talk")} aria-pressed={door === "talk"}
                      className={`flex min-h-[80px] items-center gap-3 rounded-[18px] bg-maroon px-4 py-3 text-left text-white active:scale-[0.98] ${door === "talk" ? "ring-4 ring-golddeep/80" : ""}`}>
                      <ChatCircle size={30} weight="fill" aria-hidden className="shrink-0" />
                      <span className="flex-1">
                        <span className="block text-[20px] font-extrabold leading-[1.35]">Talk to my Ammamma {door === "talk" ? "✓" : ""}</span>
                        <span className="block text-[15px] font-medium leading-[1.45] opacity-90">She's on another phone</span>
                      </span>
                    </button>
                    <button type="button" onClick={() => chooseDoor("elder")} aria-pressed={door === "elder"}
                      className={`flex min-h-[80px] items-center gap-3 rounded-[18px] border-[3px] border-forest bg-white px-4 py-3 text-left text-forest active:scale-[0.98] ${door === "elder" ? "ring-4 ring-golddeep/80" : ""}`}>
                      <Heart size={30} weight="fill" aria-hidden className="shrink-0" />
                      <span className="flex-1">
                        <span lang="te" className="block text-[22px] font-extrabold leading-[1.4]">నేను అమ్మమ్మను {door === "elder" ? "✓" : ""}</span>
                        <span className="block text-[15px] font-semibold leading-[1.5] text-muted">
                          <span lang="te">మీ గొంతుతో మాట్లాడండి</span>
                        </span>
                      </span>
                    </button>
                  </div>
                </TapHere>
                {/* AI stays a quiet link, never a third big door */}
                <button type="button" onClick={() => chooseDoor("ai")} aria-pressed={door === "ai"}
                  className={`mx-auto min-h-[64px] rounded-full px-4 py-2 text-center text-[16px] leading-[1.45] font-bold text-indigo underline underline-offset-4 active:scale-95 ${door === "ai" ? "bg-appvoice ring-2 ring-indigo" : ""}`}>
                  Try AI Ammamma — not a real person · <span lang="te">నిజమైన మనిషి కాదు</span> {door === "ai" ? "✓" : ""}
                </button>
              </>
            )}

            {stepId === "mic" && (
              <div className="rounded-[22px] bg-white px-4 py-5 text-center ring-1 ring-line/60">
                <BilingualText viewer={viewer} center
                  en={door === "elder" ? "Say hello" : "Say: “Hello Ammamma!”"}
                  te={door === "elder" ? "నమస్కారం చెప్పండి" : "“అమ్మమ్మా!” అని చెప్పండి"}
                  primaryClassName="text-[18px] font-extrabold leading-[1.45] text-ink"
                  secondaryClassName="text-[15px] font-semibold leading-[1.5] text-muted" />

                {(rec.state === "idle" || rec.state === "tooshort") && !demoUsed && (
                  <>
                    <div className="mt-4 flex justify-center">
                      <TapHere active label={door === "elder" ? "నొక్కండి · Tap mic" : "Tap mic · నొక్కండి"}>
                        <button type="button" onClick={() => { stopPlayback(); void rec.start(); }}
                          aria-label="Tap the mic and talk"
                          className="flex h-[112px] w-[112px] items-center justify-center rounded-full bg-maroon text-white shadow-lg shadow-maroon/25 active:scale-95">
                          <Microphone size={50} weight="fill" aria-hidden />
                        </button>
                      </TapHere>
                    </div>
                    <p className="mt-3 text-[16px] font-bold text-ink" role="status">
                      {rec.state === "tooshort" ? "Too short — try again." : "Only on this phone."}
                    </p>
                  </>
                )}

                {rec.state === "recording" && (
                  <>
                    <div className="mt-4 flex justify-center">
                      <TapHere active label={door === "elder" ? "పూర్తి · Tap DONE" : "Tap DONE · పూర్తి"}>
                        <button type="button" onClick={() => rec.stop()} aria-label="Done recording"
                          className="flex h-[112px] w-[112px] flex-col items-center justify-center rounded-full bg-forest text-white shadow-lg shadow-forest/25 active:scale-95">
                          <Check size={38} weight="bold" aria-hidden />
                          <span className="text-[16px] font-extrabold">DONE · 0:{String(rec.secs).padStart(2, "0")}</span>
                        </button>
                      </TapHere>
                    </div>
                    <div className="mt-3 flex h-6 items-end justify-center gap-1" aria-hidden>
                      {(rec.levels.length ? rec.levels : [0.2]).map((l, i) => (
                        <span key={i} className="w-1.5 rounded-full bg-maroon" style={{ height: `${6 + Math.round(l * 18)}px` }} />
                      ))}
                    </div>
                    <p className="mt-1 text-[16px] font-bold text-ink" role="status">Listening… tap DONE when finished.</p>
                  </>
                )}

                {rec.state === "review" && rec.review && (
                  <div className="mt-4 flex flex-col gap-2.5">
                    <TapHere active={!heardOwn} label={door === "elder" ? "వినండి · Hear" : "Hear · వినండి"}>
                      <button type="button" onClick={toggleOwnVoice} aria-label="Hear your own recorded voice"
                        className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-[18px] bg-maroon px-4 text-[19px] font-extrabold text-white active:scale-[0.98]">
                        {isPlaying(OWN_KEY) ? <Pause size={24} weight="fill" aria-hidden /> : <SpeakerHigh size={24} weight="fill" aria-hidden />}
                        {hearLabel(OWN_KEY, "Hear my voice", heardOwn)}
                      </button>
                    </TapHere>
                    <button type="button" onClick={() => { stopPlayback(); setHeardOwn(false); setMicHearFailed(false); rec.reset(); }}
                      className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-[18px] border-2 border-forest bg-white px-4 text-[17px] font-extrabold text-forest active:scale-[0.98]">
                      <ArrowCounterClockwise size={20} weight="bold" aria-hidden /> Record again
                    </button>
                    <p className="text-[15px] font-bold text-forest" role="status">
                      {heardOwn ? "✓ Your voice. Nothing sent."
                        : micHearFailed ? "No sound here — recording kept, nothing sent. Continue."
                        : "Tap Hear my voice."}
                    </p>
                  </div>
                )}

                {rec.state === "denied" && !demoUsed && (
                  <div className="mt-4 flex flex-col gap-2.5">
                    <p className="text-[16px] font-bold text-ink" role="status">
                      Mic unavailable. Practice with a labelled demo note.
                    </p>
                    <TapHere active label="Tap here">
                      <button type="button" onClick={() => { setDemoUsed(true); setHeardOwn(false); }}
                        className="min-h-[72px] w-full rounded-[18px] bg-maroon px-4 text-[18px] font-extrabold text-white active:scale-[0.98]">
                        Use demo note — not your voice
                      </button>
                    </TapHere>
                    <button type="button" onClick={() => { rec.reset(); void rec.start(); }}
                      className="min-h-[60px] w-full rounded-[18px] border-2 border-forest bg-white px-4 text-[17px] font-extrabold text-forest active:scale-[0.98]">
                      Try the mic again
                    </button>
                  </div>
                )}

                {demoUsed && (
                  <div className="mt-4 flex flex-col gap-2.5">
                    <p className="rounded-full bg-peach px-3 py-1.5 text-[15px] font-extrabold text-maroon" role="status">
                      DEMO note — sample voice, not yours ✓
                    </p>
                    <button type="button" onClick={toggleDemoVoice} aria-label="Hear the demo note"
                      className="flex min-h-[68px] w-full items-center justify-center gap-2 rounded-[18px] bg-maroon px-4 text-[18px] font-extrabold text-white active:scale-[0.98]">
                      {isPlaying(DEMO_KEY) ? <Pause size={24} weight="fill" aria-hidden /> : <Play size={24} weight="fill" aria-hidden />}
                      {hearLabel(DEMO_KEY, "Hear the demo note", false)}
                    </button>
                    <button type="button" onClick={() => { stopPlayback(); setDemoUsed(false); setMicHearFailed(false); rec.reset(); void rec.start(); }}
                      className="min-h-[60px] w-full rounded-[18px] border-2 border-forest bg-white px-4 text-[17px] font-extrabold text-forest active:scale-[0.98]">
                      Try my real mic instead
                    </button>
                  </div>
                )}
              </div>
            )}

            {stepId === "translation" && (
              <div className="rounded-[22px] border-2 border-maroon/30 border-l-[6px] border-l-maroon bg-white px-4 py-4">
                <div className="flex items-center gap-2.5">
                  <CartoonAvatar role={door === "elder" ? "grandchild" : "ammamma"} size={44} talking={isPlaying(HEAR_KEY)} />
                  <b className="text-[17px] text-maroon">
                    {door === "ai" ? "AI Ammamma · not a real person · sample"
                      : door === "elder" ? "మనవడు / మనవరాలు · sample"
                      : "Ammamma · sample note"}
                  </b>
                </div>
                {door === "elder" ? (
                  <>
                    <p className="mt-2 text-[18px] font-bold leading-[1.45]">“Hello Ammamma, how are you? Please tell a story in the evening.”</p>
                    <p lang="te" className="mt-1 text-[19px] font-extrabold leading-[1.55] text-forest">
                      “నమస్కారం అమ్మమ్మా, మీరు ఎలా ఉన్నారు? సాయంత్రం కథ చెప్పండి.”
                    </p>
                  </>
                ) : (
                  <>
                    <p lang="te" className="mt-2 text-[19px] font-bold leading-[1.55]">సాయంత్రం దీపం వెలిగించి, అమ్మ మాకు కథలు చెప్పేది.</p>
                    <p className="mt-1 text-[16px] font-semibold leading-[1.45]">
                      “In the evening, lighting a lamp, Mother would tell us stories.”
                    </p>
                  </>
                )}
                <div className="mt-3">
                  <TapHere active={!played} label={door === "elder" ? "వినండి · Hear" : "Hear · వినండి"}>
                    <button type="button" onClick={toggleHear} aria-label="Hear this note in the app voice"
                      className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-[18px] bg-maroon px-4 text-[19px] font-extrabold text-white active:scale-[0.98]">
                      {isPlaying(HEAR_KEY) ? <Pause size={24} weight="fill" aria-hidden /> : <Play size={24} weight="fill" aria-hidden />}
                      {hearLabel(HEAR_KEY, door === "elder" ? "వినండి · Hear" : "Hear", played)}
                    </button>
                  </TapHere>
                </div>
                <p className="mt-2 text-center text-[15px] font-bold text-muted" role="status">
                  {ttsFailed
                    ? "No sound here — reading is enough."
                    : isPlaying(HEAR_KEY) ? "Playing…"
                    : "App voice labelled. Her voice never copied."}
                </p>
              </div>
            )}

            {stepId === "lesson" && (
              <div className="rounded-[22px] bg-white px-4 py-4 ring-1 ring-line/60">
                <div className="flex items-center justify-center gap-3">
                  <CartoonAvatar role="ammamma" size={52} smile={picked === "Lamp"} />
                  <span lang="te" className="text-[40px] font-extrabold leading-[1.4] text-maroon">దీపం</span>
                  <span className="text-[15px] font-bold text-muted">deepam</span>
                </div>
                <div className="mt-4">
                  <TapHere active={picked !== "Lamp"} label={door === "elder" ? "నొక్కండి · Tap answer" : "Tap answer · నొక్కండి"}>
                    <div className="flex flex-col gap-2.5 rounded-[22px] bg-white/60 p-2" role="group" aria-label="Choose the meaning of deepam">
                      {["Book", "Lamp", "Door"].map((o) => {
                        const correct = o === "Lamp" && picked === "Lamp";
                        const wrong = picked === o && o !== "Lamp";
                        return (
                          <button key={o} type="button" onClick={() => setPicked(o)} aria-pressed={picked === o}
                            className={`min-h-[68px] w-full rounded-[18px] border-[3px] px-4 text-left text-[20px] font-extrabold active:scale-[0.99] ${correct ? "border-forest bg-forest text-white" : wrong ? "border-maroon bg-peach text-maroon ak-nudge" : "border-forest/50 bg-white text-ink"}`}>
                            {o} {correct ? "✓ Correct!" : wrong ? "· Try again" : ""}
                          </button>
                        );
                      })}
                    </div>
                  </TapHere>
                </div>
              </div>
            )}

            {stepId === "approve" && (
              <div className="rounded-[22px] bg-white px-4 py-4 ring-1 ring-line/60">
                <div className="flex items-center gap-2.5">
                  <BookOpen size={26} weight="fill" color="#7a1e3a" aria-hidden />
                  {door === "elder" ? <b lang="te" className="text-[18px] text-maroon">బాల్యం ఇల్లు · Sample chapter</b> : <b className="text-[18px] text-maroon">Sample chapter · <span lang="te">బాల్యం ఇల్లు</span></b>}
                </div>
                <BilingualText viewer={viewer} className="mt-2"
                  en="Share this story?"
                  te="ఈ కథ పంచుకోవాలా?"
                  primaryClassName="text-[19px] font-extrabold leading-[1.5]"
                  secondaryClassName="text-[16px] font-semibold leading-[1.5] text-muted" />
                <div className="mt-4">
                  <TapHere active={approved === null} label={door === "elder" ? "అవును/వద్దు · Tap Yes/No" : "Tap Yes/No · అవును/వద్దు"}>
                    <div className="flex gap-3 rounded-[22px] bg-white/60 p-1.5">
                      <button type="button" onClick={() => setApproved(true)} aria-pressed={approved === true}
                        className={`min-h-[80px] flex-1 rounded-[18px] bg-forest px-3 py-2 text-white active:scale-[0.98] ${approved === true ? "ring-4 ring-golddeep/80" : ""}`}>
                        <BilingualText viewer={viewer} center en="YES" te="అవును"
                          primaryClassName="text-[22px] font-extrabold leading-[1.35]"
                          secondaryClassName="text-[16px] font-bold leading-[1.45] opacity-90" />
                      </button>
                      <button type="button" onClick={() => setApproved(false)} aria-pressed={approved === false}
                        className={`min-h-[80px] flex-1 rounded-[18px] border-[3px] border-maroon bg-white px-3 py-2 text-maroon active:scale-[0.98] ${approved === false ? "ring-4 ring-golddeep/80" : ""}`}>
                        <BilingualText viewer={viewer} center en="NO" te="వద్దు"
                          primaryClassName="text-[22px] font-extrabold leading-[1.35]"
                          secondaryClassName="text-[16px] font-bold leading-[1.45] opacity-90" />
                      </button>
                    </div>
                  </TapHere>
                </div>
                {approved !== null && (
                  <BilingualText viewer={viewer} center className="mt-3"
                    en={approved ? "✓ Shared — she said yes" : "✓ Private, just you two"}
                    te={approved ? "✓ పంచుకున్నాం" : "✓ మీ ఇద్దరి మధ్యే"}
                    primaryClassName="text-[16px] font-extrabold leading-[1.5] text-forest"
                    secondaryClassName="text-[14px] font-semibold leading-[1.5] text-muted" />
                )}
              </div>
            )}

            {stepId === "linking" && (
              <div className="rounded-[22px] bg-white px-4 py-3 ring-1 ring-line/60">
                <div className="flex flex-col gap-2">
                  {(door === "elder"
                    ? [
                        { te: "1. ఫోన్లు కలపండి నొక్కండి", en: "Tap Connect phones" },
                        { te: "2. మనవడు కోడ్ తయారు చేస్తాడు", en: "Grandchild makes a code" },
                        { te: "3. ఆ కోడ్ మీ ఫోన్‌లో వేయండి", en: "Type it on your phone" },
                      ]
                    : [
                        { en: "1. Safety → Connect phones", te: "భద్రత → ఫోన్లు కలపండి" },
                        { en: "2. Make a code here", te: "ఇక్కడ కోడ్ తయారు చేయండి" },
                        { en: "3. Type it on her phone", te: "ఆమె ఫోన్‌లో వేయండి" },
                      ]
                  ).map((r) => (
                    <div key={r.en} className="flex items-center gap-3 rounded-[16px] bg-palegreen/60 px-3.5 py-2">
                      <LinkSimple size={22} weight="bold" color="#14523b" aria-hidden className="shrink-0" />
                      <BilingualText viewer={viewer} en={r.en} te={r.te}
                        primaryClassName="text-[17px] font-extrabold leading-[1.45] text-ink"
                        secondaryClassName="text-[14px] font-semibold leading-[1.5] text-muted" />
                    </div>
                  ))}
                </div>
                <BilingualText viewer={viewer} center className="mt-3"
                  en="Family can help. Later is fine."
                  te="కుటుంబం సహాయం చేయవచ్చు."
                  primaryClassName="text-[16px] font-bold leading-[1.5] text-ink"
                  secondaryClassName="text-[14px] font-semibold leading-[1.5] text-muted" />
                <div className="mt-3">
                  <TapHere active={linkAck === null} label={door === "elder" ? "నొక్కండి · Tap one" : "Tap one · నొక్కండి"}>
                    <div className="flex gap-3 rounded-[22px] bg-white/60 p-1.5">
                      <button type="button" onClick={() => setLinkAck("understand")} aria-pressed={linkAck === "understand"}
                        className={`min-h-[64px] flex-1 rounded-[18px] bg-forest px-3 py-2 text-white active:scale-[0.98] ${linkAck === "understand" ? "ring-4 ring-golddeep/80" : ""}`}>
                        <BilingualText viewer={viewer} center en={`Got it ${linkAck === "understand" ? "✓" : ""}`} te="అర్థమైంది"
                          primaryClassName="text-[18px] font-extrabold leading-[1.4]"
                          secondaryClassName="text-[15px] font-bold leading-[1.5] opacity-90" />
                      </button>
                      <button type="button" onClick={() => setLinkAck("later")} aria-pressed={linkAck === "later"}
                        className={`min-h-[64px] flex-1 rounded-[18px] border-[3px] border-forest bg-white px-3 py-2 text-forest active:scale-[0.98] ${linkAck === "later" ? "ring-4 ring-golddeep/80" : ""}`}>
                        <BilingualText viewer={viewer} center en={`Later ${linkAck === "later" ? "✓" : ""}`} te="తర్వాత చేస్తాను"
                          primaryClassName="text-[18px] font-extrabold leading-[1.4]"
                          secondaryClassName="text-[15px] font-bold leading-[1.5] opacity-90" />
                      </button>
                    </div>
                  </TapHere>
                </div>
              </div>
            )}

            {stepId === "safety" && (
              <div className="flex flex-col gap-2.5">
                {[
                  {
                    icon: LockKey,
                    en: "Only you two. No strangers.",
                    te: "మీ ఇద్దరే. అపరిచితులు లేరు.",
                  },
                  {
                    icon: ShieldCheck,
                    en: "Money/OTP asked? Ask family first. We never ask.",
                    te: "డబ్బు/OTP అడిగితే కుటుంబాన్ని అడగండి. మేము అడగము.",
                  },
                  {
                    icon: Heart,
                    en: "Her voice is hers — no copying. Voices labelled. Delete/export anytime.",
                    te: "ఆమె గొంతు ఆమెదే — కాపీ చేయము. ఎప్పుడైనా తుడిచేయవచ్చు.",
                  },
                ].map((r) => (
                  <div key={r.en} className="flex gap-3 rounded-[18px] bg-white px-4 py-3.5 ring-1 ring-line/60">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-maroon text-white">
                      <r.icon size={22} weight="fill" aria-hidden />
                    </span>
                    <BilingualText viewer={viewer} en={r.en} te={r.te}
                      primaryClassName="text-[17px] font-extrabold leading-[1.45] text-ink"
                      secondaryClassName="text-[15px] font-semibold leading-[1.55] text-muted" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer: Back left, Done/Next right and ringed when ready.
            A blocked Next is never grey — it says why, inside the button. */}
        <div className="sticky bottom-0 mt-4 flex items-stretch gap-2 bg-paper pb-1 pt-2">
          {index > 0 && (
            <button type="button" onClick={() => { stopPlayback(); setIndex(index - 1); }}
              className="flex min-h-[68px] items-center gap-1 rounded-[18px] border-[3px] border-forest bg-white px-4 text-[17px] font-extrabold text-forest active:scale-95">
              <CaretLeft size={18} weight="bold" aria-hidden /> {door === "elder" ? "వెనక్కి" : "Back"}
            </button>
          )}
          <button type="button" disabled={!canNext}
            onClick={() => { stopPlayback(); if (last) finish(); else setIndex(index + 1); }}
            aria-label={canNext ? nextLabel : blockedReason[stepId]}
            className={`flex min-h-[68px] flex-1 items-center justify-center gap-1.5 rounded-[18px] px-4 text-center text-[18px] font-extrabold leading-[1.35] ${
              canNext
                ? `${stepId === "safety" ? "bg-forest shadow-forest/25" : "bg-maroon shadow-maroon/25"} text-white shadow-lg ring-4 ring-golddeep/70 ring-offset-2 ring-offset-paper active:scale-[0.98]`
                : "bg-white text-maroon ring-[3px] ring-maroon"
            }`}>
            {canNext ? (
              <><Check size={20} weight="bold" aria-hidden /> {nextLabel} {!last && <CaretRight size={18} weight="bold" aria-hidden />}</>
            ) : (
              blockedReason[stepId]
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
