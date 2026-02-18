import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  // Default: latest prices first, limited.
  // Optional: filter by vehicle_id.
  // Note: keeping the schema flexible; we only rely on the columns shown in Supabase UI.
  const url = new URL(req.url);
  const vehicleId = url.searchParams.get("vehicle_id");
  const priceDate = url.searchParams.get("price_date");
  const limitRaw = url.searchParams.get("limit");
  const limit = (() => {
    const n = limitRaw ? Number(limitRaw) : 500;
    if (!Number.isFinite(n)) return 500;
    // PostgREST/Supabase commonly caps max rows per response at 1000.
    // Keep our API pagination consistent by clamping to 1000.
    return Math.max(1, Math.min(1000, Math.trunc(n)));
  })();

  const offsetRaw = url.searchParams.get("offset");
  const offset = (() => {
    const n = offsetRaw ? Number(offsetRaw) : 0;
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1_000_000, Math.trunc(n)));
  })();

  const from = offset;
  const to = offset + limit - 1;

  let q = supabase
    .from("vehicle_prices")
    .select("id,vehicle_id,list_price,price_date,created_at")
    .order("price_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (vehicleId) q = q.eq("vehicle_id", vehicleId);
  if (priceDate) q = q.eq("price_date", priceDate);

  const { data, error } = await q;

  if (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error.message,
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    count: data?.length ?? 0,
    offset,
    limit,
    nextOffset: (data?.length ?? 0) === limit ? offset + limit : null,
    data: data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}
