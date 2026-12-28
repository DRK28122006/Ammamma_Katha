"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChatCircle, Heart, Robot, Question } from "@phosphor-icons/react";
import { apiStatus } from "../lib/api";
import { BorderBand, CartoonAvatar, LiveBindi } from "../components/design/Identity";
import { Walkthrough, WALKTHROUGH_STORAGE_KEY } from "../components/onboarding/Walkthrough";
import { rememberRole, rememberedRole } from "../lib/role-memory";
import type { Role } from "../lib/persistence";

/**
 * Welcome — first 30 seconds clarity, and the walkthrough starts HERE
 * on the very first page (skippable, seen-flag shared with AppShell so
 * it never repeats in chat). Page scrolls on short phones: no door is
 * ever cut off.
 */
export default function HomePage() {
  const router = useRouter();
  const [live, setLive] = useState<boolean | null>(null);
  const [replay, setReplay] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  useEffect(() => {
    void apiStatus().then((s) => setLive(s.live));
    router.prefetch("/chat?role=grandchild");
    router.prefetch("/chat?role=ammamma");
    // Returning browser: if this device already chose who it belongs to
    // and the intro has been seen, reopen straight into that person's
    // chat. First-time visitors stay here for the walkthrough + doors.
    try {
      if (rememberedRole() && localStorage.getItem(WALKTHROUGH_STORAGE_KEY)) {
        router.replace("/chat");
      }
    } catch { /* storage unavailable: welcome doors still work */ }
  }, [router]);
  const go = (door: string, href: string, role: Role) => {
    rememberRole(role);
    setPressed(door);
    router.push(href);
  };

  return (
    <main className="min-h-dvh overflow-y-auto bg-paper flex flex-col ak-page-in" style={{ paddingTop: "var(--ak-safe-top)", paddingBottom: "var(--ak-safe-bottom)" }}>
      <Walkthrough forceOpen={replay} onDone={(door) => {
        setReplay(false);
        if (door === "talk") go("talk", "/chat?role=grandchild", "grandchild");
        else if (door === "ai") go("ai", "/chat?role=grandchild&mode=ai", "grandchild");
        else if (door === "elder") go("elder", "/chat?role=ammamma", "ammamma");
      }} />
      <div className="sticky top-0 z-10 bg-paper"><BorderBand /></div>
      <div className="ak-col ak-col--welcome px-4 sm:px-5 pt-3 pb-5 flex-1 flex flex-col gap-3 justify-center">
        <div className="flex items-center justify-center gap-4">
          <CartoonAvatar role="ammamma" size={88} smile />
          <CartoonAvatar role="grandchild" size={70} smile />
        </div>

        <div className="text-center">
          <h1 className="text-[26px] lg:text-[32px] font-extrabold text-maroon leading-[1.3]">
            Talk to Ammamma.<br />Learn her language.
          </h1>
          <p className="text-ink text-[15px] font-medium leading-[1.42] mt-1.5 max-w-[560px] mx-auto">
            Send her a voice note. She replies in Telugu —
            translated for you, one word taught at a time,
            her stories kept as her Katha.
          </p>
          <p lang="te" className="text-forest text-[15px] font-bold leading-[1.42] mt-1.5">
            అమ్మమ్మతో మాట్లాడండి, ఆమె భాష నేర్చుకోండి.
          </p>
        </div>

        <div className="grid gap-2.5 lg:grid-cols-3 lg:items-stretch">
          <button onClick={() => go("talk", "/chat?role=grandchild", "grandchild")} aria-busy={pressed === "talk"}
            className="w-full bg-maroon text-white rounded-[18px] px-5 py-3 min-h-[68px] flex items-center gap-3 text-left active:scale-[0.98]">
            <ChatCircle size={30} weight="fill" aria-hidden className="shrink-0" />
            <span>
              <span className="block font-extrabold text-[18px] leading-[1.28]">{pressed === "talk" ? "Opening…" : "Talk to Ammamma"}</span>
              <span className="block font-medium text-[15px] leading-[1.42] opacity-90">Your real Ammamma, by voice note</span>
            </span>
          </button>

          <button onClick={() => go("ai", "/chat?role=grandchild&mode=ai", "grandchild")} aria-busy={pressed === "ai"}
            className="w-full bg-white text-ink rounded-[18px] px-5 py-3 min-h-[60px] border-2 border-indigo flex items-center gap-3 text-left active:scale-[0.98]">
            <Robot size={30} weight="fill" color="#154a75" aria-hidden className="shrink-0" />
            <span>
              <span className="flex items-center gap-2 font-extrabold text-[18px] leading-[1.28] text-indigo">
                {pressed === "ai" ? "Opening…" : "AI Ammamma"}
                <span className="bg-indigo text-white text-[11px] font-extrabold rounded-full px-1.5 py-px leading-[1.28]">AI</span>
              </span>
              <span className="block font-medium text-[15px] leading-[1.42] text-muted">
                No Ammamma to talk to? Chat with an AI grandmother — not a real person
              </span>
            </span>
          </button>

          <button onClick={() => go("elder", "/chat?role=ammamma", "ammamma")} aria-busy={pressed === "elder"}
            className="w-full bg-white text-forest rounded-[18px] px-5 py-3 min-h-[60px] border-2 border-forest flex items-center gap-3 text-left active:scale-[0.98]">
            <Heart size={30} weight="fill" color="#14523b" aria-hidden className="shrink-0" />
            <span>
              <span className="block font-extrabold text-[18px] leading-[1.28]">
                {pressed === "elder" ? "Opening…" : <>I am Ammamma · <span lang="te">నేను అమ్మమ్మను</span></>}
              </span>
              <span className="block font-medium text-[15px] leading-[1.42] text-muted">
                <span lang="te">మీ గొంతుతో మాట్లాడండి</span> · Speak in your own voice
              </span>
            </span>
          </button>
        </div>

        <p className="text-center text-[15px] font-bold text-muted">Pair with a code in Safety — or explore the labelled sample story first.</p>
        <div className="hidden lg:grid grid-cols-3 gap-3 text-left" aria-label="How Ammamma Katha works">
          {[
            ["1 · Speak", "Voice notes only. She speaks Telugu, you speak English."],
            ["2 · Learn", "Every note translated, one word from her actual words taught."],
            ["3 · Keep", "Notes grow into Katha chapters she approves before sharing."],
          ].map(([t, b]) => (
            <div key={t} className="rounded-[18px] bg-white px-4 py-3 ring-1 ring-line/60">
              <b className="block text-[15px] text-maroon">{t}</b>
              <span className="block text-[13px] font-medium leading-[1.42] text-muted">{b}</span>
            </div>
          ))}
        </div>
        <div className="pt-1 flex items-center justify-center gap-4">
          <button onClick={() => setReplay(true)}
            className="inline-flex min-h-[56px] items-center gap-1.5 rounded-full px-4 text-[16px] font-extrabold text-maroon underline underline-offset-2 active:scale-95">
            <Question size={18} weight="bold" aria-hidden /> How it works
          </button>
          <span aria-live="polite"><LiveBindi live={live} showLabel /></span>
        </div>
      </div>
    </main>
  );
}
