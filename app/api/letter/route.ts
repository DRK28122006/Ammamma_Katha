import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody, rateLimitGate, readJsonBody } from "../../../lib/server-sarvam";
import { letterByGlyph, letterById, type TeluguLetter } from "../../../components/learn/letters-data";

export const dynamic = "force-dynamic";

// Sarvam 105B letter lesson: POST https://api.sarvam.ai/v2/chat/completions
// model=sarvam-105b-conversations, max_tokens always set, n=1, strict JSON
// validated server-side against the requested letter (allowlisted glyph/id
// only — arbitrary text is never forwarded as a "letter").
// Any failure falls back to the built-in example for that letter, labelled
// demo:true (except 402, surfaced with the fallback so the client can show
// the credits banner, same pattern as /api/lesson).
// Key stays server-side via sarvamKey()/sarvamFetch().

interface LetterLesson {
  glyph: string;
  translit: string;
  example: string;
  exampleTranslit: string;
  exampleMeaning: string;
  mnemonic: string;
  tip: string;
}

function fallbackFor(letter: TeluguLetter): LetterLesson & { demo: true } {
  return {
    demo: true,
    glyph: letter.glyph,
    translit: letter.translit,
    example: letter.example,
    exampleTranslit: letter.exampleTranslit,
    exampleMeaning: letter.exampleMeaning,
    mnemonic: `${letter.glyph} says "${letter.translit}" — ${letter.soundHint}. Think of ${letter.example} (${letter.exampleTranslit}), ${letter.exampleMeaning}.`,
    tip: "Start at the top curve, trace slowly, then say the sound out loud.",
  };
}

const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

export async function POST(request: Request) {
  const { body, tooLarge } = await readJsonBody(request);
  if (tooLarge) {
    return NextResponse.json({ error: "Request too large" }, { status: 413 });
  }
  const letter: TeluguLetter | undefined =
    (typeof body.id === "string" && letterById(body.id)) ||
    (typeof body.glyph === "string" && letterByGlyph(body.glyph.trim())) ||
    undefined;

  if (!letter) {
    return NextResponse.json(
      { error: "Unknown letter — send a Telugu letter id or glyph from the letters grid." },
      { status: 400 },
    );
  }

  const fallback = () => fallbackFor(letter);
  const apiKey = sarvamKey();
  if (!apiKey) return NextResponse.json(fallback());
  const gate = rateLimitGate(request, "letter");
  if (gate && !gate.allowed) {
    return NextResponse.json(
      { ...fallback(), rateLimited: true, retryAfterSec: gate.retryAfterSec },
      { headers: { "Retry-After": String(gate.retryAfterSec) } },
    );
  }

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
            "You teach one Telugu letter to an English-speaking grandchild learning to read and write " +
            "their grandmother's language. Reply with ONLY JSON, no markdown: " +
            '{"example":"<one common Telugu word in native script that starts with the letter>",' +
            '"exampleTranslit":"<latin spelling of the word>","exampleMeaning":"<English meaning>",' +
            '"mnemonic":"<one warm, simple sentence to remember the letter shape or sound>",' +
            '"tip":"<one short tip for writing or pronouncing it>"}. ' +
            "Keep every field short and simple.",
        },
        {
          role: "user",
          content: `Letter: ${letter.glyph} (sound "${letter.translit}", a ${letter.kind}). ` +
            `A known example is ${letter.example} (${letter.exampleTranslit}, ${letter.exampleMeaning}).`,
        },
      ],
    }),
  }, apiKey);

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errBody = upstreamErrorBody("Letter lesson", res.status, data); // logs detail
    if (res.status === 402) {
      return NextResponse.json({ ...errBody, ...fallback() }, { status: 402 });
    }
    return NextResponse.json({ ...fallback(), status: res.status });
  }

  try {
    const raw = data.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(String(raw).replace(/```json|```/g, "").trim());
    const example = clean(parsed.example, 40);
    const exampleTranslit = clean(parsed.exampleTranslit, 60);
    const exampleMeaning = clean(parsed.exampleMeaning, 80);
    const mnemonic = clean(parsed.mnemonic, 220);
    const tip = clean(parsed.tip, 220);
    // Validate: every field present, and the example really carries the
    // letter (starts with it, or contains it for joined/rare letters).
    if (!example || !exampleTranslit || !exampleMeaning || !mnemonic || !tip) {
      throw new Error("bad letter lesson shape");
    }
    if (!example.includes(letter.glyph)) {
      throw new Error("example does not contain the letter");
    }
    const lesson: LetterLesson = {
      glyph: letter.glyph,
      translit: letter.translit,
      example,
      exampleTranslit,
      exampleMeaning,
      mnemonic,
      tip,
    };
    return NextResponse.json(lesson);
  } catch {
    return NextResponse.json(fallback());
  }
}
