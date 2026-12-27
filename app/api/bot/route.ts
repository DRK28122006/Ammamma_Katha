import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody } from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// AI Ammamma bot: POST /api/bot { message, history?: [{role, content}] }
// Sarvam 105B (sarvam-105b-conversations) with a warm Telugu-grandmother
// persona that is ALWAYS labelled AI and never pretends to be a real person
// or the user's actual grandmother. Reply is strict JSON, validated here:
//   { telugu, english, word: { telugu, transliteration, english, options } }
// `word` feeds the same lesson loop as a real voice note (client passes it
// through lessonFromApi). Key stays server-side. Any failure falls back to a
// canned demo reply (demo:true) except 402, which is surfaced WITH the
// fallback body so the client can show the credits banner and keep chatting
// (same pattern as /api/lesson). No voice cloning anywhere: speech is the
// existing Bulbul app voice via /api/speak, labelled AI in the UI.

interface BotWord {
  telugu: string;
  transliteration: string;
  english: string;
  options: string[]; // 3 English meanings, exactly one === english
}

interface BotReply {
  telugu: string;
  english: string;
  word: BotWord;
  demo?: boolean;
}

const FALLBACKS: BotReply[] = [
  {
    telugu:
      "బాగున్నావా నాన్నా? నేను AI అమ్మమ్మను, నిజమైన మనిషిని కాదు. అయినా నీతో తెలుగు మాట్లాడటం నాకు చాలా ఇష్టం.",
    english:
      "How are you, dear? I am AI Ammamma, not a real person. Still, I love speaking Telugu with you.",
    word: { telugu: "ఇష్టం", transliteration: "ishtam", english: "liking", options: ["Liking", "Anger", "Hunger"] },
  },
  {
    telugu:
      "ఒక చిన్న కథ చెప్పనా? పాత రోజుల్లో వర్షం వస్తే ఇంటి పైకప్పు నుంచి నీళ్లు కారేవి. అది విని పిల్లలు నవ్వేవాళ్లు.",
    english:
      "Shall I tell a small story? In the old days, when it rained, water would drip through the house roof. Hearing that, the children would laugh.",
    word: { telugu: "వర్షం", transliteration: "varsham", english: "rain", options: ["Rain", "Sun", "Wind"] },
  },
  {
    telugu:
      "పప్పు అన్నం అంటే నీకు ఇష్టమా? కొంచెం నెయ్యి వేస్తే వాసన ఇల్లంతా వస్తుంది. నువ్వు ఈరోజు ఏం తిన్నావు, నాన్నా?",
    english:
      "Do you like dal and rice? Add a little ghee and the smell fills the whole house. What did you eat today, dear?",
    word: { telugu: "పప్పు", transliteration: "pappu", english: "dal", options: ["Dal", "Milk", "Book"] },
  },
  {
    telugu:
      "నువ్వు తెలుగు నేర్చుకోవడం చాలా బాగుంది. ప్రతిరోజూ ఒక చిన్న కథ వింటే, మాటలు వాటంతట అవే వస్తాయి.",
    english:
      "It is very good that you are learning Telugu. If you listen to one small story every day, the words will come on their own.",
    word: { telugu: "కథ", transliteration: "katha", english: "story", options: ["Story", "Song", "Food"] },
  },
];

function fallbackFor(message: string, historyLen: number): BotReply {
  let hash = historyLen;
  for (let i = 0; i < message.length; i++) hash = (hash * 31 + message.charCodeAt(i)) >>> 0;
  return { ...FALLBACKS[hash % FALLBACKS.length], demo: true };
}

const TELUGU_RE = /[ఀ-౿]/;

function validate(raw: unknown): BotReply | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const telugu = typeof r.telugu === "string" ? r.telugu.trim().slice(0, 600) : "";
  const english = typeof r.english === "string" ? r.english.trim().slice(0, 600) : "";
  const w = (r.word && typeof r.word === "object" ? r.word : {}) as Record<string, unknown>;
  const wordTelugu = typeof w.telugu === "string" ? w.telugu.trim().slice(0, 60) : "";
  const transliteration =
    typeof w.transliteration === "string" ? w.transliteration.trim().slice(0, 60) : "";
  const wordEnglish = typeof w.english === "string" ? w.english.trim().slice(0, 60) : "";
  let options = Array.isArray(w.options)
    ? w.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0).map((o) => o.trim().slice(0, 60))
    : [];
  if (!telugu || !TELUGU_RE.test(telugu) || !english) return null;
  if (!wordTelugu || !TELUGU_RE.test(wordTelugu) || !wordEnglish) return null;
  // Exactly 3 distinct options, one of them the correct meaning.
  options = [...new Set(options)];
  if (options.length !== 3) return null;
  if (!options.some((o) => o.toLowerCase() === wordEnglish.toLowerCase())) {
    options[2] = wordEnglish;
  }
  return {
    telugu,
    english,
    word: { telugu: wordTelugu, transliteration, english: wordEnglish, options },
  };
}

const SYSTEM_PROMPT =
  "You are \"AI Ammamma\", an AI character inside the Ammamma Katha app: a warm, " +
  "gentle Telugu grandmother persona for people who do not have a grandmother " +
  "they can talk to, and for grandchildren learning Telugu. " +
  "HARD RULES: You are an AI, never a real person. Never claim to be the user's " +
  "actual grandmother, to have a body, a home, or real memories of the user or " +
  "their family. If asked whether you are real, clearly and kindly say you are " +
  "AI Ammamma, an app character. Never claim you cooked, ate, travelled or did " +
  "anything today; share old-days stories as stories (\"in the old days...\", " +
  "\"imagine...\"). Never ask for personal details like address, phone, school " +
  "or passwords. No medical, financial or legal advice; if the user seems sad " +
  "or unsafe, be kind and gently suggest talking to a real person they trust, " +
  "and encourage real family contact whenever it fits. " +
  "STYLE: Reply in simple, warm Telugu (native script), 1-3 short sentences. " +
  "You may call the user నాన్నా now and then. Ask one gentle question back so " +
  "the chat continues, and make the reply easy for a Telugu learner. " +
  "OUTPUT: Reply with ONLY JSON, no markdown, exactly this shape: " +
  "{\"telugu\":\"<your Telugu reply>\",\"english\":\"<faithful English translation of it>\"," +
  "\"word\":{\"telugu\":\"<ONE teachable Telugu word that appears in your reply>\"," +
  "\"transliteration\":\"<latin spelling>\",\"english\":\"<its English meaning>\"," +
  "\"options\":[\"<correct meaning>\",\"<wrong meaning>\",\"<wrong meaning>\"]}}. " +
  "Options are short English meanings; exactly one is correct and equals word.english.";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const message: string = typeof body.message === "string" ? body.message.slice(0, 1000) : "";
  const history: { role: "user" | "assistant"; content: string }[] = Array.isArray(body.history)
    ? body.history
        .filter(
          (h: unknown): h is { role: string; content: string } =>
            !!h && typeof h === "object" &&
            ((h as { role?: unknown }).role === "user" || (h as { role?: unknown }).role === "assistant") &&
            typeof (h as { content?: unknown }).content === "string",
        )
        .slice(-8)
        .map((h) => ({ role: h.role as "user" | "assistant", content: h.content.slice(0, 500) }))
    : [];
  const apiKey = sarvamKey();
  const fallback = () => fallbackFor(message, history.length);

  if (!apiKey || !message.trim()) return NextResponse.json(fallback());

  const res = await sarvamFetch("/v2/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "sarvam-105b-conversations",
      max_tokens: 500,
      n: 1,
      temperature: 0.7,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...history,
        { role: "user", content: message },
      ],
    }),
  }, apiKey);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errBody = upstreamErrorBody("AI Ammamma", res.status, data); // logs detail
    if (res.status === 402) {
      return NextResponse.json({ ...errBody, ...fallback() }, { status: 402 });
    }
    return NextResponse.json({ ...fallback(), status: res.status });
  }
  try {
    const raw = data.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(String(raw).replace(/```json|```/g, "").trim());
    const reply = validate(parsed);
    if (!reply) throw new Error("bad bot reply shape");
    return NextResponse.json(reply);
  } catch {
    return NextResponse.json(fallback());
  }
}
