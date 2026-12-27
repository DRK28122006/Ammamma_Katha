// Telugu letters for the Learn reading + writing section.
// Plain data (no "use client") so app/api/letter/route.ts can import the
// same allowlist server-side and validate requests against it.

export interface TeluguLetter {
  id: string;
  glyph: string;
  /** Latin spelling of the sound, e.g. "ka". */
  translit: string;
  kind: "vowel" | "consonant";
  /** How the sound feels, in plain English for the grandchild. */
  soundHint: string;
  /** A common word that starts with (or clearly carries) this letter. */
  example: string;
  exampleTranslit: string;
  exampleMeaning: string;
  /** Extra spellings Saaras might return for this sound (grading only). */
  accept?: string[];
}

const v = (
  glyph: string, translit: string, soundHint: string,
  example: string, exampleTranslit: string, exampleMeaning: string,
  accept?: string[],
): TeluguLetter => ({
  id: `v-${translit}`, glyph, translit, kind: "vowel",
  soundHint, example, exampleTranslit, exampleMeaning, accept,
});

const c = (
  glyph: string, translit: string, soundHint: string,
  example: string, exampleTranslit: string, exampleMeaning: string,
  accept?: string[],
): TeluguLetter => ({
  id: `c-${translit}`, glyph, translit, kind: "consonant",
  soundHint, example, exampleTranslit, exampleMeaning, accept,
});

export const VOWELS: TeluguLetter[] = [
  v("అ", "a", "short 'a', like the u in 'cup'", "అమ్మ", "amma", "mother", ["అమ్మ"]),
  v("ఆ", "aa", "long 'aa', like 'father'", "ఆవు", "aavu", "cow", ["ఆవు"]),
  v("ఇ", "i", "short 'i', like 'sit'", "ఇల్లు", "illu", "house", ["ఇల్లు"]),
  v("ఈ", "ee", "long 'ee', like 'see'", "ఈగ", "eega", "fly (insect)", ["ఈగ"]),
  v("ఉ", "u", "short 'u', like 'put'", "ఉప్పు", "uppu", "salt", ["ఉప్పు"]),
  v("ఊ", "oo", "long 'oo', like 'moon'", "ఊరు", "ooru", "village / town", ["ఊరు"]),
  v("ఋ", "ru", "'ru', a vowel that sounds like 'ri' in 'river'", "ఋషి", "rushi", "sage", ["ఋషి", "రుషి"]),
  v("ఎ", "e", "short 'e', like 'bed'", "ఎలుక", "eluka", "mouse / rat", ["ఎలుక"]),
  v("ఏ", "ae", "long 'ae', like 'gate' without the glide", "ఏనుగు", "aenugu", "elephant", ["ఏనుగు"]),
  v("ఐ", "ai", "'ai', like 'my'", "ఐదు", "aidu", "five", ["ఐదు"]),
  v("ఒ", "o", "short 'o', like 'pot'", "ఒకటి", "okati", "one", ["ఒకటి"]),
  v("ఓ", "oh", "long 'o', like 'go' without the glide", "ఓడ", "oda", "boat / ship", ["ఓడ"]),
  v("ఔ", "au", "'au', like 'cow'", "ఔషధం", "aushadham", "medicine", ["ఔషధం"]),
  v("అం", "am", "'am' — the dot adds a humming 'm' ending", "అంగడి", "angadi", "shop", ["అంగడి"]),
  v("అః", "aha", "'aha' — a soft breath after the 'a'", "దుఃఖం", "duhkham", "sorrow", ["దుఃఖం"]),
];

export const CONSONANTS: TeluguLetter[] = [
  c("క", "ka", "'ka', like 'kite'", "కథ", "katha", "story", ["కథ"]),
  c("ఖ", "kha", "'kha' — ka with a puff of air", "ఖర్చు", "kharchu", "expense", ["ఖర్చు"]),
  c("గ", "ga", "'ga', like 'garden'", "గిన్నె", "ginne", "bowl", ["గిన్నె"]),
  c("ఘ", "gha", "'gha' — ga with a puff of air", "ఘంట", "ghanta", "bell", ["ఘంట"]),
  c("ఙ", "nga", "'nga', like the ng in 'sing'", "వాఙ్మయం", "vaangmayam", "literature", ["వాఙ్మయం"]),
  c("చ", "cha", "'cha', like 'chair'", "చెట్టు", "chettu", "tree", ["చెట్టు"]),
  c("ఛ", "chha", "'chha' — cha with a puff of air", "ఛాయ", "chhaaya", "shade / shadow", ["ఛాయ"]),
  c("జ", "ja", "'ja', like 'jam'", "జలం", "jalam", "water", ["జలం"]),
  c("ఝ", "jha", "'jha' — ja with a puff of air", "ఝరి", "jhari", "stream", ["ఝరి"]),
  c("ఞ", "nya", "'nya', like 'canyon'", "జ్ఞానం", "jnaanam", "knowledge", ["జ్ఞానం"]),
  c("ట", "tta", "hard 'ta' — tongue curled back", "టమాటా", "tamaataa", "tomato", ["టమాటా"]),
  c("ఠ", "ttha", "hard 'tha' — curled tongue + puff", "కంఠం", "kantham", "throat / voice", ["కంఠం"]),
  c("డ", "dda", "hard 'da' — tongue curled back", "డబ్బు", "dabbu", "money", ["డబ్బు"]),
  c("ఢ", "ddha", "hard 'dha' — curled tongue + puff", "దృఢం", "drudham", "firm / strong", ["దృఢం"]),
  c("ణ", "nna", "hard 'na' — tongue curled back", "గుణం", "gunam", "quality / nature", ["గుణం"]),
  c("త", "ta", "soft 'ta' — tongue on the teeth", "తలుపు", "talupu", "door", ["తలుపు"]),
  c("థ", "tha", "soft 'tha' — teeth + puff of air", "రథం", "ratham", "chariot", ["రథం"]),
  c("ద", "da", "soft 'da' — tongue on the teeth", "దీపం", "deepam", "lamp", ["దీపం"]),
  c("ధ", "dha", "soft 'dha' — teeth + puff of air", "ధనం", "dhanam", "wealth", ["ధనం"]),
  c("న", "na", "'na', like 'name'", "నీళ్లు", "neellu", "water (to drink)", ["నీళ్లు"]),
  c("ప", "pa", "'pa', like 'pot'", "పప్పు", "pappu", "dal", ["పప్పు"]),
  c("ఫ", "pha", "'pha' — pa with a puff of air", "ఫలం", "phalam", "fruit / result", ["ఫలం"]),
  c("బ", "ba", "'ba', like 'ball'", "బడి", "badi", "school", ["బడి"]),
  c("భ", "bha", "'bha' — ba with a puff of air", "భోజనం", "bhojanam", "meal / food", ["భోజనం"]),
  c("మ", "ma", "'ma', like 'mother'", "మామిడి", "maamidi", "mango", ["మామిడి"]),
  c("య", "ya", "'ya', like 'yes'", "యిల్లు", "yillu", "house (spoken form)", ["యిల్లు", "ఇల్లు"]),
  c("ర", "ra", "'ra' — a quick tongue tap", "రాత్రి", "raatri", "night", ["రాత్రి"]),
  c("ల", "la", "'la', like 'lamp'", "లేఖ", "lekha", "letter (written)", ["లేఖ"]),
  c("వ", "va", "'va' — between v and w", "వర్షం", "varsham", "rain", ["వర్షం"]),
  c("శ", "sha", "'sha', like 'shoe', tongue forward", "శాంతి", "shaanti", "peace", ["శాంతి"]),
  c("ష", "ssha", "hard 'sha' — tongue curled back", "షడ్రుచులు", "shadruchulu", "six tastes", ["షడ్రుచులు"]),
  c("స", "sa", "'sa', like 'sun'", "సాయంత్రం", "saayantram", "evening", ["సాయంత్రం"]),
  c("హ", "ha", "'ha', like 'house'", "హంస", "hamsa", "swan", ["హంస"]),
  c("ళ", "lla", "hard 'la' — tongue curled back", "పళ్లెం", "pallem", "plate", ["పళ్లెం"]),
  c("క్ష", "ksha", "'ksha' — k + sha joined together", "క్షణం", "kshanam", "a moment", ["క్షణం"]),
  c("ఱ", "rra", "hard rolled 'rra'", "ఱంపం", "rrampam", "saw (tool)", ["ఱంపం"]),
];

export const ALL_LETTERS: TeluguLetter[] = [...VOWELS, ...CONSONANTS];

export function letterByGlyph(glyph: string): TeluguLetter | undefined {
  return ALL_LETTERS.find((l) => l.glyph === glyph);
}

export function letterById(id: string): TeluguLetter | undefined {
  return ALL_LETTERS.find((l) => l.id === id);
}
