"use client";

import { useEffect, useState } from "react";

import { CaretDown, Microphone, PaperPlaneTilt, Sun, X } from "@phosphor-icons/react";
import { JasmineFlower } from "../design/Identity";

/**
 * Daily prompt: ONE real question a day for Ammamma, rotating by date.
 * The answer becomes a voice note, then a lesson, then a Katha chapter —
 * this card is only the entry point; recording stays with the caller
 * (AppShell chat composer) via the callback props.
 */

export interface DailyPromptData {
  id: string;
  telugu: string;
  english: string;
  /** Short thread/chapter name the answer can be filed under. */
  thread: string;
}

export const DAILY_PROMPTS: DailyPromptData[] = [
  {
    id: "childhood-home",
    telugu: "మీ చిన్నప్పుడు మీ ఇల్లు ఎలా ఉండేది?",
    english: "What was your house like when you were small?",
    thread: "Childhood home",
  },
  {
    id: "favourite-food",
    telugu: "మీకు అన్నిటికంటే ఇష్టమైన వంటకం ఏది? ఎవరు చేసేవాళ్లు?",
    english: "What is your favourite dish of all? Who used to make it?",
    thread: "Food memories",
  },
  {
    id: "school-days",
    telugu: "మీరు బడికి ఎలా వెళ్లేవాళ్లు? దారిలో ఏం చూసేవాళ్లు?",
    english: "How did you go to school? What did you see on the way?",
    thread: "School days",
  },
  {
    id: "rainy-day",
    telugu: "వర్షం వచ్చిన రోజు ఇంట్లో ఏం చేసేవాళ్లు?",
    english: "On a rainy day, what did everyone do at home?",
    thread: "Rainy days",
  },
  {
    id: "best-friend",
    telugu: "మీ చిన్ననాటి స్నేహితురాలు ఎవరు? మీరు కలిసి ఏం ఆడేవాళ్లు?",
    english: "Who was your childhood friend? What did you play together?",
    thread: "Old friends",
  },
  {
    id: "festival",
    telugu: "మీ చిన్నప్పుడు పండుగ రోజు ఇల్లు ఎలా ఉండేది?",
    english: "When you were small, what was the house like on a festival day?",
    thread: "Festivals",
  },
  {
    id: "mother-story",
    telugu: "మీ అమ్మ మీకు చెప్పిన కథ ఏదైనా గుర్తుందా?",
    english: "Do you remember a story your mother told you?",
    thread: "Mother's stories",
  },
  {
    id: "village-well",
    telugu: "మీ ఊరిలో నీళ్లు ఎక్కడి నుంచి తెచ్చేవాళ్లు?",
    english: "In your village, where did you fetch water from?",
    thread: "Village life",
  },
  {
    id: "first-saree",
    telugu: "మీ మొదటి చీర ఏ రంగుది? ఎవరు ఇచ్చారు?",
    english: "What colour was your first saree? Who gave it to you?",
    thread: "First saree",
  },
  {
    id: "evening-lamp",
    telugu: "కరెంటు లేని రోజుల్లో సాయంత్రం ఏం చేసేవాళ్లు?",
    english: "In the days without electricity, what did you do in the evenings?",
    thread: "Evenings then",
  },
  {
    id: "wedding-day",
    telugu: "మీ పెళ్లి రోజు మీకు బాగా గుర్తున్నది ఏది?",
    english: "What do you remember most clearly from your wedding day?",
    thread: "Wedding day",
  },
  {
    id: "mango-tree",
    telugu: "మీ ఇంటి దగ్గర ఏ చెట్టు ఉండేది? దాని కింద ఏం చేసేవాళ్లు?",
    english: "What tree stood near your house? What did you do under it?",
    thread: "The old tree",
  },
  {
    id: "train-journey",
    telugu: "మీరు మొదటిసారి రైలు ఎక్కినప్పుడు ఎక్కడికి వెళ్లారు?",
    english: "The first time you rode a train, where did you go?",
    thread: "First journeys",
  },
  {
    id: "advice",
    telugu: "మీ మనవడికి లేదా మనవరాలికి ఒక్క మాట చెప్పాలంటే ఏం చెబుతారు?",
    english: "If you could tell your grandchild just one thing, what would it be?",
    thread: "Ammamma's advice",
  },
];

/** Deterministic by local calendar date: same question all day, new one tomorrow. */
export function dailyPromptFor(date: Date = new Date()): DailyPromptData {
  const dayNumber = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000,
  );
  const idx = ((dayNumber % DAILY_PROMPTS.length) + DAILY_PROMPTS.length) % DAILY_PROMPTS.length;
  return DAILY_PROMPTS[idx];
}

export interface DailyPromptProps {
  /** Tap "Answer by voice" — caller opens the mic/composer for this prompt. */
  onAnswerVoice: (prompt: DailyPromptData) => void;
  /** Optional text-answer path. Omit to hide the text button. */
  onAnswerText?: (prompt: DailyPromptData) => void;
  /** Override the date (testing / preview). Defaults to today. */
  date?: Date;
  /** Who is being asked. "ammamma" shows Telugu first, bigger. Default "grandchild". */
  audience?: "ammamma" | "grandchild";
  className?: string;
  compact?: boolean;
}

export function DailyPrompt({
  onAnswerVoice,
  onAnswerText,
  date,
  audience = "grandchild",
  className = "",
  compact = false,
}: DailyPromptProps) {
  // Client-only: server timezone date can differ from the user's, which
  // would hydration-mismatch the question text. Shell renders on server.
  const [prompt, setPrompt] = useState<DailyPromptData | null>(date ? dailyPromptFor(date) : null);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { if (!date) setPrompt(dailyPromptFor()); }, [date]);
  useEffect(() => {
    try {
      const key = `ak-daily-dismissed-${new Date().toDateString()}`;
      if (localStorage.getItem(key)) setDismissed(true);
    } catch { /* noop */ }
  }, []);
  if (!prompt || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(`ak-daily-dismissed-${new Date().toDateString()}`, "1"); } catch { /* noop */ }
  };
  // Compact = one slim bar in chat, never a big card pushing the
  // conversation down. Tap to expand, X hides it for today.
  if (compact && !expanded) {
    return (
      <section aria-label="Today's question for Ammamma"
        className={`flex items-center gap-1.5 bg-white rounded-[16px] border border-line/70 shadow-sm pl-3 pr-1.5 py-1.5 ${className}`}>
        <Sun size={18} weight="bold" className="shrink-0 text-golddeep" aria-hidden />
        <button type="button" onClick={() => setExpanded(true)} aria-expanded={false}
          aria-label={`Today's question: ${prompt.english} Tap to read it in full.`}
          className="min-w-0 flex-1 min-h-[56px] text-left active:opacity-70">
          <span lang={audience === "ammamma" ? "te" : "en"} className={`block font-extrabold text-golddeep ${audience === "ammamma" ? "text-[13px] leading-[1.8] pb-0.5" : "text-[13px] uppercase tracking-wide leading-[1.25]"}`}>{audience === "ammamma" ? "ఈరోజు ప్రశ్న" : "Today's question for Ammamma"}</span>
          <span lang={audience === "ammamma" ? "te" : "en"} className={`block font-extrabold leading-[1.45] text-maroon ${audience === "ammamma" ? "text-[18px]" : "text-[15px]"}`}>
            {audience === "ammamma" ? prompt.telugu : prompt.english}
          </span>
        </button>
        <button type="button" onClick={() => onAnswerVoice(prompt)} aria-label="Ask Ammamma today's question by voice"
          className="flex min-h-[56px] shrink-0 items-center gap-1 rounded-full bg-maroon px-4 text-[15px] font-extrabold text-white active:scale-95">
          <Microphone size={18} weight="fill" aria-hidden /> {audience === "ammamma" ? "చెప్పండి" : "Ask"}
        </button>
        <button type="button" onClick={dismiss} aria-label="Hide today's question for today"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted active:scale-90">
          <X size={16} weight="bold" aria-hidden />
        </button>
      </section>
    );
  }
  const elder = audience === "ammamma";
  return (
    <section
      aria-label="Today's question for Ammamma"
      className={`bg-white rounded-[18px] ${compact ? "px-4 py-2.5" : "px-5 py-4"} ${className}`}
    >
      <p className="flex items-center gap-1.5 text-[13px] font-extrabold text-golddeep leading-[1.42]">
        <Sun size={17} weight="bold" aria-hidden />
        {elder ? "ఈరోజు ప్రశ్న · Today's question" : "Today's question for Ammamma"}
        {compact ? (
          <span className="ml-auto inline-flex">
            <button type="button" onClick={() => setExpanded(false)} aria-label="Collapse today's question" className="flex h-12 w-12 items-center justify-center rounded-full text-muted active:scale-90"><CaretDown size={17} weight="bold" className="rotate-180" aria-hidden /></button>
            <button type="button" onClick={dismiss} aria-label="Hide today's question for today" className="flex h-12 w-12 items-center justify-center rounded-full text-muted active:scale-90"><X size={16} weight="bold" aria-hidden /></button>
          </span>
        ) : <JasmineFlower size={17} className="ml-auto" />}
      </p>
      {elder ? (
        <>
          <p lang="te" className="text-[24px] font-extrabold text-maroon leading-[1.42] mt-1.5">
            {prompt.telugu}
          </p>
          <p className="text-[15px] font-medium text-muted leading-[1.42]">{prompt.english}</p>
        </>
      ) : (
        <>
          <p className={`${compact ? "text-[16px]" : "text-[20px]"} font-extrabold text-maroon leading-[1.35] mt-0.5`}>
            {prompt.english}
          </p>
          <p lang="te" className={`${compact ? "text-[14px]" : "text-[17px]"} font-semibold text-ink leading-[1.4]`}>{prompt.telugu}</p>
        </>
      )}
      {!compact && (<p className="text-[14px] font-medium text-muted leading-[1.42] mt-1.5">
        {elder
          ? "మీ గొంతుతో చెప్పండి. అది మీ కథ అవుతుంది. · Answer in your own voice. It becomes your story."
          : "Ask her by voice note. Her answer becomes a lesson, then a chapter of her story."}
      </p>)}
      <div className={`flex gap-2 ${compact ? "mt-2" : "mt-3"}`}>
        <button
          onClick={() => onAnswerVoice(prompt)}
          className={`flex-1 bg-maroon text-white font-bold leading-[1.28] rounded-[18px] px-4 flex items-center justify-center gap-2 ${compact ? "text-[15px] py-2 min-h-[56px]" : "text-[17px] py-3 min-h-[56px]"}`}
        >
          <Microphone size={22} weight="fill" aria-hidden />
          {elder ? "గొంతుతో చెప్పండి · Answer by voice" : "Answer by voice"}
        </button>
        {onAnswerText && (
          <button
            onClick={() => onAnswerText(prompt)}
            aria-label="Answer by text instead"
            className="bg-white text-forest font-bold text-[16px] leading-[1.28] rounded-[18px] px-4 py-3 min-h-[56px] border-2 border-forest flex items-center justify-center gap-2"
          >
            <PaperPlaneTilt size={20} weight="fill" aria-hidden />
            Type
          </button>
        )}
      </div>
    </section>
  );
}
