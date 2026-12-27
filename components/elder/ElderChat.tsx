"use client";

import type { Chapter, Message } from "../../lib/persistence";
import { ChatMessages, type BubbleHandlers } from "../chat/ChatMessages";
import { ChatInput } from "../chat/ChatInput";
import { BorderBand, CartoonAvatar } from "../design/Identity";

export function ElderChat({ messages, pendingChapter, banner, dropKey = 0, onSendVoice, handlers, onHelp, onApproveChapter, onDecideChapter }: {
  messages: Message[];
  pendingChapter: Chapter | null;
  banner: string;
  dropKey?: number;
  onSendVoice: (blob: Blob | null, durationSec: number) => void;
  handlers: BubbleHandlers;
  onHelp: () => void;
  onApproveChapter: (chapter: Chapter) => void;
  onDecideChapter?: (chapter: Chapter, share: boolean) => void;
}) {
  // Elder lesson card: newest grandchild note with an unfinished lesson.
  const lessonMsg = [...messages].reverse().find(
    (m) => m.sender === "grandchild" && m.lesson && !m.lessonDone,
  );
  return (
    <div className="flex flex-col h-full bg-[#F7EDD8]">
      <BorderBand dropKey={dropKey} compact />
      <header className="bg-maroon text-paper px-5 py-3.5 flex items-center gap-3.5 shrink-0">
        <CartoonAvatar role="grandchild" size={56} />
        <div className="flex-1">
          <div lang="te" className="text-[25px] font-bold leading-tight">మనవడు</div>
          <div className="text-[14px] opacity-85">Grandson</div>
        </div>
        <button onClick={onHelp} aria-label="సహాయం · Help, plays spoken Telugu instructions"
          className="bg-[#F3C26B] text-maroon font-bold rounded-full px-5 min-h-[52px] text-[16px]">
          సహాయం · Help
        </button>
      </header>
      {banner && (
        <div className="bg-[#FBE7E2] text-geru font-semibold text-[15px] px-4 py-2 text-center">{banner}</div>
      )}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <ChatMessages messages={messages} viewer="ammamma" handlers={handlers} />
        {pendingChapter && (
          <div className="bg-surface border-2 border-[#E9C98A] rounded-[18px] p-5 mt-4">
            <div lang="te" className="text-[24px] font-bold leading-relaxed">మీ కథ సిద్ధంగా ఉంది</div>
            <p className="text-muted text-[17px] leading-relaxed mt-1">
              <b className="text-ink">{pendingChapter.title}</b> · <span lang="te">{pendingChapter.titleTelugu}</span><br />
              <span lang="te">ఈ కథను అందరితో పంచుకోవాలా?</span> · Shall we share it?
            </p>
            <div className="flex gap-3 mt-4">
              <button onClick={() => onDecideChapter?.(pendingChapter, true)}
                className="flex-1 bg-forest text-paper font-bold text-[20px] rounded-2xl py-4 min-h-[60px] shadow-[0_4px_0_#083D27]" lang="te">
                అవును · YES
              </button>
              <button onClick={() => onDecideChapter?.(pendingChapter, false)}
                className="flex-1 bg-paper text-teal font-bold text-[20px] rounded-2xl py-4 min-h-[60px] border-2 border-line shadow-[0_4px_0_#EAD9BE]" lang="te">
                వద్దు · NO
              </button>
            </div>
            <button onClick={() => onApproveChapter(pendingChapter)}
              className="mt-3 w-full text-maroon font-bold text-[17px] rounded-2xl py-3 min-h-[52px] underline" lang="te">
              ముందు కథ చూడండి · See the story first
            </button>
          </div>
        )}
        {lessonMsg?.lesson && (
          <div className="bg-[#FBEFD2] border-[1.5px] border-[#E9C98A] rounded-[18px] p-4 mt-4">
            <div className="text-[14px] font-bold text-[#B97A14]" lang="te">కొత్త పదం · NEW WORD</div>
            <div className="text-[34px] font-bold text-maroon mt-1">{lessonMsg.lesson.word}</div>
            <p lang="te" className="text-[20px]">{lessonMsg.lesson.meaning} అంటే {lessonMsg.lesson.word}</p>
            <button onClick={() => handlers.onLesson?.(lessonMsg)}
              className="mt-3 w-full bg-forest text-paper font-bold text-[19px] rounded-2xl py-4 min-h-[60px] shadow-[0_4px_0_#083D27]" lang="te">
              వినండి · LISTEN AND LEARN
            </button>
          </div>
        )}
      </div>
      <ChatInput role="ammamma" onSendVoice={onSendVoice} onSendText={() => undefined} />
    </div>
  );
}
