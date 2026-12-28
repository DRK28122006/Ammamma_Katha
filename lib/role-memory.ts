import type { Role } from "./persistence";

/**
 * Browser role memory — deliberately NOT a login.
 *
 * The family chooses "I am Ammamma" or "Talk to Ammamma" once, and this
 * browser simply remembers that choice on reload/reopen. The tiny
 * uno-reverse switch stays available and updates the remembered role.
 * This key is separate from saved chat state and from the walkthrough
 * seen-flag, so resetting data or replaying the intro does not change
 * who this browser belongs to.
 */
export const ROLE_STORAGE_KEY = "ak-role-v1";

export function rememberRole(role: Role): void {
  try {
    localStorage.setItem(ROLE_STORAGE_KEY, role);
  } catch {
    /* private mode / storage full: role still works for this visit */
  }
}

export function rememberedRole(): Role | null {
  try {
    const value = localStorage.getItem(ROLE_STORAGE_KEY);
    return value === "ammamma" || value === "grandchild" ? value : null;
  } catch {
    return null;
  }
}
