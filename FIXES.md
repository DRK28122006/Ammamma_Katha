# Fixes applied vs the downloaded repo (26 Dec 2026)

Verified on this machine: `npm install`, `npm run build` passes (TypeScript clean),
production server returns 200 for `/`, `/chat?role=grandchild`, `/chat?role=ammamma`,
Tailwind CSS generated (`.bg-maroon` = #7B2D26 in served CSS), demo API routes
respond without a key, headless-Chrome screenshots of Welcome + both chats render styled.

## Why it was blank / unstyled
1. `app/page.tsx` had **no default export** and duplicate `readOnly`, invalid classes
   (`maroon`, `padding-border`, `focus-maroon`).
2. Buttons linked to `/chat?role=...` but **no `app/chat` route existed** (404).
3. Tailwind never processed: `postcss.config` + `postcss`/`autoprefixer` were missing
   (user added `.cjs` configs on PC; kept). `package.json` has `"type":"module"`,
   so configs must be `.cjs`.
4. `globals.css` font `@import` was below Tailwind directives (CSS error) — moved to top.
5. `tailwind.config.cjs` overrode the spacing scale (only 1–7) and font sizes without
   units, silently deleting most utilities — removed those overrides, kept colour tokens.

## Broken code rewritten (same file structure)
6. Every component imported `./globals.css` (nonexistent) and used `React.useState`
   without importing React. All components rewritten with proper imports/hooks.
7. `AppShell` referenced undefined `ChildChatScreen`/`ElderChatScreen`, never switched
   tabs, and contained raw CSS inside TSX. Rewritten: role + tab state, grandchild
   tabs Chat/Learn/Stories/Safety (bottom nav mobile, sidebar web), elder Telugu-first
   views (chat/help/Katha approval), demo role switch, toast, persistence.
8. Chat: WhatsApp structure — maroon header, topic chips, date/unread dividers,
   bubbles hers-left/his-right, waveform + duration + speed toggle, transcript +
   translation, real-voice vs app-voice (indigo) labels, quoted reply, heart reaction
   (Phosphor, no emoji), search, message bar + mic, lesson card attached to its message.
9. Recording: tap-to-record, 25s cap, timer, cancel, review-before-send, too-short
   state, mic-denied demo fallback. Elder: huge 92px labelled mic only.
10. Lesson: Hear → Choose → Repeat → Reply, progress bar, puppet + speech bubble,
    gentle wrong state, +20 XP, mirrored elder lesson (electricity = కరెంటు).
11. Learn: winding word path, flame/XP/freeze row, "streak is for lessons" stated.
12. Katha chapter player + elder approval (share/keep private); Safety: pair card,
    real-vs-app-voice, Telugu scam warning, sharing toggle, export JSON, reset demo,
    delete-all with confirm.
13. Puppet: layered SVG with joint discs, mood poses (idle/talking/listening/celebrate).
14. Corrupted Telugu seeds fixed everywhere (e.g. "withstandungiḍoi", "పonnerు" →
    మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో ఉండేది / పప్పు). Persistence rewritten:
    typed messages/words, localStorage save/load/reset, audio URLs not persisted.

## API routes (were wrong endpoints/payloads, one syntax error, `NextResponse.audio`)
15. `/api/transcribe`: multipart to `api.sarvam.ai/speech-to-text`, `saaras:v4`,
    mode + language_code. (Was: `https://api Sarvam.ai/...` with a space, JSON body.)
16. `/api/translate`: Mayura `mayura:v1`, modern-colloquial, correct field names.
17. `/api/speak`: Bulbul `bulbul:v3` speaker `priya`, native-script Telugu,
    returns `audioBase64` from `audios[0]`.
18. `/api/lesson`: Sarvam 105B chat completions, `max_tokens`, strict JSON validation,
    seeded fallback. (Was: nonexistent `/lesson-generate` + broken template string.)
19. All routes: demo fallback with seeded data when `SARVAM_API_KEY` is absent;
    402 surfaced as credits-finished. Key stays server-side; `.env.example` + `.gitignore` added.

## Still stubbed / unverified
- Live Sarvam calls not tested (no key on this machine) — payloads follow documented shapes.
- Seeded voice notes have no real audio (play animates); recorded notes play back locally.
- Pronunciation repeat step is a tap-to-grade demo, not STT-scored yet.
- Recorded audio blobs are session-only (not IndexedDB-persisted yet).
- Katha chapter playback is simulated waveform, not sequenced real clips yet.

## Run it (cmd)
```cmd
cd /d "C:\Users\deepe\Downloads\Ammamma Katha"
npm install
npm run dev
```
Open the printed `http://localhost:xxxx`. Demo works without a key;
for live voice put `SARVAM_API_KEY=...` in `.env.local`.
