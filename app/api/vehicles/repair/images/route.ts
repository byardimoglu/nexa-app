import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { repairVehicleImages } from "@/lib/vehicles/repairImages";

type Body = {
  limitVehicles?: number;
  dryRun?: boolean;
  delayMs?: number;
};

function clampInt(value: unknown, fallback: number, min: number, max: number) {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    requireSyncKey(req);

    return NextResponse.json(
      {
        ok: false,
        error: "Vehicle image repair is disabled (user requested to stop image updates).",
        latencyMs: Date.now() - startedAt,
      },
      { status: 410 },
    );

    const body = (await req.json().catch(() => ({}))) as Partial<Body>;
    const limitVehicles = clampInt(body.limitVehicles, 500, 1, 5000);
    const delayMs = clampInt(body.delayMs, 250, 0, 5000);
    const dryRun = Boolean(body.dryRun);

    const supabase = createSupabaseClient();

    const summary = await repairVehicleImages({
      supabase,
      limitVehicles,
      delayMs,
      dryRun,
    });

    return NextResponse.json({
      ok: true,
      summary,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
