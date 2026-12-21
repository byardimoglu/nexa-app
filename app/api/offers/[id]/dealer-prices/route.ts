import { NextResponse } from "next/server";

import {
  isMissingRowVehicleColumn,
  normalizeDealerQuoteRows,
  recomputeOfferAggregates,
  rowVehicleMigrationMessage,
  type DealerQuoteInput,
} from "@/lib/offers/server";
import { createSupabaseClient } from "@/lib/supabase/client";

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

function errorMessage(message: string): string {
  if (isMissingRowVehicleColumn(message)) return rowVehicleMigrationMessage();
  if (isSchemaMissingColumnError(message)) return creditColumnsMigrationMessage();
  return message;
}

/**
 * Replaces the whole dealer price set of an offer.
 *
 * Rows carry their own vehicle, so one dealer may appear several times (one
 * car each) and rows the user removed must actually disappear — neither works
 * with a per-row upsert, so the write is delete-then-insert.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id: offerId } = await params;
  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => null)) as { items?: DealerQuoteInput[] } | null;

  const items = body?.items;
  if (!items || !Array.isArray(items)) {
    return NextResponse.json(
      { ok: false, error: "Invalid body: items[] required", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const offerRes = await supabase
    .from("offers")
    .select("id,vehicle_id")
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

  // Legacy offers may still send rows without a vehicle; fall back to the
  // offer's own vehicle so those keep saving.
  const headerVehicleId =
    typeof offerRes.data.vehicle_id === "string" ? offerRes.data.vehicle_id : "";

  const normalized = normalizeDealerQuoteRows(
    items.map((item) => ({
      ...item,
      vehicle_id:
        typeof item.vehicle_id === "string" && item.vehicle_id.trim()
          ? item.vehicle_id
          : headerVehicleId,
    })),
  );

  if ("error" in normalized) {
    return NextResponse.json(
      { ok: false, error: normalized.error, latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const delRes = await supabase.from("offer_dealer_prices").delete().eq("offer_id", offerId);
  if (delRes.error) {
    return NextResponse.json(
      { ok: false, error: errorMessage(delRes.error.message), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (normalized.rows.length > 0) {
    const insertRes = await supabase
      .from("offer_dealer_prices")
      .insert(normalized.rows.map((row) => ({ ...row, offer_id: offerId })));

    if (insertRes.error) {
      return NextResponse.json(
        { ok: false, error: errorMessage(insertRes.error.message), latencyMs: Date.now() - startedAt },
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
