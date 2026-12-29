"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X, Play, Pause, Microphone, PaperPlaneTilt, SpeakerHigh, Check } from "@phosphor-icons/react";
import type { LessonData, Message, Role } from "../../lib/persistence";
import { dayKey } from "../../lib/persistence";
import { BorderBand, CartoonAvatar, JasmineFlower } from "../design/Identity";
import { StarIcon } from "./StatPills";
import { useRecorder } from "../../lib/recorder";
import { getAudio, playBlob, speakText, subscribePlayback, pausePlayback, resumePlayback, stopPlayback, type PlaybackState } from "../../lib/audio";
import { apiSpeak, apiTranscribe } from "../../lib/api";
import { base64ToBlob } from "../../lib/audio";
import { extForMime } from "../../lib/recorder";

// 1-minute lesson machine: Hear -> Choose -> Repeat -> Reply (mirrored
// for the elder, who learns English; Telugu stays primary in her UI and
// she never sees XP pressure).
//
// Choose is Duolingo-style: tap to SELECT, tap CHECK, verdict sheet
// slides into the sticky footer (feedback next to the thumb that tapped)
// and the tapped option recolours in place. A wrong check gently
// eliminates that one option; elimination is LIMITED to two wrong
// checks — then the answer is revealed and locked instead of letting
// the learner brute-force the last option. A correct check locks every
// option: no "another try" after correct.
//
// XP is split 5/5/5/5 (Hear/Choose/Repeat/Reply), max 20, idempotent:
// each slice is awarded once at its best value (re-taps, re-records,
// close/reopen resume never double-count), skipping a step earns 0 for
// that slice, and a same-day ledger per role+lesson means repeating a
// finished lesson only tops up the delta not yet earned today — no
// farming by replaying or by skipping to the end.
// onComplete keeps its existing first argument; the XP delta earned by
// THIS completion rides as a second argument (existing callers that
// ignore it still compile and run — AppShell should award that delta,
// clamped 0..20, instead of a flat +20).
const XP_SPLIT = { hear: 5, choose: 5, repeat: 5, reply: 5 } as const;
const XP_MAX = 20;
const MAX_WRONG_CHECKS = 2;

type Step = 1 | 2 | 3 | 4;
type ChoosePhase = "selecting" | "verdict-correct" | "verdict-wrong" | "revealed";
type XpSlices = { hear: number; choose: number; repeat: number; reply: number };
type GradeKind = "pass" | "close" | "retry";

interface SavedProgress {
  step: Step;
  selected: string | null;
  eliminated: string[];
  wrongChecks: number;
  choosePhase: ChoosePhase;
  xp: XpSlices;
  repeatAttempted: boolean;
  // Legacy shape (pre-v3): { step, picked }.
  picked?: string | null;
}

const STEP_NAMES = [
  { en: "Hear", te: "వినండి" },
  { en: "Choose", te: "ఎంచుకోండి" },
  { en: "Repeat", te: "మీరు చెప్పండి" },
  { en: "Reply", te: "జవాబు చెప్పండి" },
] as const;

const TITLES = {
  elder: ["ఈ పదం వినండి", "ఈ పదం అర్థం ఏమిటి?", "మీరు చెప్పండి", "మనవడికి జవాబు చెప్పండి"],
  grandchild: ["Hear", "Meaning?", "Say it", "Reply"],
} as const;

export function LessonTab({ lesson, role, sourceMsg, live, onComplete, onClose }: {
  lesson: LessonData;
  role: Role;
  sourceMsg?: Message | null;
  live: boolean | null;
  onComplete: (reply: { blob: Blob | null; dur: number } | null, xpEarned: number) => void;
  onClose: () => void;
}) {
  const elder = role === "ammamma";
  const progressKey = `ak-lesson-progress-${role}-${lesson.id}`;
  // Ledger is per role+WORD+day, not per lesson id: the same word arriving
  // again under a new lesson/message id cannot be farmed for fresh XP today.
  const ledgerKey = `ak-lesson-xp-${role}-word-${lesson.learnLang}-${lesson.word.trim().toLowerCase()}-${dayKey(new Date())}`;
  const legacyLedgerKey = `ak-lesson-xp-${role}-${lesson.id}-${dayKey(new Date())}`;

  const options = useMemo(() => {
    const deduped = [...new Set(lesson.options.map((o) => o.trim()).filter(Boolean))];
    if (!deduped.some((o) => o.toLowerCase() === lesson.correct.toLowerCase())) deduped.push(lesson.correct);
    // Deterministic shuffle: same order on resume/re-render, no reshuffle farm.
    const arr = [...deduped];
    let seed = 0; for (const ch of lesson.id + lesson.word) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    for (let i = arr.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) >>> 0; const j = seed % (i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }, [lesson.id, lesson.word, lesson.options, lesson.correct]);

  const [initial] = useState<{ progress: SavedProgress; prevAwarded: number }>(() => {
    const fresh: SavedProgress = {
      step: 1, selected: null, eliminated: [], wrongChecks: 0,
      choosePhase: "selecting", xp: { hear: 0, choose: 0, repeat: 0, reply: 0 },
      repeatAttempted: false,
    };
    let prevAwarded = 0;
    try {
      prevAwarded = Math.min(XP_MAX, Math.max(0,
        Number(localStorage.getItem(ledgerKey)) || 0,
        Number(localStorage.getItem(legacyLedgerKey)) || 0));
      const raw = JSON.parse(localStorage.getItem(progressKey) ?? "null") as Partial<SavedProgress> | null;
      if (!raw) return { progress: fresh, prevAwarded };
      const step = ([1, 2, 3, 4].includes(raw.step as number) ? raw.step : 1) as Step;
      const inOptions = (v: unknown): v is string =>
        typeof v === "string" && options.some((o) => o.toLowerCase() === v.toLowerCase());
      const xp: XpSlices = {
        hear: Math.min(XP_SPLIT.hear, Math.max(0, raw.xp?.hear ?? (step > 1 ? XP_SPLIT.hear : 0))),
        choose: Math.min(XP_SPLIT.choose, Math.max(0, raw.xp?.choose ?? 0)),
        repeat: Math.min(XP_SPLIT.repeat, Math.max(0, raw.xp?.repeat ?? 0)),
        reply: 0, // reply slice only lands at finish
      };
      // Legacy resume: a correct pick was already locked in.
      if (raw.picked && raw.picked.toLowerCase() === lesson.correct.toLowerCase() && !raw.choosePhase) {
        return {
          prevAwarded,
          progress: {
            ...fresh, step, selected: raw.picked, choosePhase: "verdict-correct",
            xp: { ...xp, choose: XP_SPLIT.choose },
          },
        };
      }
      const choosePhase: ChoosePhase =
        raw.choosePhase && ["selecting", "verdict-correct", "verdict-wrong", "revealed"].includes(raw.choosePhase)
          ? raw.choosePhase : "selecting";
      return {
        prevAwarded,
        progress: {
          step,
          selected: inOptions(raw.selected) ? raw.selected : null,
          eliminated: Array.isArray(raw.eliminated) ? raw.eliminated.filter(inOptions) : [],
          wrongChecks: Math.min(MAX_WRONG_CHECKS, Math.max(0, Math.floor(raw.wrongChecks ?? 0))),
          choosePhase,
          xp,
          repeatAttempted: Boolean(raw.repeatAttempted) || step > 3,
        },
      };
    } catch {
      return { progress: fresh, prevAwarded };
    }
  });

  const [step, setStep] = useState<Step>(initial.progress.step);
  const [selected, setSelected] = useState<string | null>(initial.progress.selected);
  const [eliminated, setEliminated] = useState<string[]>(initial.progress.eliminated);
  const [wrongChecks, setWrongChecks] = useState(initial.progress.wrongChecks);
  const [choosePhase, setChoosePhase] = useState<ChoosePhase>(initial.progress.choosePhase);
  const [chooseSkipped, setChooseSkipped] = useState(false);
  const [xp, setXp] = useState<XpSlices>(initial.progress.xp);
  const [repeatAttempted, setRepeatAttempted] = useState(initial.progress.repeatAttempted);
  const [grade, setGrade] = useState<{ kind: GradeKind; msg: string } | null>(null);
  const [grading, setGrading] = useState(false);
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const [hearState, setHearState] = useState<"idle" | "loading" | "playing" | "paused">("idle");
  const [hearError, setHearError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  // Real voice is claimed only after the actual recording blob is found
  // on this device; an audioId whose blob is missing (other phone, cleared
  // storage) falls back to labelled app voice in hear() and in the label.
  const [realVoice, setRealVoice] = useState(false);
  useEffect(() => {
    let liveCheck = true;
    if (!sourceMsg?.audioId || sourceMsg.isSample) { setRealVoice(false); return; }
    void getAudio(sourceMsg.audioId)
      .then((blob) => { if (liveCheck) setRealVoice(!!blob && blob.size > 0); })
      .catch(() => { if (liveCheck) setRealVoice(false); });
    return () => { liveCheck = false; };
  }, [sourceMsg?.audioId, sourceMsg?.isSample]);
  const repeat = useRecorder(10);
  const reply = useRecorder(25);

  const hearKey = "lesson-hear";
  const hearTokenRef = useRef(0);
  const hearAbortRef = useRef<AbortController | null>(null);
  const hearBlobRef = useRef<{ key: string; blob: Blob } | null>(null);
  const finishedRef = useRef(false);
  const gradeTokenRef = useRef(0);
  const verdictBtnRef = useRef<HTMLButtonElement | null>(null);

  const chooseLocked = choosePhase === "verdict-correct" || choosePhase === "revealed";
  const isCorrect = choosePhase === "verdict-correct";
  const earned = Math.min(XP_MAX, xp.hear + xp.choose + xp.repeat + xp.reply);
  const deltaFor = (total: number) => Math.max(0, Math.min(XP_MAX, total) - initial.prevAwarded);
  const hearPlaying = pb?.key === hearKey && pb.playing;

  // Award a slice once, at its best value — never additive on re-taps.
  const award = (slice: keyof XpSlices, amount: number) =>
    setXp((prev) => (prev[slice] >= amount ? prev : { ...prev, [slice]: Math.min(XP_SPLIT[slice], amount) }));

  // Close saves progress; reopening resumes the machine where it stopped,
  // with slices already earned kept (not re-earnable).
  useEffect(() => {
    if (finishedRef.current) return;
    try {
      const saved: SavedProgress = { step, selected, eliminated, wrongChecks, choosePhase, xp, repeatAttempted };
      localStorage.setItem(progressKey, JSON.stringify(saved));
    } catch { /* noop */ }
  }, [progressKey, step, selected, eliminated, wrongChecks, choosePhase, xp, repeatAttempted]);

  useEffect(() => subscribePlayback(setPb), []);
  useEffect(() => () => { hearTokenRef.current++; hearAbortRef.current?.abort(); stopPlayback(); }, []);

  // Keep the Hear toggle honest with the shared playback manager.
  // Hear XP lands only when audio is really playing — a failed load or a
  // cancelled fetch earns nothing.
  useEffect(() => {
    if (pb?.key === hearKey && pb.playing) award("hear", XP_SPLIT.hear);
    if (pb?.key === hearKey) setHearState(pb.playing ? "playing" : "paused");
    else setHearState((s) => (s === "playing" || s === "paused" ? "idle" : s));
  }, [pb]);

  // Verdict sheet: move focus to its action so keyboard/AT users land on
  // the feedback, without scrolling the options away.
  useEffect(() => {
    if (step === 2 && choosePhase !== "selecting") verdictBtnRef.current?.focus({ preventScroll: true });
  }, [step, choosePhase]);

  function cancelHear() {
    hearTokenRef.current++;
    hearAbortRef.current?.abort();
    hearAbortRef.current = null;
    stopPlayback();
    setHearState("idle");
  }

  async function hear() {
    // Toggle: loading -> stop/cancel, playing -> pause, paused -> resume.
    if (hearState === "loading") { cancelHear(); return; }
    if (hearState === "playing") { pausePlayback(); return; }
    if (hearState === "paused") { resumePlayback(); return; }
    const token = ++hearTokenRef.current;
    const abort = new AbortController();
    hearAbortRef.current = abort;
    setHearState("loading");
    setHearError(null);
    const cacheKey = `${lesson.id}:${sourceMsg?.audioId ?? "app"}`;
    try {
      let blob = hearBlobRef.current?.key === cacheKey ? hearBlobRef.current.blob : null;
      // Real clip first: the source voice note that taught this word.
      if (!blob && sourceMsg?.audioId) blob = await getAudio(sourceMsg.audioId).catch(() => null);
      if (token !== hearTokenRef.current) return; // stopped while loading
      // Else labelled app voice: Bulbul when live, speechSynthesis in demo.
      // live === false means demo confirmed — don't burn a speak call.
      if (!blob && live !== false) {
        const lang = lesson.learnLang === "telugu" ? "te-IN" : "en-IN";
        const res = await apiSpeak(`${lesson.word}. ${lesson.word}.`, lang, "teacher", abort.signal).catch(() => null);
        if (token !== hearTokenRef.current) return;
        if (res?.ok && res.data.audioBase64) blob = base64ToBlob(res.data.audioBase64);
      }
      if (token !== hearTokenRef.current) return;
      if (blob) {
        hearBlobRef.current = { key: cacheKey, blob }; // replay is free
        setHearState("playing");
        const playedOk = await playBlob(hearKey, blob);
        if (!playedOk && token === hearTokenRef.current) {
          setHearError(elder
            ? "గొంతు రాలేదు. పదం చదివి ముందుకు వెళ్లండి."
            : "Audio could not play here — read the word and continue.");
        }
      } else {
        const lang = lesson.learnLang === "telugu" ? "te-IN" : "en-IN";
        setHearState("playing");
        const ok = await speakText(hearKey, `${lesson.word}. ${lesson.word}.`, lang, 0.62);
        if (!ok && token === hearTokenRef.current) {
          setHearError(elder
            ? "గొంతు రాలేదు. పదం చదివి ముందుకు వెళ్లండి."
            : "Audio could not play here — read the word and continue.");
        }
      }
    } finally {
      if (token === hearTokenRef.current) {
        hearAbortRef.current = null;
        setHearState((s) => (s === "loading" || s === "playing" ? "idle" : s));
      }
    }
  }

  function checkChoice() {
    if (!selected || choosePhase !== "selecting") return;
    if (selected.toLowerCase() === lesson.correct.toLowerCase()) {
      award("choose", wrongChecks === 0 ? XP_SPLIT.choose : 2);
      setChoosePhase("verdict-correct"); // locks every option
      return;
    }
    const nextWrong = wrongChecks + 1;
    const nextEliminated = [...new Set([...eliminated, selected])];
    setWrongChecks(nextWrong);
    setEliminated(nextEliminated);
    const remaining = options.filter((o) => !nextEliminated.includes(o));
    if (nextWrong >= MAX_WRONG_CHECKS || remaining.length <= 1) {
      // Limited elimination reached: reveal gently and lock, 0 choose XP.
      setChoosePhase("revealed");
    } else {
      setChoosePhase("verdict-wrong");
    }
  }

  function skipChoice() {
    if (choosePhase !== "selecting") return;
    setChooseSkipped(true);
    setSelected(null);
    setChoosePhase("revealed"); // answer shown, choose slice stays 0
  }

  async function gradeRepeat() {
    if (!repeat.review || grading) return;
    const token = ++gradeTokenRef.current;
    const review = repeat.review;
    setGrading(true);
    const blob = review.blob;
    const lang = lesson.learnLang === "telugu" ? "te-IN" : "en-IN";
    const res = await apiTranscribe(blob, lang, `repeat.${extForMime(blob.type)}`).catch(() => null);
    if (token !== gradeTokenRef.current) return; // re-recorded meanwhile: stale verdict dropped
    setGrading(false);
    setRepeatAttempted(true);
    const heardRaw = (res?.data.transcript ?? "").trim();
    const heard = heardRaw.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
    const target = lesson.word.toLowerCase();
    const translit = (lesson.transliteration ?? "").toLowerCase();
    // Word-boundary match for the roman spelling, so a longer unrelated
    // word containing it as a substring cannot pass.
    const translitHit = !!translit && new RegExp(`(^| )${translit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`).test(heard);
    let kind: GradeKind;
    let msg: string;
    if (res && !res.demo && res.ok) {
      if (heard.includes(target) || translitHit) {
        kind = "pass";
        msg = elder ? "బాగుంది! సరిగ్గా చెప్పారు." : `Great — heard “${heardRaw}”.`;
      } else if (heard && (heard.startsWith(target.slice(0, 2)) || (translit && heard.startsWith(translit.slice(0, 3))))) {
        kind = "close";
        msg = elder
          ? `దగ్గరగా ఉంది: “${heardRaw}”`
          : `Close — heard “${heardRaw}”.`;
      } else {
        kind = "retry";
        msg = heardRaw
          ? (elder ? `వినిపించింది: “${heardRaw}”. మళ్లీ ప్రయత్నించండి.` : `Heard “${heardRaw}” — try again.`)
          : (elder ? "పరవాలేదు, మళ్లీ ప్రయత్నించండి." : "Could not hear that — try again.");
      }
    } else {
      // No live listening (demo / credits / offline): speaking practice
      // counts, but it is NOT a pronunciation verdict and is labelled so.
      kind = review.dur >= 1 ? "close" : "retry";
      msg = kind === "close"
        ? (elder
            ? "అభ్యాసం అయింది. ఇది ఉచ్చారణ తీర్పు కాదు."
            : "Practice done — not a pronunciation verdict.")
        : (elder ? "పరవాలేదు, మళ్లీ ప్రయత్నించండి." : "Try again — a little longer.");
    }
    award("repeat", kind === "pass" ? XP_SPLIT.repeat : kind === "close" ? 2 : 0);
    setGrade({ kind, msg });
  }

  function goStep(next: Step) {
    cancelHear();
    setStep(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }

  function finish(withReply: boolean) {
    if (finishedRef.current) return; // double-tap cannot double-award
    finishedRef.current = true;
    setFinished(true);
    cancelHear();
    const total = Math.min(XP_MAX, earned + (withReply ? XP_SPLIT.reply : 0));
    const delta = deltaFor(total);
    try {
      localStorage.setItem(ledgerKey, String(Math.max(initial.prevAwarded, total)));
      localStorage.setItem(legacyLedgerKey, String(Math.max(initial.prevAwarded, total)));
      localStorage.removeItem(progressKey);
    } catch { /* noop */ }
    onComplete(
      withReply && reply.review ? { blob: reply.review.blob, dur: reply.review.dur } : null,
      delta,
    );
  }

  // Elder: Telugu primary, small English gloss. Grandchild: English only.
  const label = (te: string, en: string) => elder ? (
    <span lang="te" className="text-[19px] font-extrabold leading-[1.35] [overflow-wrap:anywhere]">{te}</span>
  ) : (
    <span className="[overflow-wrap:anywhere]">{en}</span>
  );

  const primaryBtn =
    "w-full bg-forest text-white font-bold text-[18px] leading-[1.35] rounded-[18px] px-4 py-3 min-h-[56px] flex items-center justify-center gap-2 shadow-lg shadow-forest/25 active:scale-[0.99] disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon disabled:ring-2 disabled:ring-golddeep/60 disabled:shadow-none whitespace-normal text-center";
  const secondaryBtn =
    "w-full bg-white text-forest font-bold text-[17px] leading-[1.35] rounded-[18px] px-4 py-3 min-h-[56px] flex items-center justify-center gap-2 border-2 border-forest whitespace-normal text-center disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon disabled:border-golddeep/60";

  const recorderUi = (
    rec: ReturnType<typeof useRecorder>,
    opts: { bigLabel: string; doneLabel: string; onStart?: () => void },
  ) => (
    <div className="text-center flex flex-col items-center justify-start w-full min-w-0">
      {rec.state === "recording" ? (
        <>
          <div className="relative w-[72px] h-[72px] mx-auto flex items-center justify-center mb-2">
            <span aria-hidden className="ak-rec-ring absolute inset-0 rounded-full border-4 border-maroon/50"
              style={{ transform: `scale(${1 + (rec.levels[rec.levels.length - 1] ?? 0) * 0.45})` }} />
            <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center"><Microphone size={24} weight="fill" /></span>
          </div>
          <div className="flex items-center justify-center gap-[3px] h-9 max-w-full overflow-hidden" aria-hidden>
            {(rec.levels.length ? rec.levels : [0.2]).map((l, i) => (
              <span key={i} className="w-[3.5px] rounded-full bg-maroon inline-block shrink-0" style={{ height: 6 + l * 28 }} />
            ))}
          </div>
          <div className="text-maroon font-extrabold text-[20px] mt-2">0:{String(rec.secs).padStart(2, "0")}</div>
          <button type="button" onClick={rec.stop}
            className="mt-4 bg-maroon text-white font-bold text-[18px] leading-[1.35] rounded-[18px] px-8 py-3 min-h-[56px] whitespace-normal">
            {opts.doneLabel}
          </button>
          <button type="button" onClick={rec.cancel} className="block mx-auto text-muted font-semibold mt-2 underline min-h-[48px] px-3">
            {elder ? "ఆపండి" : "Cancel"}
          </button>
        </>
      ) : rec.state === "review" && rec.review ? (
        <>
          <button type="button"
            onClick={() => {
              if (pb?.key === "lesson-review" && pb.playing) stopPlayback();
              else void playBlob("lesson-review", rec.review!.blob);
            }}
            aria-label={pb?.key === "lesson-review" && pb.playing ? "Stop playback" : "Play it back"}
            className="inline-flex items-center justify-center gap-2 font-bold text-maroon min-h-[56px] px-3 whitespace-normal text-center">
            <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center shrink-0">
              {pb?.key === "lesson-review" && pb.playing ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
            </span>
            <span lang={elder ? "te" : "en"} className="leading-[1.4]">
              {pb?.key === "lesson-review" && pb.playing
                ? (elder ? "ఆపండి" : "Stop")
                : (elder ? "వినండి" : "Play back")} · 0:{String(rec.review.dur).padStart(2, "0")}
            </span>
          </button>
          <button type="button" onClick={() => { cancelHear(); opts.onStart?.(); void rec.start(); }}
            className="block mx-auto text-forest font-bold underline min-h-[56px] px-3 whitespace-normal">
            {elder ? "మళ్లీ చెప్పండి" : "Re-record"}
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => { cancelHear(); opts.onStart?.(); void rec.start(); }} aria-label={opts.bigLabel}
            className="w-[112px] h-[112px] rounded-full bg-maroon text-white inline-flex items-center justify-center shrink-0">
            <Microphone size={48} weight="fill" />
          </button>
          <p className="font-extrabold text-[18px] leading-[1.5] mt-3 [overflow-wrap:anywhere]" lang={elder ? "te" : "en"}>{opts.bigLabel}</p>
          {rec.state === "tooshort" && (
            <p className="text-maroon font-bold text-[16px] leading-[1.5] mt-2" role="status">{elder ? "చాలా చిన్నది, మళ్లీ ప్రయత్నించండి" : "Too short — try again."}</p>
          )}
          {rec.state === "denied" && (
            <p className="text-maroon font-bold text-[16px] mt-2 leading-[1.5]" role="status">
              {elder ? "మైక్ అనుమతి లేదు. దాటవేయవచ్చు." : "Mic is off — allow it, or skip."}
            </p>
          )}
        </>
      )}
    </div>
  );

  const pairEn = lesson.learnLang === "telugu" ? lesson.meaning : lesson.word;
  const pairTe = lesson.learnLang === "telugu" ? lesson.word : lesson.meaning;
  const verdict = step === 2 && choosePhase !== "selecting" ? (
    <div key={choosePhase} className="ak-page-in flex flex-col gap-3" role="status">
      <p className={`font-extrabold text-[19px] leading-[1.5] [overflow-wrap:anywhere] ${choosePhase === "verdict-wrong" ? "text-maroon" : "text-forest"}`}
        lang={elder ? "te" : "en"}>
        {choosePhase === "verdict-correct" && (
          elder
            ? `సరైనది! ${pairTe} = ${pairEn}`
            : `Correct! ${pairEn} = ${pairTe}`
        )}
        {choosePhase === "verdict-wrong" && (
          elder
            ? "అది కాదు, పరవాలేదు. ఇంకోటి ఎంచుకోండి."
            : "Not that one — pick another."
        )}
        {choosePhase === "revealed" && (
          elder
            ? `${chooseSkipped ? "పరవాలేదు. " : ""}${pairTe} = ${pairEn}`
            : `${chooseSkipped ? "No problem. " : "Good try. "}${pairEn} = ${pairTe}`
        )}
      </p>
      {!elder && choosePhase === "verdict-correct" && xp.choose > 0 && (
        <p className="inline-flex items-center gap-1 font-extrabold text-[15px] text-[#7a4f00]">
          <StarIcon size={16} /> +{xp.choose} XP
        </p>
      )}
      {choosePhase === "verdict-wrong" ? (
        <button type="button" ref={verdictBtnRef} className={primaryBtn}
          onClick={() => { setSelected(null); setChoosePhase("selecting"); }}>
          {label("మళ్లీ ప్రయత్నించండి", "Try again")}
        </button>
      ) : (
        <button type="button" ref={verdictBtnRef} className={primaryBtn} onClick={() => goStep(3)}>
          {label("తర్వాత", "Continue")}
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className="min-h-full bg-paper flex flex-col" role="dialog" aria-modal="true"
      aria-label={elder ? "పాఠం · Lesson" : "Lesson"}
      onKeyDown={(e) => {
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
      }}>
      <BorderBand compact />
      {/* Sticky header: close, ONE progress indicator, XP (grandchild only). */}
      <div className="sticky top-0 z-20 bg-paper/95 backdrop-blur shrink-0">
        <div className="ak-col px-4 sm:px-5 pt-2 pb-2.5 flex items-center gap-3">
          <button type="button" onClick={() => { cancelHear(); onClose(); }}
            aria-label={elder ? "పాఠం మూయండి, పురోగతి ఉంటుంది" : "Close lesson, progress is saved"}
            className="w-12 h-12 rounded-[24px] bg-white flex items-center justify-center shrink-0">
            <X size={22} weight="bold" color="#17231d" />
          </button>
          <div className="flex-1 min-w-0 flex items-center gap-1.5" role="progressbar"
            aria-valuemin={0} aria-valuemax={4} aria-valuenow={step - 1}
            aria-label={elder
              ? `దశ ${step} / 4: ${STEP_NAMES[step - 1].te}`
              : `Step ${step} of 4: ${STEP_NAMES[step - 1].en}`}>
            {[1, 2, 3, 4].map((s) => (
              <span key={s} aria-hidden className="flex-1 h-2.5 rounded-full bg-line/50 overflow-hidden min-w-0">
                <span className="block h-full rounded-full bg-forest transition-all duration-300"
                  style={{ width: s < step ? "100%" : s === step ? "50%" : "0%" }} />
              </span>
            ))}
          </div>
          {elder ? (
            <span className="w-12 shrink-0" aria-hidden />
          ) : (
            <b className="text-[#7a4f00] text-[15px] font-extrabold inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
              aria-label={`${earned} of ${XP_MAX} experience points earned in this lesson`}>
              <StarIcon size={18} /> +{earned}
            </b>
          )}
        </div>
      </div>

      {/* Single aligned column for every step. */}
      <main key={step} className={`ak-col px-4 sm:px-5 ak-page-in flex flex-col flex-1 w-full min-w-0 ${step === 2 ? "pt-2 pb-3 gap-2.5" : "pt-3 pb-5 gap-4"}`}>
        <h2 className="font-extrabold leading-[1.4] text-ink text-[24px] [overflow-wrap:anywhere]" lang={elder ? "te" : "en"}>
          {elder ? TITLES.elder[step - 1] : TITLES.grandchild[step - 1]}
        </h2>

        {!elder && initial.prevAwarded > 0 && (
          <p className="bg-peach rounded-[16px] px-4 py-3 text-[14px] font-bold leading-[1.5] text-maroon" role="status">
            {initial.prevAwarded >= XP_MAX
              ? "Practice — XP already earned today."
              : `${initial.prevAwarded} XP earned today.`}
          </p>
        )}

        <div className={`bg-white rounded-[24px] px-4 text-center flex flex-col items-center border border-line/50 shadow-sm min-w-0 ${step === 2 ? "py-2.5 gap-1" : "py-4 gap-2"}`}>
          <div className="flex justify-center">
            <CartoonAvatar role={elder ? "grandchild" : "ammamma"} size={step === 2 ? 40 : 56} talking={hearPlaying} smile={isCorrect || step === 4} />
            {isCorrect && step === 2 && <span className="ak-bloom inline-block self-end -ml-3"><JasmineFlower size={36} /></span>}
          </div>
          <span lang={lesson.learnLang === "telugu" ? "te" : "en"}
            className={`${step === 2 ? "text-[30px]" : "text-[36px] sm:text-[40px]"} font-extrabold text-maroon leading-[1.35] [overflow-wrap:anywhere] min-w-0 max-w-full`}>
            {lesson.word}
          </span>
          <p className="text-ink text-[15px] font-medium leading-[1.5] [overflow-wrap:anywhere]">
            {realVoice
              ? (sourceMsg?.sender === "ammamma"
                  ? (elder ? "మీ గొంతు" : "Ammamma's real voice")
                  : (elder ? "మనవడి గొంతు" : "Your real voice"))
              : elder
                ? "యాప్ గొంతు"
                : `${lesson.transliteration ? `${lesson.transliteration} · ` : ""}App voice`}
          </p>
          <button type="button" onClick={() => void hear()}
            aria-label={hearState === "loading"
              ? (elder ? "వస్తుంది, ఆపాలంటే నొక్కండి" : "Loading audio, tap to stop")
              : hearState === "playing"
                ? (elder ? "ఆపండి" : "Pause")
                : hearState === "paused"
                  ? (elder ? "మళ్లీ వినండి" : "Resume")
                  : (elder ? "వినండి" : "Listen")}
            aria-pressed={hearState === "playing"}
            className={`mt-1 inline-flex items-center justify-center gap-2.5 rounded-full text-white font-extrabold px-7 max-w-full whitespace-normal text-center leading-[1.4] ${step === 2 ? "py-2 min-h-[52px]" : "py-3 min-h-[60px]"} ${elder ? "bg-indigo" : "bg-maroon"}`}>
            {hearState === "loading" ? (
              <span aria-hidden className="w-6 h-6 rounded-full border-[3px] border-white/40 border-t-white animate-spin shrink-0" />
            ) : hearState === "playing" ? (
              <Pause size={24} weight="fill" className="shrink-0" />
            ) : hearState === "paused" ? (
              <Play size={24} weight="fill" className="shrink-0" />
            ) : (
              <SpeakerHigh size={24} weight="fill" className="shrink-0" />
            )}
            <span lang={elder ? "te" : "en"} className="text-[18px] [overflow-wrap:anywhere]">
              {hearState === "loading"
                ? (elder ? "వస్తుంది…" : "Loading…")
                : hearState === "playing"
                  ? (elder ? "ఆపండి" : "Pause")
                  : hearState === "paused"
                    ? (elder ? "మళ్లీ వినండి" : "Resume")
                    : (elder ? "వినండి" : "Listen")}
            </span>
          </button>
          {hearError && (
            <p className="text-maroon font-bold text-[15px] leading-[1.5]" role="status" lang={elder ? "te" : "en"}>{hearError}</p>
          )}
        </div>

        {step === 2 && (
          <div className="flex flex-col gap-2.5 w-full min-w-0" role="group"
            aria-label={elder ? "అర్థం ఎంచుకోండి" : "Choose the meaning"}>
            {options.map((o) => {
              const isThisCorrect = o.toLowerCase() === lesson.correct.toLowerCase();
              const isSelected = selected === o;
              const wasEliminated = eliminated.includes(o);
              const showCorrect = chooseLocked && isThisCorrect;
              const showWrong = wasEliminated && (choosePhase === "verdict-wrong" ? isSelected : true);
              const state = showCorrect
                ? "border-forest bg-palegreen"
                : showWrong
                  ? "border-maroon bg-peach"
                  : isSelected && choosePhase === "selecting"
                    ? "border-indigo bg-appvoice"
                    : "border-line bg-white";
              return (
                <button key={o} type="button"
                  disabled={chooseLocked || choosePhase === "verdict-wrong" || wasEliminated}
                  onClick={() => setSelected(o)}
                  lang={lesson.learnLang === "telugu" ? "en" : "te"}
                  aria-pressed={isSelected || showCorrect}
                  aria-label={wasEliminated ? `${o} — ${elder ? "ఇది కాదు" : "not this one"}` : o}
                  className={`border-2 ${state} ${wasEliminated && !showWrong ? "opacity-55" : ""} ${showWrong && choosePhase === "verdict-wrong" && isSelected ? "ak-nudge" : ""} rounded-[18px] px-4 py-2.5 text-left font-bold text-[20px] leading-[1.4] text-ink flex items-center gap-3 min-h-[56px] w-full min-w-0 whitespace-normal active:scale-[0.99] disabled:cursor-default`}>
                  <span aria-hidden className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ${showCorrect ? "border-forest bg-forest text-white" : showWrong ? "border-maroon bg-maroon text-white" : isSelected ? "border-indigo bg-indigo" : "border-line bg-white"}`}>
                    {showCorrect && <Check size={13} weight="bold" />}
                    {showWrong && <X size={13} weight="bold" />}
                    {!showCorrect && !showWrong && isSelected && <span className="w-2.5 h-2.5 rounded-full bg-white" />}
                  </span>
                  <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">{o}</span>
                  {showCorrect && (
                    <span className="text-[14px] font-extrabold text-forest shrink-0" lang={elder ? "te" : "en"}>
                      {elder ? "సరైనది" : "Correct"}
                    </span>
                  )}
                  {wasEliminated && !showCorrect && (
                    <span className="text-[14px] font-bold text-maroon shrink-0" lang={elder ? "te" : "en"}>
                      {elder ? "ఇది కాదు" : "Not this one"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col items-center gap-3 w-full min-w-0">
            {recorderUi(repeat, {
              bigLabel: elder ? "నొక్కి చెప్పండి" : `Say “${lesson.transliteration ?? lesson.word}”`,
              doneLabel: elder ? "అయింది" : "Done",
              onStart: () => { gradeTokenRef.current++; setGrading(false); setGrade(null); },
            })}
            {repeat.state === "review" && (
              <button type="button" onClick={() => void gradeRepeat()} disabled={grading}
                className="bg-forest disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon text-white font-bold text-[17px] leading-[1.4] rounded-[18px] px-7 py-3 min-h-[56px] whitespace-normal text-center">
                {grading
                  ? (elder ? "చూస్తున్నాం…" : "Checking…")
                  : elder ? "చూడండి" : "Check"}
              </button>
            )}
            {grade && (
              <p className={`w-full text-center font-extrabold text-[18px] leading-[1.5] rounded-[20px] px-4 py-3.5 [overflow-wrap:anywhere] ${grade.kind === "pass" ? "text-forest bg-palegreen" : "text-maroon bg-peach"}`}
                role="status" lang={elder ? "te" : "en"}>
                {grade.msg}
                {!elder && xp.repeat > 0 && (
                  <span className="block text-[14px] text-[#7a4f00] mt-1">+{xp.repeat} XP</span>
                )}
              </p>
            )}
            <button type="button" onClick={() => goStep(4)}
              className="text-muted font-bold text-[16px] leading-[1.45] underline min-h-[52px] px-3 whitespace-normal text-center">
              {elder ? "దాటవేయండి" : repeatAttempted ? "Continue" : "Skip"}
            </button>
          </div>
        )}

        {step === 4 && (
          <div className="flex flex-col items-center gap-3 w-full min-w-0">
            <p className="leading-[1.55] text-center font-medium text-[18px] [overflow-wrap:anywhere]" lang={elder ? "te" : "en"}>
              {elder
                ? "మనవడికి ఒక మాట చెప్పండి."
                : `Reply using “${lesson.transliteration ?? lesson.word}”.`}
            </p>
            {recorderUi(reply, {
              bigLabel: elder ? "నొక్కి మాట్లాడండి" : "Reply by voice",
              doneLabel: elder ? "అయింది" : "Done",
            })}
          </div>
        )}
      </main>

      {/* Sticky footer: verdict sheet / Check / Continue, always in thumb reach. */}
      <div className={`sticky bottom-0 z-10 shrink-0 transition-colors duration-300 ${verdict ? (choosePhase === "verdict-wrong" ? "bg-peach" : "bg-palegreen") : "bg-paper/95 backdrop-blur"}`}>
        <div className="ak-col px-4 sm:px-5 pt-3 pb-[calc(12px+var(--ak-safe-bottom,0px))] w-full">
          {verdict ?? (
            <div className="flex flex-col gap-2.5">
              {step === 1 && (
                <>
                  <button type="button" className={primaryBtn} onClick={() => goStep(2)}>
                    {label("తర్వాత", "Continue")}
                  </button>
                </>
              )}
              {step === 2 && (
                <>
                  <button type="button" className={primaryBtn} disabled={!selected} onClick={checkChoice}>
                    {label("చూడండి", "Check")}
                  </button>
                  <button type="button" onClick={skipChoice}
                    className="text-muted font-bold text-[15px] leading-[1.45] underline min-h-[56px] px-3 whitespace-normal text-center">
                    {elder ? "దాటవేయండి" : "Skip"}
                  </button>
                </>
              )}
              {step === 3 && (
                <>
                  <button type="button" className={primaryBtn} disabled={!repeatAttempted} onClick={() => goStep(4)}>
                    {label("తర్వాత", "Continue")}
                  </button>
                </>
              )}
              {step === 4 && (
                <>
                  <button type="button" className={primaryBtn} disabled={finished || reply.state !== "review" || !reply.review}
                    onClick={() => finish(true)}>
                    <PaperPlaneTilt size={19} weight="fill" className="shrink-0" />
                    {elder
                      ? label("పంపించి పూర్తి చేయండి", "Send + finish")
                      : <span>Send reply{deltaFor(earned + XP_SPLIT.reply) > 0 ? ` · +${deltaFor(earned + XP_SPLIT.reply)} XP` : ""}</span>}
                  </button>
                  <button type="button" className={secondaryBtn} disabled={finished} onClick={() => finish(false)}>
                    {elder
                      ? label("జవాబు లేకుండా పూర్తి చేయండి", "Finish without replying")
                      : <span>Finish without replying{deltaFor(earned) > 0 ? ` · +${deltaFor(earned)} XP` : ""}</span>}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
