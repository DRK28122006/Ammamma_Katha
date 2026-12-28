"use client";

import { useCallback, useMemo, useState } from "react";
import type { Chapter, Message } from "../../lib/persistence";
import { ChatMessages, type BubbleHandlers } from "../chat/ChatMessages";
import { ChatInput } from "../chat/ChatInput";
import { BorderBand, CartoonAvatar, LiveBindi, SwitchViewButton } from "../design/Identity";
import { DailyPrompt } from "../onboarding/DailyPrompt";

export function ElderChat({ messages, pendingChapter, banner, dropKey = 0, live, onSendVoice, onSendText, handlers, onHelp, onApproveChapter, onDecideChapter, onSwitchView }: {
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
}) {
  const [quote, setQuote] = useState<Message | null>(null);
  const [askToday, setAskToday] = useState(false);
  const onReply = useCallback((m: Message) => setQuote(m), []);
  const stableHandlers = useMemo(() => ({ ...handlers, onReply }), [handlers, onReply]);
  const bindiLive = live !== undefined ? live : (onSwitchView ? false : true);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <BorderBand dropKey={dropKey} compact />
      <header className="ak-chat-header px-4 sm:px-5 pt-1.5 pb-1 flex items-center gap-2 shrink-0 min-w-0">
        <span className="rounded-full bg-appvoice p-0.5 ring-2 ring-indigo/30 shrink-0">
          <CartoonAvatar role="grandchild" size={44} />
        </span>
        <div className="flex-1 min-w-0">
          <div lang="te" className="truncate text-[23px] sm:text-[25px] font-extrabold leading-[1.25] text-maroon">మనవడు</div>
          <div className="ak-header-sub text-[15px] font-medium text-ink leading-[1.3]">Grandson</div>
        </div>
        <button onClick={onHelp} aria-label="సహాయం · Help, plays spoken Telugu instructions"
          className="bg-peach text-ink font-bold rounded-[24px] px-[10px] sm:px-[14px] py-2 min-h-[56px] text-[17px] shrink-0 transition hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/50">
          సహాయం · Help
        </button>
      </header>
      <div className="ak-daily-wrap shrink-0 px-4 sm:px-5 pt-1">
        <DailyPrompt compact audience="ammamma" onAnswerVoice={() => setAskToday(true)} />
      </div>
      {askToday && (
        <p className="mx-4 sm:mx-5 mt-2 rounded-[16px] bg-peach px-4 py-2.5 text-center text-[16px] font-extrabold text-maroon" role="status" lang="te">
          కింద పెద్ద మైక్ నొక్కి చెప్పండి · Tap the big mic below and tell your story
        </p>
      )}
      {banner && (
        <div className="bg-peach text-maroon font-bold text-[16px] px-4 py-2 text-center mx-4 sm:mx-5 mt-2 rounded-[16px]">{banner}</div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-3 pb-6 [scroll-padding-bottom:32px]">
        <ChatMessages messages={messages} viewer="ammamma"
          handlers={stableHandlers} />
        {pendingChapter && (
          <div className="bg-white rounded-[22px] px-[18px] py-5 mt-4">
            <div lang="te" className="text-[22px] font-extrabold leading-[1.42]">మీ కథ సిద్ధంగా ఉంది</div>
            <p className="text-muted text-[16px] font-medium leading-[1.42] mt-1">
              <b className="text-ink">{pendingChapter.title}</b> · <span lang="te">{pendingChapter.titleTelugu}</span><br />
              <span lang="te">ఈ కథను అందరితో పంచుకోవాలా?</span> · Shall we share it?
            </p>
            <div className="flex gap-3 mt-4">
              <button onClick={() => onDecideChapter?.(pendingChapter, true)}
                className="flex-1 bg-forest text-white font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] transition hover:brightness-110 active:scale-[0.98]" lang="te">
                అవును · YES
              </button>
              <button onClick={() => onDecideChapter?.(pendingChapter, false)}
                className="flex-1 bg-white text-forest font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest transition hover:bg-palegreen active:scale-[0.98]" lang="te">
                వద్దు · NO
              </button>
            </div>
            <button onClick={() => onApproveChapter(pendingChapter)}
              className="mt-3 w-full text-maroon font-bold text-[18px] rounded-[18px] px-4 py-[14px] min-h-[56px] underline transition hover:bg-peach/50 active:scale-[0.98]" lang="te">
              ముందు కథ చూడండి · See the story first
            </button>
          </div>
        )}
      </div>
      {/* Bottom area: tiny red bindi carries live/demo state (words in its
          title/aria), tiny uno-reverse demo switch beside it. */}
      <div className="ak-bidi-row flex min-h-[56px] shrink-0 flex-wrap items-center justify-end gap-1.5 px-4 sm:px-5 py-0.5">
        <LiveBindi live={bindiLive} showLabel />
        {onSwitchView && (
          <SwitchViewButton onClick={() => { if (window.confirm("మనవడి తెరకు మారాలా? · Switch to grandchild view?")) onSwitchView(); }}
            label="Switch to grandchild view" text="మనవడి వైపు · Grandchild view" />
        )}
      </div>
      <ChatInput role="ammamma"
        allowText={!!onSendText}
        quote={quote ? quote.transcript.slice(0, 70) : null}
        quoteLabel={quote ? "జవాబు · Replying to మనవడు" : null}
        onClearQuote={() => setQuote(null)}
        onSendVoice={(blob, dur) => { onSendVoice(blob, dur, quote); setQuote(null); }}
        onSendText={(text) => { onSendText?.(text, quote); setQuote(null); }} />
    </div>
  );
}
