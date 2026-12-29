// Letter pronunciation: never send a bare glyph to TTS.
// A single isolated letter is out-of-distribution for Bulbul (and for
// device TTS): it gets read as a name, clipped, or with the wrong vowel.
// Instead we use a "three zooms" carrier in ONE flowing sentence:
//   1. the example word            (అమ్మ)
//   2. the carrier: "word-లో glyph" (అమ్మలో అ = the అ in అమ్మ)
//   3. the example word once more, so the ear lands back on real speech
// joined by commas, not full stops: "అమ్మ, అమ్మలో అ, అమ్మ." Commas give
// short flowing pauses and keep one sentence's prosody; the old
// "అమ్మ. అమ్మలో అ. అమ్మ." at teacher pace 0.62 chopped it into robotic
// word... word... word. Teacher pace is now 0.85 (lib/server-sarvam.ts
// VOICE_SETTINGS.teacher) — slow enough to model, fast enough to flow.
// Audio is cached by the caller, so each letter costs at most one short
// Bulbul call (~30 chars), then replays free. Cache with
// letterAudioCacheKey() below: it carries the voice cache version, and
// because the spoken text itself changed, old chopped audio keyed by the
// old text can never be served for the new carrier.

import type { TeluguLetter } from "../components/learn/letters-data";
import { ALL_LETTERS } from "../components/learn/letters-data";

/** "అమ్మలో అ" — the letter named inside its example word. */
export function carrierLabel(letter: TeluguLetter): string {
  return `${letter.example}లో ${letter.glyph}`;
}

/**
 * Voice cache version for letter audio. Keep in sync with
 * VOICE_CACHE_VERSION in lib/server-sarvam.ts (not imported here: that
 * module is server-only and this file runs in the browser).
 */
export const LETTER_VOICE_CACHE_VERSION = "voice-v3-2026-12-28";

/** Persistent-cache key for letter audio; bump version = fresh audio. */
export function letterAudioCacheKey(text: string): string {
  return `teacher:${LETTER_VOICE_CACHE_VERSION}:${text}`;
}

/** Full text sent to TTS for the Hear-letter button: one flowing sentence. */
export function letterSpeechText(letter: TeluguLetter): string {
  return `${letter.example}, ${carrierLabel(letter)}, ${letter.example}.`;
}

/** Example word modelled twice inside one sentence, comma pause between. */
export function exampleSpeechText(letter: TeluguLetter): string {
  return `${letter.example}, ${letter.example}.`;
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

/**
 * Contrast phrase, one TTS call: each carrier flows into its own word,
 * then a sentence break before the partner — contrast without chopping.
 */
export function contrastSpeechText(a: TeluguLetter, b: TeluguLetter): string {
  return `${carrierLabel(a)}, ${a.example}. ${carrierLabel(b)}, ${b.example}.`;
}
