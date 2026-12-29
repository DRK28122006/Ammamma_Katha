# Beta / early-access models — honest status

Date: 28 Dec 2026. This file records what is verified, what is not, and
exactly how an early-access TTS model would be wired in if access
arrives. Nothing here is a claim that beta access has been received.

## The plain verdict

**No early-access / Beta Testers model ID is verified for this
account, and no ID is invented anywhere in this repo.**

- The Beta Testers track exists and Sarvam describes access as sent
  **by email**. That email — not public docs, not this repo — is the
  only stated route to whatever the early-access model is.
- Public Sarvam docs name exactly two TTS model IDs:
  `bulbul:v4-flash` (current, recommended) and `bulbul:v3` (current,
  API default when `model` is omitted). Those are the only model IDs
  committed in this codebase.
- Sarvam has publicly previewed a more expressive next Bulbul tier,
  but publishes no model ID, speaker list, price or access
  instructions for it. Whether it is the Beta Testers model is not
  stated on any official page checked. It is a candidate, not a fact,
  until the access email says so.
- Do not derive an ID from a product name by pattern. A guessed ID
  would either fail or, worse, silently claim access we do not have.

## What ships today (public, verified)

Default TTS is `bulbul:v4-flash` with only these verified personas:

| Persona | Used for |
|---|---|
| `kavitha_te_conversation` | Ammamma, Telugu chat, pace 1.0 (continuous conversation) |
| `kavitha_te_narration` | Katha / teacher, Telugu, pace 0.85 (narration) |
| `pooja_te_conversation` | App voice, Telugu, pace 1.0 |
| `tarun_te_narration` | Grandchild, Telugu, pace 1.02 |
| `aparna_en_companion` | English companion voice (ammamma / grandchild / app / teacher / katha) |

No persona is documented as old or elderly; maturity is an ear-test
judgement, not a marketing claim. Speaker IDs are not shared across
Bulbul models, so model + speaker are always sent together.

## Fallback chain (already implemented)

`app/api/speak/route.tsx` + `resolveTtsAttempts` in
`lib/server-sarvam.ts`:

1. **Beta tier** — model ID from the `SARVAM_BETA_TTS_MODEL`
   environment variable only, and only if it is set.
2. **`bulbul:v4-flash`** — verified persona for the profile/language.
3. **`bulbul:v3`** — documented speaker for the profile/language
   (neha / priya / ishita / kavitha, see README voice table).

Rules:

- Step down **only on HTTP 400 / 404 / 422** (invalid model, speaker
  or request shape for that tier).
- **Never step down on 402.** Credits are org-wide; another model
  would fail the same way. The credits circuit breaker trips and the
  app stays in labelled demo mode until credits are topped up.
- 403 / 429 / 5xx do not step down either (429/5xx are already
  retried with backoff inside `sarvamFetch`).
- The beta attempt reuses the verified v4 persona speaker. If the
  beta model expects different speakers, it should reject with
  400/404/422 and the chain falls through to v4-flash — judging never
  depends on an unreleased model being up or compatible.
- `/api/speak` reports the tier that actually spoke as `voiceUsed`.
  The beta tier is always reported as `beta (env-only, name withheld)`.

## If the access email arrives

Check the registered inbox (including spam/promotions) first. From
the email itself — and only from the email — copy:

1. The exact model ID.
2. Speaker rules (which speaker IDs it accepts, per language).
3. Limits, pricing and how hackathon credits are charged.
4. Naming/publicity terms: what may appear in a public repo, README,
   posts, demo video and screenshots.
5. Whether beta use must be submitted under the Beta Testers track
   (this project is built for Call Family More; one main track is
   chosen at submission — do not switch tracks by accident).

Then configure it as a secret, never as committed code:

```text
SARVAM_BETA_TTS_MODEL=<exact ID from the access email>
```

- Local: `.env.local` (git-ignored). Deployed: the host's secret /
  environment settings. Never in chat, screenshots, commits or posts.
- The value is never logged and never returned to the browser:
  `VoiceConfig.model` stays the public `bulbul:v4-flash`, and the
  audio cache key (`voice.profileKey`, cache version
  `voice-v4-2026-12-28`) carries only a beta on/off flag, so toggling
  the secret busts cached audio without revealing the ID.
- A/B it by ear on the same Telugu/English lines against
  `bulbul:v4-flash` before trusting it for the demo. The ear test in
  `scripts/smoke-sarvam.mjs` deliberately does **not** call the beta
  tier: its price is unknown until the email states it, so it cannot
  be cost-guarded. Ear-test v4 vs v3 there (18 calls max, estimated
  cost printed, dry run spends nothing):

```cmd
node scripts/smoke-sarvam.mjs --ear-test
node scripts/smoke-sarvam.mjs --ear-test --confirm
```

## If the email has not arrived

The correct public statement is: **early-access model unverified for
this account; the app runs on public `bulbul:v4-flash` with a
documented `bulbul:v3` fallback.** Ask in the hackathon Discord
whether Beta Testers access has been sent to all registrants or only
selected teams. Do not claim beta usage in the submission, README,
posts or demo until access is actually in hand and tested.

## Other models: no beta change

- STT `saaras:v4`, translate `mayura:v1` (modern-colloquial) and LLM
  `sarvam-105b-conversations` are already the documented fits for
  this app. No beta STT/LLM/translate ID for this hackathon is
  published officially.
- Instant Voice Cloning is beta-labelled but is out of scope by
  design: no voice cloning, app voice always labelled.
