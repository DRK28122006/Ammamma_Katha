// Server-only Sarvam helper. Key from SARVAM_API_KEY, never sent to browser.
// Retry ONLY 429/500/502/503 with backoff, plus ONE retry on a network-level
// failure (e.g. transient DNS ENOTFOUND seen live on first /api/speak).
// 402 credits / 403 key / 400 / 422 are surfaced immediately, never retried.

export const SARVAM_BASE = "https://api.sarvam.ai";

export function sarvamKey(): string | undefined {
  return process.env.SARVAM_API_KEY || undefined;
}

const RETRYABLE = new Set([429, 500, 502, 503]);

/**
 * `init` may be a factory so multipart bodies (FormData) can be rebuilt
 * fresh for a retry instead of reusing a consumed body.
 */
export async function sarvamFetch(
  path: string,
  init: RequestInit | (() => RequestInit),
  key: string,
): Promise<Response> {
  let last: Response | null = null;
  let networkRetried = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const req = typeof init === "function" ? init() : init;
    let res: Response;
    try {
      res = await fetch(`${SARVAM_BASE}${path}`, {
        ...req,
        headers: { ...(req.headers ?? {}), "api-subscription-key": key },
      });
    } catch (err) {
      // Transient network/DNS failure: retry once after a short backoff.
      if (!networkRetried) {
        networkRetried = true;
        console.error(`[sarvam] network error on ${path}, retrying once:`, err instanceof Error ? err.message : err);
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      console.error(`[sarvam] network error on ${path} after retry:`, err instanceof Error ? err.message : err);
      return new Response(
        JSON.stringify({ error: { message: `Network error reaching Sarvam: ${err instanceof Error ? err.message : "fetch failed"}` } }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }
    if (!RETRYABLE.has(res.status)) return res;
    last = res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 8000)
      : 600 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  return last as Response;
}

export function errorLabel(status: number, what: string): string {
  if (status === 402) return "Sarvam credits finished";
  if (status === 403) return "Sarvam API key rejected (403) — check SARVAM_API_KEY in .env.local";
  return `${what} failed (${status})`;
}

/**
 * Extract a safe, diagnosable detail string from an upstream error body:
 * message/code/detail fields only, truncated. Never includes the API key
 * (the key is only ever sent as a request header, never echoed here).
 */
export function upstreamDetail(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  const err = (d.error && typeof d.error === "object" ? d.error : d) as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of ["code", "message", "detail", "error_message"]) {
    const val = err[field] ?? d[field];
    if (typeof val === "string" && val.trim()) parts.push(val.trim());
    else if (typeof val === "number") parts.push(String(val));
  }
  if (typeof d.error === "string" && d.error.trim()) parts.push(d.error.trim());
  const detail = [...new Set(parts)].join(" — ").slice(0, 300);
  return detail || undefined;
}

/** Log + build the JSON error body for a failed upstream Sarvam call. */
export function upstreamErrorBody(what: string, status: number, data: unknown) {
  const detail = upstreamDetail(data);
  console.error(`[sarvam] ${what} failed (${status})${detail ? `: ${detail}` : ""}`);
  return { error: errorLabel(status, what), status, ...(detail ? { detail } : {}) };
}

/** Split text into <=max chunks on sentence/space boundaries (Mayura 1000). */
export function chunkText(text: string, max = 1000): string[] {
  if (text.length <= max) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("。", max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(". ", max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(" ", max);
    if (cut <= 0) cut = max;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
