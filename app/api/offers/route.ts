import { NextResponse } from "next/server";

import { calcOffer } from "@/lib/offers/calc";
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

function padLeft(value: number, width: number): string {
  const s = String(value);
  return s.length >= width ? s : s.padStart(width, "0");
}

function datePartYYYYDDMM(now = new Date()): string {
  const y = now.getFullYear();
  const dd = padLeft(now.getDate(), 2);
  const mm = padLeft(now.getMonth() + 1, 2);
  return `${y}${dd}${mm}`;
}

function parseGlobalOfferCounter(offerNo: string): number | null {
  // Expected: YYYYDDMM + counter (at least 4 digits) => 12+ digits total.
  if (!/^\d{12,}$/.test(offerNo)) return null;
  const counterPart = offerNo.slice(8);
  const n = Number(counterPart);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.trunc(n);
}

async function nextOfferNo(supabase: ReturnType<typeof createSupabaseClient>): Promise<string> {
  const latestRes = await supabase
    .from("offers")
    .select("offer_no")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestRes.error) throw new Error(latestRes.error.message);

  const lastOfferNo = typeof latestRes.data?.offer_no === "string" ? latestRes.data.offer_no : "";
  const lastCounter = lastOfferNo ? parseGlobalOfferCounter(lastOfferNo) : null;
  const nextCounter = (lastCounter ?? 0) + 1;

  return `${datePartYYYYDDMM(new Date())}${padLeft(nextCounter, 4)}`;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function isSchemaMissingColumnError(message: string): boolean {
  const m = message || "";
  return (
    m.includes("Could not find the 'cash_price' column") ||
    m.includes('Could not find the "cash_price" column') ||
    m.includes("Could not find the 'credit_price' column") ||
    m.includes('Could not find the "credit_price" column') ||
    m.includes("Could not find the 'credit_amount' column") ||
    m.includes("Could not find the 'credit_term_months' column") ||
    m.includes("Could not find the 'credit_interest_rate' column")
  );
}

function creditColumnsMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offer_dealer_prices tablosuna cash_price/credit_price/credit_amount/credit_term_months/credit_interest_rate kolonlarını ekleyin. Supabase SQL Editor'da scripts/sql/offer_dealer_prices_credit_fields.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 50, 1, 200);

  const offersRes = await supabase
    .from("offers")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (offersRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: offersRes.error.message,
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const offers = offersRes.data ?? [];

  const customerIds = Array.from(
    new Set(
      offers
        .map((o) => getString(o, "customer_id"))
        .filter((v): v is string => Boolean(v)),
    ),
  );

  const vehicleIds = Array.from(
    new Set(
      offers
        .map((o) => getString(o, "vehicle_id"))
        .filter((v): v is string => Boolean(v)),
    ),
  );

  let customers: unknown[] = [];
  if (customerIds.length) {
    const customersRes = await supabase.from("customers").select("*").in("id", customerIds);
    if (customersRes.error) {
      return NextResponse.json(
        {
          ok: false,
          error: customersRes.error.message,
          latencyMs: Date.now() - startedAt,
        },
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
        {
          ok: false,
          error: vehiclesRes.error.message,
          latencyMs: Date.now() - startedAt,
        },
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

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}

type CreateOfferDealerPrice = {
  dealer_id: string;
  dealer_price?: number | null;
  cash_price?: number | null;
  credit_price?: number | null;
  credit_amount?: number | null;
  credit_term_months?: number | null;
  credit_interest_rate?: number | null;
  is_selected?: boolean;
};

type CreateOfferBody = {
  customer_id?: string;
  vehicle_id?: string;
  vehicle_count?: number;
  reference_price?: number | string | null;
  dealerPrices?: CreateOfferDealerPrice[];
};

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => null)) as CreateOfferBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const customer_id = typeof body.customer_id === "string" ? body.customer_id.trim() : "";
  const vehicle_id = typeof body.vehicle_id === "string" ? body.vehicle_id.trim() : "";
  const vehicle_count =
    typeof body.vehicle_count === "number" && Number.isFinite(body.vehicle_count)
      ? Math.trunc(body.vehicle_count)
      : NaN;

  if (!customer_id) {
    return NextResponse.json(
      { ok: false, error: "Müşteri zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  if (!vehicle_id) {
    return NextResponse.json(
      { ok: false, error: "Araç zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  if (!Number.isFinite(vehicle_count) || vehicle_count <= 0) {
    return NextResponse.json(
      { ok: false, error: "Araç adedi 1+ olmalı", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const dealerPrices = Array.isArray(body.dealerPrices) ? body.dealerPrices : [];
  const normalizedDealerPrices = dealerPrices
    .filter((p): p is CreateOfferDealerPrice => Boolean(p) && typeof p.dealer_id === "string")
    .map((p) => ({
      dealer_id: p.dealer_id.trim(),
      cash_price: toNumber(p.cash_price) ?? null,
      credit_price: toNumber(p.credit_price) ?? null,
      credit_amount: toNumber(p.credit_amount) ?? null,
      credit_term_months:
        typeof toNumber(p.credit_term_months) === "number"
          ? Math.trunc(toNumber(p.credit_term_months) as number)
          : null,
      credit_interest_rate: toNumber(p.credit_interest_rate) ?? null,
      dealer_price:
        toNumber(p.dealer_price) ??
        (toNumber(p.cash_price) ?? null) ??
        (toNumber(p.credit_price) ?? null),
      is_selected: Boolean(p.is_selected),
    }))
    .filter((p) => Boolean(p.dealer_id));

  // Deduplicate by dealer_id
  const uniqByDealer = new Map<string, typeof normalizedDealerPrices[number]>();
  for (const p of normalizedDealerPrices) {
    if (!uniqByDealer.has(p.dealer_id)) uniqByDealer.set(p.dealer_id, p);
  }

  const uniqDealerPrices = Array.from(uniqByDealer.values());

  const customerPrice = toNumber(body.reference_price) ?? null;
  const calc = calcOffer({
    vehicleCount: vehicle_count,
    customerPrice,
    dealerPrices: uniqDealerPrices.map((p) => p.dealer_price),
  });

  if (typeof calc.referencePrice !== "number") {
    return NextResponse.json(
      {
        ok: false,
        error: "Teklif oluşturmak için referans fiyat veya en az 1 bayi fiyatı girin",
        latencyMs: Date.now() - startedAt,
      },
      { status: 400 },
    );
  }

  const insertOfferPayload: Record<string, unknown> = {
    offer_no: await nextOfferNo(supabase),
    customer_id,
    vehicle_id,
    vehicle_count,
    status: "draft",
    customer_price: customerPrice,
    reference_price: calc.referencePrice,
    min_dealer_price: calc.minDealerPrice ?? calc.referencePrice,
    max_dealer_price: calc.maxDealerPrice ?? calc.referencePrice,
    vehicle_advantage: calc.vehicleAdvantage ?? 0,
    total_advantage: calc.totalAdvantage ?? 0,
    consultancy_per_vehicle: calc.consultancyPerVehicle ?? 0,
    consultancy_total: calc.consultancyTotal ?? 0,
    net_total_advantage: calc.netTotalAdvantage ?? 0,
  };

  const offerInsertRes = await supabase
    .from("offers")
    .insert(insertOfferPayload)
    .select("*")
    .single();

  if (offerInsertRes.error) {
    return NextResponse.json(
      { ok: false, error: offerInsertRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const offer = offerInsertRes.data;
  const offerId = getString(offer, "id");
  if (!offerId) {
    return NextResponse.json(
      { ok: false, error: "Offer created but id missing", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (uniqDealerPrices.length > 0) {
    const insertPricesPayload = uniqDealerPrices.map((p) => ({
      offer_id: offerId,
      dealer_id: p.dealer_id,
      dealer_price: p.dealer_price,
      cash_price: p.cash_price,
      credit_price: p.credit_price,
      credit_amount: p.credit_amount,
      credit_term_months: p.credit_term_months,
      credit_interest_rate: p.credit_interest_rate,
      is_selected: p.is_selected,
    }));

    const pricesInsertRes = await supabase.from("offer_dealer_prices").insert(insertPricesPayload);
    if (pricesInsertRes.error) {
      if (isSchemaMissingColumnError(pricesInsertRes.error.message)) {
        await supabase.from("offers").delete().eq("id", offerId);
        return NextResponse.json(
          { ok: false, error: creditColumnsMigrationMessage(), latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }

      await supabase.from("offers").delete().eq("id", offerId);
      return NextResponse.json(
        { ok: false, error: pricesInsertRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
  }

  const pricesRes = await supabase
    .from("offer_dealer_prices")
    .select("*")
    .eq("offer_id", offerId);

  if (pricesRes.error) {
    return NextResponse.json(
      { ok: false, error: pricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    offer,
    offerDealerPrices: pricesRes.data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}
