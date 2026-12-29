"use client";

import { useState } from "react";
import { Check, LockKey } from "@phosphor-icons/react";
import type { LessonData, WordEntry } from "../../lib/persistence";
import { WORDS, lessonForWord } from "../../lib/persistence";
import { JasmineBud, JasmineFlower } from "../design/Identity";

// Gentle snake, kept inside one column: the offset is clamped so the
// word label always keeps room and never clips on a narrow phone.
const OFFSETS = [0, 40, 80, 120, 80, 40, 0, 40];

/**
 * Word path as jasmine, Duolingo-style: open flower = learned or next
 * to learn, bud = locked further up the path. The whole path is shown
 * so progress reads at a glance. Tapping a locked bud explains how to
 * unlock it right under that bud — feedback next to the tap, not at
 * the top of the list.
 */
export function LearnPath({ words, onLesson, bloomId }: {
  words: WordEntry[];
  onLesson: (lesson: LessonData) => void;
  bloomId?: string | null;
}) {
  const learnedIds = new Set(words.map((w) => w.id));
  const [lockedNote, setLockedNote] = useState<{ id: string; text: string } | null>(null);
  // Words learnt from real messages (e.g. ఆదివారం) are not in the
  // catalogue — they still bloom on the path, first.
  const extraLearned = words.filter((w) => !WORDS.some((x) => x.id === w.id));

  // Grandchild standard: English first, Telugu below — always.
  const label = (english: string, telugu: string, note = "") => (
    <div className="ml-4 flex-1 min-w-0">
      <span lang="en" className="text-[24px] font-extrabold text-maroon block leading-[1.45] [overflow-wrap:anywhere]">{english}</span>
      <span lang="te" className="text-muted text-[17px] font-bold leading-[1.5] block [overflow-wrap:anywhere]">{telugu}{note}</span>
    </div>
  );

  return (
    <div className="w-full min-w-0">
      {extraLearned.map((entry) => (
        <div key={entry.id} className="flex items-center mb-5 w-full min-w-0">
          <button type="button"
            onClick={() => onLesson({
              id: entry.id, word: entry.telugu, transliteration: entry.transliteration,
              meaning: entry.english,
              options: entry.id === "sunday" ? ["Sunday", "Monday", "Friday"] : [entry.english, "Tree", "Rice"],
              correct: entry.english, learnLang: "telugu",
            })}
            aria-label={`Lesson: ${entry.english}, learned`}
            className="relative rounded-full flex items-center justify-center shrink-0" style={{ width: 80, height: 80 }}>
            <JasmineFlower size={80} />
            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-forest flex items-center justify-center border-2 border-paper">
              <Check size={11} weight="bold" color="#FFFFFF" />
            </span>
          </button>
          {label(entry.english, entry.telugu, entry.dueAt <= Date.now() ? " · review" : "")}
        </div>
      ))}
      {words.length === 0 && (
        <p className="bg-white rounded-[18px] px-4 py-3 text-[15px] font-semibold leading-[1.55] text-ink mb-5 [overflow-wrap:anywhere]" role="status">
          First word: house = <span lang="te" className="font-extrabold text-maroon">ఇల్లు</span>
        </p>
      )}
      {WORDS.map((w, i) => {
        const done = learnedIds.has(w.id);
        const current = !done && WORDS.slice(0, i).every((x) => learnedIds.has(x.id));
        const locked = !done && !current;
        const entry = words.find((x) => x.id === w.id);
        const due = entry ? entry.dueAt <= Date.now() : false;
        const prev = WORDS[i - 1];
        return (
          <div key={w.id} className="mb-5 w-full min-w-0">
            <div className="flex items-center min-w-0"
              style={{ marginLeft: `clamp(0px, ${OFFSETS[i % OFFSETS.length]}px, max(0px, calc(100% - 250px)))` }}>
              <button type="button"
                onClick={() => {
                  if (locked) {
                    setLockedNote({
                      id: w.id,
                      text: `Finish “${prev?.english}” first.`,
                    });
                    return;
                  }
                  setLockedNote(null);
                  onLesson(lessonForWord(w, "grandchild"));
                }}
                aria-label={locked ? `${w.english}, locked bud` : `Lesson: ${w.english}${done ? ", learned" : ", next"}`}
                aria-expanded={locked ? lockedNote?.id === w.id : undefined}
                className="relative rounded-full flex items-center justify-center shrink-0" style={{ width: locked ? 60 : 80, height: locked ? 60 : 80 }}>
                <span className={bloomId === w.id && current ? "ak-bloom-slow inline-block" : "inline-block"}>
                  {locked ? <JasmineBud size={60} /> : <JasmineFlower size={80} />}
                </span>
                {done && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-forest flex items-center justify-center border-2 border-paper">
                    <Check size={11} weight="bold" color="#FFFFFF" />
                  </span>
                )}
                {locked && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white flex items-center justify-center border-2 border-line">
                    <LockKey size={12} weight="fill" color="#4f5b55" />
                  </span>
                )}
              </button>
              {label(w.english, w.telugu, done && due ? " · review" : "")}
            </div>
            {lockedNote?.id === w.id && (
              <p className="ak-page-in bg-peach rounded-[16px] px-4 py-3 text-[15px] font-bold leading-[1.55] text-maroon mt-2 [overflow-wrap:anywhere]" role="status">
                {lockedNote.text}
              </p>
            )}
          </div>
        );
      })}
      <div className="flex items-center w-full min-w-0">
        <span className="w-[60px] h-[60px] rounded-full flex items-center justify-center shrink-0">
          <JasmineBud size={60} />
        </span>
      </div>
    </div>
  );
}
