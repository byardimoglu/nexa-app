import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

async function fetchAllVehicleIdsWithPriceDate(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  priceDate: string;
  pageSize: number;
  maxPages: number;
}): Promise<Set<string>> {
  const { supabase, priceDate, pageSize, maxPages } = args;
  const out = new Set<string>();

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("vehicle_prices")
      .select("vehicle_id")
      .eq("price_date", priceDate)
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Array<{ vehicle_id?: unknown }>;
    for (const r of rows) {
      const id = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
      if (id) out.add(id);
    }

    if (rows.length < pageSize) break;
  }

  return out;
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    const url = new URL(req.url);
    const priceDate = url.searchParams.get("price_date") || todayIsoDate();
    const limit = clampInt(url.searchParams.get("limit"), 200, 1, 2000);

    const vehiclesRes = await supabase
      .from("vehicles")
      .select("id,brand,model,model_year,package_name")
      .order("brand", { ascending: true });

    if (vehiclesRes.error) {
      return NextResponse.json(
        { ok: false, error: vehiclesRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const vehicles = (vehiclesRes.data ?? []) as Array<Record<string, unknown>>;

    const pricedIds = await fetchAllVehicleIdsWithPriceDate({
      supabase,
      priceDate,
      pageSize: 10_000,
      maxPages: 200,
    });

    const missing = vehicles
      .filter((v) => {
        const id = getString(v, "id");
        return id && !pricedIds.has(id);
      })
      .slice(0, limit);

    const missingTotal = vehicles.reduce((acc, v) => {
      const id = getString(v, "id");
      if (!id) return acc;
      return acc + (pricedIds.has(id) ? 0 : 1);
    }, 0);

    return NextResponse.json({
      ok: true,
      priceDate,
      missingTotal,
      sampleCount: missing.length,
      data: missing,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
