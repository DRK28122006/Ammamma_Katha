"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChatCircle, Heart, Question } from "@phosphor-icons/react";
import { apiStatus } from "../lib/api";
import { BorderBand, CartoonAvatar, LiveBindi } from "../components/design/Identity";
import { BilingualText } from "../components/design/BilingualText";
import { ChangePerson } from "../components/design/ChangePerson";
import { Walkthrough, WALKTHROUGH_STORAGE_KEY, type WalkthroughDoor } from "../components/onboarding/Walkthrough";
import { rememberRole, rememberedRole } from "../lib/role-memory";
import type { Role } from "../lib/persistence";

/**
 * Welcome — first 30 seconds clarity, and the walkthrough starts HERE
 * on the very first page (skippable, seen-flag shared with AppShell so
 * it never repeats in chat). Two easy doors — talk to my Ammamma, or
 * I am Ammamma (Telugu first, respectful) — and AI Ammamma as a quiet
 * link, never a third big door. Page scrolls on short phones: no door
 * is ever cut off.
 */
export default function HomePage() {
  const router = useRouter();
  const [live, setLive] = useState<boolean | null>(null);
  const [replay, setReplay] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  const [remembered, setRemembered] = useState<Role | null>(null);
  useEffect(() => {
    void apiStatus().then((s) => setLive(s.live));
    router.prefetch("/chat?role=grandchild");
    router.prefetch("/chat?role=ammamma");
    // Returning browser: if this device already chose who it belongs to
    // and the intro has been seen, reopen straight into that person's
    // chat. First-time visitors stay here for the walkthrough + doors.
    try {
      const role = rememberedRole();
      setRemembered(role);
      if (role && localStorage.getItem(WALKTHROUGH_STORAGE_KEY)) {
        router.replace("/chat");
      }
    } catch { /* storage unavailable: welcome doors still work */ }
  }, [router]);
  const go = (door: string, href: string, role: Role) => {
    rememberRole(role);
    setRemembered(role);
    setPressed(door);
    router.push(href);
  };
  // The walkthrough reports the door the moment it is tapped, so this
  // phone remembers the person even if they skip the rest of practice.
  const onDoor = (door: WalkthroughDoor) => {
    const role: Role = door === "elder" ? "ammamma" : "grandchild";
    rememberRole(role);
    setRemembered(role);
  };

  return (
    <main className="min-h-dvh overflow-y-auto bg-paper flex flex-col ak-page-in" style={{ paddingTop: "var(--ak-safe-top)", paddingBottom: "var(--ak-safe-bottom)" }}>
      <Walkthrough forceOpen={replay} onDoor={onDoor} onDone={(door) => {
        setReplay(false);
        if (door === "talk") go("talk", "/chat?role=grandchild", "grandchild");
        else if (door === "ai") go("ai", "/chat?role=grandchild&mode=ai", "grandchild");
        else if (door === "elder") go("elder", "/chat?role=ammamma", "ammamma");
      }} />
      <div className="sticky top-0 z-10 bg-paper"><BorderBand /></div>
      <div className="ak-col ak-col--welcome px-4 sm:px-5 pt-5 pb-6 flex-1 flex flex-col gap-4 justify-center">
        <div className="flex items-center justify-center gap-4">
          <CartoonAvatar role="ammamma" size={88} smile />
          <CartoonAvatar role="grandchild" size={70} smile />
        </div>

        <div className="text-center">
          <h1 className="text-[26px] lg:text-[32px] font-extrabold text-maroon leading-[1.3]">
            Talk to Ammamma.<br />Learn her language.
          </h1>
          <BilingualText center className="mt-1.5"
            en="Voice notes, translated for you."
            te="అమ్మమ్మతో మాట్లాడండి, ఆమె భాష నేర్చుకోండి."
            primaryClassName="text-[15px] font-medium leading-[1.42] text-ink max-w-[560px] mx-auto"
            secondaryClassName="text-[15px] font-bold leading-[1.5] text-forest" />
        </div>

        <p className="text-center text-[17px] font-extrabold text-ink">
          Whose phone is this? · <span lang="te">ఇది ఎవరి ఫోన్?</span>
        </p>
        <div className="grid gap-2.5 lg:grid-cols-2 lg:items-stretch">
          <button onClick={() => go("talk", "/chat?role=grandchild", "grandchild")} aria-busy={pressed === "talk"}
            className="w-full bg-maroon text-white rounded-[18px] px-5 py-3 min-h-[80px] flex items-center gap-3 text-left active:scale-[0.98]">
            <ChatCircle size={30} weight="fill" aria-hidden className="shrink-0" />
            <span>
              <span className="block font-extrabold text-[19px] leading-[1.32]">
                {pressed === "talk" ? "Opening… ✓" : "Talk to my Ammamma"}
              </span>
              <span className="block font-medium text-[15px] leading-[1.45] opacity-90">
                She's on another phone
              </span>
            </span>
          </button>

          <button onClick={() => go("elder", "/chat?role=ammamma", "ammamma")} aria-busy={pressed === "elder"}
            className="w-full bg-white text-forest rounded-[18px] px-5 py-3 min-h-[80px] border-[3px] border-forest flex items-center gap-3 text-left active:scale-[0.98]">
            <Heart size={30} weight="fill" color="#14523b" aria-hidden className="shrink-0" />
            <span>
              <span lang="te" className="block font-extrabold text-[21px] leading-[1.4]">
                {pressed === "elder" ? "తెరుస్తున్నాం… ✓" : "నేను అమ్మమ్మను"}
              </span>
              <span className="block font-semibold text-[15px] leading-[1.5] text-muted">
                <span lang="te">మీ గొంతుతో మాట్లాడండి</span>
              </span>
            </span>
          </button>
        </div>

        {/* AI Ammamma: a quiet link, clearly not a real person */}
        <button onClick={() => go("ai", "/chat?role=grandchild&mode=ai", "grandchild")} aria-busy={pressed === "ai"}
          className="mx-auto min-h-[56px] rounded-full px-4 text-center text-[16px] font-bold text-indigo underline underline-offset-4 active:scale-95">
          {pressed === "ai"
            ? "Opening AI Ammamma… ✓"
            : <>Try AI Ammamma — not a real person · <span lang="te">నిజమైన మనిషి కాదు</span></>}
        </button>

        {remembered && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-center text-[15px] font-bold text-muted">
              This phone: {remembered === "ammamma" ? "అమ్మమ్మ" : "Grandchild"}
            </p>
            <ChangePerson currentRole={remembered} onChanged={() => setRemembered(null)} />
          </div>
        )}

        <p className="text-center text-[15px] font-bold text-muted">
          Link phones later in Safety · Sample story inside
        </p>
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
