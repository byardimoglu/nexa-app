import { NextResponse } from "next/server";

import { isMissingApprovedVehiclesColumn } from "@/lib/offers/server";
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

type ApprovedOfferRow = {
  created_at?: unknown;
  offer_date?: unknown;
  approved_date?: unknown;
  consultancy_total?: unknown;
  vehicle_count?: unknown;
  /** Araç bazlı kısmi onay; migration çalıştırılmadıysa gelmez. */
  approved_vehicles?: unknown;
  approved_consultancy_total?: unknown;
  approved_vehicle_count?: unknown;
};

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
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

  const BASE_COLUMNS = "id, created_at, offer_date, approved_date, status, consultancy_total, vehicle_count";
  const WITH_APPROVAL = `${BASE_COLUMNS}, approved_consultancy_total, approved_vehicle_count, approved_vehicles`;

  async function selectApprovedOffers(columns: string) {
    return supabase
      .from("offers")
      .select(columns)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(limit);
  }

  let { data, error } = await selectApprovedOffers(WITH_APPROVAL);

  // Kısmi onay migration'ı çalıştırılmadıysa rapor komple boş dönmesin;
  // eski alanlarla, yani teklifin tamamı onaylanmış gibi hesaplar.
  if (error && isMissingApprovedVehiclesColumn(error.message)) {
    ({ data, error } = await selectApprovedOffers(BASE_COLUMNS));
  }

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const rows = (data ?? []) as unknown as ApprovedOfferRow[];

  const byMonth = new Map<
    string,
    { year: number; month: number; offerCount: number; consultancyTotal: number; vehicleCount: number }
  >();

  for (const r of rows) {
    const d =
      parseDateLike(r.offer_date) ??
      parseDateLike(r.approved_date) ??
      parseDateLike(r.created_at);
    if (!d || Number.isNaN(d.getTime())) continue;

    const key = ymKey(d);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;

    // Müşteri tekliftaki araçlardan yalnızca bir kısmını almış olabilir; gelire
    // sadece alınan araçların danışmanlık ücreti girer. Seçim kaydedilmemişse
    // (approved_vehicles null) teklifin tamamı alınmış sayılır.
    const hasSelection = r.approved_vehicles !== null && r.approved_vehicles !== undefined;

    const consultancy = hasSelection
      ? numberOr(r.approved_consultancy_total, numberOr(r.consultancy_total, 0))
      : numberOr(r.consultancy_total, 0);

    const vehicles = hasSelection
      ? numberOr(r.approved_vehicle_count, numberOr(r.vehicle_count, 0))
      : numberOr(r.vehicle_count, 0);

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
