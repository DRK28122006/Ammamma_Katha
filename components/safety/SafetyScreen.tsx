"use client";
import { useEffect, useRef, useState } from "react";
import { LockKey, SpeakerHigh, Warning, DownloadSimple, Trash, ArrowCounterClockwise, ArrowsLeftRight, CheckCircle, HourglassMedium, Eye, EyeSlash } from "@phosphor-icons/react";
import { BorderBand } from "../design/Identity";
import {
  createPairing, joinPairCodeVerified, startPairingPoll, subscribeSyncStatus, unpair,
  type JoinErrorKind, type PairRole, type SyncStatus,
} from "../../lib/sync";

/**
 * Safety + two-phone linking.
 *
 * Asymmetry by design: the grandchild CREATES the family code, Ammamma
 * only ENTERS it (Telugu-first, one big field, one big button — no create
 * button on her side to tap by mistake). Joining is verified against the
 * creator's presence row in lib/sync.ts, so a wrong code pairs with
 * nobody. The code is framed everywhere as a family code, never an OTP.
 *
 * Optional props (backward compatible — AppShell can adopt later):
 *  - role: whose phone this is (default "grandchild").
 *  - onRequestSync: run syncNow(snapshot, { role }) immediately after
 *    create/join/connected, instead of waiting for the periodic sync.
 *  - onLinked / onUnpaired: toasts/navigation in the parent.
 */
export function SafetyScreen({ exportData, sharing, onToggleSharing, onDeleteAll, onResetDemo, role = "grandchild", onRequestSync, onLinked, onUnpaired }: {
  exportData: unknown;
  sharing: boolean;
  onToggleSharing: () => void;
  onDeleteAll: () => void | Promise<void>;
  onResetDemo: () => void | Promise<void>;
  role?: PairRole;
  onRequestSync?: () => void | Promise<void>;
  onLinked?: (status: SyncStatus) => void;
  onUnpaired?: () => void;
}) {
  const elder = role === "ammamma";
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [notice, setNotice] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"unpair" | "recreate" | "join" | null>(null);
  const [showEnter, setShowEnter] = useState(false);
  /* Family code is masked by default — it is the key to the synced
   * chat, so it must not sit readable on screen (shoulder-surfing,
   * screenshots, screen-share). Reveal is a deliberate tap, and it
   * auto-hides: after 15s, when the tab/app is hidden or blurred, and
   * whenever the code itself changes. */
  const [codeRevealed, setCodeRevealed] = useState(false);
  const [codeInputVisible, setCodeInputVisible] = useState(false);
  /* Delete/reset are double-confirmed in-UI (no window.confirm), with
   * the full scope spelled out before the second Yes. */
  const [danger, setDanger] = useState<"delete1" | "delete2" | "reset1" | "reset2" | null>(null);

  const syncRef = useRef(onRequestSync);
  syncRef.current = onRequestSync;
  const linkedRef = useRef(onLinked);
  linkedRef.current = onLinked;
  const prevLink = useRef<string>("none");

  useEffect(() => subscribeSyncStatus(setSync), []);

  // While a code exists, poll presence so waiting -> connected (or the
  // other phone unpairing) shows up here without a manual refresh.
  const pairCode = sync?.pairCode ?? null;
  useEffect(() => {
    if (!pairCode) return;
    return startPairingPoll({ role, onStatus: setSync });
  }, [pairCode, role]);

  useEffect(() => { setCodeRevealed(false); }, [pairCode]);
  useEffect(() => {
    if (!codeRevealed) return;
    const hide = () => setCodeRevealed(false);
    const t = setTimeout(hide, 15000);
    const onVisibility = () => { if (document.hidden) hide(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", hide);
    };
  }, [codeRevealed]);

  // The moment the other phone appears, sync immediately.
  useEffect(() => {
    const now = sync?.linkState ?? "none";
    if (prevLink.current === "waiting" && now === "connected" && sync) {
      void syncRef.current?.();
      linkedRef.current?.(sync);
    }
    prevLink.current = now;
  }, [sync]);

  function exportChat() {
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ammamma-chat-export.json";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function handleCreate() {
    setBusy(true);
    setNotice(null);
    setConfirm(null);
    try {
      const r = await createPairing(role);
      setCodeRevealed(false);
      setNotice(r.announceError
        ? { kind: "error", text: r.announceError }
        : { kind: "info", text: "Code created. Reveal it only for Ammamma." });
      void syncRef.current?.();
    } finally {
      setBusy(false);
    }
  }

  function joinErrorText(kind: JoinErrorKind | null, fallback: string): string {
    if (!elder) return fallback;
    switch (kind) {
      case "bad-format": return "కోడ్ సరిగా లేదు. ఏదీ కలవలేదు.";
      case "not-found": return "ఈ కోడ్‌తో ఫోన్ కనపడలేదు. ఏదీ కలవలేదు.";
      case "expired": return "కోడ్ సమయం అయిపోయింది. మీ వాళ్లని భద్రత తెరవమనండి. ఏదీ కలవలేదు.";
      case "same-device": return "ఇది ఈ ఫోన్ కోడే. ఏదీ కలవలేదు.";
      case "wrong-role": return "కొత్త కోడ్ అడగండి. ఏదీ కలవలేదు.";
      case "offline": return "ఇంటర్నెట్ లేదు. ఏదీ కలవలేదు.";
      case "unconfigured": return "కలపడం ఇంకా లేదు. ఏదీ కలవలేదు.";
      default: return "కోడ్ చూడలేకపోయాం. ఏదీ కలవలేదు.";
    }
  }

  async function handleJoin() {
    /* Entering a different code while one is already set replaces the
     * pairing — that needs an explicit confirm first, never one tap. */
    if (sync?.pairCode && formatCode(codeInput) !== sync.pairCode && confirm !== "join") {
      setConfirm("join");
      setNotice(null);
      return;
    }
    setBusy(true);
    setNotice(null);
    setConfirm(null);
    try {
      const r = await joinPairCodeVerified(codeInput, role);
      if (r.ok) {
        setCodeInput("");
        setCodeInputVisible(false);
        setShowEnter(false);
        setCodeRevealed(false);
        setNotice({ kind: "info", text: elder ? "కలిసింది!" : "Connected." });
        void syncRef.current?.();
        linkedRef.current?.(r.status);
      } else {
        setNotice({ kind: "error", text: joinErrorText(r.errorKind, r.message) });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUnpair() {
    setBusy(true);
    setConfirm(null);
    try {
      await unpair();
      setNotice({ kind: "info", text: elder ? "కలపడం ఆపేశాం. మాటలు అలాగే ఉన్నాయి." : "Disconnected. Nothing deleted." });
      onUnpaired?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleDanger() {
    if (!danger) return;
    const action = danger.startsWith("delete") ? onDeleteAll : onResetDemo;
    setBusy(true);
    setCodeRevealed(false);
    try {
      await action();
      setDanger(null);
    } catch {
      setNotice({ kind: "error", text: elder
        ? "పూర్తి కాలేదు. మళ్లీ ప్రయత్నించండి."
        : "Could not finish — try again." });
      setDanger(null);
    } finally {
      setBusy(false);
    }
  }

  function formatCode(raw: string): string {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
  }

  const rows = elder ? [
    { icon: LockKey, color: "bg-maroon", title: "కుటుంబ కోడ్", line: "కుటుంబానికి నేరుగా మాత్రమే ఇవ్వండి.", detail: "ఖాతాలు లేవు. ఈ కోడ్ ఉన్నవాళ్లు మాటలు చదవగలరు. ఫోన్ చేసినవాళ్లకు, తెలియనివాళ్లకు ఎప్పుడూ ఇవ్వకండి." },
    { icon: SpeakerHigh, color: "bg-indigo", title: "గొంతు", line: "నిజమైన గొంతు, యాప్ గొంతు వేరుగా రాసి ఉంటాయి.", detail: "మీ గొంతు నోట్ మీ ఫోన్‌లోనే ఉంటుంది; రాసిన మాటలు మాత్రమే రెండో ఫోన్‌కు వెళ్తాయి. మీ గొంతును కాపీ చేయము." },
    { icon: Warning, color: "bg-maroon", title: "జాగ్రత్త", line: "ఇది OTP కాదు. తెలియనివాళ్లకు ఏ కోడూ చెప్పకండి.", detail: "బ్యాంకు వాళ్లు, ప్రభుత్వం వాళ్లు అడిగినా చెప్పకండి. డబ్బు లేదా OTP అడిగితే ముందు కుటుంబాన్ని అడగండి. మేము ఎప్పుడూ అడగము." },
  ] : [
    { icon: LockKey, color: "bg-maroon", title: "Family code", line: "Share only in person with family.", detail: "There are no accounts. Anyone with the code could read the synced chat — never give it to a caller or stranger." },
    { icon: SpeakerHigh, color: "bg-indigo", title: "Voice", line: "Real voice and app voice are labelled.", detail: "Recordings stay on the sender's phone; written words sync. Voice is sent only to transcribe, translate and speak. No voice cloning." },
    { icon: Warning, color: "bg-maroon", title: "Careful", line: "Ask family before money or codes.", detail: "This is not an OTP. If anyone asks for money or an OTP, ask family first. We will never ask. ఇది OTP కాదు." },
  ];

  const connected = sync?.connected === true;
  const waiting = Boolean(sync?.pairCode) && !connected;
  const statusText = !sync
    ? elder ? "చూస్తున్నాం…" : "Checking…"
    : elder
      ? connected
        ? "రెండు ఫోన్లు కలిశాయి ✓"
        : waiting
          ? "రెండో ఫోన్ కోసం ఆగుతున్నాం…"
          : "ఇంకా కలపలేదు"
      : sync.message;

  const maskedCode = sync?.pairCode && (
    <button type="button" onClick={() => setCodeRevealed((v) => !v)}
      aria-pressed={codeRevealed}
      aria-label={codeRevealed
        ? `${elder ? "కుటుంబ కోడ్" : "Family code"} ${sync.pairCode.split("").join(" ")}. ${elder ? "దాచడానికి నొక్కండి · Tap to hide" : "Tap to hide"}`
        : (elder ? "కోడ్ చూపించండి · Family code hidden, tap to reveal" : "Family code hidden, tap to reveal")}
      className="mt-1.5 flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 rounded-[14px] bg-paper px-3 py-2 text-left ring-1 ring-line active:scale-[0.99]">
      <span className="text-[26px] font-extrabold tracking-[0.2em]" aria-hidden>
        {codeRevealed ? sync.pairCode : "••••-••••"}
      </span>
      <span className="inline-flex items-center gap-1.5 text-[14px] font-extrabold text-forest">
        {codeRevealed ? <EyeSlash size={18} weight="bold" aria-hidden /> : <Eye size={18} weight="bold" aria-hidden />}
        {elder
          ? codeRevealed ? "దాచండి" : "చూపించండి"
          : codeRevealed ? "Hide" : "Reveal"}
      </span>
    </button>
  );

  const confirmPanel = confirm && (
    <div className="bg-paper border-2 border-maroon rounded-[16px] px-4 py-4 flex flex-col gap-3" role="alertdialog" aria-label={confirm === "unpair" ? "Confirm disconnect" : confirm === "join" ? "Confirm replacing the family code" : "Confirm new code"}>
      <p className="text-[16px] font-bold leading-[1.45]">
        {confirm === "unpair"
          ? elder
            ? "కలపడం ఆపాలా? మాటలు చెరగవు."
            : "Disconnect? Nothing is deleted; messages stop crossing."
          : confirm === "join"
            ? elder
              ? "ఇది వేరే కోడ్. మార్చాలా?"
              : "Different code — replace the current link?"
            : "New code? The old one stops working."}
      </p>
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => void (confirm === "unpair" ? handleUnpair() : confirm === "join" ? handleJoin() : handleCreate())}
          className="flex-1 bg-maroon disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon text-white font-bold text-[16px] rounded-[16px] px-4 min-h-[56px]">
          {confirm === "unpair" ? (elder ? "అవును, ఆపండి" : "Yes, disconnect") : confirm === "join" ? (elder ? "అవును, మార్చండి" : "Yes, switch") : "Yes, new code"}
        </button>
        <button disabled={busy} onClick={() => setConfirm(null)}
          className="flex-1 bg-white text-forest font-bold text-[16px] rounded-[16px] px-4 min-h-[56px] border-2 border-forest">
          {elder ? "వద్దు" : "Keep as is"}
        </button>
      </div>
    </div>
  );

  const enterForm = (
    <div className="flex flex-col gap-3">
      <label className="text-[17px] font-extrabold leading-[1.4]" htmlFor="pair-code-input">
        {elder ? "మీ వాళ్లు ఇచ్చిన కోడ్ రాయండి" : "Enter family code"}
      </label>
      <div className="flex gap-2">
        <input id="pair-code-input" value={codeInput} onChange={(e) => setCodeInput(formatCode(e.target.value))}
          type={codeInputVisible ? "text" : "password"}
          placeholder="XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-label={elder ? "కుటుంబ కోడ్ · Family code" : "Family code"}
          className="min-w-0 flex-1 bg-paper border-2 border-line rounded-[16px] px-4 min-h-[64px] text-center text-[24px] font-extrabold tracking-[0.22em] outline-none focus:border-forest" />
        <button type="button" onClick={() => setCodeInputVisible((v) => !v)} aria-pressed={codeInputVisible}
          aria-label={codeInputVisible
            ? (elder ? "కోడ్ దాచండి · Hide the code you typed" : "Hide the code you typed")
            : (elder ? "కోడ్ చూపించండి · Show the code you typed" : "Show the code you typed")}
          className="flex min-h-[64px] shrink-0 items-center gap-1.5 rounded-[16px] bg-white px-3 text-[14px] font-extrabold text-forest ring-2 ring-forest active:scale-[0.98]">
          {codeInputVisible ? <EyeSlash size={18} weight="bold" aria-hidden /> : <Eye size={18} weight="bold" aria-hidden />}
          {elder ? (codeInputVisible ? "దాచండి" : "చూపించండి") : (codeInputVisible ? "Hide" : "Show")}
        </button>
      </div>
      <button disabled={!sync?.configured || busy || codeInput.replace("-", "").length !== 8}
        onClick={() => void handleJoin()}
        className="w-full bg-maroon disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon text-white font-extrabold text-[19px] rounded-[16px] px-4 min-h-[64px]">
        {busy ? (elder ? "చూస్తున్నాం…" : "Checking…") : elder ? "కలపండి" : "Connect"}
      </button>
      <p className="text-muted text-[14px] font-medium leading-[1.45]">
        {elder ? "కోడ్ తప్పైతే ఏదీ కలవదు." : "A wrong code connects to nobody."}
      </p>
    </div>
  );

  return (
    <div className="w-full">
      <div className="ak-col ak-col--wide px-4 sm:px-5 pt-4 pb-10 flex flex-col gap-5">
      <h2 className="text-[27px] font-extrabold leading-[1.3] text-maroon">{elder ? "భద్రత" : "Safety"}</h2>
      <section aria-label={elder ? "రెండు ఫోన్లు కలపండి · Connect two phones" : "Two-device sync"} className="bg-white rounded-[18px] px-4 py-5 flex flex-col gap-4">
        <div className="flex gap-4">
          <span className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${connected ? "bg-forest" : "bg-maroon"}`}>
            {connected
              ? <CheckCircle size={24} weight="fill" color="#ffffff" />
              : waiting
                ? <HourglassMedium size={22} weight="fill" color="#ffffff" />
                : <ArrowsLeftRight size={22} weight="fill" color="#ffffff" />}
          </span>
          <div className="min-w-0">
            <b className="text-[19px] font-extrabold leading-[1.4]">
              {elder ? "రెండు ఫోన్లు కలపండి" : "Link phones"}
            </b>
            <p className="text-muted text-[15px] font-semibold leading-[1.45] mt-0.5" role="status" aria-live="polite">
              {statusText}
            </p>
            {sync?.pairCode && (!elder || connected) && maskedCode}
          </div>
        </div>

        <div className="bg-paper border-2 border-maroon rounded-[16px] px-4 py-3">
          <p className="text-[15px] font-bold leading-[1.5]">
            {elder
              ? "జాగ్రత్త: ఇది OTP కాదు. తెలియనివాళ్లకు కోడ్ చెప్పకండి."
              : "Not an OTP. Never tell a caller or stranger."}
          </p>
        </div>

        {notice && (
          <p role={notice.kind === "error" ? "alert" : "status"}
            className={`text-[15px] font-bold leading-[1.5] rounded-[16px] px-4 py-3 ${notice.kind === "error" ? "text-maroon bg-paper border-2 border-maroon" : "text-forest bg-paper border-2 border-forest"}`}>
            {notice.text}
          </p>
        )}

        {!sync?.configured ? (
          <p className="text-muted text-[14px] font-medium leading-[1.5]">
            {elder
              ? "కలపడం ఇంకా లేదు. మాటలు ఈ ఫోన్‌లోనే ఉంటాయి."
              : "Linking is off in this build."}
          </p>
        ) : elder ? (
          /* Ammamma: enter-only. No create button on her side. */
          connected ? (
            <>
              <p className="text-[16px] font-bold leading-[1.5]">అంతా సిద్ధం.</p>
              {!confirm && (
                <button disabled={busy} onClick={() => setConfirm("unpair")}
                  className="w-full bg-white text-maroon font-bold text-[16px] rounded-[16px] px-4 min-h-[56px] border-2 border-maroon">
                  కలపడం ఆపండి
                </button>
              )}
              {confirmPanel}
            </>
          ) : (
            <>
              {enterForm}
              {waiting && !confirm && (
                <button disabled={busy} onClick={() => setConfirm("unpair")}
                  className="w-full bg-white text-maroon font-bold text-[16px] rounded-[16px] px-4 min-h-[56px] border-2 border-maroon">
                  కలపడం ఆపండి
                </button>
              )}
              {confirmPanel}
            </>
          )
        ) : (
          /* Grandchild: creates the code, waits, then connected. */
          <>
            {!sync.pairCode && (
              <>
                <button disabled={busy} onClick={() => void handleCreate()}
                  className="w-full bg-forest disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon text-white font-extrabold text-[18px] rounded-[16px] px-4 min-h-[64px]">
                  {busy ? "Creating…" : "Create family code"}
                </button>
              </>
            )}
            {waiting && (
              <div>
                <p className="text-[15px] font-medium leading-[1.5]" role="status">Waiting for Ammamma…</p>
                <details className="text-[14px] font-medium leading-[1.5] text-muted">
                  <summary className="min-h-[48px] flex items-center cursor-pointer font-bold">Code not working?</summary>
                  <p className="pb-1">Keep this screen open. “Expired”: reopen Safety here, then retry. “No phone found”: check this phone is online and the code matches.</p>
                </details>
              </div>
            )}
            {connected && (
              <p className="text-[15px] font-medium leading-[1.5]">
                Connected.{sync.pending > 0 && <> {sync.pending} waiting to send.</>}
              </p>
            )}
            {sync.pairCode && !confirm && (
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => setConfirm("recreate")}
                  className="flex-1 min-w-[150px] bg-white text-forest font-bold text-[15px] rounded-[16px] px-4 min-h-[56px] border-2 border-forest">
                  New code…
                </button>
                <button disabled={busy} onClick={() => setConfirm("unpair")}
                  className="flex-1 min-w-[150px] bg-white text-maroon font-bold text-[15px] rounded-[16px] px-4 min-h-[56px] border-2 border-maroon">
                  Disconnect…
                </button>
              </div>
            )}
            {confirmPanel}
            {!connected && (
              showEnter ? enterForm : (
                <button onClick={() => setShowEnter(true)}
                  className="text-forest font-bold text-[15px] underline underline-offset-4 min-h-[56px] self-start">
                  Enter a code instead
                </button>
              )
            )}
          </>
        )}
      </section>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <div key={r.title} className="flex gap-3.5 bg-white rounded-[18px] px-4 py-4">
          <span className={`w-12 h-12 rounded-full ${r.color} flex items-center justify-center shrink-0`}>
            <r.icon size={22} weight="fill" color="#ffffff" />
          </span>
          <div className="min-w-0">
            <b className="text-[18px] font-extrabold leading-[1.42]">{r.title}</b>
            <p className="text-muted text-[14px] font-medium leading-[1.42] mt-0.5">{r.line}</p>
            <details className="text-muted text-[14px] font-medium leading-[1.45]">
              <summary className="min-h-[48px] flex items-center cursor-pointer font-bold text-forest">{elder ? "మరింత" : "More"}</summary>
              <p className="pb-1">{r.detail}</p>
            </details>
          </div>
        </div>
      ))}
      </div>
      <div className="flex justify-between items-center gap-4 bg-white rounded-[18px] px-4 py-4">
        <div>
          <b className="text-[18px] font-extrabold leading-[1.42]">{elder ? "కథలు పంచుకోవడం" : "Share stories"}</b>
          <p className="text-muted text-[14px] font-medium leading-[1.42] mt-0.5">{elder ? (sharing ? "పంచుకోవచ్చు" : "పంచుకోము") : sharing ? "On · approved" : "Off"}</p>
        </div>
        <button onClick={onToggleSharing} aria-label={`Share stories outside the pair, currently ${sharing ? "on" : "off"}`}
          className={`w-[76px] h-[56px] rounded-full relative shrink-0 transition-colors ${sharing ? "bg-forest" : "bg-line"}`}>
          <span className={`absolute top-[6px] w-[44px] h-[44px] rounded-full bg-white transition-all ${sharing ? "left-[26px]" : "left-[6px]"}`} />
        </button>
      </div>


      <button onClick={exportChat}
        className="w-full bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest inline-flex items-center justify-center gap-2">
        <DownloadSimple size={20} weight="bold" /> {elder ? "మాటలు దాచుకోండి" : "Export chat"}
      </button>
      {!danger && (
        <>
          <button disabled={busy} onClick={() => { setCodeRevealed(false); setDanger("reset1"); }}
            className="w-full bg-white text-forest font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-forest inline-flex items-center justify-center gap-2">
            <ArrowCounterClockwise size={20} weight="bold" /> {elder ? "మొదటి నుంచి" : "Reset to sample"}
          </button>
          <button disabled={busy} onClick={() => { setCodeRevealed(false); setDanger("delete1"); }}
            className="w-full bg-white text-maroon font-bold text-[18px] leading-[1.28] rounded-[18px] px-4 py-[14px] min-h-[56px] border-2 border-maroon inline-flex items-center justify-center gap-2">
            <Trash size={20} weight="bold" /> {elder ? "అన్నీ తొలగించండి" : "Delete all"}
          </button>
        </>
      )}
      {danger && (
        <div className="bg-paper border-2 border-maroon rounded-[18px] px-4 py-4 flex flex-col gap-3" role="alertdialog"
          aria-label={danger.startsWith("delete") ? "Confirm delete all" : "Confirm reset to sample"}>
          <p className="text-[16px] font-bold leading-[1.5]">
            {danger === "delete1" && (elder
              ? "అన్నీ తొలగించాలా? మాటలు, కథలు, పదాలు, గొంతు నోట్లు — అన్నీ పోతాయి. రెండో ఫోన్‌లో కూడా తొలగిస్తాం."
              : "Delete everything? Messages, stories, words, recordings, AI chat and progress — here and on the linked phone.")}
            {danger === "reset1" && (elder
              ? "మొదటి నుంచా? అన్నీ తొలగించి, నమూనా మాత్రమే ఉంటుంది."
              : "Reset to sample? Everything real is deleted, here and on the linked phone.")}
            {(danger === "delete2" || danger === "reset2") && (elder
              ? "ఖచ్చితంగా? వెనక్కి తీసుకోలేము."
              : "Sure? This cannot be undone.")}
          </p>
          <p className="text-center text-[14px] font-extrabold uppercase tracking-wide text-golddeep" aria-hidden>
            {danger.endsWith("1") ? "1 / 2" : "2 / 2"}
          </p>
          <div className="flex gap-2">
            <button disabled={busy}
              onClick={() => {
                if (danger === "delete1") setDanger("delete2");
                else if (danger === "reset1") setDanger("reset2");
                else void handleDanger();
              }}
              className="flex-1 bg-maroon disabled:bg-white disabled:text-maroon disabled:ring-2 disabled:ring-maroon text-white font-bold text-[16px] rounded-[16px] px-4 min-h-[56px]">
              {busy ? (elder ? "తొలగిస్తున్నాం…" : "Deleting…")
                : danger.endsWith("1") ? (elder ? "అవును" : "Yes, continue")
                : danger === "delete2" ? (elder ? "అవును, తొలగించండి" : "Yes, delete all")
                : (elder ? "అవును, మొదలుపెట్టండి" : "Yes, reset")}
            </button>
            <button disabled={busy} onClick={() => setDanger(null)}
              className="flex-1 bg-white text-forest font-bold text-[16px] rounded-[16px] px-4 min-h-[56px] border-2 border-forest">
              {elder ? "వద్దు" : "Keep everything"}
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
