import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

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

    const supabase = createSupabaseClient();

    // Best-effort: first count how many rows currently have a non-null source.
    const beforeRes = await supabase
      .from("vehicle_prices")
      .select("id", { count: "exact", head: true })
      .not("source", "is", null);

    if (beforeRes.error) {
      return NextResponse.json(
        { ok: false, error: beforeRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const beforeCount = beforeRes.count ?? 0;

    const updRes = await supabase.from("vehicle_prices").update({ source: null }).not("source", "is", null);

    if (updRes.error) {
      return NextResponse.json(
        { ok: false, error: updRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      cleaned: beforeCount,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 401 },
    );
  }
}
