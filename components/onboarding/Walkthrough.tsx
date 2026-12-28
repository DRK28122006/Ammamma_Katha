"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CaretLeft, CaretRight, Check, X, Microphone, Play, Pause,
  ChatCircle, Robot, Heart, ShieldCheck, BookOpen, LockKey,
} from "@phosphor-icons/react";
import { BorderBand, CartoonAvatar, JasmineBud, JasmineFlower } from "../design/Identity";
import { speakText, stopPlayback, subscribePlayback, type PlaybackState } from "../../lib/audio";

/**
 * Interactive first-page walkthrough: the user DOES each step.
 * 1 choose who you are (doors) -> 2 tap mic, demo note -> 3 play
 * translation -> 4 answer lesson choice -> 5 approve a story ->
 * 6 safety promise. Advances only after the real action; Skip always.
 * The exact element to tap is ringed + labelled "Tap here"; the rest
 * of the card dims. Big Telugu + English throughout.
 */

export const WALKTHROUGH_STORAGE_KEY = "ak-walkthrough-seen-v1";
export function resetWalkthrough(storageKey: string = WALKTHROUGH_STORAGE_KEY) {
  try { localStorage.removeItem(storageKey); } catch { /* noop */ }
}

export type WalkthroughDoor = "talk" | "ai" | "elder";

export interface WalkthroughProps {
  storageKey?: string;
  forceOpen?: boolean;
  onDone?: (door?: WalkthroughDoor) => void;
  onStepChange?: (step: { id: string }, index: number) => void;
  steps?: unknown;
}

const STEPS = [
  { id: "doors", title: "Who are you?", telugu: "మీరు ఎవరు?", body: "Tap your door. This phone will remember you." },
  { id: "mic", title: "Tap the mic, just talk", telugu: "మైక్ నొక్కి మాట్లాడండి", body: "No typing needed. Try it — tap the mic, say hello, tap Done." },
  { id: "translation", title: "Every note, translated", telugu: "ప్రతి మాటకు అనువాదం", body: "Her Telugu arrives written out and translated. Press play to hear the app voice." },
  { id: "lesson", title: "One word becomes a lesson", telugu: "ఒక మాట, ఒక పాఠం", body: "From her actual words. What does దీపం (deepam) mean? Tap the answer." },
  { id: "approve", title: "Her words become her Katha", telugu: "ఆమె మాటలే ఆమె కథ", body: "Stories are shared only if Ammamma says yes. Try it — either answer is safe." },
  { id: "safety", title: "Safe, only you two", telugu: "భద్రంగా, మీ ఇద్దరే", body: "Private pair, no strangers, no voice cloning. If anyone asks for money or an OTP, ask family first." },
] as const;

function TapHere({ children, active, label = "Tap here", className = "" }: { children: React.ReactNode; active: boolean; label?: string; className?: string }) {
  return (
    <div className={`relative rounded-[20px] transition ${className} ${active ? "ring-4 ring-golddeep/70 ring-offset-2 ring-offset-paper" : "opacity-45"}`}>
      {active && (
        <span className="absolute -top-3 left-4 z-10 rounded-full bg-golddeep px-3 py-1 text-[14px] font-extrabold text-white shadow">
          {label} ↓
        </span>
      )}
      {children}
    </div>
  );
}

export function Walkthrough({ storageKey = WALKTHROUGH_STORAGE_KEY, forceOpen = false, onDone, onStepChange }: WalkthroughProps) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [door, setDoor] = useState<WalkthroughDoor | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [noteDone, setNoteDone] = useState(false);
  const [played, setPlayed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [approved, setApproved] = useState<boolean | null>(null);
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  useEffect(() => {
    if (forceOpen) { setIndex(0); setOpen(true); return; }
    try { if (!localStorage.getItem(storageKey)) setOpen(true); } catch { setOpen(true); }
  }, [forceOpen, storageKey]);
  useEffect(() => subscribePlayback(setPb), []);
  useEffect(() => { if (open) onStepChange?.({ id: step.id }, index); }, [open, index, step.id, onStepChange]);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); stopPlayback(); }, []);

  const finish = useCallback((chosen?: WalkthroughDoor) => {
    try { localStorage.setItem(storageKey, new Date().toISOString()); } catch { /* noop */ }
    setOpen(false);
    onDone?.(chosen ?? door ?? undefined);
  }, [storageKey, onDone, door]);

  const done: boolean[] = [
    door !== null,
    noteDone,
    played,
    picked === "Lamp",
    approved !== null,
    true,
  ];
  const canNext = done[index];

  function startDemoNote() {
    setRecording(true); setRecSecs(0); setNoteDone(false);
    timer.current = setInterval(() => setRecSecs((s) => Math.min(25, s + 1)), 1000);
  }
  function stopDemoNote() {
    if (timer.current) clearInterval(timer.current);
    setRecording(false); setNoteDone(true);
  }
  async function playTranslation() {
    setPlayed(true);
    await speakText("walkthrough-translation", "In the evening, lighting a lamp, Mother would tell us stories.", "en-IN", 0.95).catch(() => undefined);
  }

  if (!open) return null;
  const playing = pb?.key === "walkthrough-translation" && pb.playing;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-paper" role="dialog" aria-modal="true"
      aria-label={`Interactive walkthrough, step ${index + 1} of ${STEPS.length}: ${step.title}`}>
      <BorderBand />
      <div className="mx-auto flex min-h-[calc(100dvh-58px)] w-full max-w-[640px] flex-col px-4 pb-[calc(16px+var(--ak-safe-bottom,0px))] pt-3 sm:px-6">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-[15px] font-extrabold uppercase tracking-wide text-golddeep">
            Step {index + 1} of {STEPS.length} · Try it yourself
          </p>
          <button onClick={() => finish()} className="min-h-[56px] rounded-full bg-white px-5 text-[17px] font-extrabold text-muted ring-1 ring-line active:scale-95">
            Skip ✕
          </button>
        </div>
        <div className="mt-1 flex items-center justify-center gap-1.5" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s.id}>{i < index || (i === index && done[i] && i < STEPS.length - 1) ? <JasmineFlower size={22} /> : <JasmineBud size={22} />}</span>
          ))}
        </div>

        <div key={step.id} className="ak-page-in mt-3 flex flex-1 flex-col justify-center">
          <h2 className="text-center text-[29px] font-extrabold leading-[1.3] text-maroon">{step.title}</h2>
          <p lang="te" className="text-center text-[23px] font-extrabold leading-[1.35] text-forest">{step.telugu}</p>
          <p className="mx-auto mt-1.5 max-w-[480px] text-center text-[17px] font-medium leading-[1.45] text-ink">{step.body}</p>

          <div className="mt-5 flex flex-col gap-3">
            {step.id === "doors" && (
              <>
                <div className="flex items-end justify-center gap-3" aria-hidden>
                  <CartoonAvatar role="ammamma" size={76} smile /><CartoonAvatar role="grandchild" size={60} smile />
                </div>
                <TapHere active={!door}>
                  <div className="flex flex-col gap-2.5 rounded-[20px] bg-white/60 p-2">
                    {([
                      { id: "talk" as const, icon: ChatCircle, cls: "bg-maroon text-white", t: "Talk to Ammamma · అమ్మమ్మతో మాట్లాడండి", s: "Your real Ammamma, by voice note" },
                      { id: "ai" as const, icon: Robot, cls: "bg-white text-indigo border-2 border-indigo", t: "AI Ammamma · నిజమైన మనిషి కాదు", s: "Not a real person. Chat with an AI grandmother" },
                      { id: "elder" as const, icon: Heart, cls: "bg-white text-forest border-2 border-forest", t: "I am Ammamma · నేను అమ్మమ్మను", s: "మీ గొంతుతో మాట్లాడండి · Speak in your own voice" },
                    ]).map((d) => (
                      <button key={d.id} onClick={() => setDoor(d.id)} aria-pressed={door === d.id}
                        className={`flex min-h-[72px] items-center gap-3 rounded-[18px] px-4 py-3 text-left active:scale-[0.98] ${d.cls} ${door === d.id ? "ring-4 ring-golddeep/70" : ""}`}>
                        <d.icon size={28} weight="fill" aria-hidden className="shrink-0" />
                        <span><span className="block text-[19px] font-extrabold leading-[1.3]">{d.t} {door === d.id ? "✓" : ""}</span>
                        <span className="block text-[15px] font-medium leading-[1.4] opacity-90">{d.s}</span></span>
                      </button>
                    ))}
                  </div>
                </TapHere>
              </>
            )}

            {step.id === "mic" && (
              <div className="rounded-[22px] bg-white px-4 py-5 text-center ring-1 ring-line/60">
                <p className="text-[17px] font-bold text-muted">{door === "elder" ? "మనవడికి చెప్పండి · Tell your grandson" : "Say: “Hello Ammamma, how are you?”"}</p>
                <div className="mt-4 flex justify-center">
                  <TapHere active={!noteDone} label={recording ? "Tap Done" : "Tap the mic"}>
                    {recording ? (
                      <button onClick={stopDemoNote} aria-label="Done recording demo note"
                        className="flex h-[104px] w-[104px] flex-col items-center justify-center rounded-full bg-forest text-white shadow-lg active:scale-95">
                        <Check size={36} weight="bold" aria-hidden /><span className="text-[15px] font-extrabold">DONE · 0:{String(recSecs).padStart(2, "0")}</span>
                      </button>
                    ) : (
                      <button onClick={startDemoNote} aria-label="Tap the mic and speak a demo note"
                        className="flex h-[104px] w-[104px] items-center justify-center rounded-full bg-maroon text-white shadow-lg shadow-maroon/25 active:scale-95">
                        <Microphone size={46} weight="fill" aria-hidden />
                      </button>
                    )}
                  </TapHere>
                </div>
                <p className="mt-3 text-[17px] font-bold" role="status">
                  {recording ? "Listening… speak now, then tap DONE" : noteDone ? "✓ Demo note ready — that is all it takes" : "Tap the mic to try"}
                </p>
              </div>
            )}

            {step.id === "translation" && (
              <div className="rounded-[22px] border-2 border-maroon/30 border-l-[6px] border-l-maroon bg-white px-4 py-4">
                <div className="flex items-center gap-2.5">
                  <CartoonAvatar role="ammamma" size={44} talking={playing} />
                  <b className="text-[17px] text-maroon">Ammamma · Her voice · Telugu</b>
                </div>
                <p lang="te" className="mt-2 text-[19px] font-bold leading-[1.45]">సాయంత్రం దీపం వెలిగించి, అమ్మ మాకు కథలు చెప్పేది.</p>
                <p className="mt-1 text-[16px] font-semibold leading-[1.45]">Translation: “In the evening, lighting a lamp, Mother would tell us stories.”</p>
                <div className="mt-3">
                  <TapHere active={!played} label="Press play">
                    <button onClick={() => void playTranslation()} aria-label="Play the translation in app voice"
                      className="flex min-h-[64px] w-full items-center justify-center gap-2 rounded-[18px] bg-indigo px-4 text-[18px] font-extrabold text-white active:scale-[0.98]">
                      {playing ? <Pause size={22} weight="fill" aria-hidden /> : <Play size={22} weight="fill" aria-hidden />}
                      App voice · English {played ? "✓" : ""}
                    </button>
                  </TapHere>
                </div>
                <p className="mt-2 text-center text-[15px] font-bold text-muted">Real voice and app voice are always labelled. No voice cloning.</p>
              </div>
            )}

            {step.id === "lesson" && (
              <div className="rounded-[22px] bg-white px-4 py-4 ring-1 ring-line/60">
                <div className="flex items-center justify-center gap-3">
                  <CartoonAvatar role="ammamma" size={52} smile={picked === "Lamp"} />
                  <span lang="te" className="text-[40px] font-extrabold leading-[1.3] text-maroon">దీపం</span>
                  <span className="text-[15px] font-bold text-muted">deepam</span>
                </div>
                <div className="mt-4"><TapHere active={picked !== "Lamp"} label="Tap an answer">
                <div className="flex flex-col gap-2.5 rounded-[20px] bg-white/60 p-2" role="group" aria-label="Choose the meaning of deepam">
                  {["Book", "Lamp", "Door"].map((o) => {
                    const correct = o === "Lamp" && picked === "Lamp";
                    const wrong = picked === o && o !== "Lamp";
                    return (
                        <button key={o} onClick={() => setPicked(o)} aria-pressed={picked === o}
                          className={`min-h-[64px] w-full rounded-[18px] border-2 px-4 text-left text-[20px] font-bold active:scale-[0.99] ${correct ? "border-forest bg-palegreen" : wrong ? "border-maroon bg-peach ak-nudge" : "border-line bg-white"}`}>
                          {o} {correct ? "✓ Correct!" : wrong ? "· Not this one, try again" : ""}
                        </button>
                    );
                  })}
                </div></TapHere></div>
                <p className="mt-2 text-center text-[15px] font-medium text-muted">Hear → Choose → Repeat → Reply. Streak is for learning, never for calling.</p>
              </div>
            )}

            {step.id === "approve" && (
              <div className="rounded-[22px] bg-white px-4 py-4 ring-1 ring-line/60">
                <div className="flex items-center gap-2.5">
                  <BookOpen size={26} weight="fill" color="#7a1e3a" aria-hidden />
                  <b className="text-[18px] text-maroon">Sample chapter · Childhood Home</b>
                </div>
                <p lang="te" className="mt-2 text-[19px] font-bold leading-[1.45]">ఈ కథను అందరితో పంచుకోవాలా?</p>
                <p className="text-[16px] font-medium text-muted">Shall we share this story? Only Ammamma decides.</p>
                <div className="mt-4"><TapHere active={approved === null} label="Tap yes or no">
                <div className="flex gap-3 rounded-[20px] bg-white/60 p-1.5">
                    <button onClick={() => setApproved(true)} aria-pressed={approved === true}
                      className={`min-h-[68px] flex-1 rounded-[18px] px-4 text-[20px] font-extrabold text-white active:scale-[0.98] ${approved === true ? "bg-forest ring-4 ring-golddeep/70" : "bg-forest"}`} lang="te">
                      అవును · YES
                    </button>
                    <button onClick={() => setApproved(false)} aria-pressed={approved === false}
                      className={`min-h-[68px] flex-1 rounded-[18px] border-2 border-forest bg-white px-4 text-[20px] font-extrabold text-forest active:scale-[0.98] ${approved === false ? "ring-4 ring-golddeep/70" : ""}`} lang="te">
                      వద్దు · NO
                    </button>
                </div></TapHere></div>
                {approved !== null && (
                  <p className="mt-3 text-center text-[15px] font-bold text-forest" role="status">
                    {approved ? "✓ Shared — only because Ammamma said yes" : "✓ Kept private between you two"}
                  </p>
                )}
              </div>
            )}

            {step.id === "safety" && (
              <div className="flex flex-col gap-2.5">
                {[
                  { icon: LockKey, t: "Only you two", s: "Private pair. No strangers, no public feed." },
                  { icon: ShieldCheck, t: "జాగ్రత్త · Careful", s: "Money or OTP asked? Ask family first. We will never ask." },
                  { icon: Heart, t: "Her voice stays hers", s: "Real voice labelled, app voice labelled, no cloning. Delete or export anytime." },
                ].map((r) => (
                  <div key={r.t} className="flex gap-3 rounded-[18px] bg-white px-4 py-3.5 ring-1 ring-line/60">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-maroon text-white"><r.icon size={21} weight="fill" aria-hidden /></span>
                    <span><b className="block text-[18px]">{r.t}</b><span className="block text-[16px] font-medium leading-[1.42] text-muted">{r.s}</span></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 mt-4 flex items-center gap-2 bg-paper pb-1 pt-2">
          {index > 0 && (
            <button onClick={() => setIndex(index - 1)} className="flex min-h-[64px] items-center gap-1 rounded-[18px] border-2 border-forest bg-white px-5 text-[18px] font-extrabold text-forest active:scale-95">
              <CaretLeft size={18} weight="bold" aria-hidden /> Back
            </button>
          )}
          <span className="flex-1 text-center text-[15px] font-bold text-muted" role="status">
            {canNext ? "✓ Done" : "Do the step above to continue"}
          </span>
          <button disabled={!canNext}
            onClick={() => (last ? finish() : setIndex(index + 1))}
            className={`flex min-h-[64px] items-center gap-1 rounded-[18px] px-6 text-[18px] font-extrabold active:scale-95 ${canNext ? "bg-maroon text-white shadow-lg shadow-maroon/25" : "border-2 border-line bg-white text-muted opacity-50"}`}>
            {last ? <><Check size={19} weight="bold" aria-hidden /> Start talking</> : <>Next <CaretRight size={18} weight="bold" aria-hidden /></>}
          </button>
        </div>
      </div>
    </div>
  );
}
