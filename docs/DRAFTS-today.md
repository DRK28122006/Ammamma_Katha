# Drafts — 27 Dec 2026 (do not post as-is; review first)

Drafts only. Nothing here has been posted. Fill the bracketed bits
(demo link, screenshot/video) before using either one.

---

## 1. Leaderboard update draft

**Project:** Ammamma Katha
**Track:** Call Family More
**Repo:** https://github.com/DRK28122006/Ammamma_Katha
**Demo:** [add deployed link]

Ammamma speaks Telugu. Her grandchild replies in English. Most family
chats force one of them into a language they are not comfortable in —
usually Ammamma goes quiet. Ammamma Katha is a WhatsApp-style voice-note
chat where neither side switches: every note is transcribed, translated
into the other person's language, and turned into one small lesson from
the sender's own words, so the grandchild slowly learns Telugu and
Ammamma picks up English just by talking. Voice notes collect into story
chapters (Katha) that Ammamma approves before anything is shared. The
streak counts learning days only — never pressure to call.

**Sarvam products used (4):**

- **Saaras** (`saaras:v4`) — transcribes each voice note (Telugu/English)
- **Mayura** (`mayura:v1`) — translates it for the other side
- **Sarvam 105B** (`sarvam-105b-conversations`) — builds the one-word
  lesson from the actual message, as validated JSON
- **Bulbul** (`bulbul:v3`) — speaks the translation aloud as the app voice
  on the receiver's side

**Update today (27 Dec):** the full loop runs end to end — record →
transcribe → translate → lesson → app voice — with a labelled demo
fallback when no API key is present. New saree/jasmine visual identity
and flower-path learning UI are in. Removed all mock progress: a fresh
install starts at zero with one clearly labelled sample story, and
everything else is real user data. Added a two-device sync layer
(pair code + Supabase) so Ammamma's phone and the grandchild's phone can
share the same chat, words and chapters, with an offline queue.

**Next:** deploy the demo, record the walkthrough video, final submission
before 30 Dec.

Built for @SarvamAI @SarvamForDevs #SarvamYearEndHackathon

---

## 2. First social post draft

Short version (X/Twitter):

> Ammamma speaks Telugu. Her grandchild answers in English. Neither has
> to switch. 💛
>
> Building Ammamma Katha for Call Family More — every voice note
> translated both ways, with a tiny lesson inside.
>
> Saaras hears · Mayura translates · Sarvam 105B teaches · Bulbul speaks
>
> @SarvamAI @SarvamForDevs #SarvamYearEndHackathon
> github.com/DRK28122006/Ammamma_Katha

Attach: [screenshot or 20–30s screen recording of one voice note going
Telugu → English with the lesson card]

Longer version (LinkedIn / Discord):

> My grandmother's stories live in Telugu. My generation answers in
> English. In most family group chats, one side quietly stops talking.
>
> For the Sarvam Year-End Hackathon (track: Call Family More), I'm
> building **Ammamma Katha** — a voice-note chat where Ammamma speaks
> Telugu, her grandchild replies in English, and neither has to switch.
> Every note is transcribed by Saaras, translated by Mayura, turned into
> a one-word lesson by Sarvam 105B, and spoken back by Bulbul. Over
> time, the notes become story chapters — her childhood home, her
> recipes — that she approves before anything is shared.
>
> The streak rewards learning days only, never calling. No guilt, just
> one more word of her language every time you talk.
>
> Repo: https://github.com/DRK28122006/Ammamma_Katha
> Demo: [add deployed link]
>
> @SarvamAI @SarvamForDevs #SarvamYearEndHackathon
