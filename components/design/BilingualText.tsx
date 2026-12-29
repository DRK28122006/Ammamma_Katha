"use client";

import type { Role } from "../../lib/persistence";

/**
 * The one bilingual standard for the whole app:
 *
 *   The VIEWER's language comes first and biggest; the other language
 *   follows underneath, smaller. Never side-by-side, never the other
 *   way round.
 *
 *   - viewer "grandchild" (or lang "en") -> English first, Telugu below
 *   - viewer "ammamma"    (or lang "te") -> Telugu first, English below
 *
 * Use this instead of hand-ordering EN/TE pairs in screens, so every
 * surface reads the same way for the same person. Either string may be
 * omitted; a single-language call renders just that line.
 *
 * Role screens must pass `viewer` (or `lang`): the no-viewer default is
 * English-first and is only for neutral/grandchild-facing surfaces.
 * An elder surface that forgets `viewer="ammamma"` would read
 * English-first, which breaks the standard for her.
 */
export type ViewerLanguage = "en" | "te";

export interface BilingualTextProps {
  /** English line. */
  en?: string;
  /** Telugu line (rendered with lang="te"). */
  te?: string;
  /** Who is looking: ammamma sees Telugu first, grandchild English first. */
  viewer?: Role;
  /** Explicit language order; wins over `viewer` when both are given. */
  lang?: ViewerLanguage;
  /** Classes for the wrapper. */
  className?: string;
  /** Classes for the first (viewer-language) line. */
  primaryClassName?: string;
  /** Classes for the second line. */
  secondaryClassName?: string;
  /** Centre both lines (titles, promises). Default: left aligned. */
  center?: boolean;
}

/** Canonical word-pair order: grandchild English = Telugu, elder Telugu = English.
 * Lesson data stores word/meaning in LEARNING direction (flips by sender),
 * so pairs must be re-derived here, never rendered word = meaning raw. */
export function orderedPair(en: string, te: string, viewer?: Role): { first: string; firstLang: ViewerLanguage; second: string; secondLang: ViewerLanguage } {
  return viewer === "ammamma"
    ? { first: te, firstLang: "te", second: en, secondLang: "en" }
    : { first: en, firstLang: "en", second: te, secondLang: "te" };
}
export function lessonPair(lesson: { word: string; meaning: string; learnLang: string }): { en: string; te: string } {
  return lesson.learnLang === "telugu"
    ? { te: lesson.word, en: lesson.meaning }
    : { en: lesson.word, te: lesson.meaning };
}
export function WordPair({ en, te, viewer, className = "" }: { en: string; te: string; viewer?: Role; className?: string }) {
  const p = orderedPair(en, te, viewer);
  return (
    <span className={className}>
      <span lang={p.firstLang}>{p.first}</span> = <span lang={p.secondLang}>{p.second}</span>
    </span>
  );
}

export function viewerLanguage(viewer?: Role, lang?: ViewerLanguage): ViewerLanguage {
  if (lang) return lang;
  return viewer === "ammamma" ? "te" : "en";
}

export function BilingualText({
  en,
  te,
  viewer,
  lang,
  className = "",
  primaryClassName = "text-[19px] font-extrabold leading-[1.4]",
  secondaryClassName = "text-[15px] font-semibold leading-[1.45] opacity-80",
  center = false,
}: BilingualTextProps) {
  const first = viewerLanguage(viewer, lang);
  // Blank/whitespace strings are absent, not empty lines: an empty
  // primary line would push the real text into the smaller secondary
  // slot and silently invert the viewer's language order.
  const clean = (s?: string) => (s && s.trim() ? s : undefined);
  const teLine = clean(te);
  const enLine = clean(en);
  const lines: { key: ViewerLanguage; text: string }[] = [];
  if (first === "te") {
    // Elder: essential Telugu only — English secondary is eye-load for her.
    if (teLine) lines.push({ key: "te", text: teLine });
    else if (enLine) lines.push({ key: "en", text: enLine });
  } else {
    if (enLine) lines.push({ key: "en", text: enLine });
    if (teLine) lines.push({ key: "te", text: teLine });
  }
  if (!lines.length) return null;
  return (
    <span className={`block ${center ? "text-center" : ""} ${className}`}>
      {lines.map((line, i) => (
        <span
          key={line.key}
          lang={line.key === "te" ? "te" : "en"}
          className={`block ${i === 0 ? primaryClassName : `mt-0.5 ${secondaryClassName}`}`}
        >
          {line.text}
        </span>
      ))}
    </span>
  );
}
