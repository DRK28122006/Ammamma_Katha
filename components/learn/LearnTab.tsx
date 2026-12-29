"use client";

import { useState } from "react";
import { Snowflake } from "@phosphor-icons/react";
import type { LessonData, WordEntry } from "../../lib/persistence";
import { WORDS, lessonForWord, dayKey } from "../../lib/persistence";
import { LearnPath } from "./LearnPath";
import { LettersSection } from "./LettersSection";
import { StatPills } from "./StatPills";
import { BorderBand, JasmineBud, JasmineFlower } from "../design/Identity";

export function LearnTab({ xp, streak, freeze, words, learnDays, freezeUsedDays, onLesson, onLetterPracticed }: {
  xp: number;
  streak: number;
  freeze: number;
  words: WordEntry[];
  learnDays: string[];
  freezeUsedDays: string[];
  onLesson: (lesson: LessonData) => void;
  onLetterPracticed?: () => void;
}) {
  const [view, setView] = useState<"words" | "letters">("words");
  const last7 = Array.from({ length: 7 }, (_, i) => dayKey(new Date(Date.now() - (6 - i) * 86400000)));
  const due = [...words].filter((w) => w.dueAt <= Date.now()).sort((a, b) => a.dueAt - b.dueAt);
  const nextWord = WORDS.find((w) => !words.some((x) => x.id === w.id)) ?? WORDS[0];

  function startReview() {
    // Start today's lesson opens the next open flower on the path.
    const next = WORDS.find((w) => !words.some((x) => x.id === w.id));
    if (next) { onLesson(lessonForWord(next, "grandchild")); return; }
    const target = due[0];
    const known = target ? WORDS.find((w) => w.id === target.id) : undefined;
    if (known) { onLesson(lessonForWord(known, "grandchild")); return; }
    if (target) {
      onLesson({
        id: target.id, word: target.telugu, transliteration: target.transliteration,
        meaning: target.english, options: [target.english, "Tree", "Rice"],
        correct: target.english, learnLang: "telugu",
      });
      return;
    }
    onLesson(lessonForWord(nextWord, "grandchild"));
  }

  return (
    <div className="w-full">
      <BorderBand compact />
      <div className="ak-col px-4 sm:px-5 pt-4 pb-10 flex flex-col gap-5 w-full min-w-0">
      {/* Real passed state only (fresh learner: 0 / 0 / 0), custom SVG icons. */}
      <StatPills streak={streak} xp={xp} freeze={freeze} />
      <div className="flex gap-2 w-full min-w-0" role="tablist" aria-label="Learn section">
        <button type="button" role="tab" aria-selected={view === "words"} onClick={() => setView("words")}
          className={`flex-1 min-w-0 min-h-[56px] rounded-[16px] px-2 py-2 font-bold text-[16px] leading-[1.4] whitespace-normal [overflow-wrap:anywhere] transition-opacity duration-200 ${view === "words" ? "bg-forest text-white" : "bg-white text-forest ring-2 ring-forest/40"}`}>
          Words
        </button>
        <button type="button" role="tab" aria-selected={view === "letters"} onClick={() => setView("letters")}
          className={`flex-1 min-w-0 min-h-[56px] rounded-[16px] px-2 py-2 font-bold text-[16px] leading-[1.4] whitespace-normal [overflow-wrap:anywhere] transition-opacity duration-200 ${view === "letters" ? "bg-maroon text-white" : "bg-white text-maroon ring-2 ring-maroon/40"}`}>
          Letters
        </button>
      </div>
      {view === "letters" ? (
        <div className="ak-page-in"><LettersSection onPracticed={onLetterPracticed} /></div>
      ) : (
      <div className="ak-page-in flex flex-col gap-5 w-full min-w-0">
      <div className="grid grid-cols-7 w-full items-start" aria-label={`${streak} day learning streak`}>
        {last7.map((d) => {
          const learned = learnDays.includes(d);
          const frozen = freezeUsedDays.includes(d);
          const dayLetter = "SMTWTFS"[new Date(`${d}T12:00:00`).getDay()];
          return (
            <span key={d} title={d}
              className="flex flex-col items-center justify-center min-w-0 gap-0.5">
              <span className="flex items-center justify-center h-[42px]" aria-hidden>
                {learned ? <JasmineFlower size={38} /> : frozen ? <Snowflake size={26} weight="fill" color="#154a75" /> : <JasmineBud size={38} />}
              </span>
              <span className="text-[11px] font-bold leading-[1.3] text-muted" aria-hidden>{dayLetter}</span>
              <span className="sr-only">{d}{learned ? ", learned" : frozen ? ", freeze used" : ""}</span>
            </span>
          );
        })}
      </div>
      <details className="text-[14px] font-medium leading-[1.55] text-ink">
        <summary className="min-h-[48px] flex items-center cursor-pointer font-bold text-muted">How freezes work</summary>
        <p className="pb-1">Earn 1 every 3-day streak (max 2). A freeze covers a missed day.</p>
      </details>
      {/* Sticky CTA: stays in thumb reach while the path scrolls under it. */}
      <div className="sticky bottom-3 z-10 w-full">
        <button type="button" onClick={startReview}
          className="w-full bg-forest text-white font-bold text-[18px] leading-[1.4] rounded-[18px] px-4 py-3 min-h-[56px] flex items-center justify-center whitespace-normal text-center shadow-lg shadow-forest/30">
          {WORDS.some((w) => !words.some((x) => x.id === w.id)) || due.length === 0
            ? "Start today's lesson"
            : "Review a due word"}
        </button>
      </div>
      <div className="w-full min-w-0">
        <LearnPath words={words} onLesson={onLesson} bloomId={nextWord.id} />
      </div>
      </div>
      )}
      </div>
    </div>
  );
}
