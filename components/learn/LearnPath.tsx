"use client";

import { useState } from "react";
import { Check, LockKey } from "@phosphor-icons/react";
import type { LessonData, WordEntry } from "../../lib/persistence";
import { WORDS, lessonForWord } from "../../lib/persistence";
import { JasmineBud, JasmineFlower } from "../design/Identity";

const OFFSETS = [0, 64, 104, 56, 0, 64, 104, 56];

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
  return (
    <div>
      {lockedNote && (
        <p className="bg-[#FBEFD2] border border-[#E9C98A] rounded-2xl px-4 py-3 text-[15px] font-semibold text-maroon mb-5" role="status">
          {lockedNote}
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
          <div key={w.id} className="flex items-center mb-5" style={{ marginLeft: OFFSETS[i] }}>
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
              className={`relative w-[80px] h-[80px] rounded-full flex items-center justify-center shrink-0 shadow-[0_5px_0_rgba(46,33,24,.22)] ${
                done ? "bg-[#E2F0EC] border-2 border-teal" : current ? "bg-[#FBEFD2] border-2 border-turmeric" : "bg-surface border-2 border-line"}`}>
              <span className={bloomId === w.id ? "ak-bloom-slow inline-block" : "inline-block"}>
                {locked ? <JasmineBud size={44} /> : <JasmineFlower size={50} />}
              </span>
              {done && (
                <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-forest flex items-center justify-center border-2 border-paper">
                  <Check size={15} weight="bold" color="#FFF6E3" />
                </span>
              )}
              {locked && (
                <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-line flex items-center justify-center border-2 border-paper">
                  <LockKey size={14} weight="fill" color="#6B5546" />
                </span>
              )}
            </button>
            <div className="ml-4">
              <span lang="te" className="text-[23px] font-bold text-maroon">{w.telugu}</span>
              <span className="text-muted text-[16px]">
                {" "}· {w.english}
                {done ? (due ? " · review due" : " · learned") : current ? " · next flower" : " · locked bud"}
              </span>
            </div>
          </div>
        );
      })}
      <div className="flex items-center">
        <span className="w-[80px] h-[80px] rounded-full bg-surface border-2 border-line flex items-center justify-center shrink-0 shadow-[0_5px_0_rgba(46,33,24,.15)]">
          <JasmineBud size={44} />
        </span>
        <span className="ml-4 text-muted font-semibold">Keep talking — new words from Ammamma bloom here</span>
      </div>
    </div>
  );
}
