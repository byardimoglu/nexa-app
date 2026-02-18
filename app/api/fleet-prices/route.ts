import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    const url = new URL(req.url);
    const month = (url.searchParams.get("month") || "").trim();
    const brand = (url.searchParams.get("brand") || "").trim();
    const category = (url.searchParams.get("category") || "").trim();

    const limit = clampInt(url.searchParams.get("limit"), 2000, 1, 5000);
    const offset = clampInt(url.searchParams.get("offset"), 0, 0, 1_000_000);

    const from = offset;
    const to = offset + limit - 1;

    let q = supabase
      .from("fleet_prices")
      .select(
        "id,month,brand,category,vehicle_name,model_year,fleet_price_try,cash_price_try,source,notes,created_at,updated_at",
      )
      .order("brand", { ascending: true })
      .order("category", { ascending: true })
      .order("vehicle_name", { ascending: true })
      .range(from, to);

    if (month) q = q.eq("month", month);
    if (brand) q = q.eq("brand", brand);
    if (category) q = q.eq("category", category);

    const { data, error } = await q;

    if (error) {
      const msg = error.message || "";
      if (/relation\s+"fleet_prices"\s+does\s+not\s+exist/i.test(msg)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Veritabanı güncellemesi gerekli: fleet_prices tablosu yok. Supabase SQL Editor'da scripts/sql/fleet_prices.sql çalıştırın ve 30-60sn sonra tekrar deneyin.",
            latencyMs: Date.now() - startedAt,
          },
          { status: 500 },
        );
      }

      return NextResponse.json(
        { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      data: data ?? [],
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
