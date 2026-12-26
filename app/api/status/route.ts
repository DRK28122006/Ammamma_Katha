import { NextResponse } from "next/server";
import { sarvamKey } from "../../../lib/server-sarvam";

export const dynamic = "force-dynamic";

// Live vs demo badge source. Never reveals the key itself.
export async function GET() {
  return NextResponse.json({ live: Boolean(sarvamKey()) });
}
