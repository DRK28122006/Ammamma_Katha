"use client";

import { useEffect, useState } from "react";
import { ArrowsLeftRight, Check, X } from "@phosphor-icons/react";
import { BilingualText } from "./BilingualText";
import { forgetRole } from "../../lib/role-memory";
import type { Role } from "../../lib/persistence";

/**
 * "Change person" — for when this phone is now with someone else.
 *
 * Role memory is not a login, so switching must be deliberate but never
 * scary: a quiet trigger, then TWO big Yes/No confirmations (EN + TE,
 * viewer's language first). Only the second Yes forgets the remembered
 * role; chat, stories and pairing are untouched. No at any point backs
 * out cleanly. No grey dead buttons: every choice is full colour.
 *
 * Integration: render it wherever the current person is shown (Safety,
 * welcome). `onChanged` fires after the role is forgotten — route to
 * the doors ("/") or re-ask whose phone this is.
 */
export interface ChangePersonProps {
  /** Who this phone currently belongs to; sets the language order. */
  currentRole?: Role | null;
  /** Called after the double-confirmed forget. */
  onChanged?: () => void;
  /** Called when the person backs out with No. */
  onCancel?: () => void;
  className?: string;
}

type Stage = "idle" | "first" | "second";

const PERSON: Record<Role, { en: string; te: string }> = {
  ammamma: { en: "Ammamma", te: "అమ్మమ్మ" },
  grandchild: { en: "the grandchild", te: "మనవడు / మనవరాలు" },
};

export function ChangePerson({ currentRole, onChanged, onCancel, className = "" }: ChangePersonProps) {
  const [stage, setStage] = useState<Stage>("idle");
  const viewer = currentRole ?? undefined;

  /* A half-finished confirmation must not linger: if the first Yes was
     tapped and the phone put down, the next person to pick it up must
     not find a live second Yes waiting. Each stage expires back to
     idle, and a role change underneath resets the flow entirely. */
  useEffect(() => { setStage("idle"); }, [currentRole]);
  useEffect(() => {
    if (stage === "idle") return;
    const t = setTimeout(() => setStage("idle"), 30000);
    return () => clearTimeout(t);
  }, [stage]);

  function cancel() {
    setStage("idle");
    onCancel?.();
  }
  function confirmForget() {
    forgetRole();
    setStage("idle");
    onChanged?.();
  }

  if (stage === "idle") {
    return (
      <button
        type="button"
        onClick={() => setStage("first")}
        className={`inline-flex min-h-[56px] items-center gap-2 rounded-full bg-white px-5 py-2 text-left text-maroon ring-2 ring-maroon/40 active:scale-95 ${className}`}
      >
        <ArrowsLeftRight size={20} weight="bold" aria-hidden className="shrink-0" />
        <BilingualText
          viewer={viewer}
          en={viewer === "ammamma" ? undefined : "Change person"}
          te={viewer === "grandchild" ? undefined : "వ్యక్తిని మార్చండి"}
          primaryClassName="text-[16px] font-extrabold leading-[1.35]"
          secondaryClassName="text-[14px] font-semibold leading-[1.4] opacity-80"
        />
      </button>
    );
  }

  const second = stage === "second";
  const who = currentRole ? PERSON[currentRole] : null;
  return (
    <div
      role="alertdialog"
      aria-label={second ? "Confirm changing person again" : "Confirm changing person"}
      className={`rounded-[22px] bg-white px-4 py-4 ring-2 ring-maroon/40 ${className}`}
    >
      <BilingualText
        viewer={viewer}
        center
        en={
          second
            ? "Sure? Phone forgets who it's for. Chats stay."
            : who
              ? `Set for ${who.en}. Different person now?`
              : "Different person using this phone?"
        }
        te={
          second
            ? "ఖచ్చితంగా? ఫోన్ ఎవరిదో మర్చిపోతుంది. మాటలు భద్రం."
            : who
              ? `ఈ ఫోన్ ${who.te} కోసం. వేరే వ్యక్తి వాడుతున్నారా?`
              : "వేరే వ్యక్తి వాడుతున్నారా?"
        }
        primaryClassName="text-[20px] font-extrabold leading-[1.45] text-ink"
        secondaryClassName="text-[16px] font-semibold leading-[1.5] text-muted"
      />
      <p className="mt-2 text-center text-[14px] font-extrabold uppercase tracking-wide text-golddeep" aria-hidden>
        {second ? "2 / 2" : "1 / 2"}
      </p>
      <div className="mt-2 flex gap-3">
        <button
          type="button"
          onClick={() => (second ? confirmForget() : setStage("second"))}
          className="flex min-h-[76px] flex-1 items-center justify-center gap-2 rounded-[18px] bg-forest px-3 py-2 text-white shadow-lg shadow-forest/25 active:scale-[0.98]"
        >
          <Check size={26} weight="bold" aria-hidden className="shrink-0" />
          <BilingualText
            viewer={viewer}
            en={viewer === "ammamma" ? undefined : "YES"}
            te={viewer === "grandchild" ? undefined : "అవును"}
            primaryClassName="text-[22px] font-extrabold leading-[1.3]"
            secondaryClassName="text-[16px] font-bold leading-[1.4] opacity-90"
          />
        </button>
        <button
          type="button"
          onClick={cancel}
          className="flex min-h-[76px] flex-1 items-center justify-center gap-2 rounded-[18px] border-[3px] border-maroon bg-white px-3 py-2 text-maroon active:scale-[0.98]"
        >
          <X size={26} weight="bold" aria-hidden className="shrink-0" />
          <BilingualText
            viewer={viewer}
            en={viewer === "ammamma" ? undefined : "NO"}
            te={viewer === "grandchild" ? undefined : "వద్దు"}
            primaryClassName="text-[22px] font-extrabold leading-[1.3]"
            secondaryClassName="text-[16px] font-bold leading-[1.4] opacity-90"
          />
        </button>
      </div>
    </div>
  );
}
