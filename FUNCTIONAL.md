# Ammamma Katha — functional build (26 Dec 2026)

Verified here: `npm run build` passes (TypeScript clean); production server
200 for `/`, `/chat?role=grandchild`, `/chat?role=ammamma`, `/api/status`;
demo API checks pass (translate/transcribe/lesson/speak); headless-Chrome
screenshots of Welcome, child chat, lesson (Hear + Choose correct), Learn,
Katha, elder chat render styled; sending a text note in-browser ran the demo
pipeline end to end (translation + lesson card appeared). No page errors
except Google Fonts fetch blocked by this sandbox network.

## Implemented
1. **Real recording** — MediaRecorder with mime fallback (webm/opus, mp4,
   ogg, wav), tap start, live analyser waveform + timer, 25s hard cap
   auto-stop to review, cancel, too-short <1s gentle retry, mic-denied help
   in Telugu+English with labelled demo-note fallback. Review: play back,
   re-record, send.
2. **Send pipeline** (mirrored both sides) — bubble appears immediately and
   is playable with step labels (Listening/Translating/Making lesson/
   Preparing app voice) → Saaras `saaras:v4` transcribe → Mayura `mayura:v1`
   translate (1000-char chunking) → Sarvam 105B lesson JSON validated →
   Bulbul `bulbul:v3`/`priya` app voice stored and playable on receiver side
   and as sender preview. Failure keeps audio + Retry on bubble. 402 =
   credits banner + demo fallback, never retried; server retries only
   429/500/502/503 with backoff. Demo mode (no key) simulates the same
   pipeline with seeded/canned results, badged DEMO everywhere; LIVE badge
   when a key is configured (`/api/status`, key never exposed).
3. **Playback** — real audio elements, play/pause, waveform progress,
   duration, 1x/0.7x toggle, heard status when receiver plays. Seeded notes:
   Bulbul app voice when live; in demo, labelled speechSynthesis app voice.
4. **Persistence** — messages/chapters/words/XP/learn-days/freeze/role/
   sharing in localStorage; recorded + app-voice blobs in IndexedDB (refresh
   keeps playable audio). Reset demo reseeds + clears audio; export JSON
   downloads real state; delete-all clears storage + IndexedDB with confirm.
5. **Lesson both sides** — Hear (real source clip if recorded, else labelled
   app voice), Choose with gentle correct/wrong, Repeat records and grades
   via Saaras transcription vs target word (Great/Close/Try again, skip;
   demo grading labelled), Reply records a real note back into chat with XP
   toast + lesson chip done. +20 XP once per completion. Streak from real
   learn dates, learning-only, freeze auto-use, never broken. Words
   collection with review-due ordering; old words resurface in Learn.
6. **Chat features real** — search filter, topic chips (dynamic threads),
   quoted reply, heart reaction toggle, pin + pinned banner, unread divider
   clearing on view, heard ticks/words, role switch, elder help with spoken
   Telugu help, Katha approval persists and reflects on child Stories.
   No decorative dead buttons: header menu, back, safety toggle (only
   Ammamma can enable sharing), export/reset/delete all do real things.
7. **Actual stories** — two full seeded chapters as real chat history:
   *Childhood Home* (4 notes: mud walls/rain, grandchild reply, pot in the
   corner, lamp + mango-tree stories) and *Pappu Annam* (3 notes: dal-rice
   and ghee, Sunday reply, bowl kept aside), each note with Telugu +
   English + lesson word. Katha player plays entries in sequence with
   highlight, pause/resume/stop, tap entry to play from there. Threads with
   >=3 voice notes offer "Make chapter" assembling real transcripts;
   approval card appears in elder chat; sharing gated by her decision.
8. **Puppet** — mouth amplitude synced to playing audio (AnalyserNode;
   simulated level for speechSynthesis), celebrate pose on correct/reply.
9. **States** — empty chat/learn/katha, offline banner + auto-retry of
   failed notes on reconnect, mic-denied, too-short, credits banner.
   No emojis in UI. Locked design/tokens/both sides preserved.

## Sarvam wiring (live paths)
- Saaras: `POST /speech-to-text` multipart, `model=saaras:v4`,
  `mode=transcribe`, `language_code=te-IN|en-IN`.
- Mayura: `POST /translate`, `model=mayura:v1`, `mode=modern-colloquial`,
  chunked at 1000 chars.
- 105B: `POST /v2/chat/completions`, `model=sarvam-105b-conversations`,
  `max_tokens=300`, `n=1`, strict JSON validated, vocab fallback.
- Bulbul: `POST /text-to-speech`, `model=bulbul:v3`, `speaker=priya`,
  `language_code` (documented param), native-script Telugu,
  `audios[0]` string-or-object handled.
- Auth: `api-subscription-key` header, key server-side only.
- Smoke test: `npm run smoke:sarvam` (see README) verifies all four live.

## Still stubbed / unverified
- **Live Sarvam calls untested here (no key on this machine)** — payloads
  follow documented shapes; run the smoke script with your key to verify.
- Seeded story notes have no real grandmother recording (app voice reads
  them, labelled); real recordings replace this naturally.
- Repeat grading quality depends on Saaras hearing a single word; demo
  grading is duration/speech based and labelled.
- One device/demo pair only: both sides share local state (role switch);
  no multi-device sync, accounts, or push notifications.
- Katha "sharing" is an approval state in-app; no public link is generated.

## Live transcription 400 fix (26 Dec 2026, evening)
User PC live test: Bulbul `/api/speak` 200 repeatedly, but `/api/transcribe`
400 repeatedly with browser MediaRecorder audio; smoke test passed Saaras
with a WAV file. Fix:
- Client converts every recording before transcribe (chat send + lesson
  Repeat, both via `apiTranscribe`): WebAudio `decodeAudioData` → downmix
  mono → resample 16 kHz → 16-bit PCM WAV sent as `voice.wav` (`lib/wav.mjs`
  + `convertToWav16k` in `lib/audio.ts`). Original blob unchanged for
  playback/IndexedDB; decode failure falls back to sending the original.
- Server routes return upstream error `detail` (message/code fields only,
  truncated, never the key) and `console.error` it, so any future 400 is
  diagnosable from the terminal log / response body.
- `sarvamFetch` retries a network-level failure (e.g. transient DNS
  `ENOTFOUND api.sarvam.ai` seen on first speak) once after 600 ms;
  multipart bodies are rebuilt via factory. 400/402/403 still never retried.
- Verified here: `node scripts/test-wav.mjs` PASS (header/length/clipping),
  `npm run build` TypeScript clean, demo endpoints + `/` + `/chat` 200.
  Live retest on the user's PC still required — not yet proven live.
