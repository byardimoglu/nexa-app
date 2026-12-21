import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function ymKey(d: Date): string {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

function parseDateLike(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;

  // Date-only values from Postgres date columns.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map((x) => Number(x));
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
    const dt = new Date(y, m - 1, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 2000, 1, 20000);

  const { data, error } = await supabase
    .from("offers")
    .select("id, created_at, offer_date, approved_date, status, consultancy_total, vehicle_count")
    .eq("status", "sent")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const rows = data ?? [];

  const byMonth = new Map<
    string,
    { year: number; month: number; offerCount: number; consultancyTotal: number; vehicleCount: number }
  >();

  for (const r of rows) {
    const approvedDate = (r as any).approved_date;
    const offerDate = (r as any).offer_date;
    const createdAt = (r as any).created_at;
    const d =
      parseDateLike(offerDate) ??
      parseDateLike(approvedDate) ??
      parseDateLike(createdAt);
    if (!d || Number.isNaN(d.getTime())) continue;

    const key = ymKey(d);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const consultancy = typeof (r as any).consultancy_total === "number" ? (r as any).consultancy_total : 0;
    const vehicles = typeof (r as any).vehicle_count === "number" ? (r as any).vehicle_count : 0;

    const prev =
      byMonth.get(key) ??
      { year, month, offerCount: 0, consultancyTotal: 0, vehicleCount: 0 };
    prev.offerCount += 1;
    prev.consultancyTotal += consultancy;
    prev.vehicleCount += vehicles;
    byMonth.set(key, prev);
  }

  // Fill missing months between first and last active month with zero totals
  if (byMonth.size > 0) {
    const keysAsc = Array.from(byMonth.keys()).sort((a, b) => a.localeCompare(b));
    const firstKey = keysAsc[0];
    const lastKey = keysAsc[keysAsc.length - 1];

    const [firstYear, firstMonth] = firstKey.split("-").map((x) => Number(x));
    const [lastYear, lastMonth] = lastKey.split("-").map((x) => Number(x));

    if (
      Number.isFinite(firstYear) &&
      Number.isFinite(firstMonth) &&
      Number.isFinite(lastYear) &&
      Number.isFinite(lastMonth)
    ) {
      let y = firstYear;
      let m = firstMonth;

      while (y < lastYear || (y === lastYear && m <= lastMonth)) {
        const key = `${y}-${String(m).padStart(2, "0")}`;
        if (!byMonth.has(key)) {
          byMonth.set(key, { year: y, month: m, offerCount: 0, consultancyTotal: 0, vehicleCount: 0 });
        }

        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
    }
  }

  const out = Array.from(byMonth.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([, v]) => v);

  return NextResponse.json({
    ok: true,
    count: out.length,
    data: out,
    latencyMs: Date.now() - startedAt,
  });
}
