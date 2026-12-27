"use client";

import { useState } from "react";
import { Check, LockKey } from "@phosphor-icons/react";
import type { LessonData, WordEntry } from "../../lib/persistence";
import { WORDS, lessonForWord } from "../../lib/persistence";
import { JasmineBud, JasmineFlower } from "../design/Identity";

const OFFSETS = [0, 64, 128, 192, 128, 64, 0, 64];

/**
 * Word path as jasmine: open flower = learned or next to learn,
 * bud = locked. Tapping a locked bud explains how to unlock it.
 */
export function LearnPath({ words, onLesson, bloomId }: {
  words: WordEntry[];
  onLesson: (lesson: LessonData) => void;
  bloomId?: string | null;
}) {
  const learnedIds = new Set(words.map((w) => w.id));
  const [lockedNote, setLockedNote] = useState("");
  const nextIdx = WORDS.findIndex((w) => !learnedIds.has(w.id));
  const shown = WORDS.filter((w, i) => learnedIds.has(w.id) || i === nextIdx);
  if (words.length === 0) {
    return (
      <div className="bg-white rounded-[22px] px-[18px] py-6 text-center flex flex-col items-center gap-2">
        <JasmineBud size={54} />
        <p className="font-extrabold text-[17px] leading-[1.42]">No words yet</p>
        <p className="text-muted text-[14px] font-medium leading-[1.42]">
          Your path is empty. Talk to Ammamma — each voice note adds one real word here.
        </p>
      </div>
    );
  }
  return (
    <div>
      {lockedNote && (
        <p className="bg-peach rounded-[18px] px-[18px] py-5 text-[16px] font-bold leading-[1.42] text-maroon mb-[26px]" role="status">
          {lockedNote}
        </p>
      )}
      {shown.map((w) => { const i = WORDS.indexOf(w);
        const done = learnedIds.has(w.id);
        const current = !done && WORDS.slice(0, i).every((x) => learnedIds.has(x.id));
        const locked = !done && !current;
        const entry = words.find((x) => x.id === w.id);
        const due = entry ? entry.dueAt <= Date.now() : false;
        const prev = WORDS[i - 1];
        return (
          <div key={w.id} className="flex items-center mb-3.5" style={{ marginLeft: OFFSETS[i] }}>
            <button
              onClick={() => {
                if (locked) {
                  setLockedNote(`“${w.telugu}” is still a bud — locked. Finish “${prev?.telugu}” first and this flower opens.`);
                  return;
                }
                setLockedNote("");
                onLesson(lessonForWord(w, "grandchild"));
              }}
              aria-label={locked ? `${w.english}, locked bud` : `Lesson: ${w.english}${done ? ", learned" : ", next"}`}
              className="relative rounded-full flex items-center justify-center shrink-0" style={{ width: locked ? 60 : 80, height: locked ? 60 : 80 }}>
              <span className={bloomId === w.id ? "ak-bloom-slow inline-block" : "inline-block"}>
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
            <div className="ml-4">
              <span lang="te" className="text-[24px] font-extrabold text-maroon block leading-[1.42]">{w.telugu}</span>
              <span className="text-muted text-[14px] font-medium leading-[1.42]">
                {w.english}
                {done ? (due ? " · review due" : " · learned") : current ? " · next" : " · locked"}
              </span>
            </div>
          </div>
        );
      })}
      <div className="flex items-center">
        <span className="w-[60px] h-[60px] rounded-full flex items-center justify-center shrink-0">
          <JasmineBud size={60} />
        </span>
        <span className="ml-4 text-muted text-[14px] font-medium leading-[1.42]">Keep talking — new words from Ammamma bloom here</span>
      </div>
    </div>
  );
}
