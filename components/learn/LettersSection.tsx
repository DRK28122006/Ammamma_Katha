"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Microphone, Play, SpeakerHigh } from "@phosphor-icons/react";
import { ALL_LETTERS, CONSONANTS, VOWELS, type TeluguLetter } from "./letters-data";
import { TraceCanvas } from "./TraceCanvas";
import { apiSpeak, apiTranscribe, fetchWithTimeout } from "../../lib/api";
import { base64ToBlob, getAudio, playBlob, putAudio, speakText, stopPlayback } from "../../lib/audio";
import { carrierLabel, contrastLetter, contrastSpeechText, exampleSpeechText, letterSpeechText } from "../../lib/letter-pronunciation";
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

const STORE_KEY = "ak-letters-v1";

function loadPracticed(): Practiced {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Practiced | null;
    if (raw && typeof raw === "object") {
      return { traced: raw.traced ?? {}, spoken: raw.spoken ?? {} };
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
  const audioCache = useRef(new Map<string, string>()); // text -> base64 (saves repeat Bulbul calls)
  const lessonReq = useRef(0);
  const rec = useRecorder(6);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setPracticed(loadPracticed()); }, []);
  useEffect(() => () => stopPlayback(), []);

  function savePracticed(next: Practiced) {
    setPracticed(next);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* in-memory only */ }
  }

  const practicedCount = ALL_LETTERS.filter(
    (l) => (practiced.traced[l.id] ?? 0) >= 55 || practiced.spoken[l.id],
  ).length;

  // Teacher voice + carrier phrase + persistent cache: each letter
  // costs at most one short Bulbul call ever, then replays free from
  // IndexedDB. Bare glyphs are never sent to TTS (pronunciation breaks).
  async function pronounce(text: string, label: string) {
    setVoiceNote(`Teacher voice — ${label}`);
    const cacheId = `teacher-${text}`;
    const stored = await getAudio(cacheId).catch(() => null);
    if (stored) { await playBlob(cacheId, stored); return; }
    const cached = audioCache.current.get(text);
    if (cached) { await playBlob(cacheId, base64ToBlob(cached)); return; }
    const res = await apiSpeak(text, "te-IN", "teacher").catch(() => null);
    if (res?.ok && res.data.audioBase64) {
      audioCache.current.set(text, res.data.audioBase64);
      const blob = base64ToBlob(res.data.audioBase64);
      void putAudio(cacheId, blob);
      await playBlob(cacheId, blob);
      return;
    }
    setVoiceNote(
      res?.creditsFinished
        ? "Sarvam credits finished — device app voice"
        : `App voice — ${label}`,
    );
    await speakText(cacheId, text, "te-IN", 0.62);
  }

  async function fetchLesson(letter: TeluguLetter) {
    const req = ++lessonReq.current;
    setLessonState("loading");
    try {
      const res = await fetchWithTimeout("/api/letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: letter.id, glyph: letter.glyph }),
      }, 12000);
      const data = (await res.json().catch(() => ({}))) as LetterLesson & { error?: string };
      if (req !== lessonReq.current) return; // a newer letter was tapped
      if (data.example) {
        setLesson(data);
        setLessonState(res.status === 402 ? "credits" : "idle");
      } else {
        setLesson(null);
        setLessonState(res.status === 402 ? "credits" : "idle");
      }
    } catch {
      if (req === lessonReq.current) { setLesson(null); setLessonState("idle"); }
    }
  }

  function pick(letter: TeluguLetter) {
    setSelected(letter);
    setLesson(null);
    setGrade(null);
    rec.reset();
    void pronounce(letterSpeechText(letter), carrierLabel(letter));
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    // 105B lesson is on-demand only (button below): auto-fetching on
    // every letter tap burns credits and adds lag.
  }

  async function gradeSpeak() {
    if (!rec.review) return;
    setGrading(true);
    const blob = rec.review.blob;
    const res = await apiTranscribe(blob, "te-IN", `letter.${extForMime(blob.type)}`).catch(() => null);
    setGrading(false);
    const heard = (res?.data.transcript ?? "").trim();
    const targets = [selected.glyph, selected.example, ...(selected.accept ?? [])];
    const translitHit = heard.toLowerCase().includes(selected.translit.toLowerCase());
    if (res && !res.demo && res.ok) {
      if (targets.some((t) => t && heard.includes(t)) || translitHit) {
        setGrade(`Great! Saaras heard “${heard}” — that is ${selected.glyph} (${selected.translit}).`);
        if (!practiced.spoken[selected.id]) {
          savePracticed({ ...practiced, spoken: { ...practiced.spoken, [selected.id]: true } }); onPracticed?.();
        }
      } else if (heard) {
        setGrade(`Saaras heard “${heard}”. Listen to ${selected.glyph} once more and try again.`);
      } else {
        setGrade("Saaras could not hear that — a little louder, close to the phone.");
      }
    } else {
      // Demo grading, labelled: any clear speech of >=1s passes gently.
      const credits = res?.creditsFinished ? "Sarvam credits finished. " : "";
      if (rec.review.dur >= 1) {
        setGrade(`${credits}Great!`);
        if (!practiced.spoken[selected.id]) {
          savePracticed({ ...practiced, spoken: { ...practiced.spoken, [selected.id]: true } }); onPracticed?.();
        }
      } else {
        setGrade(`${credits}Try again — hold the sound a little longer.`);
      }
    }
  }

  const letters = kind === "vowel" ? VOWELS : CONSONANTS;
  const segBtn = (active: boolean) =>
    `flex-1 min-w-0 min-h-[56px] rounded-[16px] px-2 py-2 font-bold text-[15px] leading-[1.3] transition-opacity duration-200 ${
      active ? "bg-maroon text-white" : "bg-white text-ink opacity-70"
    }`;

  return (
    <section aria-label="Telugu letters" className="flex flex-col gap-4">
      <style>{`
        @keyframes ak-letter-pop { 0% { transform: scale(.92); opacity:.4 } 60% { transform: scale(1.06); opacity:1 } 100% { transform: scale(1); opacity:1 } }
        .ak-letter-pop { animation: ak-letter-pop 320ms cubic-bezier(.22,1.2,.36,1) both; }
        .ak-letter-cell { transition: transform 180ms cubic-bezier(.22,1.2,.36,1), opacity 180ms ease, background-color 180ms ease; }
        @media (prefers-reduced-motion: reduce) {
          .ak-letter-pop { animation: none; }
          .ak-letter-cell { transition: none; }
        }
      `}</style>

      <div>
        <h3 className="text-[24px] font-extrabold leading-[1.42] text-maroon">
          Letters · <span lang="te">అక్షరాలు</span>
        </h3>
        <p className="text-ink text-[16px] font-medium leading-[1.42]">
          Read, hear, trace and say every Telugu letter. Tap a letter to hear it.
        </p>
        <p className="text-muted text-[14px] font-medium leading-[1.42] mt-1" role="status">
          {practicedCount} of {ALL_LETTERS.length} letters practiced on this device.
        </p>
      </div>

      <div className="flex gap-2" role="tablist" aria-label="Letter kind">
        <button role="tab" aria-selected={kind === "vowel"} className={segBtn(kind === "vowel")}
          onClick={() => setKind("vowel")}>
          Vowels · <span lang="te">అచ్చులు</span> ({VOWELS.length})
        </button>
        <button role="tab" aria-selected={kind === "consonant"} className={segBtn(kind === "consonant")}
          onClick={() => setKind("consonant")}>
          Consonants · <span lang="te">హల్లులు</span> ({CONSONANTS.length})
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
      <div key={selected.id} ref={detailRef} className="ak-page-in scroll-mt-3 bg-white rounded-[24px] px-4 py-4 flex flex-col gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span lang="te" className="ak-letter-pop inline-block text-[60px] font-extrabold text-maroon leading-[1.3]">
            {selected.glyph}
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-[22px] font-extrabold leading-[1.42]">“{selected.translit}”</span>
            <span className="text-[15px] font-medium leading-[1.42] text-ink">{selected.soundHint}</span>
            <span className="text-[14px] font-medium leading-[1.42] text-muted">
              <span lang="te" className="font-bold text-ink">{selected.example}</span>{" "}
              ({selected.exampleTranslit}) — {selected.exampleMeaning}
            </span>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void pronounce(letterSpeechText(selected), carrierLabel(selected))}
            className="flex-1 min-h-[56px] rounded-[16px] bg-maroon text-white font-bold text-[16px] inline-flex items-center justify-center gap-2">
            <SpeakerHigh size={20} weight="fill" /> Hear <span lang="te">{carrierLabel(selected)}</span>
          </button>
          <button onClick={() => void pronounce(exampleSpeechText(selected), selected.example)}
            className="flex-1 min-h-[56px] rounded-[16px] bg-white border-2 border-maroon text-maroon font-bold text-[16px] inline-flex items-center justify-center gap-2">
            <Play size={18} weight="fill" /> Hear <span lang="te">{selected.example}</span>
          </button>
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
            <p className="font-bold text-[15px] leading-[1.42]" role="status">
              Asking Sarvam 105B for a {selected.glyph} lesson…
            </p>
          ) : lesson ? (
            <>
              <p className="font-extrabold text-[16px] leading-[1.42]">
                Letter lesson · Sarvam 105B
                {lessonState === "credits" ? " · credits finished, showing built-in lesson" : ""}
              </p>
              <p className="text-[15px] font-medium leading-[1.42]">
                <span lang="te" className="font-extrabold text-maroon">{lesson.example}</span>{" "}
                ({lesson.exampleTranslit}) — {lesson.exampleMeaning}
              </p>
              <p className="text-[15px] font-medium leading-[1.42]">{lesson.mnemonic}</p>
              <p className="text-[15px] font-medium leading-[1.42] text-muted">{lesson.tip}</p>
            </>
          ) : (
            <>
              <p className="font-bold text-[15px] leading-[1.42]">
                {lessonState === "credits"
                  ? "Sarvam credits finished — the built-in example above still works."
                  : "Get a one-minute lesson for this letter."}
              </p>
              <button onClick={() => void fetchLesson(selected)}
                className="self-start min-h-[56px] rounded-[16px] bg-forest text-white font-bold text-[15px] px-5">
                Letter lesson · Sarvam 105B
              </button>
            </>
          )}
        </div>

        {/* Writing practice */}
        <TraceCanvas
          letter={selected}
          onScored={(score) => {
            const wasDone = (practiced.traced[selected.id] ?? 0) >= 55 || practiced.spoken[selected.id];
            if (score > (practiced.traced[selected.id] ?? 0)) {
              savePracticed({
                ...practiced,
                traced: { ...practiced.traced, [selected.id]: score },
              });
              if (!wasDone && score >= 55) onPracticed?.();
            }
          }}
        />

        {/* Say the letter — Saaras check */}
        <div className="rounded-[20px] bg-paper px-[18px] py-4 flex flex-col items-center gap-3 text-center">
          <p className="font-extrabold text-[18px] leading-[1.42]">
            Now you say “{selected.translit}” <span lang="te" className="text-maroon">({selected.glyph})</span>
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
              <button onClick={() => void playBlob("letter-review", rec.review!.blob)}
                className="inline-flex items-center gap-2 font-bold text-maroon min-h-[56px]">
                <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center">
                  <Play size={18} weight="fill" />
                </span>
                Play it back · 0:{String(rec.review.dur).padStart(2, "0")}
              </button>
              {!grade && (
                <button onClick={() => void gradeSpeak()} disabled={grading}
                  className="bg-forest disabled:opacity-40 text-white font-bold text-[16px] rounded-[16px] px-8 min-h-[56px]">
                  {grading ? "Checking with Saaras…" : "CHECK MY SOUND"}
                </button>
              )}
              <button onClick={() => { setGrade(null); void rec.start(); }}
                className="text-forest font-bold underline min-h-[56px]">
                Say it again
              </button>
            </>
          ) : (
            <>
              <button onClick={() => { setGrade(null); void rec.start(); }}
                aria-label={`Tap and say the letter ${selected.translit}`}
                className="w-[88px] h-[88px] rounded-full bg-maroon text-white inline-flex items-center justify-center">
                <Microphone size={38} weight="fill" />
              </button>
              <p className="font-bold text-[15px] leading-[1.42]">Tap, say “{selected.translit}”, tap DONE</p>
              {rec.state === "tooshort" && (
                <p className="text-maroon font-bold text-[15px]">That was very short — hold the sound a little longer.</p>
              )}
              {rec.state === "denied" && (
                <p className="text-maroon font-bold text-[15px] leading-[1.42]">
                  Mic permission is off. Allow it in your browser to practise speaking.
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
