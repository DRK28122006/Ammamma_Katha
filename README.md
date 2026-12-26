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

## Sarvam products used
- Saaras `saaras:v4` — speech-to-text (`/api/transcribe`)
- Mayura `mayura:v1` — translation (`/api/translate`)
- Sarvam 105B `sarvam-105b-conversations` — lesson generation (`/api/lesson`)
- Bulbul `bulbul:v3` — app-voice text-to-speech (`/api/speak`)

## Run
```bash
npm install
npm run dev
```
Open the printed localhost URL. Demo mode (seeded conversation, code KATHA)
works with no API key. For live voice, create `.env.local`:

```
SARVAM_API_KEY=your_key_here
```

## Stack
Next.js App Router + TypeScript + Tailwind, Phosphor icons, Hind Guntur,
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
