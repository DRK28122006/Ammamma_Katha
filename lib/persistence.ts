// Shared types, streak logic and persistence.
//
// No mock data: a fresh state is zero/empty (0 XP, no learn days, no words,
// no freezes) plus exactly ONE sample story and its dummy chat, every item
// flagged `isSample: true` so the UI can label it "Sample" and sync can
// exclude it. Everything else in the state is real user data only.
// Demo mode (no SARVAM_API_KEY) still works; `demo` on a message records
// that its pipeline ran without the live API, it does not mean sample data.
// Audio blobs live in IndexedDB (lib/audio.ts); this file persists
// everything else in localStorage.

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
  /** Which relative's chat this belongs to (see Conversation). Absent on
   *  pre-relatives data and on sync payloads from older phones = the
   *  default Ammamma conversation; always read via conversationIdOf(). */
  conversationId?: string;
  audioId?: string;
  appVoiceAudioId?: string;
  lesson?: LessonData;
  lessonDone?: boolean;
  /** Per-field edit times (ms). Sync merges pin/reaction/seen/lesson
   *  field-by-field on these, so a pin on one phone and a reaction on
   *  the other both survive instead of whole-item LWW dropping one.
   *  Absent on pre-field-merge data: sync falls back to updatedAt.
   *  A cleared reaction is `reactionAt` set with `reaction` absent. */
  lessonDoneAt?: number;
  reacted?: boolean;
  reaction?: string;
  reactionAt?: number;
  pinned?: boolean;
  pinnedAt?: number;
  seenAt?: number;
  quotedId?: string;
  quotedText?: string;
  seen?: boolean;
  demo?: boolean;
  /** True only for the one built-in sample chat. Never set on user data. */
  isSample?: boolean;
  /** Last edit time (ms). Sync (lib/sync.ts) does last-write-wins on this;
   *  stamp it on every mutation, falling back to createdAt when absent. */
  updatedAt?: number;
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
  /** Last review/edit time (ms), for sync last-write-wins. */
  updatedAt?: number;
}

export interface Chapter {
  id: string;
  title: string;
  titleTelugu: string;
  thread: string;
  /** Relative whose voice notes grew this chapter; absent = default. */
  conversationId?: string;
  msgIds: string[];
  status: "draft" | "pending" | "approved" | "private";
  /** When `status` last changed (ms), for field-level sync merge: an
   *  approval on one phone must not be undone by a msgIds edit on the
   *  other, and vice versa. */
  statusAt?: number;
  createdAt: number;
  /** True only for the one built-in sample story. Never set on user data. */
  isSample?: boolean;
  /** Last edit time (ms), for sync last-write-wins. */
  updatedAt?: number;
  /** @deprecated pre-v3 name for isSample; kept so old stored JSON parses. */
  seeded?: boolean;
}

/** One relative the grandchild talks to. The elder side stays a single
 *  direct chat (the default conversation); extra relatives exist only in
 *  the grandchild's chat list. Each relative needs their OWN family code
 *  on their own phone — pairCodeNote says so in the UI, honestly: sync
 *  currently links one pair of phones, so a new relative's thread is
 *  separate on this phone until their phone is the linked one. */
export interface Conversation {
  id: string;
  name: string;
  relation: string;
  createdAt: number;
  updatedAt?: number;
  /** Shown in the chat list so nobody expects one code to cover everyone. */
  pairCodeNote?: string;
}

export const DEFAULT_CONVERSATION_ID = "ammamma";
export const PAIR_CODE_NOTE =
  "Needs their own family code on their phone — one code links one pair of phones, so this thread stays on this phone until their phone is linked.";

export function defaultConversation(): Conversation {
  return {
    id: DEFAULT_CONVERSATION_ID, name: "Ammamma", relation: "Grandmother",
    createdAt: 0, pairCodeNote: PAIR_CODE_NOTE,
  };
}

/** The conversation a message/chapter belongs to (legacy = default). */
export function conversationIdOf(item: { conversationId?: string }): string {
  return item.conversationId || DEFAULT_CONVERSATION_ID;
}

/** Dedupe/sanitize a stored conversation list; default always present,
 *  always first, so the elder's one chat can never disappear. */
export function ensureConversations(raw: unknown): Conversation[] {
  const out: Conversation[] = [defaultConversation()];
  if (Array.isArray(raw)) {
    for (const c of raw as Partial<Conversation>[]) {
      if (!c || typeof c.id !== "string" || !c.id || c.id === DEFAULT_CONVERSATION_ID) {
        // Keep a renamed default if one was stored.
        if (c?.id === DEFAULT_CONVERSATION_ID) {
          if (typeof c.name === "string" && c.name.trim()) out[0].name = c.name.trim().slice(0, 60);
          if (typeof c.relation === "string" && c.relation.trim()) out[0].relation = c.relation.trim().slice(0, 60);
        }
        continue;
      }
      if (out.some((x) => x.id === c.id)) continue;
      out.push({
        id: c.id,
        name: (typeof c.name === "string" && c.name.trim() ? c.name.trim() : "Relative").slice(0, 60),
        relation: (typeof c.relation === "string" && c.relation.trim() ? c.relation.trim() : "Relative").slice(0, 60),
        createdAt: Number.isFinite(c.createdAt) ? Number(c.createdAt) : 0,
        updatedAt: Number.isFinite(c.updatedAt) ? Number(c.updatedAt) : undefined,
        pairCodeNote: typeof c.pairCodeNote === "string" && c.pairCodeNote ? c.pairCodeNote : PAIR_CODE_NOTE,
      });
    }
  }
  return out;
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
  if (/sunday/i.test(sentence) || sentence.includes("ఆదివారం")) {
    // Same word, mirrored: the grandchild learns the TELUGU word
    // (ఆదివారం primary, English options); Ammamma learns "Sunday".
    return learner === "ammamma"
      ? { id: "sunday", word: "Sunday", transliteration: "Aadivaaram", meaning: "ఆదివారం", options: ["ఆదివారం", "సోమవారం", "శుక్రవారం"], correct: "ఆదివారం", learnLang: "english" }
      : { id: "sunday", word: "ఆదివారం", transliteration: "Aadivaaram", meaning: "Sunday", options: ["Sunday", "Monday", "Friday"], correct: "Sunday", learnLang: "telugu" };
  }
  if (learner === "ammamma") {
    return { id: "sunday", word: "Sunday", transliteration: "Aadivaaram", meaning: "ఆదివారం", options: ["ఆదివారం", "సోమవారం", "శుక్రవారం"], correct: "ఆదివారం", learnLang: "english" };
  }
  return lessonForWord(WORDS[0], learner);
}

/**
 * A lesson is stored for the RECEIVER (grandchild learns Telugu from
 * Ammamma's note; Ammamma learns English from his). If the sender opens
 * the lesson on their own message, mirror it so they still learn the
 * other language — never show the grandchild an English-primary lesson.
 */
export function lessonForViewer(lesson: LessonData, viewer: Role): LessonData {
  const want: Lang = viewer === "grandchild" ? "telugu" : "english";
  if (lesson.learnLang === want) return lesson;
  const known = WORDS.find((w) => w.id === lesson.id);
  if (known) return lessonForWord(known, viewer);
  if (lesson.id === "sunday" || lesson.word === "Sunday" || lesson.word === "ఆదివారం") {
    return demoLessonFor("Sunday", viewer);
  }
  const distractors: Record<Lang, string[]> = {
    telugu: ["Monday", "Friday"], english: ["సోమవారం", "శుక్రవారం"],
  };
  return {
    ...lesson,
    word: lesson.meaning,
    meaning: lesson.word,
    options: [lesson.word, ...distractors[want]],
    correct: lesson.word,
    learnLang: want,
  };
}

const T0 = Date.UTC(2026, 11, 26, 4, 54); // fixed: avoids SSR hydration mismatch

/** Thread the sample chat lives in. Real messages may join the same thread;
 *  tell them apart by `isSample`, never by thread name. */
export const SAMPLE_THREAD = "Childhood home";
export const SAMPLE_CHAPTER_ID = "sample-ch-home";
/** Ids seeded by the pre-v3 mock state; migration strips exactly these. */
const LEGACY_SEED_MSG_IDS = new Set([
  "s-home-1", "s-home-2", "s-home-3", "s-home-4",
  "s-food-1", "s-food-2", "s-food-3",
]);
const LEGACY_SEED_CHAPTER_IDS = new Set(["ch-home", "ch-food"]);

function sampleMsg(
  p: Partial<Message> & Pick<Message, "id" | "sender" | "transcript" | "translation" | "language">,
  mins: number,
): Message {
  const at = T0 + mins * 60000;
  const label = ({ 0: "10:24 AM", 2: "10:26 AM", 5: "10:29 AM", 9: "10:33 AM" } as Record<number, string>)[mins] ?? "10:24 AM";
  return {
    kind: "voice", durationSec: 10, status: "heard", createdAt: at, updatedAt: at,
    time: label, thread: SAMPLE_THREAD, conversationId: DEFAULT_CONVERSATION_ID,
    seen: true, demo: true, isSample: true, ...p,
  };
}

// The ONE sample story + dummy chat. Clearly sample (isSample on every item,
// "Sample" in the chapter title); the UI must label it as such. It is not
// counted as user data anywhere: no XP, no streak, no sharing approval
// (status "private"), and lib/sync.ts never syncs it.
export const SAMPLE_MESSAGES: Message[] = [
  sampleMsg({
    id: "sample-home-1", sender: "ammamma", language: "telugu", durationSec: 14,
    transcript: "మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో ఉండేది. వర్షం వస్తే పైకప్పు నుంచి నీళ్లు కారేవి.",
    translation: "When I was small, our house had mud walls. When it rained, water would drip through the roof.",
    lesson: lessonForWord(WORDS[0], "grandchild"),
  }, 0),
  sampleMsg({
    id: "sample-home-2", sender: "grandchild", language: "english", durationSec: 5,
    transcript: "Did the rain really come inside the house, Ammamma?",
    translation: "వర్షం నిజంగా ఇంట్లోకి వచ్చేదా, అమ్మమ్మా?",
    quotedText: "మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో…",
    lesson: { id: "rain", word: "rain", meaning: "వర్షం", options: ["వర్షం", "ఎండ", "గాలి"], correct: "వర్షం", learnLang: "english" },
  }, 2),
  sampleMsg({
    id: "sample-home-3", sender: "ammamma", language: "telugu", durationSec: 16,
    transcript: "అమ్మ గది మూలలో ఒక కుండ పెట్టేది. టప్ టప్ అని నీళ్లు పడే శబ్దం విని మేము నవ్వేవాళ్లం.",
    translation: "Mother would keep a pot in the corner of the room. Hearing the tap-tap of the dripping water, we would all laugh.",
    lesson: lessonForWord(WORDS[2], "grandchild"),
  }, 5),
  sampleMsg({
    id: "sample-home-4", sender: "ammamma", language: "telugu", durationSec: 15,
    transcript: "సాయంత్రం దీపం వెలిగించి, మామిడి చెట్టు కింద కూర్చుని అమ్మ మాకు కథలు చెప్పేది. ఆ కథలే నాకు ఇప్పటికీ గుర్తు.",
    translation: "In the evening, lighting a lamp and sitting under the mango tree, Mother would tell us stories. I still remember those stories.",
    lesson: lessonForWord(WORDS[3], "grandchild"),
  }, 9),
];

export const SAMPLE_CHAPTERS: Chapter[] = [
  {
    id: SAMPLE_CHAPTER_ID, title: "Childhood Home", titleTelugu: "చిన్నప్పటి ఇల్లు",
    thread: SAMPLE_THREAD, conversationId: DEFAULT_CONVERSATION_ID,
    msgIds: SAMPLE_MESSAGES.map((m) => m.id),
    status: "private", createdAt: T0, updatedAt: T0, isSample: true,
  },
];

/** @deprecated Use SAMPLE_MESSAGES. Alias kept for existing imports; now
 *  contains only the one labelled sample chat, not mock user data. */
export const SEED_MESSAGES = SAMPLE_MESSAGES;
/** @deprecated Use SAMPLE_CHAPTERS. */
export const SEED_CHAPTERS = SAMPLE_CHAPTERS;

export interface SavedState {
  /** Schema version. v3 removed all seeded mock data (see migrateV2). */
  v: 3;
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
  /** Relatives in the grandchild's chat list (default Ammamma first). */
  conversations: Conversation[];
  /** Which relative's thread the grandchild last had open. */
  activeConversationId: string;
}

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Fresh state for a new user: zero/empty everything, plus the one labelled
 * sample story + dummy chat. Name kept for existing callers; it no longer
 * seeds any mock progress. `demo: true` only means "live API not yet
 * confirmed" — AppShell overwrites it from apiStatus() on mount.
 */
export function seedState(role: Role): SavedState {
  return {
    v: 3,
    messages: SAMPLE_MESSAGES,
    chapters: SAMPLE_CHAPTERS,
    words: [],
    xp: 0,
    learnDays: [],
    freeze: 0,
    freezeUsedDays: [],
    sharing: false,
    role,
    demo: true,
    conversations: [defaultConversation()],
    activeConversationId: DEFAULT_CONVERSATION_ID,
  };
}

/** Preferred name for seedState(). */
export const freshState = seedState;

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

const KEY = "ammamma-katha-v3";
const LEGACY_KEYS = ["ammamma-katha-v2", "ammamma-katha-v1"];

/** Shape of the pre-v3 stored state, only as far as migration reads it. */
interface LegacyState {
  v?: number;
  messages?: Message[];
  chapters?: Chapter[];
  words?: WordEntry[];
  xp?: number;
  learnDays?: string[];
  freeze?: number;
  freezeUsedDays?: string[];
  sharing?: boolean;
  role?: Role;
  demo?: boolean;
  conversations?: Conversation[];
  activeConversationId?: string;
}

const isSampleMsg = (m: Message) => m.isSample === true || LEGACY_SEED_MSG_IDS.has(m.id);
const isSampleChapter = (c: Chapter) =>
  c.isSample === true || c.seeded === true || LEGACY_SEED_CHAPTER_IDS.has(c.id);

/**
 * Duplicate-id safety for stored data: the same id twice (double save,
 * double sync apply, crafted storage) collapses to ONE item — the newer
 * edit wins, ties break deterministically on content so every load of
 * the same bytes yields the same winner. Without this, one message can
 * render in two relatives' threads or a pin can resurrect from the
 * stale copy.
 */
export function dedupeById<T extends { id: string; updatedAt?: number; createdAt?: number }>(
  items: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing) { byId.set(item.id, item); continue; }
    const stamp = (x: T) => x.updatedAt ?? x.createdAt ?? 0;
    if (
      stamp(item) > stamp(existing) ||
      (stamp(item) === stamp(existing) && JSON.stringify(item) > JSON.stringify(existing))
    ) {
      byId.set(item.id, item);
    }
  }
  return [...byId.values()];
}

/**
 * Cross-relative isolation for stored messages: unknown conversations
 * fold into the default Ammamma thread (never into a named relative),
 * duplicates collapse, and a quote pointing at another relative's
 * message (or at nothing) is stripped — quoted text must never carry
 * one relative's words into another's thread.
 */
function sanitizeMessages(raw: Message[], convOf: (id?: string) => string): Message[] {
  const messages = dedupeById(
    raw
      .filter((m) => m && typeof m.id === "string" && m.id)
      .map((m) => ({ ...m, conversationId: convOf(m.conversationId) })),
  );
  const byId = new Map(messages.map((m) => [m.id, m]));
  return messages.map((m) => {
    if (!m.quotedId) return m;
    const target = byId.get(m.quotedId);
    if (target && conversationIdOf(target) === conversationIdOf(m)) return m;
    const { quotedId: _q, quotedText: _t, ...rest } = m;
    return rest;
  });
}

/** Chapters keep only msgIds that exist in the SAME conversation. */
function sanitizeChapters(
  raw: Chapter[],
  convOf: (id?: string) => string,
  messages: Message[],
): Chapter[] {
  const convByMsgId = new Map(messages.map((m) => [m.id, conversationIdOf(m)]));
  return dedupeById(
    raw
      .filter((c) => c && typeof c.id === "string" && c.id)
      .map((c) => {
        const conversationId = convOf(c.conversationId);
        return {
          ...c,
          conversationId,
          msgIds: [...new Set(Array.isArray(c.msgIds) ? c.msgIds : [])].filter(
            (id) => convByMsgId.get(id) === conversationId,
          ),
        };
      }),
  );
}

/** Words keep a sourceMsgId only when that message actually exists. */
function sanitizeWords(raw: WordEntry[], messages: Message[]): WordEntry[] {
  const ids = new Set(messages.map((m) => m.id));
  return dedupeById(raw.filter((w) => w && typeof w.id === "string" && w.id)).map((w) =>
    w.sourceMsgId && !ids.has(w.sourceMsgId) ? { ...w, sourceMsgId: undefined } : w,
  );
}

/**
 * v2 -> v3 migration: clear the old seeded mock, keep real user data.
 * - The 7 seeded messages / 2 seeded chapters are dropped and replaced by
 *   the one labelled sample story + chat. Real messages/chapters/words are
 *   kept; sample ids are stripped out of real chapters' msgIds, and a real
 *   chapter left with no messages is dropped.
 * - Mock progress cannot be separated from earned progress by subtraction
 *   alone, so counters are recomputed from real evidence: XP = 20 per word
 *   review (exactly how completeLesson awards it), learnDays = the days
 *   words were first learned. Repeat-review days are not stored anywhere,
 *   so a migrated streak can undercount — it never invents days.
 * - Freezes were seeded (2) and only ever spent against mock streak days,
 *   so freeze/freezeUsedDays reset to 0/[]. Sharing stays on only if a real
 *   (non-sample) chapter is actually approved.
 */
export function migrateLegacyState(old: LegacyState): SavedState {
  const conversations = ensureConversations(old.conversations);
  const knownConv = new Set(conversations.map((c) => c.id));
  const convOf = (id?: string) => (id && knownConv.has(id) ? id : DEFAULT_CONVERSATION_ID);
  const realMessages = sanitizeMessages(
    (Array.isArray(old.messages) ? old.messages : []).filter(
      (m) => m && typeof m.id === "string" && !isSampleMsg(m),
    ),
    convOf,
  );
  const realChapters = sanitizeChapters(
    (Array.isArray(old.chapters) ? old.chapters : []).filter(
      (c) => c && typeof c.id === "string" && !isSampleChapter(c),
    ),
    convOf,
    realMessages,
  ).filter((c) => c.msgIds.length > 0);
  const words = sanitizeWords(Array.isArray(old.words) ? old.words : [], realMessages);
  const learnDays = [...new Set(
    words.filter((w) => Number.isFinite(w.learnedAt)).map((w) => dayKey(new Date(w.learnedAt))),
  )].sort();
  return {
    v: 3,
    messages: [...SAMPLE_MESSAGES, ...realMessages],
    chapters: [...SAMPLE_CHAPTERS, ...realChapters],
    words,
    xp: 20 * words.reduce((n, w) => n + (Number.isFinite(w.reviews) ? Math.max(0, w.reviews) : 0), 0),
    learnDays,
    freeze: 0,
    freezeUsedDays: [],
    sharing: old.sharing === true && realChapters.some((c) => c.status === "approved"),
    role: old.role === "ammamma" ? "ammamma" : "grandchild",
    demo: old.demo !== false,
    conversations,
    activeConversationId: convOf(old.activeConversationId),
  };
}

/** Coerce a parsed v3 value into a safe SavedState, or null if unusable. */
function sanitizeV3(raw: unknown): SavedState | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<SavedState>;
  if (s.v !== 3 || !Array.isArray(s.messages) || !Array.isArray(s.chapters)) return null;
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []);
  // Pre-relatives v3 saves have no conversations: they migrate in place to
  // the single default Ammamma chat, every message stamped into it.
  const conversations = ensureConversations(s.conversations);
  const knownConv = new Set(conversations.map((c) => c.id));
  const convOf = (id?: string) => (id && knownConv.has(id) ? id : DEFAULT_CONVERSATION_ID);
  const messages = sanitizeMessages(s.messages, convOf);
  return {
    v: 3,
    messages,
    chapters: sanitizeChapters(s.chapters, convOf, messages),
    words: sanitizeWords(Array.isArray(s.words) ? s.words : [], messages),
    xp: num(s.xp),
    learnDays: strs(s.learnDays),
    freeze: num(s.freeze),
    freezeUsedDays: strs(s.freezeUsedDays),
    sharing: s.sharing === true,
    role: s.role === "ammamma" ? "ammamma" : "grandchild",
    demo: s.demo !== false,
    conversations,
    activeConversationId: convOf(s.activeConversationId),
  };
}

/**
 * Load saved state. A v3 value loads as-is (sanitized) — the sample is NOT
 * re-injected, so deleting it stays deleted. A legacy v1/v2 value is
 * migrated (mock cleared), written back under the v3 key, and the legacy
 * keys are removed so migration runs exactly once.
 */
export function loadState(): SavedState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitizeV3(JSON.parse(raw));
    for (const legacyKey of LEGACY_KEYS) {
      const legacyRaw = localStorage.getItem(legacyKey);
      if (!legacyRaw) continue;
      const migrated = migrateLegacyState(JSON.parse(legacyRaw) as LegacyState);
      saveState(migrated);
      LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
      return migrated;
    }
    return null;
  } catch { return null; }
}

export function saveState(s: SavedState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* demo continues in memory */ }
}

export function clearState() {
  try {
    localStorage.removeItem(KEY);
    LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch { /* noop */ }
}

/** Every storage key this app owns starts with one of these prefixes:
 *  chat state, sync meta, AI Ammamma history (ammamma-katha*), and role
 *  memory, walkthrough seen-flag, lesson progress/XP ledger, letters,
 *  daily-prompt dismissal, louder setting (ak-*). */
const APP_KEY_PREFIXES = ["ammamma-katha", "ak-"];
const isAppKey = (key: string) => APP_KEY_PREFIXES.some((p) => key.startsWith(p));

function sweepStorage(storage: Storage, preserve: Set<string>) {
  const doomed: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && isAppKey(key) && !preserve.has(key)) doomed.push(key);
  }
  doomed.forEach((k) => storage.removeItem(k));
}

/**
 * Delete/reset completeness, local half: EVERY app store, not just chat
 * state — localStorage + sessionStorage (role, walkthrough, lesson,
 * letters, AI history, sync meta…), Cache Storage, and the audio
 * IndexedDB database itself. Callers must first tombstone synced data
 * (lib/sync.ts deleteSyncedData) and stop the save-on-change effect, or
 * the next state save would recreate the chat key. `preserveLocalKeys`
 * exists for exactly one case: sync tombstones that could not be
 * delivered yet (offline) keep their queue so the deletion still
 * reaches the other phone — everything else still goes.
 */
export async function clearAllLocalData(
  opts: { preserveLocalKeys?: string[] } = {},
): Promise<void> {
  const preserve = new Set(opts.preserveLocalKeys ?? []);
  try { sweepStorage(localStorage, preserve); } catch { /* unavailable */ }
  try { sweepStorage(sessionStorage, new Set()); } catch { /* unavailable */ }
  try {
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n).catch(() => false)));
    }
  } catch { /* no Cache Storage: nothing cached to clear */ }
  try {
    if (typeof indexedDB !== "undefined") {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase("ammamma-katha-audio");
        const done = () => resolve();
        req.onsuccess = done;
        req.onerror = done;
        // Blocked by a still-open connection: deletion completes when it
        // closes; the store was already emptied by clearAudio() first.
        req.onblocked = done;
        setTimeout(done, 1500);
      });
    }
  } catch { /* unavailable */ }
}
