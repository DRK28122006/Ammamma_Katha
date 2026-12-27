// Shared types, real seeded story content, streak logic and persistence.
// Demo mode works fully without SARVAM_API_KEY. Audio blobs live in IndexedDB
// (lib/audio.ts); this file persists everything else in localStorage.

export type Role = "ammamma" | "grandchild";
export type Lang = "telugu" | "english";

export interface LessonData {
  id: string;
  word: string;
  transliteration?: string;
  meaning: string;
  options: string[];
  correct: string;
  learnLang: Lang;
}

export interface LessonWord {
  id: string;
  telugu: string;
  transliteration: string;
  english: string;
  options: string[];
  teluguOptions: string[];
}

export type PipelineStep = "transcribe" | "translate" | "lesson" | "speak" | "done";

export interface Message {
  id: string;
  sender: Role;
  kind: "voice" | "text";
  transcript: string;
  translation: string;
  language: Lang;
  durationSec: number;
  time: string;
  createdAt: number;
  status: "sending" | "sent" | "heard" | "failed";
  thread: string;
  audioId?: string;
  appVoiceAudioId?: string;
  lesson?: LessonData;
  lessonDone?: boolean;
  reacted?: boolean;
  reaction?: string;
  pinned?: boolean;
  quotedId?: string;
  quotedText?: string;
  seen?: boolean;
  demo?: boolean;
  pipelineStep?: PipelineStep;
  error?: string;
}

export interface WordEntry {
  id: string;
  telugu: string;
  english: string;
  transliteration: string;
  learnedAt: number;
  reviews: number;
  dueAt: number;
  sourceMsgId?: string;
}

export interface Chapter {
  id: string;
  title: string;
  titleTelugu: string;
  thread: string;
  msgIds: string[];
  status: "draft" | "pending" | "approved" | "private";
  createdAt: number;
  seeded?: boolean;
}

export const WORDS: LessonWord[] = [
  { id: "illu", telugu: "ఇల్లు", transliteration: "illu", english: "house", options: ["House", "Tree", "Rice"], teluguOptions: ["ఇల్లు", "చెట్టు", "అన్నం"] },
  { id: "varsham", telugu: "వర్షం", transliteration: "varsham", english: "rain", options: ["Rain", "Sun", "Wind"], teluguOptions: ["వర్షం", "ఎండ", "గాలి"] },
  { id: "kunda", telugu: "కుండ", transliteration: "kunda", english: "pot", options: ["Pot", "Plate", "Bag"], teluguOptions: ["కుండ", "పళ్లెం", "సంచి"] },
  { id: "deepam", telugu: "దీపం", transliteration: "deepam", english: "lamp", options: ["Lamp", "Book", "Door"], teluguOptions: ["దీపం", "పుస్తకం", "తలుపు"] },
  { id: "pappu", telugu: "పప్పు", transliteration: "pappu", english: "dal", options: ["Dal", "Milk", "Book"], teluguOptions: ["పప్పు", "పాలు", "పుస్తకం"] },
  { id: "ginne", telugu: "గిన్నె", transliteration: "ginne", english: "bowl", options: ["Bowl", "Spoon", "Glass"], teluguOptions: ["గిన్నె", "చెంచా", "గ్లాసు"] },
  { id: "chettu", telugu: "చెట్టు", transliteration: "chettu", english: "tree", options: ["Tree", "House", "Water"], teluguOptions: ["చెట్టు", "ఇల్లు", "నీళ్లు"] },
  { id: "katha", telugu: "కథ", transliteration: "katha", english: "story", options: ["Story", "Song", "Food"], teluguOptions: ["కథ", "పాట", "అన్నం"] },
];

export const ELECTRICITY = {
  english: "electricity",
  telugu: "కరెంటు",
  options: ["కరెంటు", "నీళ్లు", "అన్నం"],
};

export function lessonForWord(w: LessonWord, learner: Role): LessonData {
  if (learner === "grandchild") {
    return { id: w.id, word: w.telugu, transliteration: w.transliteration, meaning: w.english, options: w.options, correct: w.english, learnLang: "telugu" };
  }
  return { id: w.id, word: w.english, transliteration: w.transliteration, meaning: w.telugu, options: w.teluguOptions, correct: w.telugu, learnLang: "english" };
}

export function lessonFromApi(
  raw: { word?: string; transliteration?: string; meaning?: string; options?: string[] },
  learner: Role,
): LessonData | null {
  if (!raw.word || !raw.meaning || !Array.isArray(raw.options) || raw.options.length !== 3) return null;
  const correct = raw.options.find((o) => o.toLowerCase() === String(raw.meaning).toLowerCase()) ?? raw.options[0];
  return {
    id: `w-${raw.word}`,
    word: raw.word,
    transliteration: raw.transliteration,
    meaning: raw.meaning,
    options: raw.options,
    correct,
    learnLang: learner === "grandchild" ? "telugu" : "english",
  };
}

export function demoLessonFor(sentence: string, learner: Role): LessonData {
  const hit = WORDS.find((w) => sentence.includes(w.telugu) || sentence.toLowerCase().includes(w.english));
  if (hit) return lessonForWord(hit, learner);
  if (learner === "ammamma") {
    // Her lesson comes from his actual message (Sunday), never an unrelated word.
    if (/sunday/i.test(sentence) || sentence.includes("ఆదివారం")) {
      return { id: "sunday", word: "Sunday", meaning: "ఆదివారం", options: ["ఆదివారం", "సోమవారం", "శుక్రవారం"], correct: "ఆదివారం", learnLang: "english" };
    }
    return { id: "sunday", word: "Sunday", meaning: "ఆదివారం", options: ["ఆదివారం", "సోమవారం", "శుక్రవారం"], correct: "ఆదివారం", learnLang: "english" };
  }
  return lessonForWord(WORDS[0], learner);
}

const T0 = Date.UTC(2026, 11, 26, 4, 54); // fixed: avoids SSR hydration mismatch
function seedMsg(
  p: Partial<Message> & Pick<Message, "id" | "sender" | "transcript" | "translation" | "language" | "thread">,
  mins: number,
): Message {
  const at = T0 + mins * 60000;
  const label = ({ 0: "10:24 AM", 2: "10:26 AM", 5: "10:29 AM", 9: "10:33 AM", 180: "1:24 PM", 183: "1:27 PM", 186: "1:30 PM" } as Record<number, string>)[mins] ?? "10:24 AM";
  return {
    kind: "voice", durationSec: 10, status: "heard", createdAt: at,
    time: label,
    seen: true, demo: true, ...p,
  };
}

// Real seeded stories. Chapter 1: Childhood Home. Chapter 2: Pappu Annam.
// These are the actual chat history, so Katha chapters play these very notes.
export const SEED_MESSAGES: Message[] = [
  seedMsg({
    id: "s-home-1", sender: "ammamma", language: "telugu", thread: "Childhood home", durationSec: 14, reacted: true,
    transcript: "మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో ఉండేది. వర్షం వస్తే పైకప్పు నుంచి నీళ్లు కారేవి.",
    translation: "When I was small, our house had mud walls. When it rained, water would drip through the roof.",
    lesson: lessonForWord(WORDS[0], "grandchild"),
  }, 0),
  seedMsg({
    id: "s-home-2", sender: "grandchild", language: "english", thread: "Childhood home", durationSec: 5,
    transcript: "Did the rain really come inside the house, Ammamma?",
    translation: "వర్షం నిజంగా ఇంట్లోకి వచ్చేదా, అమ్మమ్మా?",
    quotedText: "మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో…",
    lesson: { id: "rain", word: "rain", meaning: "వర్షం", options: ["వర్షం", "ఎండ", "గాలి"], correct: "వర్షం", learnLang: "english" },
  }, 2),
  seedMsg({
    id: "s-home-3", sender: "ammamma", language: "telugu", thread: "Childhood home", durationSec: 16,
    transcript: "అమ్మ గది మూలలో ఒక కుండ పెట్టేది. టప్ టప్ అని నీళ్లు పడే శబ్దం విని మేము నవ్వేవాళ్లం.",
    translation: "Mother would keep a pot in the corner of the room. Hearing the tap-tap of the dripping water, we would all laugh.",
    lesson: lessonForWord(WORDS[2], "grandchild"),
  }, 5),
  seedMsg({
    id: "s-home-4", sender: "ammamma", language: "telugu", thread: "Childhood home", durationSec: 15,
    transcript: "సాయంత్రం దీపం వెలిగించి, మామిడి చెట్టు కింద కూర్చుని అమ్మ మాకు కథలు చెప్పేది. ఆ కథలే నాకు ఇప్పటికీ గుర్తు.",
    translation: "In the evening, lighting a lamp and sitting under the mango tree, Mother would tell us stories. I still remember those stories.",
    lesson: lessonForWord(WORDS[3], "grandchild"),
  }, 9),
  seedMsg({
    id: "s-food-1", sender: "ammamma", language: "telugu", thread: "Today's food", durationSec: 12, status: "sent", seen: false,
    transcript: "ఈరోజు పప్పు, అన్నం చేశాను. కొంచెం నెయ్యి వేస్తే వాసన ఇల్లంతా వస్తుంది.",
    translation: "Today I made dal and rice. Add a little ghee and the smell fills the whole house.",
    lesson: lessonForWord(WORDS[4], "grandchild"),
  }, 180),
  seedMsg({
    id: "s-food-2", sender: "grandchild", language: "english", thread: "Today's food", durationSec: 4, status: "sent", seen: false,
    transcript: "Save some for me, Ammamma! I will come on Sunday.",
    translation: "నాకోసం కొంచెం ఉంచు అమ్మమ్మా! ఆదివారం వస్తాను.",
    lesson: { id: "sunday", word: "Sunday", meaning: "ఆదివారం", options: ["ఆదివారం", "సోమవారం", "శుక్రవారం"], correct: "ఆదివారం", learnLang: "english" },
  }, 183),
  seedMsg({
    id: "s-food-3", sender: "ammamma", language: "telugu", thread: "Today's food", durationSec: 11, status: "sent", seen: false,
    transcript: "నీ కోసం ఒక గిన్నె పక్కన పెట్టాను. నువ్వు వచ్చినప్పుడు వేడిగా వడ్డిస్తాను, సరేనా?",
    translation: "I have kept a bowl aside for you. When you come, I will serve it hot, alright?",
    lesson: lessonForWord(WORDS[5], "grandchild"),
  }, 186),
];

export const SEED_CHAPTERS: Chapter[] = [
  {
    id: "ch-home", title: "Childhood Home", titleTelugu: "చిన్నప్పటి ఇల్లు", thread: "Childhood home",
    msgIds: ["s-home-1", "s-home-2", "s-home-3", "s-home-4"], status: "approved", createdAt: T0, seeded: true,
  },
  {
    id: "ch-food", title: "Pappu Annam", titleTelugu: "పప్పు అన్నం", thread: "Today's food",
    msgIds: ["s-food-1", "s-food-2", "s-food-3"], status: "private", createdAt: T0 + 180 * 60000, seeded: true,
  },
];

export interface SavedState {
  v: 2;
  messages: Message[];
  chapters: Chapter[];
  words: WordEntry[];
  xp: number;
  learnDays: string[];
  freeze: number;
  freezeUsedDays: string[];
  sharing: boolean;
  role: Role;
  demo: boolean;
}

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function seedState(role: Role): SavedState {
  const learnDays = [5, 4, 3, 2, 1, 0].map((d) => dayKey(new Date(Date.now() - d * 86400000)));
  return {
    v: 2,
    messages: SEED_MESSAGES,
    chapters: SEED_CHAPTERS,
    words: [],
    xp: 120,
    learnDays,
    freeze: 2,
    freezeUsedDays: [],
    sharing: false,
    role,
    demo: true,
  };
}

export function computeStreak(learnDays: string[], freezeUsedDays: string[]): number {
  const days = new Set([...learnDays, ...freezeUsedDays]);
  let streak = 0;
  const cursor = new Date();
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
    if (streak > 3650) break;
  }
  return streak;
}

export function applyFreeze(s: SavedState): SavedState {
  const yesterday = dayKey(new Date(Date.now() - 86400000));
  const dayBefore = dayKey(new Date(Date.now() - 2 * 86400000));
  const learned = new Set(s.learnDays);
  if (
    s.freeze > 0 &&
    !learned.has(yesterday) &&
    !s.freezeUsedDays.includes(yesterday) &&
    (learned.has(dayBefore) || s.freezeUsedDays.includes(dayBefore))
  ) {
    return { ...s, freeze: s.freeze - 1, freezeUsedDays: [...s.freezeUsedDays, yesterday] };
  }
  return s;
}

const KEY = "ammamma-katha-v2";

export function loadState(): SavedState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedState;
    return parsed.v === 2 ? parsed : null;
  } catch { return null; }
}

export function saveState(s: SavedState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* demo continues in memory */ }
}

export function clearState() {
  try { localStorage.removeItem(KEY); localStorage.removeItem("ammamma-katha-v1"); } catch { /* noop */ }
}
