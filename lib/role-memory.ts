import type { Role } from "./persistence";

/**
 * Browser role memory — deliberately NOT a login.
 *
 * The family chooses "I am Ammamma" or "Talk to Ammamma" once, and this
 * browser simply remembers that choice on reload/reopen. Switching who
 * this browser belongs to is a deliberate, double-confirmed act
 * (ChangePerson, or AppShell's switch gate): rememberRole() REFUSES to
 * overwrite a different remembered role unless the caller passes
 * { confirmed: true } after that double confirmation. That refusal is
 * what stops a stray tap on a welcome door, a walkthrough door, or a
 * ?role= link from silently becoming the other person — the URL then
 * disagrees with memory and AppShell asks, twice, before adopting it.
 * First choice (nothing remembered) and re-choosing the same role are
 * always allowed.
 */
export const ROLE_STORAGE_KEY = "ak-role-v1";

export function rememberedRole(): Role | null {
  try {
    const value = localStorage.getItem(ROLE_STORAGE_KEY);
    return value === "ammamma" || value === "grandchild" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Remember who this browser belongs to. Returns false (and changes
 * nothing) when a DIFFERENT role is already remembered and the switch
 * was not double-confirmed — callers must not assume it stuck.
 */
export function rememberRole(role: Role, opts: { confirmed?: boolean } = {}): boolean {
  const existing = rememberedRole();
  if (existing && existing !== role && !opts.confirmed) return false;
  try {
    localStorage.setItem(ROLE_STORAGE_KEY, role);
    return true;
  } catch {
    /* private mode / storage full: role still works for this visit */
    return false;
  }
}

/** True when adopting `requested` would change who this browser is. */
export function roleSwitchNeedsConfirm(requested: Role): boolean {
  const existing = rememberedRole();
  return existing !== null && existing !== requested;
}

/** Drop app session keys (drafts/flags that must not follow the person
 *  who is leaving into the next person's session). */
export function clearRoleSession(): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key && (key.startsWith("ak-") || key.startsWith("ammamma-katha"))) doomed.push(key);
    }
    doomed.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* storage unavailable: nothing session-scoped was kept */
  }
}

/**
 * Forget who this browser belongs to (ChangePerson, double-confirmed;
 * also delete/reset). Only the remembered role + session keys go here:
 * chat, stories and pairing are the caller's decision (ChangePerson
 * keeps them; delete/reset wipes them via lib/persistence.ts).
 */
export function forgetRole(): void {
  try {
    localStorage.removeItem(ROLE_STORAGE_KEY);
  } catch {
    /* private mode / storage unavailable: nothing was remembered anyway */
  }
  clearRoleSession();
}
