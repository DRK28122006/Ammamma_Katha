# Ammamma Katha

Her stories. Your language. One chat.

WhatsApp + Duolingo, AI in the middle. Grandmother speaks Telugu, grandchild
speaks English. They chat by voice notes; every note is translated for the
other side and becomes a 1-minute lesson from the sender's actual words.
Both talk, both teach, both learn. Chats grow into story chapters (Katha)
in grandmother's voice, shared only with her approval.

## Two sides
- **Grandchild**: English first, learns Telugu. Tabs: Chat, Learn, Stories, Safety.
- **Ammamma (elder)**: Telugu first, learns English. Big text, huge mic, no tabs,
  status in words, no pressure. Chat, lesson, Katha approval, help.

Streak is for learning only, with freeze days. Chatting is never forced.
Real voice and app voice are always labelled. No voice cloning.

## Sarvam products used — four, honestly

Exactly four Sarvam products, one pipeline. Nothing else is claimed:
no voice cloning, no dubbing, no voice agents, and the app voice is
always labelled **App voice** — it is never passed off as Ammamma's
real voice. Her real voice notes are her original recordings.

```
voice note ──► Saaras ──► Mayura ──► Bulbul ──► other side hears it
 (recorded)    hear        translate   speak      in their language
                  │                       ▲
                  └──► Sarvam 105B ───────┘
                       lesson from her actual words
```

| Product | Model | Stage | What it does here | Honest limits |
|---|---|---|---|---|
| Saaras | `saaras:v4` | Hear | Speech-to-text for voice notes (`/api/transcribe`, transcribe mode) | Clips up to 30s; transcript can mishear names/dialect — the original recording stays playable |
| Mayura | `mayura:v1` | Translate | Telugu ↔ English, modern-colloquial (`/api/translate`) | 1000 chars/request, chunked server-side; idiom can still need a family check |
| Sarvam 105B | `sarvam-105b-conversations` | Teach | One-minute lesson + letter lesson JSON from the sender's actual words (`/api/lesson`, `/api/letter`), labelled AI Ammamma chat (`/api/bot`) | Output validated server-side; labelled demo fallback when no key/credits |
| Bulbul | `bulbul:v4-flash` | Speak | App-voice text-to-speech (`/api/speak`), verified personas per role/language | Labelled app voice only; no cloning; documented `bulbul:v3` fallback; demo mode uses labelled device speech |

Demo mode (no key, or credits finished) makes **no live Sarvam calls**:
the credits guard stops calling after a 402 and every surface falls
back to its labelled demo path.

### Bulbul voices

Verified `bulbul:v4-flash` personas per role and language — only IDs
confirmed on official Sarvam docs, no invented speaker IDs. No persona
is documented as old/elderly, so how mature Ammamma sounds is judged by
ear (ear test below), not claimed from a descriptor. Flow comes from
style + pace + punctuation, not pitch shifting: conversation style at
pace 1.0 for continuous chat, narration style at pace 0.85 for Katha
and teacher lines, pitch left at 0 on the new voices. English lines
use the English companion persona, never a Telugu persona at a
borrowed pace. Text is shaped for flowing sentence prosody
(commas/periods/question marks; meaning untouched, never chopped
word-by-word; letters use a comma-joined carrier).

| Profile | Language | Model | Speaker | Pitch | Pace | Temperature | v3 fallback speaker |
|---|---|---|---|---|---|---|---|
| ammamma | te-IN | `bulbul:v4-flash` | kavitha_te_conversation | 0 | 1.00 | 0.50 | neha |
| ammamma | en-IN | `bulbul:v4-flash` | aparna_en_companion | 0 | 1.00 | 0.50 | ishita |
| grandchild | te-IN | `bulbul:v4-flash` | tarun_te_narration | 0 | 1.02 | 0.56 | priya |
| grandchild | en-IN | `bulbul:v4-flash` | aparna_en_companion | 0 | 1.02 | 0.56 | ishita |
| app | te-IN | `bulbul:v4-flash` | pooja_te_conversation | 0 | 1.00 | 0.42 | priya |
| app | en-IN | `bulbul:v4-flash` | aparna_en_companion | 0 | 1.00 | 0.42 | ishita |
| teacher | te-IN | `bulbul:v4-flash` | kavitha_te_narration | 0 | 0.85 | 0.34 | priya |
| teacher | en-IN | `bulbul:v4-flash` | aparna_en_companion | 0 | 0.85 | 0.34 | ishita |
| katha | te-IN | `bulbul:v4-flash` | kavitha_te_narration | 0 | 0.85 | 0.48 | kavitha |
| katha | en-IN | `bulbul:v4-flash` | aparna_en_companion | 0 | 0.85 | 0.48 | ishita |

Fallback chain in `/api/speak`: beta model from the
`SARVAM_BETA_TTS_MODEL` env secret only (if set) → `bulbul:v4-flash`
persona → `bulbul:v3` documented speaker above. It steps down only on
HTTP 400/404/422 (invalid model/speaker shape) — never on 402, because
credits are org-wide and the credits guard stops live calls instead.
The response reports which tier actually spoke (`voiceUsed`); the beta
tier is always reported unnamed.

**Beta / early access, honestly:** no early-access model ID is
verified for this account and none is invented in this repo. Beta
Testers access is sent **by email** — that email is the only source
for an exact model ID, its speaker rules, pricing and naming terms.
If (and only if) it arrives, put the exact ID in
`SARVAM_BETA_TTS_MODEL` as a deployment secret: never commit it, post
it, or screenshot it, and check the email's terms before naming any
beta model in public material. Without it, everything above runs on
the public `bulbul:v4-flash` default. Full detail:
[docs/BETA-MODELS.md](docs/BETA-MODELS.md).

Audio caches key on `voice.profileKey` (cache version
`voice-v4-2026-12-28` + role + language + model/persona + exact
settings + beta on/off flag, never the beta value), so changing a
voice can never replay the old one. Tune without code via
`SARVAM_VOICE_<PROFILE>_SPEAKER/_PITCH/_PACE/_TEMPERATURE` in
`.env.local` (speaker must be one of the five verified v4 personas
above).

Ear-test the voices on full elder/katha/child/app/teacher sentences
in Telugu and English — v4 defaults vs v3 fallback controls, 18 calls
hard max, cost-estimated per model (v4-flash ₹2/1k chars, v3 ₹3/1k,
excl. GST) and cap-guarded; dry run spends nothing:

```cmd
node scripts/smoke-sarvam.mjs --ear-test
node scripts/smoke-sarvam.mjs --ear-test --confirm
```

WAVs and a `manifest.json` with exact settings land in
`scripts/voice-samples/`. Caption-ready pipeline data for the demo
video lives in `SARVAM_PIPELINE_CAPTIONS` (`lib/server-sarvam.ts`).

## Run
```bash
npm install
npm run dev
```
Open the printed localhost URL. Demo mode (labelled sample story) works with no API key.
Pairing codes are created in Safety when two-phone sync is configured. For live voice, create `.env.local`:

```
SARVAM_API_KEY=your_key_here
```

## Stack
Next.js App Router + TypeScript + Tailwind, Phosphor icons, Baloo Tammudu 2,
localStorage persistence, MediaRecorder voice notes (25s cap).

## Live Sarvam APIs (.env.local setup)

Demo mode needs nothing. For live voice/lesson APIs:

1. Get your key from the Sarvam Indus dashboard (API Keys).
2. In this folder create `.env.local` with exactly one line:

```
SARVAM_API_KEY=paste_your_key_here
```

3. Restart `npm run dev`. The badge in the app switches from **DEMO** to
   **LIVE · Sarvam**. The key stays server-side; it is never sent to the
   browser and `.env.local` is git-ignored. Never paste the key in chat,
   screenshots, or the public repo.

### One-command live smoke test

Verifies all four APIs with your key (translate → TTS → STT round-trip →
105B lesson JSON) without printing the key:

```cmd
npm run smoke:sarvam
```

It reads `SARVAM_API_KEY` from the environment or `.env.local`. Exit code 0
only if Mayura, Bulbul, Saaras and Sarvam 105B all pass. 402 means credits
finished, 403 means the key was rejected.

## Stories (Katha)

Two real seeded chapters live in the chat history: **Childhood Home**
(mud walls, rain through the roof, the pot in the corner, lamp-lit mango
tree stories) and **Pappu Annam** (dal, rice and ghee; a bowl kept aside
for Sunday). Each note carries Telugu + English + a lesson word. New
chapters assemble from any thread with 3+ voice notes, and sharing is
gated by Ammamma's approval in her own view.
