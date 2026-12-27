"use client";

import { Flame, Star, Snowflake, Check } from "@phosphor-icons/react";
import type { LessonData, WordEntry } from "../../lib/persistence";
import { WORDS, lessonForWord, dayKey } from "../../lib/persistence";
import { LearnPath } from "./LearnPath";
import { BorderBand, JasmineBud, JasmineFlower } from "../design/Identity";

export function LearnTab({ xp, streak, freeze, words, learnDays, freezeUsedDays, onLesson }: {
  xp: number;
  streak: number;
  freeze: number;
  words: WordEntry[];
  learnDays: string[];
  freezeUsedDays: string[];
  onLesson: (lesson: LessonData) => void;
}) {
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
      <div className="px-6 py-5 max-w-2xl mx-auto w-full">
      <div className="flex justify-between items-center font-bold text-[17px]">
        <span className="text-[#B97A14] inline-flex items-center gap-1.5"><Flame size={24} weight="fill" /> {streak}</span>
        <span className="text-teal inline-flex items-center gap-1.5"><Star size={24} weight="fill" /> {xp} XP</span>
        <span className="text-indigo inline-flex items-center gap-1.5"><Snowflake size={24} weight="fill" /> {freeze}</span>
      </div>
      <h2 className="text-[28px] font-bold text-maroon mt-5">Words from Ammamma</h2>
      <p className="text-muted text-[16px] leading-relaxed mt-1">
        Every voice note adds a word to your path.<br />
        Streak is for lessons. Chatting is always free.
      </p>
      <div className="flex gap-1.5 mt-5" aria-label={`${streak} day learning streak`}>
        {last7.map((d) => {
          const learned = learnDays.includes(d);
          const frozen = freezeUsedDays.includes(d);
          return (
            <span key={d} title={d}
              className={`w-9 h-9 rounded-full border-[1.5px] border-[#BFDCD4] flex items-center justify-center ${learned ? "bg-teal" : frozen ? "bg-indigo" : "bg-surface"}`}>
              {learned && <Check size={17} weight="bold" color="#FFF6E3" />}
              {frozen && !learned && <Snowflake size={16} weight="fill" color="#FFF6E3" />}
            </span>
          );
        })}
      </div>
      <p className="text-[14px] mt-3 inline-flex items-center gap-1.5">
        <Snowflake size={17} weight="fill" color="#146B66" />
        <b>{freeze} freeze days left</b>
        <span className="text-muted">· missed a day? Streak stays safe.</span>
      </p>
      <button onClick={startReview}
        className="mt-6 w-full bg-forest text-paper font-bold text-[16px] rounded-2xl py-4 min-h-[56px] shadow-[0_4px_0_#083D27]">
        {"START TODAY'S LESSON"}
      </button>
      {words.length > 0 && (
        <p className="text-muted text-[14px] mt-3">
          {words.length} word{words.length > 1 ? "s" : ""} learned from Ammamma&apos;s voice notes.
        </p>
      )}
      <div className="flex items-center gap-5 mt-6 text-[13px] font-semibold text-muted">
        <span className="inline-flex items-center gap-1.5"><JasmineFlower size={22} /> Open flower = next / learned</span>
        <span className="inline-flex items-center gap-1.5"><JasmineBud size={20} /> Bud = locked</span>
      </div>
      <div className="mt-6">
        <LearnPath words={words} onLesson={onLesson} bloomId={nextWord.id} />
      </div>
      </div>
    </div>
  );
}
