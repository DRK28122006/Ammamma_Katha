"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Copy } from "@phosphor-icons/react";
import { apiStatus } from "../lib/api";
import { BorderBand, CartoonAvatar } from "../components/design/Identity";

export default function HomePage() {
  const router = useRouter();
  const [live, setLive] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { void apiStatus().then((s) => setLive(s.live)); }, []);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText("KATHA");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = "KATHA";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <main className="min-h-dvh bg-paper flex flex-col">
      <BorderBand />
      <div className="max-w-[560px] mx-auto w-full px-7 pb-10 flex-1 flex flex-col">
        <div className="flex items-end justify-center gap-5 pt-8">
          <CartoonAvatar role="ammamma" size={132} smile />
          <CartoonAvatar role="grandchild" size={108} smile />
        </div>
        <div className="text-center">
          <h1 className="text-[34px] font-bold text-maroon leading-tight mt-6">
            Talk to Ammamma.<br />Learn her language.
          </h1>
          <p className="text-muted text-[17px] leading-relaxed mt-3">
            Voice notes become lessons.<br />Lessons become her story.
          </p>
          <button onClick={() => void copyCode()} aria-label="Copy pair code KATHA"
            className="mt-6 inline-flex items-center gap-3 bg-surface border-[1.5px] border-line rounded-2xl px-6 py-3 min-h-[56px]">
            <span className="text-left">
              <span className="text-muted text-[12px] font-bold block">DEMO PAIR CODE · TAP TO COPY</span>
              <span className="text-[22px] font-bold tracking-[4px]">KATHA</span>
            </span>
            {copied
              ? <span className="inline-flex items-center gap-1 text-forest font-bold text-[14px]"><Check size={18} weight="bold" /> Copied</span>
              : <Copy size={20} weight="bold" color="#6B5546" />}
          </button>
          <button onClick={() => router.push("/chat?role=grandchild")}
            className="mt-7 w-full bg-forest text-paper font-bold text-[17px] tracking-wide rounded-2xl py-4 min-h-[56px] shadow-[0_4px_0_#083D27]">
            Start talking
          </button>
          <button onClick={() => router.push("/chat?role=ammamma")}
            className="mt-3 w-full bg-surface text-forest font-bold text-[16px] tracking-wide rounded-2xl py-3.5 min-h-[52px] border-2 border-forest/40 shadow-[0_4px_0_#EAD9BE]">
            I am Ammamma · <span lang="te">నేను అమ్మమ్మను</span>
          </button>
          <p className="mt-5" aria-live="polite">
            <span className={`text-[12px] font-bold rounded-full px-3 py-1 ${live ? "bg-forest text-paper" : "bg-[#F3C26B] text-maroon"}`}>
              {live === null ? "Checking…" : live ? "LIVE · Sarvam" : "DEMO"}
            </span>
          </p>
        </div>
      </div>
    </main>
  );
}
