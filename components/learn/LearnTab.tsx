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
      <div className="ak-col px-4 sm:px-5 pt-3 pb-8 flex flex-col gap-4">
      {/* Real passed state only (fresh learner: 0 / 0 / 0), custom SVG icons. */}
      <StatPills streak={streak} xp={xp} freeze={freeze} />
      <div className="flex gap-2" role="tablist" aria-label="Learn section">
        <button role="tab" aria-selected={view === "words"} onClick={() => setView("words")}
          className={`flex-1 min-h-[56px] rounded-[16px] font-bold text-[16px] transition-opacity duration-200 ${view === "words" ? "bg-forest text-white" : "bg-white text-ink opacity-70"}`}>
          Words
        </button>
        <button role="tab" aria-selected={view === "letters"} onClick={() => setView("letters")}
          className={`flex-1 min-h-[56px] rounded-[16px] font-bold text-[16px] transition-opacity duration-200 ${view === "letters" ? "bg-maroon text-white" : "bg-white text-ink opacity-70"}`}>
          Letters · <span lang="te">అక్షరాలు</span>
        </button>
      </div>
      {view === "letters" ? (
        <div className="ak-page-in"><LettersSection onPracticed={onLetterPracticed} /></div>
      ) : (
      <div className="ak-page-in flex flex-col gap-4">
      <h2 className="text-[27px] font-extrabold leading-[1.3] text-maroon">Words from Ammamma</h2>
      <p className="text-ink text-[16px] font-medium leading-[1.42]">
        Every voice note adds a word to your path. Streak is for lessons. Chatting is always free.
      </p>
      <div className="grid grid-cols-7 max-w-[430px] items-center" aria-label={`${streak} day learning streak`}>
        {last7.map((d) => {
          const learned = learnDays.includes(d);
          const frozen = freezeUsedDays.includes(d);
          return (
            <span key={d} title={d}
              className="flex items-center justify-center min-w-0">
              {learned ? <JasmineFlower size={42} /> : frozen ? <Snowflake size={28} weight="fill" color="#154a75" /> : <JasmineBud size={42} />}
              
            </span>
          );
        })}
      </div>
      <p className="text-[14px] font-medium leading-[1.42] text-ink">
        {freeze} freeze days left · earn 1 every 3-day streak (max 2) · missed a day? Streak stays safe.
      </p>
      <button onClick={startReview}
        className="w-full bg-forest text-white font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] flex items-center justify-center">
        {"Start today's lesson"}
      </button>
      {words.length > 0 && (
        <p className="text-muted text-[14px] font-medium">
          {words.length} word{words.length > 1 ? "s" : ""} learned from Ammamma&apos;s voice notes.
        </p>
      )}
      <div>
        <LearnPath words={words} onLesson={onLesson} bloomId={nextWord.id} />
      </div>
      </div>
      )}
      </div>
    </div>
  );
}
