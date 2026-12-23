import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fillMissingVehicleSpecs } from "@/lib/vehicles/fillSpecs";

type Body = { dryRun?: boolean; delayMs?: number };

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

/**
 * POST /api/vehicles/fill-specs { dryRun?: boolean }
 * Fills empty engine volume and power from the package name, then from the sifiraracal.com
 * model page. Called by the daily price sync task; see lib/vehicles/fillSpecs.ts.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<Body>;
    const delay = typeof body.delayMs === "number" && Number.isFinite(body.delayMs) ? body.delayMs : 200;

    const summary = await fillMissingVehicleSpecs({
      supabase: createSupabaseClient(),
      dryRun: Boolean(body.dryRun),
      delayMs: Math.max(0, Math.min(5000, Math.trunc(delay))),
    });

    return NextResponse.json({ ok: true, summary, latencyMs: Date.now() - startedAt });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json(
      { ok: false, error: message, latencyMs: Date.now() - startedAt },
      { status: message.startsWith("Unauthorized") ? 401 : 500 },
    );
  }
}
