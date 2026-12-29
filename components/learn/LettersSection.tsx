"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleNotch, Microphone, Pause, Play, SpeakerHigh } from "@phosphor-icons/react";
import { ALL_LETTERS, CONSONANTS, VOWELS, type TeluguLetter } from "./letters-data";
import { TraceCanvas } from "./TraceCanvas";
import { apiSpeak, apiTranscribe, fetchJsonWithTimeout, isAbortError, VOICE_PLAYBACK } from "../../lib/api";
import {
  base64ToBlob, claimPlayback, getAudio, getPlaybackState, pausePlayback,
  putAudio, resumePlayback, stopPlayback, subscribePlayback, type PlaybackState,
} from "../../lib/audio";
import { PlayButton } from "../design/PlayButton";
import { carrierLabel, contrastLetter, contrastSpeechText, exampleSpeechText, letterAudioCacheKey, letterSpeechText } from "../../lib/letter-pronunciation";
import { extForMime, useRecorder } from "../../lib/recorder";

// Telugu letters: reading + writing.
// - Tap a letter in the vowels/consonants grid to hear it (Bulbul via the
//   existing /api/speak; labelled speechSynthesis app voice in demo).
// - Letter lesson from Sarvam 105B via POST /api/letter (validated server
//   side; labelled demo fallback, 402 credits surfaced).
// - Trace/write practice canvas with stroke guide + shape-coverage check.
// - Say the letter: Saaras check via the existing /api/transcribe
//   (labelled duration grade in demo, same pattern as the word lesson).
// Practiced state is real local state (this device only); counts are
// derived from it — nothing is pre-filled.

interface LetterLesson {
  example: string;
  exampleTranslit: string;
  exampleMeaning: string;
  mnemonic: string;
  tip: string;
  demo?: boolean;
}

interface Practiced {
  traced: Record<string, number>; // letter id -> best shape score
  spoken: Record<string, boolean>; // letter id -> said it right once
}

const STORE_KEY = "ak-letters-v2";
const LEGACY_STORE_KEY = "ak-letters-v1";

function loadPracticed(): Practiced {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Practiced | null;
    if (raw && typeof raw === "object") {
      return { traced: raw.traced ?? {}, spoken: raw.spoken ?? {} };
    }
    // v1 -> v2: keep spoken (Saaras-verified), drop traced scores earned
    // under the old coverage-only check; re-tracing re-earns them honestly.
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORE_KEY) ?? "null") as Practiced | null;
    if (legacy && typeof legacy === "object") {
      return { traced: {}, spoken: legacy.spoken ?? {} };
    }
  } catch { /* fresh start */ }
  return { traced: {}, spoken: {} };
}

export function LettersSection({ onPracticed }: { onPracticed?: () => void } = {}) {
  const [kind, setKind] = useState<"vowel" | "consonant">("vowel");
  const [selected, setSelected] = useState<TeluguLetter>(VOWELS[0]);
  const [voiceNote, setVoiceNote] = useState<string>("");
  const [lesson, setLesson] = useState<LetterLesson | null>(null);
  const [lessonState, setLessonState] = useState<"idle" | "loading" | "credits">("idle");
  const [practiced, setPracticed] = useState<Practiced>({ traced: {}, spoken: {} });
  const [grade, setGrade] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);
  // letterAudioCacheKey(text) -> base64; the key carries the voice cache
  // version, so audio from an old voice/pacing is never replayed.
  const audioCache = useRef(new Map<string, string>());
  const lessonReq = useRef(0);
  const lessonAbort = useRef<AbortController | null>(null);
  const gradeReq = useRef(0);
  const gradeAbort = useRef<AbortController | null>(null);
  const practicedRef = useRef<Practiced>({ traced: {}, spoken: {} });
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const rec = useRecorder(6);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loaded = loadPracticed();
    practicedRef.current = loaded;
    setPracticed(loaded);
  }, []);
  useEffect(() => subscribePlayback(setPb), []);
  useEffect(() => () => {
    stopPlayback();
    lessonAbort.current?.abort();
    gradeAbort.current?.abort();
  }, []);

  function savePracticed(next: Practiced) {
    practicedRef.current = next;
    setPracticed(next);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* in-memory only */ }
  }

  const practicedCount = ALL_LETTERS.filter(
    (l) => (practiced.traced[l.id] ?? 0) >= 55 || practiced.spoken[l.id],
  ).length;

  // Teacher voice + carrier phrase + persistent cache: each letter
  // costs at most one short Bulbul call ever, then replays free from
  // IndexedDB. Bare glyphs are never sent to TTS (pronunciation breaks);
  // the carrier text (lib/letter-pronunciation.ts) is ONE flowing
  // comma-joined sentence, voiced whole — never word-by-word — at teacher
  // pace 0.85 live and VOICE_PLAYBACK.teacher.demoRate (0.85) in demo.
  //
  // Fetch-then-play safety: the playback slot is claimed synchronously,
  // before the IndexedDB /api/speak awaits. Stopping, tapping another
  // letter, or starting any other audio meanwhile makes the claim stale
  // and the late audio is dropped instead of resurrecting. Tapping the
  // same Hear button again toggles pause/resume/cancel (PlayButton
  // behaviour); grid taps pass toggle:false so re-tapping a letter
  // replays it from the start.
  async function pronounce(text: string, _label: string, opts?: { toggle?: boolean }) {
    const cacheId = letterAudioCacheKey(text);
    if (opts?.toggle !== false) {
      const current = getPlaybackState();
      if (current?.key === cacheId) {
        if (current.phase === "playing") { pausePlayback(); return; }
        if (current.phase === "paused") { resumePlayback(); return; }
        stopPlayback(); // still loading: cancel the pending fetch's playback
        setVoiceNote("");
        return;
      }
    }
    const claim = claimPlayback(cacheId);
    setVoiceNote("Loading…");
    try {
      const stored = await getAudio(cacheId).catch(() => null);
      if (stored) { if (claim.isCurrent()) setVoiceNote("Teacher voice"); await claim.playBlob(stored); return; }
      const cached = audioCache.current.get(cacheId);
      if (cached) { if (claim.isCurrent()) setVoiceNote("Teacher voice"); await claim.playBlob(base64ToBlob(cached)); return; }
      const res = await apiSpeak(text, "te-IN", "teacher").catch(() => null);
      if (res?.ok && res.data.audioBase64) {
        // Cache even if the claim went stale meanwhile: the call is paid
        // for, and the next tap then replays free. Only playback is gated.
        audioCache.current.set(cacheId, res.data.audioBase64);
        if (audioCache.current.size > 96) {
          const oldest = audioCache.current.keys().next().value;
          if (oldest) audioCache.current.delete(oldest);
        }
        const blob = base64ToBlob(res.data.audioBase64);
        void putAudio(cacheId, blob);
        if (claim.isCurrent()) setVoiceNote("Teacher voice");
        await claim.playBlob(blob);
        return;
      }
      if (!claim.isCurrent()) return; // superseded: no late note, no demo voice
      setVoiceNote(res?.creditsFinished ? "Credits finished — app voice" : "App voice");
      await claim.speak(text, "te-IN", VOICE_PLAYBACK.teacher.demoRate);
    } catch {
      claim.cancel();
    }
  }

  /** Playback phase for a pronounce() line, for Hear-button icons/labels. */
  function phaseFor(text: string) {
    return pb?.key === letterAudioCacheKey(text) ? pb.phase : "idle";
  }

  async function fetchLesson(letter: TeluguLetter) {
    const req = ++lessonReq.current;
    lessonAbort.current?.abort();
    const ctrl = new AbortController();
    lessonAbort.current = ctrl;
    setLessonState("loading");
    try {
      // Deadline covers the response body too, and picking another letter
      // aborts the request instead of letting it burn credits off-screen.
      const { status, data } = await fetchJsonWithTimeout<LetterLesson & { error?: string }>("/api/letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: letter.id, glyph: letter.glyph }),
      }, 12000, ctrl.signal);
      if (req !== lessonReq.current) return; // a newer letter was tapped
      setLesson(data.example ? data : null);
      setLessonState(status === 402 ? "credits" : "idle");
    } catch (e) {
      if (req === lessonReq.current && !isAbortError(e)) {
        setLesson(null);
        setLessonState("idle");
      }
    }
  }

  function pick(letter: TeluguLetter) {
    lessonReq.current++;
    lessonAbort.current?.abort();
    gradeReq.current++;
    gradeAbort.current?.abort();
    setGrading(false);
    setLessonState("idle");
    setSelected(letter);
    setLesson(null);
    setGrade(null);
    rec.reset(); // also stops the mic if it was recording the last letter
    void pronounce(letterSpeechText(letter), carrierLabel(letter), { toggle: false });
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    // 105B lesson is on-demand only (button below): auto-fetching on
    // every letter tap burns credits and adds lag.
  }

  async function gradeSpeak() {
    if (!rec.review || grading) return;
    const letter = selected;
    const review = rec.review;
    const req = ++gradeReq.current;
    gradeAbort.current?.abort();
    const ctrl = new AbortController();
    gradeAbort.current = ctrl;
    setGrading(true);
    const blob = review.blob;
    const res = await apiTranscribe(
      blob, "te-IN", `letter.${extForMime(blob.type)}`, ctrl.signal,
    ).catch(() => null);
    // A newer letter/recording superseded this grade: never show its
    // verdict (or credit its practice) under the wrong letter.
    if (req !== gradeReq.current) return;
    setGrading(false);
    if (ctrl.signal.aborted) return;
    const heard = (res?.data.transcript ?? "").trim();
    const targets = [letter.glyph, letter.example, ...(letter.accept ?? [])];
    const translitHit = heard.toLowerCase().includes(letter.translit.toLowerCase());
    const markSpoken = () => {
      const current = practicedRef.current;
      if (!current.spoken[letter.id]) {
        // +XP once per letter total: already traced to a pass = already paid.
        const alreadyPaid = (current.traced[letter.id] ?? 0) >= 55;
        savePracticed({ ...current, spoken: { ...current.spoken, [letter.id]: true } });
        if (!alreadyPaid) onPracticed?.();
      }
    };
    if (res && !res.demo && res.ok) {
      if (targets.some((t) => t && heard.includes(t)) || translitHit) {
        setGrade(`Great — heard “${heard}”.`);
        markSpoken();
      } else if (heard) {
        setGrade(`Heard “${heard}” — try again.`);
      } else {
        setGrade("Could not hear that — try again.");
      }
    } else {
      // No live listening: practice only. It is labelled as such and does
      // NOT mark the letter spoken or earn XP — nothing verified the sound.
      const credits = res?.creditsFinished ? "Credits finished. " : "";
      if (review.dur >= 1) {
        setGrade(`${credits}Practice done — not marked correct yet.`);
      } else {
        setGrade(`${credits}Try again — hold it longer.`);
      }
    }
  }

  function switchKind(next: "vowel" | "consonant") {
    if (next === kind) return;
    setKind(next);
    // Detail panel must match the grid: move to the first letter of the
    // new kind and clear the old letter's lesson/grade/recording. No
    // auto-pronounce on a tab switch — hearing it is the learner's tap,
    // so switching tabs never burns a speak call.
    lessonReq.current++;
    lessonAbort.current?.abort();
    gradeReq.current++;
    gradeAbort.current?.abort();
    setGrading(false);
    setLessonState("idle");
    setLesson(null);
    setGrade(null);
    setVoiceNote("");
    stopPlayback();
    rec.reset();
    setSelected(next === "vowel" ? VOWELS[0] : CONSONANTS[0]);
  }

  const letters = kind === "vowel" ? VOWELS : CONSONANTS;
  const segBtn = (active: boolean) =>
    `flex-1 min-w-0 min-h-[56px] rounded-[16px] px-2 py-2 font-bold text-[15px] leading-[1.3] transition-opacity duration-200 ${
      active ? "bg-maroon text-white" : "bg-white text-ink opacity-70"
    }`;

  return (
    <section aria-label="Telugu letters" className="flex flex-col gap-5">
      <style>{`
        @keyframes ak-letter-pop { 0% { transform: scale(.92); opacity:.4 } 60% { transform: scale(1.06); opacity:1 } 100% { transform: scale(1); opacity:1 } }
        .ak-letter-pop { animation: ak-letter-pop 320ms cubic-bezier(.22,1.2,.36,1) both; }
        .ak-letter-cell { transition: transform 180ms cubic-bezier(.22,1.2,.36,1), opacity 180ms ease, background-color 180ms ease; }
        @media (prefers-reduced-motion: reduce) {
          .ak-letter-pop { animation: none; }
          .ak-letter-cell { transition: none; }
        }
      `}</style>

      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[24px] font-extrabold leading-[1.42] text-maroon">
          Letters · <span lang="te">అక్షరాలు</span>
        </h3>
        <p className="text-muted text-[14px] font-semibold leading-[1.42] shrink-0" role="status">
          {practicedCount}/{ALL_LETTERS.length} practiced
        </p>
      </div>

      <div className="flex gap-2" role="tablist" aria-label="Letter kind">
        <button role="tab" aria-selected={kind === "vowel"} className={segBtn(kind === "vowel")}
          onClick={() => switchKind("vowel")}>
          Vowels ({VOWELS.length})
        </button>
        <button role="tab" aria-selected={kind === "consonant"} className={segBtn(kind === "consonant")}
          onClick={() => switchKind("consonant")}>
          Consonants ({CONSONANTS.length})
        </button>
      </div>

      <div key={kind} className="ak-page-in grid grid-cols-5 sm:grid-cols-8 gap-2" role="list" aria-label={`${kind} letters`}>
        {letters.map((l) => {
          const done = (practiced.traced[l.id] ?? 0) >= 55 || practiced.spoken[l.id];
          const active = selected.id === l.id;
          return (
            <button key={l.id} role="listitem" onClick={() => pick(l)}
              aria-label={`Letter ${l.translit}, ${l.soundHint}${done ? ", practiced" : ""}. Tap to hear it.`}
              aria-pressed={active}
              className={`ak-letter-cell relative min-h-[64px] rounded-[18px] flex flex-col items-center justify-center px-1 py-2 ${
                active ? "bg-maroon text-white" : "bg-white text-ink"
              }`}>
              <span lang="te" className={`text-[26px] font-extrabold leading-[1.42] ${active ? "ak-letter-pop inline-block" : ""}`}>
                {l.glyph}
              </span>
              <span className={`text-[12px] font-bold leading-[1.28] ${active ? "text-white" : "text-muted"}`}>
                {l.translit}
              </span>
              {done && (
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-forest flex items-center justify-center border-2 border-paper" aria-hidden>
                  <Check size={10} weight="bold" color="#FFFFFF" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected letter detail */}
      <div key={selected.id} ref={detailRef} className="ak-page-in scroll-mt-3 bg-white rounded-[24px] px-4 py-5 flex flex-col gap-5">
        <div className="flex items-center gap-3 min-w-0">
          <span lang="te" className="ak-letter-pop inline-block text-[60px] font-extrabold text-maroon leading-[1.3]">
            {selected.glyph}
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-[22px] font-extrabold leading-[1.42]">“{selected.translit}”</span>
            <span className="text-[15px] font-medium leading-[1.42] text-ink">{selected.soundHint}</span>
            <span className="text-[14px] font-medium leading-[1.42] text-muted">
              {selected.exampleMeaning} = <span lang="te" className="font-bold text-ink">{selected.example}</span>{" "}
              ({selected.exampleTranslit})
            </span>
          </div>
        </div>
        <div className="flex gap-2">
          {(() => {
            const hearText = letterSpeechText(selected);
            const hearPhase = phaseFor(hearText);
            const exampleText = exampleSpeechText(selected);
            const examplePhase = phaseFor(exampleText);
            const icon = (phase: string, fallback: React.ReactNode) =>
              phase === "loading" ? <CircleNotch size={20} weight="bold" className="motion-safe:animate-spin" aria-hidden />
              : phase === "playing" ? <Pause size={20} weight="fill" aria-hidden />
              : fallback;
            const verb = (phase: string) =>
              phase === "loading" ? "Loading…"
              : phase === "playing" ? "Pause"
              : phase === "paused" ? "Resume"
              : "Hear";
            return (
              <>
                <button onClick={() => void pronounce(hearText, carrierLabel(selected))}
                  aria-pressed={hearPhase === "playing"}
                  className="flex-1 min-h-[56px] rounded-[16px] bg-maroon text-white font-bold text-[16px] inline-flex items-center justify-center gap-2">
                  {icon(hearPhase, <SpeakerHigh size={20} weight="fill" aria-hidden />)}
                  {verb(hearPhase)} <span lang="te">{carrierLabel(selected)}</span>
                </button>
                <button onClick={() => void pronounce(exampleText, selected.example)}
                  aria-pressed={examplePhase === "playing"}
                  className="flex-1 min-h-[56px] rounded-[16px] bg-white border-2 border-maroon text-maroon font-bold text-[16px] inline-flex items-center justify-center gap-2">
                  {icon(examplePhase, <Play size={18} weight="fill" aria-hidden />)}
                  {verb(examplePhase)} <span lang="te">{selected.example}</span>
                </button>
              </>
            );
          })()}
        </div>
        {contrastLetter(selected) && (
          <button
            onClick={() => { const b = contrastLetter(selected)!; void pronounce(contrastSpeechText(selected, b), `${selected.glyph} vs ${b.glyph}`); }}
            className="min-h-[56px] rounded-[16px] bg-palegreen text-forest font-bold text-[15px] inline-flex items-center justify-center gap-2 active:scale-[0.98]">
            Compare <span lang="te">{selected.glyph}</span> vs <span lang="te">{contrastLetter(selected)!.glyph}</span>
            <span className="font-semibold text-muted">({selected.translit} / {contrastLetter(selected)!.translit})</span>
          </button>
        )}
        {voiceNote && (
          <p className="text-[13px] font-medium text-muted leading-[1.42]" role="status">{voiceNote}</p>
        )}

        {/* 105B letter lesson */}
        <div className="rounded-[20px] bg-paper px-[18px] py-4 flex flex-col gap-2">
          {lessonState === "loading" ? (
            <p className="font-bold text-[15px] leading-[1.42]" role="status">Loading lesson…</p>
          ) : lesson ? (
            <>
              <p className="font-extrabold text-[16px] leading-[1.42]">
                Lesson{lessonState === "credits" ? " · built-in" : ""}
              </p>
              <p className="text-[15px] font-medium leading-[1.42]">
                {lesson.exampleMeaning} = <span lang="te" className="font-extrabold text-maroon">{lesson.example}</span>{" "}
                ({lesson.exampleTranslit})
              </p>
              <p className="text-[15px] font-medium leading-[1.42]">{lesson.mnemonic}</p>
              <details className="text-[15px] font-medium leading-[1.42] text-muted">
                <summary className="min-h-[48px] flex items-center cursor-pointer font-bold">Tip</summary>
                <p className="pb-1">{lesson.tip}</p>
              </details>
            </>
          ) : (
            <>
              {lessonState === "credits" && (
                <p className="font-bold text-[15px] leading-[1.42]">Credits finished — example above still works.</p>
              )}
              <button onClick={() => void fetchLesson(selected)}
                aria-label="Letter lesson"
                className="self-start min-h-[56px] rounded-[16px] bg-forest text-white font-bold text-[15px] px-5">
                Letter lesson
              </button>
            </>
          )}
        </div>

        {/* Writing practice */}
        <TraceCanvas
          letter={selected}
          onScored={(score) => {
            const current = practicedRef.current;
            const wasDone = (current.traced[selected.id] ?? 0) >= 55 || current.spoken[selected.id];
            if (score > (current.traced[selected.id] ?? 0)) {
              savePracticed({
                ...current,
                traced: { ...current.traced, [selected.id]: score },
              });
              if (!wasDone && score >= 55) onPracticed?.();
            }
          }}
        />

        {/* Say the letter — Saaras check */}
        <div className="rounded-[20px] bg-paper px-[18px] py-4 flex flex-col items-center gap-3 text-center">
          <p className="font-extrabold text-[18px] leading-[1.42]">
            Say “{selected.translit}” <span lang="te" className="text-maroon">({selected.glyph})</span>
          </p>
          {rec.state === "recording" ? (
            <>
              <div className="relative w-[72px] h-[72px] flex items-center justify-center" aria-hidden>
                <span className="ak-rec-ring absolute inset-0 rounded-full border-4 border-maroon/50"
                  style={{ transform: `scale(${1 + (rec.levels[rec.levels.length - 1] ?? 0) * 0.45})` }} />
                <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center">
                  <Microphone size={24} weight="fill" />
                </span>
              </div>
              <div className="text-maroon font-extrabold text-[20px]">0:{String(rec.secs).padStart(2, "0")}</div>
              <button onClick={rec.stop}
                className="bg-maroon text-white font-bold text-[16px] rounded-[16px] px-8 min-h-[56px]">
                DONE
              </button>
              <button onClick={rec.cancel} className="text-muted font-semibold underline min-h-[56px]">Cancel</button>
            </>
          ) : rec.state === "review" && rec.review ? (
            <>
              <div className="inline-flex items-center gap-3 font-bold text-maroon min-h-[56px]">
                <PlayButton
                  playbackKey="letter-review"
                  label={`your recording of ${selected.translit}`}
                  onPlay={(claim) => claim.playBlob(rec.review!.blob)}
                />
                <span>Play back · 0:{String(rec.review.dur).padStart(2, "0")}</span>
              </div>
              {!grade && (
                <button onClick={() => void gradeSpeak()} disabled={grading}
                  className="bg-forest disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon text-white font-bold text-[16px] rounded-[16px] px-8 min-h-[56px]">
                  {grading ? "Checking…" : "Check sound"}
                </button>
              )}
              <button onClick={() => { setGrade(null); stopPlayback(); void rec.start(); }}
                className="text-forest font-bold underline min-h-[56px]">
                Say it again
              </button>
            </>
          ) : (
            <>
              <button onClick={() => { setGrade(null); stopPlayback(); void rec.start(); }}
                aria-label={`Tap and say the letter ${selected.translit}`}
                className="w-[88px] h-[88px] rounded-full bg-maroon text-white inline-flex items-center justify-center">
                <Microphone size={38} weight="fill" />
              </button>
              {rec.state === "tooshort" && (
                <p className="text-maroon font-bold text-[15px]">Too short — hold it longer.</p>
              )}
              {rec.state === "denied" && (
                <p className="text-maroon font-bold text-[15px] leading-[1.42]">
                  Mic is off — allow it to practise.
                </p>
              )}
            </>
          )}
          {grade && (
            <p role="status" className="ak-page-in w-full font-bold text-[16px] leading-[1.42] text-forest bg-palegreen rounded-[18px] px-[18px] py-4">
              {grade}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
