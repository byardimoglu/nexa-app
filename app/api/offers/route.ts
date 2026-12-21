import { NextResponse } from "next/server";

import { groupQuoteRows, sumGroupTotals } from "@/lib/offers/groups";
import {
  isMissingRowVehicleColumn,
  normalizeDealerQuoteRows,
  recomputeOfferAggregates,
  rowVehicleMigrationMessage,
  type DealerQuoteInput,
} from "@/lib/offers/server";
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
    m.includes("Could not find the 'credit_interest_rate' column") ||
    m.includes("Could not find the 'note' column") ||
    m.includes('Could not find the "note" column')
  );
}

function creditColumnsMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offer_dealer_prices tablosuna cash_price/credit_price/credit_amount/credit_term_months/credit_interest_rate/note kolonlarını ekleyin. Supabase SQL Editor'da scripts/sql/offer_dealer_prices_credit_fields.sql ve scripts/sql/offer_dealer_prices_note.sql çalıştırın, sonra 30-60sn bekleyip tekrar deneyin.";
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

  const offerIds = offers.map((o) => getString(o, "id")).filter((v): v is string => Boolean(v));

  // An offer can cover several vehicles, one per dealer row.
  let priceRows: Array<Record<string, unknown>> = [];
  if (offerIds.length) {
    const priceRowsRes = await supabase
      .from("offer_dealer_prices")
      .select("offer_id,vehicle_id,vehicle_count")
      .in("offer_id", offerIds);

    if (priceRowsRes.error) {
      return NextResponse.json(
        { ok: false, error: priceRowsRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    priceRows = (priceRowsRes.data ?? []) as Array<Record<string, unknown>>;
  }

  const rowVehicleIdsByOfferId = new Map<string, Set<string>>();
  for (const row of priceRows) {
    const offerId = getString(row, "offer_id");
    const rowVehicleId = getString(row, "vehicle_id");
    if (!offerId || !rowVehicleId) continue;
    const set = rowVehicleIdsByOfferId.get(offerId) ?? new Set<string>();
    set.add(rowVehicleId);
    rowVehicleIdsByOfferId.set(offerId, set);
  }

  const customerIds = Array.from(
    new Set(
      offers
        .map((o) => getString(o, "customer_id"))
        .filter((v): v is string => Boolean(v)),
    ),
  );

  const vehicleIds = Array.from(
    new Set(
      [
        ...offers.map((o) => getString(o, "vehicle_id")),
        ...priceRows.map((r) => getString(r, "vehicle_id")),
      ].filter((v): v is string => Boolean(v)),
    ),
  );

  const sourceResearchIds = Array.from(
    new Set(
      offers
        .map((o) => getString(o, "source_research_id"))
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

  let researches: unknown[] = [];
  if (sourceResearchIds.length) {
    const researchesRes = await supabase
      .from("price_researches")
      .select("id,model_year")
      .in("id", sourceResearchIds);
    if (researchesRes.error) {
      return NextResponse.json(
        {
          ok: false,
          error: researchesRes.error.message,
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }
    researches = researchesRes.data ?? [];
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

  const researchModelYearById = new Map<string, number>();
  for (const r of researches) {
    const id = getString(r, "id");
    const my = getNumber(r, "model_year");
    if (id && typeof my === "number") researchModelYearById.set(id, Math.trunc(my));
  }

  const enriched = offers.map((o) => {
    const customerId = getString(o, "customer_id");
    const vehicleId = getString(o, "vehicle_id");
    const sourceResearchId = getString(o, "source_research_id");
    const vehicle = vehicleId ? vehiclesById.get(vehicleId) ?? null : null;

    const model_year =
      (sourceResearchId ? researchModelYearById.get(sourceResearchId) : undefined) ??
      getNumber(vehicle, "model_year") ??
      null;

    const rowVehicleIds = Array.from(rowVehicleIdsByOfferId.get(getString(o, "id") ?? "") ?? []);

    return {
      ...o,
      customer: customerId ? customersById.get(customerId) ?? null : null,
      vehicle,
      model_year,
      vehicles: rowVehicleIds
        .map((vid) => vehiclesById.get(vid) ?? null)
        .filter((v) => v !== null),
      vehicle_variety: rowVehicleIds.length,
    };
  });

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}

type CreateOfferBody = {
  customer_id?: string;
  /** Fallback vehicle for rows that do not name one themselves. */
  vehicle_id?: string;
  vehicle_count?: number;
  reference_price?: number | string | null;
  dealerPrices?: DealerQuoteInput[];
};

function errorMessage(message: string): string {
  if (isMissingRowVehicleColumn(message)) return rowVehicleMigrationMessage();
  if (isSchemaMissingColumnError(message)) return creditColumnsMigrationMessage();
  return message;
}

/**
 * Creates an offer straight from the Teklifler screen.
 *
 * Dealer rows carry their own vehicle, count and reference price, so a single
 * offer can hold several brands/models; the header keeps a summary of the
 * primary (cheapest) one.
 */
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
  const headerVehicleId = typeof body.vehicle_id === "string" ? body.vehicle_id.trim() : "";
  const headerVehicleCount =
    typeof body.vehicle_count === "number" && Number.isFinite(body.vehicle_count)
      ? Math.max(1, Math.trunc(body.vehicle_count))
      : 1;
  const headerReference = toNumber(body.reference_price) ?? null;

  if (!customer_id) {
    return NextResponse.json(
      { ok: false, error: "Müşteri zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const normalized = normalizeDealerQuoteRows(
    (Array.isArray(body.dealerPrices) ? body.dealerPrices : []).map((item) => ({
      ...item,
      vehicle_id:
        typeof item?.vehicle_id === "string" && item.vehicle_id.trim()
          ? item.vehicle_id
          : headerVehicleId,
      vehicle_count: item?.vehicle_count ?? headerVehicleCount,
      reference_price: item?.reference_price ?? headerReference,
    })),
  );

  if ("error" in normalized) {
    return NextResponse.json(
      { ok: false, error: normalized.error, latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const groups = groupQuoteRows(
    normalized.rows as unknown as Array<Record<string, unknown>>,
    headerVehicleId,
  );
  const totals = sumGroupTotals(groups);
  const primary = groups[0];

  const offerVehicleId = primary?.vehicleId || headerVehicleId;
  if (!offerVehicleId) {
    return NextResponse.json(
      { ok: false, error: "Araç zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  if (typeof totals.minDealerPrice !== "number" && headerReference === null) {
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
    vehicle_id: offerVehicleId,
    vehicle_count: totals.totalVehicleCount || headerVehicleCount,
    status: "draft",
    customer_price: primary?.referencePrice ?? headerReference,
    reference_price: totals.referencePrice ?? null,
    min_dealer_price: totals.minDealerPrice ?? null,
    max_dealer_price: totals.maxDealerPrice ?? null,
    vehicle_advantage: totals.vehicleAdvantage ?? 0,
    total_advantage: totals.totalAdvantage ?? 0,
    consultancy_per_vehicle: totals.consultancyPerVehicle ?? 0,
    consultancy_total: totals.consultancyTotal ?? 0,
    net_total_advantage: totals.netTotalAdvantage ?? 0,
  };

  const offerInsertRes = await supabase
    .from("offers")
    .insert(insertOfferPayload)
    .select("*")
    .single();

  if (offerInsertRes.error) {
    return NextResponse.json(
      { ok: false, error: errorMessage(offerInsertRes.error.message), latencyMs: Date.now() - startedAt },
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

  if (normalized.rows.length > 0) {
    const pricesInsertRes = await supabase
      .from("offer_dealer_prices")
      .insert(normalized.rows.map((row) => ({ ...row, offer_id: offerId })));

    if (pricesInsertRes.error) {
      await supabase.from("offer_dealer_prices").delete().eq("offer_id", offerId);
      await supabase.from("offers").delete().eq("id", offerId);

      return NextResponse.json(
        { ok: false, error: errorMessage(pricesInsertRes.error.message), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
  }

  const recomputed = await recomputeOfferAggregates(supabase, offerId);
  if (!recomputed.ok) {
    return NextResponse.json(
      { ok: false, error: errorMessage(recomputed.error), latencyMs: Date.now() - startedAt },
      { status: recomputed.status },
    );
  }

  return NextResponse.json({
    ok: true,
    offer: recomputed.data.offer,
    offerDealerPrices: recomputed.data.offerDealerPrices,
    latencyMs: Date.now() - startedAt,
  });
}
