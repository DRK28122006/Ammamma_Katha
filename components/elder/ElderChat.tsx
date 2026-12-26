"use client";

import type { Chapter, Message } from "../../lib/persistence";
import { ChatMessages, type BubbleHandlers } from "../chat/ChatMessages";
import { ChatInput } from "../chat/ChatInput";

export function ElderChat({ messages, pendingChapter, banner, onSendVoice, handlers, onHelp, onApproveChapter }: {
  messages: Message[];
  pendingChapter: Chapter | null;
  banner: string;
  onSendVoice: (blob: Blob | null, durationSec: number) => void;
  handlers: BubbleHandlers;
  onHelp: () => void;
  onApproveChapter: (chapter: Chapter) => void;
}) {
  // Elder lesson card: newest grandchild note with an unfinished lesson.
  const lessonMsg = [...messages].reverse().find(
    (m) => m.sender === "grandchild" && m.lesson && !m.lessonDone,
  );
  return (
    <div className="flex flex-col h-full bg-[#F7EDD8]">
      <header className="bg-maroon text-paper px-5 py-4 flex items-center gap-3.5 shrink-0">
        <div className="w-14 h-14 rounded-t-[28px] rounded-b-xl bg-[#FBE3C2] border-2 border-[#F3C26B] flex items-center justify-center text-maroon font-bold text-[22px] shrink-0">
          G
        </div>
        <div className="flex-1">
          <div lang="te" className="text-[25px] font-bold leading-tight">మనవడు</div>
          <div className="text-[14px] opacity-85">Grandson</div>
        </div>
        <button onClick={onHelp} className="bg-[#F3C26B] text-maroon font-bold rounded-full px-4 py-2 text-[15px]">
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
            <div lang="te" className="text-[22px] font-bold leading-relaxed">మీ కథ సిద్ధంగా ఉంది</div>
            <p className="text-muted text-[16px] leading-relaxed mt-1">
              <b className="text-ink">{pendingChapter.title}</b> · <span lang="te">{pendingChapter.titleTelugu}</span><br />
              పంచుకోవాలా? · Shall we share it?
            </p>
            <button onClick={() => onApproveChapter(pendingChapter)}
              className="mt-4 w-full bg-maroon text-paper font-bold text-[18px] rounded-2xl py-3.5 shadow-[0_4px_0_#5C1F1A]">
              చూడండి · SEE AND DECIDE
            </button>
          </div>
        )}
        {lessonMsg?.lesson && (
          <div className="bg-[#FBEFD2] border-[1.5px] border-[#E9C98A] rounded-[18px] p-4 mt-4">
            <div className="text-[14px] font-bold text-[#B97A14]">కొత్త పదం · NEW WORD</div>
            <div className="text-[32px] font-bold text-maroon mt-1">{lessonMsg.lesson.word}</div>
            <p lang="te" className="text-[19px]">{lessonMsg.lesson.meaning} అంటే {lessonMsg.lesson.word}</p>
            <button onClick={() => handlers.onLesson?.(lessonMsg)}
              className="mt-3 w-full bg-maroon text-paper font-bold text-[18px] rounded-2xl py-3.5 shadow-[0_4px_0_#5C1F1A]">
              వినండి · LISTEN AND LEARN
            </button>
          </div>
        )}
      </div>
      <ChatInput role="ammamma" onSendVoice={onSendVoice} onSendText={() => undefined} />
    </div>
  );
}
