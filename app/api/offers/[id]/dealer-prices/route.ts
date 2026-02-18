import { NextResponse } from "next/server";

import { calcOffer } from "@/lib/offers/calc";
import { createSupabaseClient } from "@/lib/supabase/client";

type DealerPriceInput = {
  id?: string;
  dealer_id: string;
  dealer_price?: number | null;
  cash_price?: number | null;
  credit_price?: number | null;
  credit_amount?: number | null;
  credit_term_months?: number | null;
  credit_interest_rate?: number | null;
  is_selected: boolean;
};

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

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id: offerId } = await params;
  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => null)) as
    | { items?: DealerPriceInput[] }
    | null;

  const items = body?.items;
  if (!items || !Array.isArray(items)) {
    return NextResponse.json(
      { ok: false, error: "Invalid body: items[] required" },
      { status: 400 },
    );
  }

  for (const item of items) {
    if (!item || typeof item.dealer_id !== "string" || !item.dealer_id) {
      return NextResponse.json(
        { ok: false, error: "Invalid item: dealer_id required" },
        { status: 400 },
      );
    }

    const cashPrice = typeof item.cash_price === "number" ? item.cash_price : null;
    const creditPrice = typeof item.credit_price === "number" ? item.credit_price : null;
    const derivedDealerPrice =
      typeof item.dealer_price === "number"
        ? item.dealer_price
        : cashPrice ?? creditPrice;

    const creditTermMonths = typeof item.credit_term_months === "number" ? Math.trunc(item.credit_term_months) : null;
    if (typeof creditTermMonths === "number" && (creditTermMonths < 1 || creditTermMonths > 60)) {
      return NextResponse.json(
        { ok: false, error: "Invalid item: credit_term_months must be 1..60" },
        { status: 400 },
      );
    }

    const creditInterestRate = typeof item.credit_interest_rate === "number" ? item.credit_interest_rate : null;
    if (typeof creditInterestRate === "number" && (creditInterestRate < 0 || creditInterestRate > 100)) {
      return NextResponse.json(
        { ok: false, error: "Invalid item: credit_interest_rate must be 0..100" },
        { status: 400 },
      );
    }

    const payload = {
      offer_id: offerId,
      dealer_id: item.dealer_id,
      dealer_price: typeof derivedDealerPrice === "number" ? derivedDealerPrice : null,
      is_selected: Boolean(item.is_selected),
    };

    const hasNewFields =
      typeof cashPrice === "number" ||
      typeof creditPrice === "number" ||
      typeof item.credit_amount === "number" ||
      typeof creditTermMonths === "number" ||
      typeof creditInterestRate === "number";

    const payloadWithCredit = {
      ...payload,
      cash_price: cashPrice,
      credit_price: creditPrice,
      credit_amount: typeof item.credit_amount === "number" ? item.credit_amount : null,
      credit_term_months: creditTermMonths,
      credit_interest_rate: creditInterestRate,
    };

    if (item.id) {
      const { error } = await supabase
        .from("offer_dealer_prices")
        .update(hasNewFields ? payloadWithCredit : payload)
        .eq("id", item.id);
      if (error) {
        if (isSchemaMissingColumnError(error.message)) {
          return NextResponse.json(
            { ok: false, error: creditColumnsMigrationMessage(), latencyMs: Date.now() - startedAt },
            { status: 500 },
          );
        }
        return NextResponse.json(
          { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
    } else {
      const { error } = await supabase.from("offer_dealer_prices").insert(hasNewFields ? payloadWithCredit : payload);
      if (error) {
        if (isSchemaMissingColumnError(error.message)) {
          return NextResponse.json(
            { ok: false, error: creditColumnsMigrationMessage(), latencyMs: Date.now() - startedAt },
            { status: 500 },
          );
        }
        return NextResponse.json(
          { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
    }
  }

  const offerRes = await supabase
    .from("offers")
    .select("*")
    .eq("id", offerId)
    .maybeSingle();

  if (offerRes.error) {
    return NextResponse.json(
      { ok: false, error: offerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!offerRes.data) {
    return NextResponse.json(
      { ok: false, error: "Offer not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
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

  const calc = calcOffer({
    vehicleCount:
      typeof offerRes.data.vehicle_count === "number" ? offerRes.data.vehicle_count : null,
    customerPrice:
      typeof offerRes.data.customer_price === "number" ? offerRes.data.customer_price : null,
    dealerPrices: (pricesRes.data ?? []).map((r) => r.dealer_price),
    consultancyTotalOverride:
      typeof (offerRes.data as any).consultancy_total_override === "number"
        ? (offerRes.data as any).consultancy_total_override
        : null,
  });

  const updatePayload: Record<string, unknown> = {
    reference_price: calc.referencePrice ?? null,
    min_dealer_price: calc.minDealerPrice ?? null,
    max_dealer_price: calc.maxDealerPrice ?? null,
    vehicle_advantage: calc.vehicleAdvantage ?? null,
    total_advantage: calc.totalAdvantage ?? null,
    consultancy_per_vehicle: calc.consultancyPerVehicle ?? null,
    consultancy_total: calc.consultancyTotal ?? null,
    net_total_advantage: calc.netTotalAdvantage ?? null,
  };

  const updateRes = await supabase
    .from("offers")
    .update(updatePayload)
    .eq("id", offerId)
    .select("*")
    .maybeSingle();

  if (updateRes.error) {
    return NextResponse.json(
      { ok: false, error: updateRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    offer: updateRes.data ?? offerRes.data,
    offerDealerPrices: pricesRes.data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}
