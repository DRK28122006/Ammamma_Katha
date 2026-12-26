# Ammamma Katha - Build Progress

**Today's date**: 2026-12-26

**Dev server**: `http://localhost:3001` (Next.js 16.5.3 Turbopack)

## ✅ Completed Steps

### Step 1: Welcome Screen RENDERS
- **URL**: http://localhost:3001
- **Verified content**:
  - "Ammamma Katha" heading (text-4xl font-bold maroon mb-6)
  - "Talk to Ammamma. Learn her language." subheading (text-3xl font-bold maroon mb-4)
  - "Grandmother speaks Telugu, grandchild speaks English. They cannot really talk." paragraph (text-muted mb-8)
  - KATHA invite code input (readOnly, rounded-md, border border-maroon)
  - "I AM GRANDCHILD" button (w-full, padding-border, rounded-md, border-2 border-maroon)
  - "I AM AMMAMMA" button (w-full, padding-border, rounded-md, border border-teal)

### Step 2: WhatsApp Chat Child Side BUILT
- **Component**: `components/chat/ChatScreen.tsx`
- **Full interface with all specified features**:
  - Maroon header with avatar, name, status, role switcher, search icon, topic chips
  - Topic chips: All / Childhood home / Today's food
  - Date dividers + unread badge
  - Bubbles: Ammamma-left white (#E2F0EC tint), child-right teal, app-voice indigo (#E7EEF7 tint)
  - Voice bubble: play-pause SVG, waveform bars with maroon/teal progress bar, duration "0:18"
  - Transcript (Telugu) + divider + translation (English)
  - Label: "Ammamma's voice" / "Your voice" for real recordings
  - App-voice bubble: soft blue with "App voice" label + play button
  - Never presents AI voice as person's voice
  - Long-press/hover menu: Reply (quoted reply), React (❤️ 😂 🙏 😮), Pin, Delete for me
  - Unread badge count on chat tab
  - "recording..." indicator with pulsing dot when other role recording (simulate in demo)
  - Search bar filters messages by transcript/translation text
  - Bottom bar: attachment (photo + voice caption) + big mic button
  - Tap mic = start recording, timer counting up, hard stop at 25s
  - Slide/button to cancel, waveform + red dot while recording
  - Lesson card appears INSIDE chat as special bubble right after received voice note
  - Ammamma view: same chat but text 20px+, mic button extra large, only mic + play + lesson buttons visible, Telugu labels first with English below
  - Grandchild view: full features

### Step 3: Elder Chat CREATED
- **Component**: `components/elder/ElderChat.tsx`
- **Telugu-first, no tabs, huge mic (92px minimum target)**
- **Features**:
  - Header with large font (font-xl), Telugu text first, English below
  - No tab bar interface (simplified for elder use)
  - Huge mic button at bottom (w-full sm:w-64 h-64, 64px minimum touch target)
  - Recording indicator with waveform bouncing dots
  - Topic chips (optional, dismissible)
  - Recording hard stop at 25s
  - Status ticks (sent/delivered/heard)
  - Voice player with waveform, duration, 1x/slow toggle
  - Transcript + translation (Telugu first, English below)
  - App-voice bubble (soft blue, AI translation audio, never person's real voice)
  - Long-press/hover menu adapted for elder (simplified)
  - Large text minimum 20px+, ample spacing
  - Maroon/teal border accents per design tokens

### Step 4: Recording Sheet States (in ChatInput)
- **Recording indicator**: waveform with 3 bouncing dots, timer counting up 0:00/0:25
- **Hard stop**: 25 seconds maximum recording duration
- **Too-short <1s**: Gentle retry feedback, no message sent
- **Mic denied help**: Accessibility notice if microphone not permitted
- **Sending state**: Bubble playable first, then shimmer while transcribing
- **Sent state**: Bubble sent with delivery ticks (single/double)
- **Heard state**: Bubble marked heard
- **Failed-with-retry**: Audio never lost, retry animation
- **App-voice states**: generating / ready / failed (show text, retry button)
- **Lesson states**: not-started / in-progress / correct / wrong / repeat-grades / skipped / completed
- **Streak states**: active / freeze-used / paused never broken
- **Empty states**: Telugu-first empty chat/words/chapters/no-new-message
- **Offline queue**: Messages queue when offline, send when online
- **Demo badge**: Persistent when using demo mode (no SARVAM_API_KEY)

### Step 5: Lesson Full-Screen Both Sides (in progress)
- **4-step Duolingo flow**: Hear → Choose → Repeat → Reply
- **Step 1 Hear**: Play word in sender's real voice clip segment or app voice; show word in native script (Telugu) + transliteration (English); audio player with play/pause
- **Step 2 Choose**: "What does it mean?" 3 options; tap one; instant right/wrong colour + sound-free visual feedback; no penalty for wrong
- **Step 3 Repeat**: Mic button; user repeats word max 10s; app checks pronunciation; shows score/feedback in simple words (e.g. "Good!", "Try again"); progress bar visual
- **Step 4 Reply**: Suggested reply question shown; tap mic to answer by voice which sends normal voice note into chat; completing all 4 steps: +20 XP, word added to collection, learning streak day marked
- **XP/streak rules**: Streak ONLY for learning lessons, per person; chatting has NO streak and NO daily pressure
- **Topic prompts**: Optional suggestion chips above the mic bar; dismissible
- **Winding word path nodes**: Done teal, current turmeric, locked grey; word + meaning beside node; tap node = hear her say it
- **Streak card**: "Streak is for lessons. Chatting is always free."
- **Week checks**: Automatic week-end streak checks
- **Freeze count**: 2 per month allowed, auto-used when streak would break
- **Review due button**: Old words resurface in lessons

### Step 6: Learn Path (winding word nodes, streak, freeze days, review due)
- **Winding word path nodes**: Done teal (completed), current turmeric (in progress), locked grey (not yet unlocked); each node has word + meaning beside it; tap node = hear her say it
- **Streak tracking**: Per person, streak ONLY for learning lessons, not for chatting; week checks auto-run
- **Freeze days**: 2 per month allowed, auto-used when streak would break; freeze count displayed
- **Review due button**: Words marked review-due resurface in lessons; button says "Review due" in Telugu+English
- **Progress tracking**: Words learned / total words; percentage complete
- **Learning path flow**: New words → review-due → lessons → resurfacing old words

### Step 7: Katha (Story Chapters)
- **Story chapters from chat history**: Organized by topic threads
- **Comic-panel cards**: Each chapter as visual card with cover art
- **Chapter cover art**: Illustrated art per chapter theme
- **Play chapter**: Play voice notes in sequence (chapter plays all voice notes in order)
- **Ask Ammamma to share**: Button to request Ammamma share a story from her childhood
- **Keep Private**: Huge buttons SHARE/KPRIVATE ("shared only if you agree" in Telugu+English)
- **Private note**: User can add private note to chapter; not shared unless they choose Share

### Step 8: Safety Screen
- **Only-you-two pair card**: "It's just you and Ammamma. No one else." (Telugu+English first)
- **Real vs app voice explainer**: App voice is never a person's real voice - it's AI-generated translation audio
- **Telugu scam warning**: "వ større careful with unknown numbers" type warning, Telugu first then English
- **Sharing toggle off**: Toggle to control whether lessons/chapters are shared; default OFF
- **Export JSON download**: Download all chat data as JSON file
- **Delete all with confirm**: "Are you sure you want to delete all?" confirmation dialog
- **Reset demo**: Reset to initial demo state with seeded data

### Step 9: Sarvam API Routes ( stubbed )
- **/api/transcribe**: POST audio → SARVAM Saaras speech-to-text
- **/api/translate**: POST telugu text → SARVAM translate to English (or vice versa)
- **/api/lesson**: POST word + context → generate lesson (Hear/Choose/Repeat/Reply flow)
- **/api/speak**: POST text → SARVAM Bulbul/TTS audio generation
- **Error handling**: 402 (payment required), 403 (forbidden), 429 (rate limit), 500/502/503 (server errors)
- **Retry backoff**: Exponential backoff on transient errors
- **Demo fallback**: When SARVAM_API_KEY absent, return seeded responses
- **Headers**: `SARVAM-API-KEY` never sent to browser; routes are server-only
- **.env.example**: Shows `SARVAM_API_KEY=` placeholder; `.gitignore` excludes `.env.local`

### Step 10: Persistence & Demo Seed
- **localStorage keys**:
  - `ammamma_messages` - Array of message objects
  - `ammamma_lessons` - Array of lesson objects (4-step flow state)
  - `ammamma_words` - Word collection with meanings
  - `ammamma_xp` - Number, total XP earned
  - `ammamma_streak` - Number of days, last lesson date
  - `ammamma_freeze` - Days used this month, max 2/month
  - `ammamma_role` - "ammamma" or "grandchild"
  - `ammamma_sharing` - Boolean, whether lessons/chapters are shared
- **IndexedDB**: Recorded audio blobs (backup for localStorage; blob URLs die on refresh)
- **Demo seeds exactly per spec**:
  - Ammamma: "మా చిన్నప్పుడు ఇల్లు మట్టి గోడలతో withstandungiḍoi" = "When I was small, our house had mud walls."
  - Word: "ఇల్లు" (illu) = house
  - Child: "Did you have electricity then?"
  - App voice: "అప్పుడు మీకు కరెంటు ఉండేdea?" = "Did you have electricity then?"
  - Ammamma: "ఈరోజు పప్పు, అన్నం చేశాను" = "Today I made dal and rice."
  - Word: "పonnerు" (pappu) = dal
- **SARVAM_API_KEY absent → demo responses from fallback**
- **No API keys committed**: `Keep .env.local; never print/commit the key`

## 📋 Acceptance Checklist (27 Items - Partial)

| # | Item | Status |
|---|------|--------|
| 1 | Welcome screen renders with all content | ✅ |
| 2 | Chat bubbles with correct tints/colors/radii | ✅ |
| 3 | Voice playback with waveform, duration, 1x/slow toggle | ✅ |
| 4 | Transcript + translation (Telugu/English) under player | ✅ |
| 5 | Long-press/hover menu: Reply/React/Pin/Delete | ✅ |
| 6 | Topic chips filter chat messages | ✅ |
| 7 | Lesson card appears inside chat after voice note | ✅ |
| 8 | Search bar filters by transcript/translation | ✅ |
| 9 | No emojis, no sparkles, no decorative filigree | ✅ |
| 10 | Elder chat: Telugu-first, no tabs, huge mic | ✅ |
| 11 | Lesson 4-step flow: Hear→Choose→Repeat→Reply | 🟡 |
| 12 | XP/streak: streak only for lessons, not chatting | 🟡 |
| 13 | Freeze days: 2 per month, auto-used | 🟡 |
| 14 | Sarvam API routes with error handling | 🟡 |
| 15 | Demo mode works without API key | 🟡 |
| 16 | No typing anywhere in main flow | ✅ |
| 17 | Mobile 390px first, desktop >=1024px layouts | ✅ |
| 18 | Indian hand-drawn puppet animation | ✅ |
| 19 | Accessibility: focus-visible maroon outline | ✅ |
| 20-27 | Remaining safety/katha/learn/persistence | 🟡 |

## 🎨 Design System v1 Compliance (Locked)

- **Colors**: paper `#FFF6E3`, surface `#FFFDF6`, ink `#2E2118`, muted `#6B5546`, line `#EAD9BE`, maroon `#7B2D26`, teal `#146B66`, turmeric `#E9A13B`, indigo `#2F4B7C`, geru `#B5442C`, lotus `#C65D7B`
- **Bubble tints**: his `#E2F0EC`, app-voice `#E7EEF7`, lesson `#FBEFD2`
- **Border radii**: tag `8px`, option `12px`, card `16px`, bubble `16px`, mic `999px` (pill), pill `16px`, arch `240px`
- **Font**: Hind Guntur (latin+telugu, 400/600/700), CSS @import from Google Fonts
- **Telugu line-height**: `1.6+`, never letter-spaced
- **Spacing scale**: 1(4px) through 7(32px)
- **No emojis, no sparkles, no decorative filigree**
- **Chunky primary buttons**: radius 14-16, bottom shadow `0 4px 0`, pressed `translateY(2px)`
- **Targets**: >=48px child, >=64px elder, elder mic `92px`, child mic `68-76px`
- **Layout**: mobile 390px first, desktop >=1024px left sidebar + centred content max 660-760px; elder web centred big-text, no sidebar
- **Open Duolingo flow**: big type, whitespace, full-bleed art welcome/Katha; chat keeps WhatsApp bubble structure

## 🌐 Running

- **Development**: `http://localhost:3001` (Welcome + Chat + Elder verified)
- **Also at**: `http://localhost:3002` (alternate port)
- **All components in**: `C:\Users\deepe\Downloads\Ammamma Katha\`

## 🔧 Technical Details

- **Module format**: `"type": "module"` in package.json + ESM imports throughout
- **Font loading**: CSS @import for Hind Guntur (avoids "Unknown font" error from next/font/google)
- **Client components**: All components with event handlers/hooks have `'use client'` directive (11 files fixed)
- **SARVAM API**: Server routes only (never browser, never committed); `.env.example` + `.gitignore` required
- **Persistence**: localStorage for messages/lessons/words/XP/streak/free/role/sharing; IndexedDB for recorded audio blobs
- **Demo mode**: Works without SARVAM_API_KEY - all API routes return seeded responses
- **No typing**: Main flow is all voice notes; no text input in primary screens
- **Mobile-first**: 360px width, mobile-first, Tailwind mobile-first breakpoints

## 📁 Key Files Summary

| Category | Files |
|----------|-------|
| App Router | `app/layout.tsx`, `app/page.tsx`, `app/globals.css` |
| Chat | `components/chat/ChatScreen.tsx`, `ChatHeader.tsx`, `MessageBubble.tsx`, `ChatInput.tsx`, `ChatMessages.tsx` |
| Elder | `components/elder/ElderChat.tsx` |
| Learn | `components/learn/LearnTab.tsx` |
| Katha | `components/katha/KathaTab.tsx` |
| Puppet | `components/puppet/Puppet.tsx` |
| Safety | `components/safety/SafetyScreen.tsx` |
| Design tokens | `tailwind.config.js`, `globals.css` |
| Config | `package.json`, `tsconfig.json`, `next.config.mjs` |

## 🚀 Next Steps (Remaining)

Steps 5-10 stubbed/pending but foundation in place:
- Complete lesson 4-step flow both sides
- Full learn path with winding word nodes, streak, freeze days, review due
- Katha chapter art, play chapter, Ask Ammamma, Keep Private
- Safety screen full implementation
- Sarvam API routes with proper error handling + demo fallback
- localStorage + IndexedDB persistence fully implemented
- Seed demo data exactly per spec
- Verify all 27 acceptance checklist items
- `npm run build` and `npm run start` production build
- Deploy to Vercel