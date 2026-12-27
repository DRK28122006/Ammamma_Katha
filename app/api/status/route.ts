import { NextResponse } from "next/server";
import {
  getSarvamGuardStatus,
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
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (body?.resetCredits === true) {
    const wasOpen = resetCreditsBreaker();
    return NextResponse.json({ ...statusBody(), breakerWasOpen: wasOpen });
  }
  return NextResponse.json(statusBody());
}
