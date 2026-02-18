import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function getString(row: unknown, key: string): string | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : null;
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 2000, 1, 5000);

  const offersRes = await supabase
    .from("offers")
    .select(
      "id, offer_no, created_at, offer_date, approved_date, status, consultancy_total, vehicle_count, customer_id, vehicle_id",
    )
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (offersRes.error) {
    return NextResponse.json(
      { ok: false, error: offersRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const offers = offersRes.data ?? [];

  const customerIds = Array.from(
    new Set(offers.map((o) => getString(o, "customer_id")).filter((v): v is string => Boolean(v))),
  );

  const vehicleIds = Array.from(
    new Set(offers.map((o) => getString(o, "vehicle_id")).filter((v): v is string => Boolean(v))),
  );

  let customers: unknown[] = [];
  if (customerIds.length) {
    const customersRes = await supabase.from("customers").select("*").in("id", customerIds);
    if (customersRes.error) {
      return NextResponse.json(
        { ok: false, error: customersRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    customers = customersRes.data ?? [];
  }

  let vehicles: unknown[] = [];
  if (vehicleIds.length) {
    const vehiclesRes = await supabase.from("vehicles").select("*").in("id", vehicleIds);
    if (vehiclesRes.error) {
      return NextResponse.json(
        { ok: false, error: vehiclesRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    vehicles = vehiclesRes.data ?? [];
  }

  const customersById = new Map<string, unknown>();
  for (const c of customers) {
    const id = getString(c, "id");
    if (id) customersById.set(id, c);
  }

  const vehiclesById = new Map<string, unknown>();
  for (const v of vehicles) {
    const id = getString(v, "id");
    if (id) vehiclesById.set(id, v);
  }

  const enriched = offers.map((o) => {
    const customerId = getString(o, "customer_id");
    const vehicleId = getString(o, "vehicle_id");
    return {
      ...o,
      customer: customerId ? customersById.get(customerId) ?? null : null,
      vehicle: vehicleId ? vehiclesById.get(vehicleId) ?? null : null,
    };
  });

  const consultancyTotal = enriched.reduce((acc, r) => acc + (getNumber(r, "consultancy_total") ?? 0), 0);

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    totals: {
      offerCount: enriched.length,
      consultancyTotal,
    },
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}
