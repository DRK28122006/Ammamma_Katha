"use client";

import { useEffect, useState } from "react";
import { X, Play, Pause, Microphone, PaperPlaneTilt } from "@phosphor-icons/react";
import type { LessonData, Message, Role } from "../../lib/persistence";
import { BorderBand, CartoonAvatar, JasmineBud, JasmineFlower } from "../design/Identity";
import { StarIcon } from "./StatPills";
import { useRecorder } from "../../lib/recorder";
import { getAudio, playBlob, speakText, subscribePlayback, pausePlayback, resumePlayback, stopPlayback, type PlaybackState } from "../../lib/audio";
import { apiSpeak, apiTranscribe } from "../../lib/api";
import { base64ToBlob } from "../../lib/audio";
import { extForMime } from "../../lib/recorder";

// 1-minute lesson: Hear -> Choose -> Repeat -> Reply. Mirrored for elder.
// Repeat is graded by Saaras transcription vs target word (demo: labelled
// duration/speech grade). Reply records a real voice note back into chat.
export function LessonTab({ lesson, role, sourceMsg, live, onComplete, onClose }: {
  lesson: LessonData;
  role: Role;
  sourceMsg?: Message | null;
  live: boolean | null;
  onComplete: (reply: { blob: Blob | null; dur: number } | null) => void;
  onClose: () => void;
}) {
  const elder = role === "ammamma";
  const progressKey = `ak-lesson-progress-${role}-${lesson.id}`;
  const savedProgress = (() => {
    try { return JSON.parse(localStorage.getItem(progressKey) ?? "null") as { step: number; picked: string | null } | null; }
    catch { return null; }
  })();
  const [step, setStep] = useState(savedProgress?.step ?? 1);
  const [picked, setPicked] = useState<string | null>(savedProgress?.picked ?? null);
  const [wrongPicks, setWrongPicks] = useState<string[]>([]);
  // Close saves progress; reopening resumes where the learner left off.
  useEffect(() => {
    try { localStorage.setItem(progressKey, JSON.stringify({ step, picked })); } catch { /* noop */ }
  }, [progressKey, step, picked]);
  const [grade, setGrade] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);
  const [pb, setPb] = useState<PlaybackState | null>(null);
  const repeat = useRecorder(10);
  const reply = useRecorder(25);
  const isCorrect = picked !== null && picked.toLowerCase() === lesson.correct.toLowerCase();
  const [nudgeKey, setNudgeKey] = useState(0);
  const hearKey = "lesson-hear";
  const hearPlaying = pb?.key === hearKey && pb.playing;

  useEffect(() => subscribePlayback(setPb), []);
  useEffect(() => () => stopPlayback(), []);

  async function hear() {
    if (pb?.key === hearKey) { pb.playing ? pausePlayback() : resumePlayback(); return; }
    // Real clip first: the source voice note that taught this word.
    if (sourceMsg?.audioId) {
      const blob = await getAudio(sourceMsg.audioId);
      if (blob) { await playBlob(hearKey, blob); return; }
    }
    // Else labelled app voice: Bulbul when live, speechSynthesis in demo.
    const lang = lesson.learnLang === "telugu" ? "te-IN" : "en-IN";
    const res = await apiSpeak(lesson.word, lang).catch(() => null);
    if (res?.ok && res.data.audioBase64) {
      await playBlob(hearKey, base64ToBlob(res.data.audioBase64));
      return;
    }
    await speakText(hearKey, lesson.word, lang);
  }

  async function gradeRepeat() {
    if (!repeat.review) return;
    setGrading(true);
    const blob = repeat.review.blob;
    const lang = lesson.learnLang === "telugu" ? "te-IN" : "en-IN";
    const res = await apiTranscribe(blob, lang, `repeat.${extForMime(blob.type)}`).catch(() => null);
    setGrading(false);
    const heard = (res?.data.transcript ?? "").toLowerCase();
    const target = lesson.word.toLowerCase();
    const translit = (lesson.transliteration ?? "").toLowerCase();
    if (res && !res.demo && res.ok) {
      if (heard.includes(target) || (translit && heard.includes(translit))) {
        setGrade(elder ? "బాగుంది! · Great!" : "Great! That sounded right.");
      } else if (heard.trim().length > 0) {
        setGrade(elder ? "దగ్గరగా ఉంది · Close — listen once more" : "Close — listen once more and try again if you like.");
      } else {
        setGrade(elder ? "మళ్లీ ప్రయత్నించండి · Try again" : "Try again — a little louder.");
      }
    } else {
      // Demo grading, labelled as such: any clear speech of >=1s passes gently.
      setGrade(repeat.review.dur >= 1
        ? (elder ? "బాగుంది! · Great!" : "Great!")
        : (elder ? "మళ్లీ ప్రయత్నించండి · Try again" : "Try again — a little longer."));
    }
  }

  const recorderUi = (
    rec: ReturnType<typeof useRecorder>,
    opts: { bigLabel: string; doneLabel: string },
  ) => (
    <div className="text-center mt-8">
      {rec.state === "recording" ? (
        <>
          <div className="relative w-[72px] h-[72px] mx-auto flex items-center justify-center mb-2">
            <span aria-hidden className="ak-rec-ring absolute inset-0 rounded-full border-4 border-maroon/50"
              style={{ transform: `scale(${1 + (rec.levels[rec.levels.length - 1] ?? 0) * 0.45})` }} />
            <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center"><Microphone size={24} weight="fill" /></span>
          </div>
          <div className="flex items-center justify-center gap-[3px] h-9" aria-hidden>
            {(rec.levels.length ? rec.levels : [0.2]).map((l, i) => (
              <span key={i} className="w-[3.5px] rounded-full bg-maroon inline-block" style={{ height: 6 + l * 28 }} />
            ))}
          </div>
          <div className="text-maroon font-extrabold text-[20px] mt-2">0:{String(rec.secs).padStart(2, "0")}</div>
          <button onClick={rec.stop}
            className="mt-4 bg-maroon text-white font-bold text-[18px] rounded-[18px] px-8 py-[14px] min-h-[56px]">
            {opts.doneLabel}
          </button>
          <button onClick={rec.cancel} className="block mx-auto text-muted font-semibold mt-3 underline">
            {elder ? "ఆపండి · Cancel" : "Cancel"}
          </button>
        </>
      ) : rec.state === "review" && rec.review ? (
        <>
          <button onClick={() => void playBlob("lesson-review", rec.review!.blob)}
            className="inline-flex items-center gap-2 font-bold text-maroon">
            <span className="w-12 h-12 rounded-full bg-maroon text-white flex items-center justify-center"><Play size={20} weight="fill" /></span>
            {elder ? "వినండి" : "Play it back"} · 0:{String(rec.review.dur).padStart(2, "0")}
          </button>
          <button onClick={() => void rec.start()} className="block mx-auto text-forest font-bold mt-4 underline min-h-[44px]">
            {elder ? "మళ్లీ చెప్పండి · Re-record" : "Re-record"}
          </button>
        </>
      ) : (
        <>
          <button onClick={() => void rec.start()} aria-label={opts.bigLabel}
            className="w-[112px] h-[112px] rounded-full bg-maroon text-white inline-flex items-center justify-center">
            <Microphone size={48} weight="fill" />
          </button>
          <p className="font-extrabold text-[18px] leading-[1.42] mt-3" lang={elder ? "te" : "en"}>{opts.bigLabel}</p>
          {rec.state === "tooshort" && (
            <p className="text-maroon font-bold text-[16px] mt-2">{elder ? "చాలా చిన్నది, మళ్లీ ప్రయత్నించండి" : "That was very short, try again."}</p>
          )}
          {rec.state === "denied" && (
            <p className="text-maroon font-bold text-[16px] mt-2 leading-[1.42]">
              {elder ? "మైక్ అనుమతి లేదు · Mic permission is off." : "Mic permission is off. Allow it in your browser, or skip this step."}
            </p>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="min-h-full bg-paper flex flex-col">
      <BorderBand compact />
      <div className="flex items-center gap-2 px-5 pt-2 max-w-[430px] mx-auto w-full">
        <button onClick={() => { stopPlayback(); onClose(); }} aria-label="Close lesson, progress is saved"
          className="w-12 h-12 rounded-[24px] bg-white flex items-center justify-center shrink-0"><X size={22} weight="bold" color="#17231d" /></button>
        <span className="flex-1 flex items-center justify-center gap-2" aria-label={`Step ${step} of 4`}>
          {[1, 2, 3, 4].map((s) => (
            <span key={s} className={s === step && isCorrect ? "ak-bloom inline-block" : "inline-block"}>
              {s <= step ? <JasmineFlower size={26} /> : <JasmineBud size={26} />}
            </span>
          ))}
        </span>
        <b className="text-[#7a4f00] text-[16px] font-extrabold inline-flex items-center gap-1" aria-label="20 experience points for this lesson"><StarIcon size={18} /> +20</b>
      </div>

      <div key={step} className="px-5 pt-5 w-full max-w-[430px] mx-auto ak-page-in flex flex-col gap-5">
        <p className="text-ink font-medium text-[14px] leading-[1.42]">
          {elder ? `దశ ${step} / 4` : `Step ${step} of 4`} · {["Hear", "Choose", "Repeat", "Reply"][step - 1]}
        </p>
        <h2 className="font-extrabold leading-[1.42] text-ink text-[28px]" lang={elder ? "te" : "en"}>
          {step === 1 && (elder ? "ఈ పదం వినండి" : "Hear Ammamma's word")}
          {step === 2 && (elder ? "ఈ పదం అర్థం ఏమిటి?" : "What does Ammamma's word mean?")}
          {step === 3 && (elder ? "మీరు చెప్పండి" : "Now you say it")}
          {step === 4 && (elder ? "మనవడికి జవాబు చెప్పండి" : "Reply to Ammamma")}
        </h2>

        <div className="bg-white rounded-[28px] px-5 py-4 text-center flex flex-col gap-2">
          <div className="flex justify-center">
            <CartoonAvatar role={elder ? "grandchild" : "ammamma"} size={96} talking={hearPlaying} smile={isCorrect || step === 4} />
            {isCorrect && step === 2 && <span className="ak-bloom inline-block self-end -ml-3"><JasmineFlower size={36} /></span>}
          </div>
          <div>
            <div className="flex items-center justify-center gap-3">
              <button onClick={() => void hear()} aria-label="Hear the word"
                className={`rounded-full text-white flex items-center justify-center shrink-0 w-14 h-14 ${elder ? "bg-indigo" : "bg-maroon"}`}>
                {hearPlaying ? <Pause size={24} weight="fill" /> : <Play size={24} weight="fill" />}
              </button>
              <span lang={lesson.learnLang === "telugu" ? "te" : "en"} className="text-[48px] font-extrabold text-maroon leading-[1.42]">{lesson.word}</span>
            </div>
            <p className="text-ink text-[16px] font-medium leading-[1.42] mt-1">
              {sourceMsg?.audioId
                ? (elder ? "మీ గొంతు · Your real voice" : "Ammamma's real voice")
                : (elder ? "యాప్ గొంతు · App voice" : `${lesson.transliteration ?? ""} · App voice`)}
            </p>
          </div>
        </div>

        {step === 2 && (
          <div className="flex flex-col gap-3">
            {lesson.options.map((o) => {
              const isThisCorrect = isCorrect && o.toLowerCase() === lesson.correct.toLowerCase();
              const wasWrong = wrongPicks.includes(o);
              const state = isThisCorrect ? "border-forest bg-palegreen" :
                wasWrong ? "border-maroon bg-peach opacity-90" : "";
              return (
                <button key={`${o}-${wasWrong ? nudgeKey : 0}`} disabled={isCorrect}
                  onClick={() => {
                    if (o.toLowerCase() === lesson.correct.toLowerCase()) setPicked(o);
                    else { setWrongPicks((w) => [...new Set([...w, o])]); setNudgeKey((k) => k + 1); }
                  }}
                  lang={elder ? "te" : "en"}
                  className={`border-2 ${isThisCorrect || wasWrong ? "" : "border-line bg-white"} rounded-[18px] p-[18px] text-left font-bold text-[20px] leading-[1.42] text-ink flex justify-between items-center gap-2 min-h-[56px] w-full ${state} ${wasWrong ? "ak-nudge" : ""}`}>
                  <span>{o}</span>
                  {isThisCorrect && (
                    <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-forest">
                      ✓ {elder ? "ఎంచుకున్నారు · Chosen" : "Chosen"}
                    </span>
                  )}
                  {wasWrong && <span className="text-[14px] font-bold text-maroon">{elder ? "ఇది కాదు" : "Not this one"}</span>}
                </button>
              );
            })}
          </div>
        )}

        {step === 3 && (
          <>
            {recorderUi(repeat, {
              bigLabel: elder ? "నొక్కి చెప్పండి" : `Tap and say "${lesson.transliteration ?? lesson.word}"`,
              doneLabel: elder ? "అయింది · DONE" : "DONE",
            })}
            {repeat.state === "review" && !grade && (
              <button onClick={() => void gradeRepeat()} disabled={grading}
                className="block mx-auto mt-5 bg-forest disabled:opacity-40 text-white font-bold text-[18px] rounded-[18px] px-8 py-[14px] min-h-[56px]">
                {grading ? "Checking…" : elder ? "చూడండి · CHECK" : "CHECK MY PRONUNCIATION"}
              </button>
            )}
            {grade && <p className="text-center font-extrabold text-[18px] leading-[1.42] text-forest bg-palegreen rounded-[20px] px-[18px] py-5 mt-5" lang={elder ? "te" : "en"}>{grade}</p>}
            <button onClick={() => setStep(4)} className="block mx-auto text-muted font-bold text-[16px] mt-4 underline min-h-[44px]">
              {elder ? "దాటవేయండి · Skip" : "Skip"}
            </button>
          </>
        )}

        {step === 4 && (
          <>
            <p className="leading-[1.42] text-center font-medium text-[18px]" lang={elder ? "te" : "en"}>
              {elder
                ? "మనవడికి ఒక మాట చెప్పండి. పాఠం పూర్తవుతుంది!"
                : `Use "${lesson.transliteration ?? lesson.word}" in a voice note to Ammamma.`}
            </p>
            {recorderUi(reply, {
              bigLabel: elder ? "నొక్కి మాట్లాడండి" : "Tap and reply by voice",
              doneLabel: elder ? "అయింది · DONE" : "DONE",
            })}
          </>
        )}
      </div>

      <div className="px-5 pb-8 pt-5 transition-colors duration-300">
        <div className={`max-w-[430px] mx-auto ${step === 2 && isCorrect ? "bg-palegreen rounded-[20px] px-[18px] py-5 flex flex-col gap-4" : ""}`}>
          {step === 2 && isCorrect && (
            <p className="font-extrabold text-[18px] leading-[1.42] text-forest" lang={elder ? "te" : "en"}>
              ✓ {elder ? `సరైనది! ${lesson.word} = ${lesson.meaning}` : `Correct! ${lesson.word} = ${lesson.meaning}`}
            </p>
          )}
          {step === 2 && !isCorrect && wrongPicks.length > 0 && (
            <p className="font-bold text-[18px] leading-[1.42] mb-4 bg-peach text-maroon rounded-[20px] px-[18px] py-5" lang={elder ? "te" : "en"} role="status">
              {elder
                ? `అది కాదు, పరవాలేదు. మళ్లీ ప్రయత్నించండి — ${lesson.word} అంటే ఏమిటో వినండి.`
                : `Not that one — no problem. Listen to “${lesson.word}” again and try another.`}
            </p>
          )}
          {step < 4 ? (
            <button
              disabled={(step === 2 && !isCorrect) || (step === 3 && !grade)}
              onClick={() => { stopPlayback(); setStep(step + 1); }}
              className="w-full bg-forest disabled:opacity-40 text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] flex items-center justify-center">
              {elder ? "తర్వాత · Continue" : "Continue"}
            </button>
          ) : (
            <div className="flex flex-col gap-3">
              <button
                disabled={reply.state !== "review" || !reply.review}
                onClick={() => { stopPlayback(); try { localStorage.removeItem(progressKey); } catch { /* noop */ } onComplete(reply.review ? { blob: reply.review.blob, dur: reply.review.dur } : null); }}
                className="w-full bg-forest disabled:opacity-40 text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] inline-flex items-center justify-center gap-2">
                <PaperPlaneTilt size={19} weight="fill" />
                {elder ? "పంపించి పూర్తి చేయండి · SEND + FINISH" : "SEND REPLY · +20 XP"}
              </button>
              <button onClick={() => { stopPlayback(); try { localStorage.removeItem(progressKey); } catch { /* noop */ } onComplete(null); }}
                className="w-full bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest">
                {elder ? "జవాబు లేకుండా పూర్తి చేయండి" : "Finish without replying"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
