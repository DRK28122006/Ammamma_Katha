import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody, INPUT_CAPS, rateLimitGate, readJsonBody } from "../../../lib/server-sarvam";
import { demoLessonFor } from "../../../lib/persistence";

export const dynamic = "force-dynamic";

// Sarvam 105B lesson generation: POST https://api.sarvam.ai/v2/chat/completions
// model=sarvam-105b-conversations, max_tokens always set, n=1, strict JSON
// validated server-side; any failure falls back to a vocab-matched demo lesson
// (except 402, which is surfaced so the client can show the credits banner).
export async function POST(request: Request) {
  const { body, tooLarge } = await readJsonBody(request);
  const sentence: string = (typeof body.sentence === "string" ? body.sentence : "").slice(0, INPUT_CAPS.lessonChars);
  const learner: "ammamma" | "grandchild" = body.learner === "ammamma" ? "ammamma" : "grandchild";
  const apiKey = sarvamKey();

  const fallback = () => {
    const l = demoLessonFor(sentence, learner);
    return { demo: true, word: l.word, transliteration: l.transliteration, meaning: l.meaning, options: l.options };
  };

  if (tooLarge) return NextResponse.json({ ...fallback(), error: "Sentence too large" }, { status: 413 });
  if (!apiKey || !sentence.trim()) return NextResponse.json(fallback());
  const gate = rateLimitGate(request, "lesson");
  if (gate && !gate.allowed) {
    // Labelled demo lesson instead of an error, same as upstream failure.
    return NextResponse.json(
      { ...fallback(), rateLimited: true, retryAfterSec: gate.retryAfterSec },
      { headers: { "Retry-After": String(gate.retryAfterSec) } },
    );
  }

  const learnLang = learner === "grandchild" ? "Telugu" : "English";
  const meaningLang = learner === "grandchild" ? "English" : "Telugu (native script)";
  const res = await sarvamFetch("/v2/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "sarvam-105b-conversations",
      max_tokens: 300,
      n: 1,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            `Pick ONE common ${learnLang} word from the family voice-note sentence for a 1-minute lesson. ` +
            `Reply with ONLY JSON, no markdown: {"word":"<${learnLang} word in native script>","transliteration":"<latin spelling>","meaning":"<${meaningLang} meaning>","options":["<correct meaning>","<wrong meaning>","<wrong meaning>"]}. ` +
            `Options are meanings in ${meaningLang}; exactly one is correct.`,
        },
        { role: "user", content: sentence },
      ],
    }),
  }, apiKey);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errBody = upstreamErrorBody("Lesson", res.status, data); // logs detail
    if (res.status === 402) {
      return NextResponse.json({ ...errBody, ...fallback() }, { status: 402 });
    }
    return NextResponse.json({ ...fallback(), status: res.status });
  }
  try {
    const raw = data.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(String(raw).replace(/```json|```/g, "").trim());
    if (!parsed.word || !parsed.meaning || !Array.isArray(parsed.options) || parsed.options.length !== 3) {
      throw new Error("bad lesson shape");
    }
    return NextResponse.json({
      word: String(parsed.word),
      transliteration: parsed.transliteration ? String(parsed.transliteration) : undefined,
      meaning: String(parsed.meaning),
      options: parsed.options.map(String),
    });
  } catch {
    return NextResponse.json(fallback());
  }
}
