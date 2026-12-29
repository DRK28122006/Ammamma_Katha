import { NextResponse } from "next/server";
import {
  actionRateLimit,
  getSarvamGuardStatus,
  readJsonBody,
  resetCreditsBreaker,
  resolveVoiceProfile,
  VOICE_PROFILES,
} from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// Live vs demo badge source + credits guard + usage/rate counters.
// Never reveals the key itself. `live` is true only when a key is configured
// AND the credits circuit breaker is closed; when credits are finished the
// app reports demo mode (live:false, creditsExhausted:true) with a reset
// hint, and no live Sarvam calls are made until the breaker is reset.
// Usage counters are in-memory since server start (see lib/server-sarvam.ts).
function statusBody() {
  const guard = getSarvamGuardStatus();
  return {
    live: guard.live,
    demo: !guard.live,
    keyConfigured: guard.keyConfigured,
    creditsExhausted: guard.creditsExhausted,
    creditsExhaustedAt: guard.creditsExhaustedAt,
    creditsExhaustedPath: guard.creditsExhaustedPath,
    resetHint: guard.resetHint,
    usage: guard.usage,
    voice: {
      defaultProfile: "ammamma",
      profiles: {
        ammamma: resolveVoiceProfile("ammamma"), // includes env tuning
        grandchild: VOICE_PROFILES.grandchild,
        app: VOICE_PROFILES.app,
      },
    },
  };
}

export async function GET() {
  return NextResponse.json(statusBody());
}

// After topping up credits: POST /api/status {"resetCredits": true}
// Re-enables live calls (if credits are still empty, the next call 402s and
// the breaker re-opens immediately — 402 is never retried).
// Reset is rate-limited per IP, and if SARVAM_CREDITS_RESET_TOKEN is set
// in the deployment env the caller must also send it as the
// x-credits-reset-token header — set it on the public deployment so a
// stranger cannot re-open the breaker. Without it, reset stays open
// (worst case one upstream 402 re-trips the breaker; paid routes are
// rate-limited regardless).
export async function POST(request: Request) {
  const { body } = await readJsonBody(request, 4096);
  if (body?.resetCredits === true) {
    const limit = actionRateLimit(request, "reset-credits", 5);
    if (!limit.allowed) {
      return NextResponse.json(
        { ...statusBody(), error: "Too many reset attempts", retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }
    const token = process.env.SARVAM_CREDITS_RESET_TOKEN;
    if (token && request.headers.get("x-credits-reset-token") !== token) {
      return NextResponse.json(
        { ...statusBody(), error: "Reset token required (x-credits-reset-token header)" },
        { status: 403 },
      );
    }
    const wasOpen = resetCreditsBreaker();
    return NextResponse.json({ ...statusBody(), breakerWasOpen: wasOpen });
  }
  return NextResponse.json(statusBody());
}
