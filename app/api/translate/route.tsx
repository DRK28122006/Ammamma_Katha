import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody, chunkText, INPUT_CAPS, rateLimitGate, readJsonBody } from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

const DEMO: Record<string, string> = {
  "మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో ఉండేది. వర్షం వస్తే పైకప్పు నుంచి నీళ్లు కారేవి.":
    "When I was small, our house had mud walls. When it rained, water would drip through the roof.",
  "ఈరోజు పప్పు, అన్నం చేశాను. కొంచెం నెయ్యి వేస్తే వాసన ఇల్లంతా వస్తుంది.":
    "Today I made dal and rice. Add a little ghee and the smell fills the whole house.",
  "ఈరోజు పప్పు, అన్నం చేశాను": "Today I made dal and rice.",
  "Save some for me, Ammamma! I will come on Sunday.": "నాకోసం కొంచెం ఉంచు అమ్మమ్మా! ఆదివారం వస్తాను.",
  "Did you have electricity then?": "అప్పుడు మీకు కరెంటు ఉండేదా?",
  "I will come on Sunday": "ఆదివారం వస్తాను",
  "I will come on Sunday, Ammamma": "ఆదివారం వస్తాను, అమ్మమ్మా.",
  "I will come on Sunday, Ammamma.": "ఆదివారం వస్తాను, అమ్మమ్మా.",
  "Save some for me, Ammamma": "నాకోసం కొంచెం ఉంచు, అమ్మమ్మా.",
  "I will come on Sunday.": "ఆదివారం వస్తాను.",
  "ఆదివారం వస్తాను": "I will come on Sunday",
  "ఇల్లు": "house",
  "పప్పు": "dal",
};

// Mayura translate: POST https://api.sarvam.ai/translate
// model=mayura:v1, mode=modern-colloquial, 1000 chars/request (chunked here).
const LANGS = new Set(["te-IN", "en-IN"]);

export async function POST(request: Request) {
  const { body, tooLarge } = await readJsonBody(request);
  if (tooLarge) {
    return NextResponse.json({ error: "Text too large", demo: true }, { status: 413 });
  }
  // Hard char cap: at most 2 Mayura chunks per request, never an
  // unbounded chunk loop of paid calls.
  const rawText: string = typeof body.text === "string" ? body.text : "";
  const text: string = rawText.slice(0, INPUT_CAPS.translateChars);
  const truncated = rawText.length > text.length;
  const source: string = LANGS.has(body.source) ? body.source : "te-IN";
  const target: string = LANGS.has(body.target) ? body.target : "en-IN";
  const apiKey = sarvamKey();

  if (!text.trim()) return NextResponse.json({ translatedText: "" });
  if (source === target) return NextResponse.json({ translatedText: text, ...(truncated ? { truncated } : {}) });
  const gate = rateLimitGate(request, "translate");
  if (!apiKey || (gate && !gate.allowed)) {
    let out = DEMO[text.trim()];
    if (!out) {
      // Offline demo fallback: a CLEAN full sentence in the target
      // language only — never a word-by-word swap that leaves a broken
      // mixed-language sentence in the bubble. The sender's original
      // stays separate in the bubble; this is labelled demo upstream.
      const t = text.toLowerCase();
      if (target.startsWith("te")) {
        out = /sunday/.test(t) && /come|visit/.test(t)
          ? "ఆదివారం వస్తాను, అమ్మమ్మా."
          : /save some|keep some/.test(t)
            ? "నాకోసం కొంచెం ఉంచు, అమ్మమ్మా."
            : "ఇది డెమో అనువాదం. నిజమైన అనువాదం లైవ్‌లో వస్తుంది.";
      } else {
        out = text.includes("ఆదివారం")
          ? "I will come on Sunday, Ammamma."
          : "This is a demo translation. The real translation arrives live.";
      }
    }
    return NextResponse.json({
      demo: true,
      translatedText: out,
      ...(truncated ? { truncated } : {}),
      ...(gate && !gate.allowed ? { rateLimited: true, retryAfterSec: gate.retryAfterSec } : {}),
    });
  }

  const parts: string[] = [];
  for (const chunk of chunkText(text, 1000)) {
    const res = await sarvamFetch("/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: chunk,
        source_language_code: source,
        target_language_code: target,
        model: "mayura:v1",
        mode: "modern-colloquial",
      }),
    }, apiKey);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        upstreamErrorBody("Translation", res.status, data),
        { status: res.status },
      );
    }
    parts.push(data.translated_text ?? chunk);
  }
  return NextResponse.json({ translatedText: parts.join(" "), ...(truncated ? { truncated } : {}) });
}
