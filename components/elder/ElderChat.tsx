"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaretLeft, LinkSimple, Play, Robot, SpeakerHigh, X } from "@phosphor-icons/react";
import type { Chapter, Message } from "../../lib/persistence";
import type { SyncStatus } from "../../lib/sync";
import { apiSpeak } from "../../lib/api";
import {
  base64ToBlob, claimPlayback, isLouder, setLouder, stopAllAudio, subscribeLouder,
} from "../../lib/audio";
import {
  ChatMessages, PinnedBanner, MAX_PINNED_MESSAGES,
  type BubbleHandlers, type JumpRequest,
} from "../chat/ChatMessages";
import { ChatInput } from "../chat/ChatInput";
import { BorderBand, CartoonAvatar, LiveBindi, SwitchViewButton } from "../design/Identity";
import { BilingualText } from "../design/BilingualText";
import { ChangePerson } from "../design/ChangePerson";
import { DailyPrompt } from "../onboarding/DailyPrompt";
import { SafetyScreen } from "../safety/SafetyScreen";
import { AiAmmammaChat } from "../bot/AiAmmammaChat";

/**
 * Everything SafetyScreen (role="ammamma") needs, handed through from
 * AppShell. Optional as a whole: without it the linking button explains
 * in Telugu that linking is not set up yet instead of opening a dead or
 * half-wired screen (its delete/reset/sharing controls must be real).
 */
export interface ElderSafetyProps {
  exportData: unknown;
  sharing: boolean;
  onToggleSharing: () => void;
  onDeleteAll: () => void;
  onResetDemo: () => void;
  onRequestSync?: () => void | Promise<void>;
  onLinked?: (status: SyncStatus) => void;
  onUnpaired?: () => void;
}

// The test voice must name itself honestly in the spoken line too:
// it is the app voice (AI), never a family member's real voice.
const SOUND_TEST_TE =
  "నమస్తే అమ్మమ్మ, ఇది యాప్ గొంతు. నిజమైన మనిషి గొంతు కాదు. స్పష్టంగా వినిపిస్తుందా?";

export function ElderChat({ messages, pendingChapter, banner, dropKey = 0, live, onSendVoice, onSendText, handlers, onHelp, onApproveChapter, onDecideChapter, onSwitchView, safety, onOpenLinking, onChangePerson, onOpenAi }: {
  messages: Message[];
  pendingChapter: Chapter | null;
  banner: string;
  dropKey?: number;
  /**
   * Live/demo state for the tiny bindi dot. Optional: when omitted it is
   * inferred from onSwitchView (the demo switch is only offered in demo
   * mode), but passing the real value is preferred.
   */
  live?: boolean | null;
  /** Third argument is the quoted message when she replies to one. */
  onSendVoice: (blob: Blob | null, durationSec: number, quote?: Message | null) => void;
  /** Optional typed fallback under the big mic; omit to keep voice-only. */
  onSendText?: (text: string, quote?: Message | null) => void;
  handlers: BubbleHandlers;
  onHelp: () => void;
  onApproveChapter: (chapter: Chapter) => void;
  onDecideChapter?: (chapter: Chapter, share: boolean) => void;
  onSwitchView?: () => void;
  /**
   * Two-phone linking + safety, rendered here as SafetyScreen
   * role="ammamma" (enter-code only, Telugu-first) behind the big
   * "రెండు ఫోన్లు కలపండి" button. Omit until AppShell can pass the real
   * export/sharing/delete/reset handlers for her phone.
   */
  safety?: ElderSafetyProps;
  /**
   * Alternative to `safety`: AppShell owns the linking screen and this
   * just routes to it. Ignored when `safety` is given.
   */
  onOpenLinking?: () => void;
  /**
   * Called after ChangePerson's double confirmation has forgotten who
   * this phone belongs to — route to the doors / re-ask whose phone it
   * is. Without it we fall back to onSwitchView so she is never stranded
   * on a screen that no longer belongs to her.
   */
  onChangePerson?: () => void;
  /**
   * Optional: AppShell owns the AI overlay and this just routes to it
   * (pass `viewer="ammamma"` there so she gets Telugu-first). Without
   * it, ElderChat opens its own Telugu-first AI Ammamma screen, so she
   * always has working, labelled AI access from her chat.
   */
  onOpenAi?: () => void;
}) {
  const [quote, setQuote] = useState<Message | null>(null);
  const [askToday, setAskToday] = useState(false);
  const [sheet, setSheet] = useState<null | "sound" | "linking">(null);
  const [showSafety, setShowSafety] = useState(false);
  const [showAi, setShowAi] = useState(false);
  /**
   * Her YES/NO on a story, remembered here as well as in the parent:
   * a NO blocks that chapter's card for good on this screen (it never
   * reappears asking again), and the confirmation stays visible in
   * clear Telugu until she dismisses it.
   */
  const [decision, setDecision] = useState<{ id: string; share: boolean } | null>(null);
  const [decisionSeenId, setDecisionSeenId] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<JumpRequest | null>(null);
  const [pinLimit, setPinLimit] = useState(false);
  const pinLimitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [louder, setLouderState] = useState(false);
  const [testState, setTestState] = useState<"idle" | "loading" | "playing">("idle");
  const testToken = useRef(0);

  const onReply = useCallback((m: Message) => setQuote(m), []);
  const stableHandlers = useMemo(() => ({ ...handlers, onReply }), [handlers, onReply]);
  const bindiLive = live !== undefined ? live : (onSwitchView ? false : true);
  const pinned = useMemo(() => messages.filter((m) => m.pinned), [messages]);
  /**
   * Approval gate, enforced here before any button renders: only a real
   * (non-sample) chapter still awaiting her decision may ask YES/NO.
   * A sample or already-decided chapter must never be able to turn
   * sharing on from this card.
   */
  const chapterAwaitingDecision =
    pendingChapter && pendingChapter.status === "pending"
      && !pendingChapter.isSample && !pendingChapter.seeded
      ? pendingChapter
      : null;
  const awaitingId = chapterAwaitingDecision?.id ?? null;
  // A new chapter awaiting her word clears the previous confirmation;
  // the same chapter keeps it (especially a NO, which must stay blocked).
  useEffect(() => {
    if (awaitingId && decision && decision.id !== awaitingId) {
      setDecision(null);
      setDecisionSeenId(null);
    }
  }, [awaitingId, decision]);

  // Louder is persisted in lib/audio; subscribe so the toggle always
  // shows the real state (and stays in step if changed elsewhere).
  useEffect(() => subscribeLouder(setLouderState), []);

  // Audio never follows her to another view: stop on unmount (parent
  // switching to help/approve/grandchild) and when the phone is put away.
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) stopAllAudio(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stopAllAudio();
    };
  }, []);
  useEffect(() => () => { if (pinLimitTimer.current) clearTimeout(pinLimitTimer.current); }, []);

  /** Leave this view for another one: silence first, then go. */
  const leave = useCallback((go: () => void) => {
    testToken.current += 1;
    setTestState("idle");
    stopAllAudio();
    go();
  }, []);

  const jumpToMessage = useCallback((m: Message) => {
    setJumpTo((prev) => ({ id: m.id, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const showPinLimit = useCallback(() => {
    setPinLimit(true);
    if (pinLimitTimer.current) clearTimeout(pinLimitTimer.current);
    pinLimitTimer.current = setTimeout(() => setPinLimit(false), 4000);
  }, []);

  function toggleSheet(next: "sound" | "linking") {
    // Closing the sound sheet stops only its own test voice, never a
    // voice note she was already listening to.
    if (sheet === "sound" && testState !== "idle") {
      testToken.current += 1;
      setTestState("idle");
      stopAllAudio();
    }
    setSheet((cur) => (cur === next ? null : next));
  }

  function openLinking() {
    if (safety) leave(() => { setSheet(null); setShowSafety(true); });
    else if (onOpenLinking) leave(onOpenLinking);
    else toggleSheet("linking");
  }

  function openAi() {
    if (onOpenAi) leave(onOpenAi);
    else leave(() => { setSheet(null); setShowAi(true); });
  }

  /**
   * Her YES/NO is the gate: nothing is shared before YES, and NO
   * blocks. With a decide handler the parent records it; without one,
   * YES only opens the story/approve view (sharing itself is not done
   * here), while NO is recorded locally and never routes onward to a
   * screen where it could be turned into a share.
   */
  function decideStory(share: boolean) {
    const chapter = chapterAwaitingDecision;
    if (!chapter || decision?.id === chapter.id) return; // double-tap guard
    leave(() => {
      if (onDecideChapter) {
        setDecision({ id: chapter.id, share });
        setDecisionSeenId(null);
        onDecideChapter(chapter, share);
      } else if (share) {
        onApproveChapter(chapter);
      } else {
        setDecision({ id: chapter.id, share: false });
        setDecisionSeenId(null);
      }
    });
  }

  function handleChangedPerson() {
    leave(() => {
      if (onChangePerson) onChangePerson();
      else onSwitchView?.();
    });
  }

  async function playSoundTest() {
    if (testState !== "idle") {
      testToken.current += 1;
      setTestState("idle");
      stopAllAudio();
      return;
    }
    // Claim playback before the TTS fetch so a stop/view change during
    // the wait can never let the test voice start late. The blob path
    // is deliberate: the louder gain applies to recorded/app-voice
    // blobs, not to speechSynthesis, so this tests what she will hear.
    const token = ++testToken.current;
    const claim = claimPlayback("elder-sound-test");
    setTestState("loading");
    const res = await apiSpeak(SOUND_TEST_TE, "te-IN").catch(() => null);
    if (token !== testToken.current || !claim.isCurrent()) return;
    setTestState("playing");
    if (res?.ok && res.data.audioBase64) {
      await claim.playBlob(base64ToBlob(res.data.audioBase64));
    } else {
      await claim.speak(SOUND_TEST_TE, "te-IN");
    }
    if (token === testToken.current) setTestState("idle");
  }

  const changePerson = (
    <ChangePerson currentRole="ammamma" onChanged={handleChangedPerson}
      className="w-full justify-center" />
  );

  // AI Ammamma replaces the chat entirely (one thing at a time), in
  // her language order: Telugu primary, labelled AI throughout, with
  // one big way back. Only used when AppShell did not provide onOpenAi.
  if (showAi && !onOpenAi) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <AiAmmammaChat viewer="ammamma"
          onBack={() => leave(() => setShowAi(false))} />
      </div>
    );
  }

  // Linking / safety replaces the chat entirely (one thing at a time),
  // with one big way back. SafetyScreen role="ammamma" is enter-code
  // only: no create button on her side to tap by mistake.
  if (showSafety && safety) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <BorderBand dropKey={dropKey} compact />
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-1">
          <button type="button"
            onClick={() => leave(() => setShowSafety(false))}
            aria-label="మాటలకు వెళ్ళండి · Back to chat"
            className="flex w-full min-h-[64px] items-center gap-2 rounded-[18px] bg-forest px-4 py-2 text-left text-white transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
            <CaretLeft size={26} weight="bold" aria-hidden className="shrink-0" />
            <BilingualText viewer="ammamma" te="మాటలకు వెళ్ళండి"
              primaryClassName="text-[19px] font-extrabold leading-[1.3]"
              secondaryClassName="text-[14px] font-semibold leading-[1.35] opacity-90" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          <SafetyScreen role="ammamma" {...safety} />
          <div className="px-4 sm:px-5 pb-8">{changePerson}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <BorderBand dropKey={dropKey} compact />
      <header className="ak-chat-header px-4 sm:px-5 pt-2 pb-2 flex items-center gap-3 shrink-0 min-w-0">
        <span className="rounded-full bg-appvoice p-0.5 ring-2 ring-indigo/30 shrink-0">
          <CartoonAvatar role="grandchild" size={44} />
        </span>
        <div className="flex-1 min-w-0">
          <div lang="te" className="truncate text-[23px] sm:text-[25px] font-extrabold leading-[1.25] text-maroon">మనవడు</div>
        </div>
        <button type="button" onClick={() => leave(onHelp)} aria-label="సహాయం · Help, plays spoken Telugu instructions"
          className="bg-peach text-ink font-bold rounded-[24px] px-5 min-h-[60px] text-[18px] shrink-0 transition hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
          <span lang="te">సహాయం</span>
        </button>
      </header>

      {/* One spaced row of three big targets — connect, sound, AI —
          instead of stacked full-width bars squeezing the chat.
          Telugu essential only; full meaning stays in aria-labels. */}
      <div className="grid grid-cols-3 gap-2.5 shrink-0 px-4 sm:px-5 pt-1 pb-1">
        <button type="button" onClick={openLinking}
          aria-expanded={!safety && !onOpenLinking ? sheet === "linking" : undefined}
          aria-label="రెండు ఫోన్లు కలపండి · Connect two phones"
          className="flex min-h-[72px] flex-col items-center justify-center gap-0.5 rounded-[18px] bg-white px-2 py-2 text-center text-maroon ring-2 ring-maroon/40 transition hover:bg-peach/50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon">
          <LinkSimple size={23} weight="bold" aria-hidden className="shrink-0" />
          <span lang="te" className="text-[16px] font-extrabold leading-[1.35]">ఫోన్లు కలపండి</span>
        </button>
        <button type="button" onClick={() => toggleSheet("sound")}
          aria-expanded={sheet === "sound"}
          aria-label="శబ్దం · Sound, make the voice louder and test it"
          className="flex min-h-[72px] flex-col items-center justify-center gap-0.5 rounded-[18px] bg-white px-2 py-2 text-center text-maroon ring-2 ring-maroon/40 transition hover:bg-peach/50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon">
          <SpeakerHigh size={23} weight="bold" aria-hidden className="shrink-0" />
          <span lang="te" className="text-[16px] font-extrabold leading-[1.35]">శబ్దం</span>
        </button>
        <button type="button" onClick={openAi}
          aria-label="AI అమ్మమ్మతో మాట్లాడండి · నిజమైన మనిషి కాదు · Talk with AI Ammamma, AI not a real person"
          className="flex min-h-[72px] flex-col items-center justify-center gap-0.5 rounded-[18px] bg-indigo px-2 py-2 text-center text-white transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
          <Robot size={23} weight="bold" aria-hidden className="shrink-0" />
          <span lang="te" className="text-[16px] font-extrabold leading-[1.35]">AI అమ్మమ్మ</span>
          <span lang="te" className="text-[12px] font-bold leading-[1.3] opacity-90">నిజం కాదు</span>
        </button>
      </div>

      {sheet === "linking" && (
        <section aria-label="రెండు ఫోన్లు కలపండి · Connect two phones"
          className="mx-4 sm:mx-5 mt-2 max-h-[52dvh] shrink-0 overflow-y-auto overscroll-contain rounded-[20px] bg-white px-4 py-4 ring-2 ring-maroon/30">
          <BilingualText viewer="ammamma"
            te="ఇంకా ఏర్పాటు కాలేదు. మీ వాళ్లని అడగండి."
            primaryClassName="text-[18px] font-extrabold leading-[1.45] text-ink"
            secondaryClassName="text-[15px] font-semibold leading-[1.45] text-muted" />
          <p className="mt-2 rounded-[14px] bg-peach px-3 py-2.5 text-[15px] font-bold leading-[1.45] text-maroon">
            <span lang="te">జాగ్రత్త: ఇది OTP కాదు. తెలియని వాళ్లకి ఏ కోడూ చెప్పకండి.</span>
          </p>
          <div className="mt-3">{changePerson}</div>
          <button type="button" onClick={() => toggleSheet("linking")}
            aria-label="మూయండి · Close"
            className="mt-3 flex w-full min-h-[60px] items-center justify-center gap-2 rounded-[16px] bg-forest px-4 text-white transition hover:brightness-110 active:scale-[0.98]">
            <X size={20} weight="bold" aria-hidden />
            <span lang="te" className="text-[17px] font-extrabold">మూయండి</span>
          </button>
        </section>
      )}

      {sheet === "sound" && (
        <section aria-label="శబ్దం · Sound"
          className="mx-4 sm:mx-5 mt-2 max-h-[52dvh] shrink-0 overflow-y-auto overscroll-contain rounded-[20px] bg-white px-4 py-4 ring-2 ring-maroon/30">
          <BilingualText viewer="ammamma" te="శబ్దం"
            primaryClassName="text-[20px] font-extrabold leading-[1.35] text-maroon"
            secondaryClassName="text-[14px] font-semibold leading-[1.35] text-muted" />
          <button type="button" role="switch" aria-checked={louder}
            onClick={() => setLouder(!isLouder())}
            aria-label={`గట్టిగా వినిపించండి · Louder voice, currently ${louder ? "on" : "off"}`}
            className="mt-3 flex w-full min-h-[76px] items-center gap-3 rounded-[18px] bg-paper px-4 py-3 text-left ring-2 ring-line transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon">
            <span className="min-w-0 flex-1">
              <BilingualText viewer="ammamma" te="గట్టిగా వినిపించండి"
                primaryClassName="text-[19px] font-extrabold leading-[1.35] text-ink"
                secondaryClassName="text-[14px] font-semibold leading-[1.4] text-muted" />
            </span>
            <span aria-hidden className={`relative h-[44px] w-[76px] shrink-0 rounded-full transition-colors ${louder ? "bg-forest" : "bg-line"}`}>
              <span className={`absolute top-[4px] h-[36px] w-[36px] rounded-full bg-white shadow transition-all ${louder ? "left-[36px]" : "left-[4px]"}`} />
            </span>
          </button>
          {/* Honest limits: the louder gain applies to recorded voice
              notes and the recorded app voice. The phone's built-in
              fallback voice cannot be boosted by this switch. */}
          <BilingualText viewer="ammamma" className="mt-2"
            te="రికార్డ్ అయిన గొంతులు గట్టిగా వినిపిస్తాయి. ఫోన్ సాధారణ గొంతుకి ఫోన్ శబ్దం బటన్లు నొక్కండి."
            primaryClassName="text-[15px] font-semibold leading-[1.45] text-ink"
            secondaryClassName="text-[13px] font-medium leading-[1.45] text-muted" />
          <button type="button" onClick={() => void playSoundTest()}
            aria-label={testState === "idle"
              ? "యాప్ గొంతు వినండి · నిజమైన మనిషి కాదు · Hear the app voice test, not a real person"
              : "ఆపండి · Stop the app voice test"}
            className="mt-3 flex w-full min-h-[68px] items-center justify-center gap-2 rounded-[18px] bg-maroon px-4 py-2 text-white transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
            {testState === "idle"
              ? <Play size={22} weight="fill" aria-hidden className="shrink-0" />
              : <X size={22} weight="bold" aria-hidden className="shrink-0" />}
            <BilingualText viewer="ammamma"
              te={testState === "idle" ? "యాప్ గొంతు వినండి · నిజమైన మనిషి కాదు" : testState === "loading" ? "యాప్ గొంతు వస్తుంది…" : "ఆపండి"}
              primaryClassName="text-[18px] font-extrabold leading-[1.3]"
              secondaryClassName="text-[13px] font-semibold leading-[1.35] opacity-90" />
          </button>
          <button type="button" onClick={() => toggleSheet("sound")}
            aria-label="మూయండి · Close sound"
            className="mt-3 flex w-full min-h-[60px] items-center justify-center gap-2 rounded-[16px] bg-forest px-4 text-white transition hover:brightness-110 active:scale-[0.98]">
            <X size={20} weight="bold" aria-hidden />
            <span lang="te" className="text-[17px] font-extrabold">మూయండి</span>
          </button>
        </section>
      )}

      <div className="ak-daily-wrap shrink-0 px-4 sm:px-5 pt-2">
        <DailyPrompt compact audience="ammamma" onAnswerVoice={() => setAskToday(true)} />
      </div>
      {askToday && (
        <p className="mx-4 sm:mx-5 mt-2 rounded-[16px] bg-peach px-4 py-2.5 text-center text-[16px] font-extrabold text-maroon" role="status" lang="te">
          కింద పెద్ద మైక్ నొక్కి చెప్పండి
        </p>
      )}
      {banner && (
        <div className="bg-peach text-maroon font-bold text-[16px] px-4 py-2 text-center mx-4 sm:mx-5 mt-2 rounded-[16px]">{banner}</div>
      )}

      {/* Pinned banner docked OUTSIDE the scroller, like the grandchild
          side, so it never scrolls away or covers a message. Tap jumps
          (and cycles), list button opens jump/unpin — Telugu-first. */}
      {pinned.length > 0 && (
        <PinnedBanner pinned={pinned} viewer="ammamma"
          onJump={jumpToMessage}
          onUnpin={handlers.onPin}
          className="mx-4 sm:mx-5 mt-2" />
      )}
      {pinLimit && (
        <p role="status" lang="te"
          className="mx-4 sm:mx-5 mt-2 shrink-0 rounded-[16px] bg-maroon px-4 py-3 text-center text-[15px] font-bold leading-[1.4] text-white shadow-sm">
          {MAX_PINNED_MESSAGES} మాత్రమే పిన్. ముందు ఒకటి తీయండి.
        </p>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-3 pb-12 [scroll-padding-bottom:64px]">
        <ChatMessages messages={messages} viewer="ammamma"
          handlers={stableHandlers}
          jumpTo={jumpTo}
          hidePinnedBanner
          onPinLimit={showPinLimit} />
        {/* Her decision, confirmed in clear Telugu. A NO stays blocked:
            the YES/NO card for that chapter never comes back. */}
        {decision && decisionSeenId !== decision.id && (
          <div className="bg-white rounded-[22px] px-[18px] py-5 mt-4 ring-2 ring-forest/30" role="status">
            <BilingualText viewer="ammamma"
              te={decision.share
                ? "మీరు అవును అన్నారు. మీ ఒప్పుకోలుతోనే పంచుకుంటాము."
                : "మీరు వద్దు అన్నారు. ఎవరితోనూ పంచుకోము."}
              primaryClassName="text-[19px] font-extrabold leading-[1.45] text-ink"
              secondaryClassName="text-[15px] font-semibold leading-[1.45] text-muted" />
            <button type="button" onClick={() => setDecisionSeenId(decision.id)}
              aria-label="సరే · OK"
              className="mt-4 flex w-full min-h-[64px] items-center justify-center rounded-[18px] bg-forest px-4 py-2 text-white transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
              <BilingualText viewer="ammamma" center te="సరే"
                primaryClassName="text-[18px] font-extrabold leading-[1.3]"
                secondaryClassName="text-[13px] font-semibold leading-[1.35] opacity-90" />
            </button>
          </div>
        )}
        {chapterAwaitingDecision && decision?.id !== chapterAwaitingDecision.id && (
          <div className="bg-white rounded-[22px] px-[18px] py-5 mt-4 ring-2 ring-forest/30">
            <BilingualText viewer="ammamma" te="మీ కథ సిద్ధంగా ఉంది"
              primaryClassName="text-[22px] font-extrabold leading-[1.35] text-ink"
              secondaryClassName="text-[15px] font-semibold leading-[1.4] text-muted" />
            <p className="mt-2 leading-[1.42]">
              <span lang="te" className="block text-[19px] font-extrabold text-ink">{chapterAwaitingDecision.titleTelugu}</span>
            </p>
            {/* The gate in plain Telugu, before the buttons: sharing is
                blocked until she says YES; NO blocks it. */}
            <div className="mt-3 rounded-[16px] bg-peach px-4 py-3">
              <BilingualText viewer="ammamma"
                te="అవును అంటేనే పంచుకుంటాము. వద్దు అంటే ఎవరితోనూ పంచుకోము. మీ మాటే చివరి మాట."
                primaryClassName="text-[18px] font-extrabold leading-[1.45] text-maroon"
                secondaryClassName="text-[14px] font-semibold leading-[1.45] text-maroon/80" />
            </div>
            <BilingualText viewer="ammamma" className="mt-3"
              te="ఈ కథను అందరితో పంచుకోవాలా?"
              primaryClassName="text-[19px] font-extrabold leading-[1.4] text-ink"
              secondaryClassName="text-[15px] font-semibold leading-[1.4] text-muted" />
            <div className="flex gap-3 mt-4">
              <button type="button"
                onClick={() => decideStory(true)}
                aria-label="అవును, పంచుకోండి · Yes, share"
                className="flex-1 bg-forest text-white rounded-[18px] px-4 py-3 min-h-[76px] transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                <BilingualText viewer="ammamma" center te="అవును, పంచుకోండి"
                  primaryClassName="text-[20px] font-extrabold leading-[1.3]"
                  secondaryClassName="text-[14px] font-bold leading-[1.35] opacity-90" />
              </button>
              <button type="button"
                onClick={() => decideStory(false)}
                aria-label="వద్దు, పంచుకోవద్దు · No, do not share"
                className="flex-1 bg-white text-forest rounded-[18px] px-4 py-3 min-h-[76px] border-[3px] border-forest transition hover:bg-palegreen active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
                <BilingualText viewer="ammamma" center te="వద్దు, పంచుకోవద్దు"
                  primaryClassName="text-[20px] font-extrabold leading-[1.3]"
                  secondaryClassName="text-[14px] font-bold leading-[1.35] opacity-90" />
              </button>
            </div>
            <button type="button" onClick={() => leave(() => onApproveChapter(chapterAwaitingDecision))}
              aria-label="ముందు కథ చూడండి · See the story first"
              className="mt-3 flex w-full min-h-[64px] items-center justify-center rounded-[18px] bg-peach px-4 py-2 text-maroon transition hover:brightness-95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
              <BilingualText viewer="ammamma" center te="ముందు కథ చూడండి"
                primaryClassName="text-[18px] font-extrabold leading-[1.3]"
                secondaryClassName="text-[13px] font-semibold leading-[1.35] opacity-80" />
            </button>
          </div>
        )}
      </div>
      {/* Bottom area: tiny red bindi carries live/demo state (words in its
          title/aria), tiny uno-reverse demo switch beside it. */}
      <div className="ak-bidi-row flex min-h-[56px] shrink-0 flex-nowrap items-center justify-end gap-1.5 px-3 sm:px-5 py-0.5">
        <LiveBindi live={bindiLive} showLabel />
        {onSwitchView && (
          <SwitchViewButton
            onClick={() => leave(onSwitchView)}
            label="మనవడి వైపు · Switch to grandchild view" text="మనవడి వైపు" />
        )}
      </div>
      <ChatInput role="ammamma"
        allowText={!!onSendText}
        quote={quote ? (quote.language === "telugu" ? quote.transcript : quote.translation).slice(0, 70) : null}
        quoteLabel={quote ? "జవాబు · మనవడు" : null}
        onClearQuote={() => setQuote(null)}
        onSendVoice={(blob, dur) => { onSendVoice(blob, dur, quote); setQuote(null); }}
        onSendText={(text) => { onSendText?.(text, quote); setQuote(null); }} />
    </div>
  );
}
