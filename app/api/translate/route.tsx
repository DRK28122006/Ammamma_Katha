import { NextResponse } from "next/server";
import { sarvamFetch, sarvamKey, upstreamErrorBody, chunkText } from "../../../lib/server-sarvam";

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
  "I will come on Sunday.": "ఆదివారం వస్తాను.",
  "ఆదివారం వస్తాను": "I will come on Sunday",
  "ఇల్లు": "house",
  "పప్పు": "dal",
};

// Mayura translate: POST https://api.sarvam.ai/translate
// model=mayura:v1, mode=modern-colloquial, 1000 chars/request (chunked here).
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const text: string = body.text ?? "";
  const source: string = body.source ?? "te-IN";
  const target: string = body.target ?? "en-IN";
  const apiKey = sarvamKey();

  if (!text.trim()) return NextResponse.json({ translatedText: "" });
  if (!apiKey) {
    let out = DEMO[text.trim()];
    if (!out) {
      // Offline fallback: swap known words so the other language is visible
      // in the bubble instead of echoing the sender's text back.
      const WORDS: Record<string, string> = {
        Sunday: "ఆదివారం", Monday: "సోమవారం", house: "ఇల్లు", home: "ఇల్లు",
        rain: "వర్షం", dal: "పప్పు", rice: "అన్నం", bowl: "గిన్నె",
        tree: "చెట్టు", lamp: "దీపం", story: "కథ", Ammamma: "అమ్మమ్మా",
        "ఆదివారం": "Sunday", "ఇల్లు": "house", "వర్షం": "rain", "పప్పు": "dal",
      };
      const keys = Object.keys(WORDS).sort((a, b) => b.length - a.length);
      out = text.replace(new RegExp(keys.join("|"), "g"), (m) => WORDS[m] ?? m);
      if (out === text) out = target.startsWith("te") ? `${text} (అమ్మమ్మ కోసం)` : `${text} (for you)`;
    }
    return NextResponse.json({ demo: true, translatedText: out });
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
  return NextResponse.json({ translatedText: parts.join(" ") });
}
