// Letter pronunciation: never send a bare glyph to TTS.
// A single isolated letter is out-of-distribution for Bulbul (and for
// device TTS): it gets read as a name, clipped, or with the wrong vowel.
// Instead we use a "three zooms" carrier phrase in ONE call:
//   1. the example word, natural speed context  (అమ్మ)
//   2. the carrier: "word-లో glyph"              (అమ్మలో అ = the అ in అమ్మ)
//   3. the word once more, so the ear lands back on real speech
// Spoken with the slow "teacher" voice profile. Audio is cached in
// IndexedDB by the caller, so each letter costs at most one short
// Bulbul call ever (~35 chars ≈ ₹0.11 at ₹3/1000 chars), then free.

import type { TeluguLetter } from "../components/learn/letters-data";
import { ALL_LETTERS } from "../components/learn/letters-data";

/** "అమ్మలో అ" — the letter named inside its example word. */
export function carrierLabel(letter: TeluguLetter): string {
  return `${letter.example}లో ${letter.glyph}`;
}

/** Full text sent to TTS for the Hear-letter button. */
export function letterSpeechText(letter: TeluguLetter): string {
  return `${letter.example}. ${carrierLabel(letter)}. ${letter.example}.`;
}

/** Example word alone, repeated with a pause for clear modelling. */
export function exampleSpeechText(letter: TeluguLetter): string {
  return `${letter.example}. ${letter.example}.`;
}

/**
 * Confusable minimal-pair partners: sounds learners actually mix up
 * (retroflex vs dental, aspirated vs plain, sibilants, la vs lla...).
 * Hearing the contrast in carrier words teaches more than either alone.
 */
const PAIRS: Record<string, string> = {
  "c-tta": "c-ta", "c-ta": "c-tta",
  "c-dda": "c-da", "c-da": "c-dda",
  "c-nna": "c-na", "c-na": "c-nna",
  "c-lla": "c-la", "c-la": "c-lla",
  "c-rra": "c-ra", "c-ra": "c-rra",
  "c-ka": "c-kha", "c-kha": "c-ka",
  "c-ga": "c-gha", "c-gha": "c-ga",
  "c-cha": "c-chha", "c-chha": "c-cha",
  "c-ja": "c-jha", "c-jha": "c-ja",
  "c-pa": "c-pha", "c-pha": "c-pa",
  "c-ba": "c-bha", "c-bha": "c-ba",
  "c-sha": "c-ssha", "c-ssha": "c-sa", "c-sa": "c-sha",
  "v-a": "v-aa", "v-aa": "v-a",
  "v-i": "v-ee", "v-ee": "v-i",
  "v-u": "v-oo", "v-oo": "v-u",
  "v-e": "v-ae", "v-ae": "v-e",
  "v-o": "v-oh", "v-oh": "v-o",
};

export function contrastLetter(letter: TeluguLetter): TeluguLetter | null {
  const id = PAIRS[letter.id];
  return id ? ALL_LETTERS.find((l) => l.id === id) ?? null : null;
}

/** Contrast phrase: both carriers back to back, one TTS call. */
export function contrastSpeechText(a: TeluguLetter, b: TeluguLetter): string {
  return `${carrierLabel(a)}. ${carrierLabel(b)}. ${a.example}. ${b.example}.`;
}
