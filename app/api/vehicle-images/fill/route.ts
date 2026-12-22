import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fillMissingVehiclePhotos } from "@/lib/vehicles/fillPhotos";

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
 * POST /api/vehicle-images/fill { dryRun?: boolean }
 * Downloads the missing model photos from sifiraracal.com brand pages. Called by the daily
 * price sync task after the prices; see lib/vehicles/fillPhotos.ts.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<Body>;
    const delay = typeof body.delayMs === "number" && Number.isFinite(body.delayMs) ? body.delayMs : 250;

    const summary = await fillMissingVehiclePhotos({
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
