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

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function isMissingOpportunitiesSchema(message: string): boolean {
  const m = message || "";
  return (
    /Could not find the table 'public\.opportunities'|Could not find the table "public\.opportunities"/i.test(m) ||
    /schema cache/i.test(m)
  );
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/opportunities.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function istanbulTodayISODate(): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const byType = new Map(parts.map((p) => [p.type, p.value] as const));
  const year = byType.get("year") ?? "1970";
  const month = byType.get("month") ?? "01";
  const day = byType.get("day") ?? "01";
  return `${year}-${month}-${day}`;
}

function monthRange(month: string | null): { start: string; endExclusive: string } {
  // month: YYYY-MM
  const now = new Date();
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const byType = new Map(parts.map((p) => [p.type, p.value] as const));
  const defaultYear = byType.get("year") ?? "1970";
  const defaultMonth = byType.get("month") ?? "01";

  const m = (month ?? "").trim();
  const match = /^([0-9]{4})-([0-9]{2})$/.exec(m);
  const year = match ? match[1] : defaultYear;
  const mm = match ? match[2] : defaultMonth;

  const start = `${year}-${mm}-01`;

  const y = Number(year);
  const mon = Number(mm);
  const nextY = mon === 12 ? y + 1 : y;
  const nextM = mon === 12 ? 1 : mon + 1;
  const endExclusive = `${String(nextY).padStart(4, "0")}-${String(nextM).padStart(2, "0")}-01`;

  return { start, endExclusive };
}

type CreateBody = {
  deal_date?: string;
  vehicle_id?: string;
  dealer_id?: string | null;
  min_vehicle_count?: number | string;
  special_price?: number | string;
  dealer_price?: number | string;
  list_price?: number | string | null;
  note?: string | null;
  model_year?: number | string | null;
};

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 200, 1, 1000);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, 1_000_000);
  const vehicleId = (url.searchParams.get("vehicle_id") ?? "").trim() || null;
  const all = (url.searchParams.get("all") ?? "").trim();
  const fromParam = (url.searchParams.get("from") ?? "").trim();
  const toParam = (url.searchParams.get("to") ?? "").trim();

  const useAll = all === "1" || all.toLowerCase() === "true";
  const useCustomRange = !useAll && (Boolean(fromParam) || Boolean(toParam));

  const range = useAll
    ? null
    : useCustomRange
      ? {
          start: fromParam || "1970-01-01",
          endExclusive: toParam || "2100-01-01",
        }
      : monthRange(url.searchParams.get("month"));

  const from = offset;
  const to = offset + limit - 1;

  let query = supabase
    .from("opportunities")
    .select("*")
    .order("deal_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (vehicleId) query = query.eq("vehicle_id", vehicleId);
  if (range) query = query.gte("deal_date", range.start).lt("deal_date", range.endExclusive);

  const res = await query.range(from, to);

  if (res.error) {
    const msg = res.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingOpportunitiesSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const rows = res.data ?? [];

  const vehicleIds = Array.from(new Set(rows.map((r) => getString(r, "vehicle_id")).filter((v): v is string => Boolean(v))));
  const dealerIds = Array.from(new Set(rows.map((r) => getString(r, "dealer_id")).filter((v): v is string => Boolean(v))));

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

  let dealers: unknown[] = [];
  if (dealerIds.length) {
    const dealersRes = await supabase.from("dealers").select("*").in("id", dealerIds);
    if (dealersRes.error) {
      return NextResponse.json(
        { ok: false, error: dealersRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    dealers = dealersRes.data ?? [];
  }

  const vehiclesById = new Map<string, unknown>();
  for (const v of vehicles) {
    const id = getString(v, "id");
    if (id) vehiclesById.set(id, v);
  }

  const dealersById = new Map<string, unknown>();
  for (const d of dealers) {
    const id = getString(d, "id");
    if (id) dealersById.set(id, d);
  }

  const enriched = rows.map((r) => {
    const vehicleId = getString(r, "vehicle_id");
    const dealerId = getString(r, "dealer_id");
    return {
      ...r,
      vehicle: vehicleId ? vehiclesById.get(vehicleId) ?? null : null,
      dealer: dealerId ? dealersById.get(dealerId) ?? null : null,
    };
  });

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    offset,
    limit,
    start: range?.start ?? null,
    endExclusive: range?.endExclusive ?? null,
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => null)) as CreateBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const vehicle_id = (body.vehicle_id ?? "").trim();
  if (!vehicle_id) {
    return NextResponse.json(
      { ok: false, error: "Araç seçin", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const deal_date = (body.deal_date ?? "").trim() || istanbulTodayISODate();

  const min_vehicle_count = (() => {
    const n = toNumber(body.min_vehicle_count);
    if (n === undefined) return 1;
    return Math.max(1, Math.min(1_000_000, Math.trunc(n)));
  })();

  const special_price = toNumber(body.special_price);
  const dealer_price = toNumber(body.dealer_price);

  if (special_price === undefined || special_price < 0) {
    return NextResponse.json(
      { ok: false, error: "Özel fiyat zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  if (dealer_price === undefined || dealer_price < 0) {
    return NextResponse.json(
      { ok: false, error: "Bayi fiyatı zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const listPriceN = body.list_price === null ? null : toNumber(body.list_price);
  const list_price = listPriceN === undefined ? null : listPriceN;

  const dealer_id = (body.dealer_id ?? null) ? String(body.dealer_id).trim() : null;
  const note = typeof body.note === "string" ? body.note : null;

    const model_year = toNumber((body as any).model_year);

  const insertRes = await supabase
    .from("opportunities")
    .insert({
      deal_date,
      vehicle_id,
      dealer_id,
      min_vehicle_count,
      special_price,
      dealer_price,
      list_price,
      note,
      model_year,
    })
    .select("*")
    .limit(1)
    .single();

  if (insertRes.error) {
    const msg = insertRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingOpportunitiesSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    opportunity: insertRes.data,
    latencyMs: Date.now() - startedAt,
  });
}
