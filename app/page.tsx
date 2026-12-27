"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChatCircle, Heart, Robot } from "@phosphor-icons/react";
import { apiStatus } from "../lib/api";
import { BorderBand, CartoonAvatar, LiveBindi } from "../components/design/Identity";

/**
 * Welcome — first 30 seconds clarity:
 * who this is for, what it does, and ONE action per door.
 *   1. Talk to Ammamma  — your real grandmother, by voice note.
 *   2. AI Ammamma       — an AI grandmother character (labelled AI,
 *                         not a real person) for when there is no
 *                         Ammamma to talk to.
 *   3. I am Ammamma     — the elder side, Telugu first.
 * No env-var text, no mock stats, no pair-code clutter.
 */
export default function HomePage() {
  const router = useRouter();
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => { void apiStatus().then((s) => setLive(s.live)); }, []);

  return (
    <main className="h-dvh overflow-hidden bg-paper flex flex-col ak-page-in">
      <BorderBand />
      <div className="max-w-[430px] mx-auto w-full px-5 pt-1 pb-4 flex-1 min-h-0 flex flex-col gap-3">
        <div className="flex items-center justify-center gap-4">
          <CartoonAvatar role="ammamma" size={104} smile />
          <CartoonAvatar role="grandchild" size={82} smile />
        </div>

        <div className="text-center">
          <h1 className="text-[28px] font-extrabold text-maroon leading-[1.42]">
            Talk to Ammamma.<br />Learn her language.
          </h1>
          <p className="text-ink text-[16px] font-medium leading-[1.42] mt-2">
            Send her a voice note. She replies in Telugu —<br />
            translated for you, one word taught at a time,<br />
            her stories kept as her Katha.
          </p>
          <p lang="te" className="text-forest text-[15px] font-bold leading-[1.42] mt-2">
            అమ్మమ్మతో మాట్లాడండి, ఆమె భాష నేర్చుకోండి.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <button onClick={() => router.push("/chat?role=grandchild")}
            className="w-full bg-maroon text-white rounded-[18px] px-5 py-3 min-h-[62px] flex items-center gap-3 text-left">
            <ChatCircle size={30} weight="fill" aria-hidden className="shrink-0" />
            <span>
              <span className="block font-extrabold text-[20px] leading-[1.28]">Talk to Ammamma</span>
              <span className="block font-medium text-[15px] leading-[1.42] opacity-90">
                Your real Ammamma, by voice note
              </span>
            </span>
          </button>

          <button onClick={() => router.push("/chat?role=grandchild&mode=ai")}
            className="w-full bg-white text-ink rounded-[18px] px-5 py-3 min-h-[62px] border-2 border-indigo flex items-center gap-3 text-left">
            <Robot size={30} weight="fill" color="#154a75" aria-hidden className="shrink-0" />
            <span>
              <span className="flex items-center gap-2 font-extrabold text-[20px] leading-[1.28] text-indigo">
                AI Ammamma
                <span className="bg-indigo text-white text-[11px] font-extrabold rounded-full px-1.5 py-px leading-[1.28]">AI</span>
              </span>
              <span className="block font-medium text-[15px] leading-[1.42] text-muted">
                No Ammamma to talk to? Chat with an AI grandmother — not a real person
              </span>
            </span>
          </button>

          <button onClick={() => router.push("/chat?role=ammamma")}
            className="w-full bg-white text-forest rounded-[18px] px-5 py-3 min-h-[62px] border-2 border-forest flex items-center gap-3 text-left">
            <Heart size={30} weight="fill" color="#14523b" aria-hidden className="shrink-0" />
            <span>
              <span className="block font-extrabold text-[20px] leading-[1.28]">
                I am Ammamma · <span lang="te">నేను అమ్మమ్మను</span>
              </span>
              <span className="block font-medium text-[15px] leading-[1.42] text-muted">
                <span lang="te">మీ గొంతుతో మాట్లాడండి</span> · Speak in your own voice
              </span>
            </span>
          </button>
        </div>

        <p className="flex items-center justify-center mt-auto" aria-live="polite">
          <LiveBindi live={live} />
        </p>
      </div>
    </main>
  );
}
