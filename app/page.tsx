"use client";

import { useRouter } from "next/navigation";
import { Puppet } from "../components/puppet/Puppet";
import { useEffect, useState } from "react";
import { apiStatus } from "../lib/api";

export default function HomePage() {
  const router = useRouter();
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => { void apiStatus().then((s) => setLive(s.live)); }, []);
  return (
    <main className="min-h-dvh bg-paper">
      <div className="max-w-[560px] mx-auto">
        <div className="bg-gradient-to-b from-[#BFE3F2] to-[#FBEFD2] rounded-b-[36px] pt-10 pb-2 flex items-end justify-center gap-6 px-6">
          <Puppet role="ammamma" size={150} />
          <Puppet role="grandchild" mood="talking" size={118} />
        </div>
        <div className="px-7 py-8 text-center">
          <h1 className="text-[34px] font-bold text-maroon leading-tight">
            Talk to Ammamma.<br />Learn her language.
          </h1>
          <p className="text-muted text-[17px] leading-relaxed mt-3">
            Voice notes become lessons.<br />Lessons become her story.
          </p>
          <div className="mt-6 inline-block bg-surface border-[1.5px] border-line rounded-2xl px-6 py-3">
            <span className="text-muted text-[12px] font-bold block">DEMO PAIR CODE</span>
            <span className="text-[22px] font-bold tracking-[4px]">KATHA</span>
          </div>
          <button onClick={() => router.push("/chat?role=grandchild")}
            className="mt-7 w-full bg-maroon text-paper font-bold text-[17px] tracking-wide rounded-2xl py-4 shadow-[0_4px_0_#5C1F1A]">
            START TALKING
          </button>
          <button onClick={() => router.push("/chat?role=ammamma")}
            className="mt-3 w-full bg-paper text-teal font-bold text-[16px] tracking-wide rounded-2xl py-3.5 border-2 border-line shadow-[0_4px_0_#EAD9BE]">
            I AM AMMAMMA · <span lang="te">నేను అమ్మమ్మను</span>
          </button>
          <p className="mt-5">
            <span className={`text-[12px] font-bold rounded-full px-3 py-1 ${live ? "bg-teal text-paper" : "bg-[#F3C26B] text-maroon"}`}>
              {live === null ? "Checking Sarvam…" : live ? "LIVE · Sarvam APIs connected" : "DEMO MODE · add SARVAM_API_KEY to go live"}
            </span>
          </p>
        </div>
      </div>
    </main>
  );
}
