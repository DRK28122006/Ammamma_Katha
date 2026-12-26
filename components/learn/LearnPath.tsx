"use client";

import { House, BowlSteam, Tree, BookOpen, Star, CloudRain, CookingPot, Lamp, BowlFood } from "@phosphor-icons/react";
import type { LessonData, WordEntry } from "../../lib/persistence";
import { WORDS, lessonForWord } from "../../lib/persistence";

const ICONS: Record<string, typeof House> = {
  illu: House, varsham: CloudRain, kunda: CookingPot, deepam: Lamp,
  pappu: BowlSteam, ginne: BowlFood, chettu: Tree, katha: BookOpen,
};
const OFFSETS = [0, 70, 110, 60, 0, 70, 110, 60];

export function LearnPath({ words, onLesson }: {
  words: WordEntry[];
  onLesson: (lesson: LessonData) => void;
}) {
  const learnedIds = new Set(words.map((w) => w.id));
  return (
    <div>
      {WORDS.map((w, i) => {
        const done = learnedIds.has(w.id);
        const current = !done && WORDS.slice(0, i).every((x) => learnedIds.has(x.id));
        const Icon = ICONS[w.id] ?? Star;
        const entry = words.find((x) => x.id === w.id);
        const due = entry ? entry.dueAt <= Date.now() : false;
        return (
          <div key={w.id} className="flex items-center mb-6" style={{ marginLeft: OFFSETS[i] }}>
            <button onClick={() => onLesson(lessonForWord(w, "grandchild"))}
              aria-label={`Lesson: ${w.english}`}
              className={`w-[76px] h-[76px] rounded-full flex items-center justify-center shrink-0 shadow-[0_5px_0_rgba(46,33,24,.25)] ${
                done ? "bg-teal" : current ? "bg-turmeric" : "bg-line"}`}>
              <Icon size={34} weight="fill" color={done || current ? "#FFF6E3" : "#B9A58C"} />
            </button>
            <div className="ml-4">
              <span lang="te" className="text-[22px] font-bold text-maroon">{w.telugu}</span>
              <span className="text-muted text-[16px]">
                {" "}· {w.english}
                {done ? (due ? " · review due" : " · learned") : current ? " · next" : ""}
              </span>
            </div>
          </div>
        );
      })}
      <div className="flex items-center">
        <span className="w-[76px] h-[76px] rounded-full bg-line flex items-center justify-center shrink-0 shadow-[0_5px_0_rgba(46,33,24,.18)]">
          <Star size={32} weight="fill" color="#B9A58C" />
        </span>
        <span className="ml-4 text-muted font-semibold">Keep talking — new words from Ammamma appear here</span>
      </div>
    </div>
  );
}
