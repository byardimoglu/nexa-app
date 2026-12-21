import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  normalizeRentalRows,
  rentalErrorMessage,
  syncSelectedMonthlyPrice,
  type RentalRowInput,
} from "@/lib/rental/server";

/**
 * Replaces the whole row set of an offer.
 * Rows carry their own vehicle and conditions and have no natural key, so the
 * simplest consistent write is delete-then-insert inside one request.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id: offerId } = await params;
  const supabase = createSupabaseClient();

  const offerRes = await supabase
    .from("rental_offers")
    .select("id")
    .eq("id", offerId)
    .maybeSingle();

  if (offerRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(offerRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
  if (!offerRes.data) {
    return NextResponse.json(
      { ok: false, error: "Teklif bulunamadı", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const body = (await req.json().catch(() => null)) as { items?: RentalRowInput[] } | null;
  const items = body?.items;
  if (!items || !Array.isArray(items)) {
    return NextResponse.json(
      { ok: false, error: "Invalid body: items[] required", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const normalized = normalizeRentalRows(items);
  if ("error" in normalized) {
    return NextResponse.json(
      { ok: false, error: normalized.error, latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const delRes = await supabase
    .from("rental_offer_company_prices")
    .delete()
    .eq("offer_id", offerId);

  if (delRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(delRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  if (normalized.rows.length > 0) {
    const insertRes = await supabase
      .from("rental_offer_company_prices")
      .insert(normalized.rows.map((r) => ({ ...r, offer_id: offerId })));

    if (insertRes.error) {
      return NextResponse.json(
        {
          ok: false,
          error: rentalErrorMessage(insertRes.error.message),
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }
  }

  const sync = await syncSelectedMonthlyPrice(supabase, offerId);
  if (sync.error) {
    return NextResponse.json(
      { ok: false, error: sync.error, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const [refreshedOfferRes, pricesRes] = await Promise.all([
    supabase.from("rental_offers").select("*").eq("id", offerId).maybeSingle(),
    supabase
      .from("rental_offer_company_prices")
      .select("*")
      .eq("offer_id", offerId)
      .order("created_at", { ascending: true }),
  ]);

  if (refreshedOfferRes.error) {
    return NextResponse.json(
      { ok: false, error: refreshedOfferRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (pricesRes.error) {
    return NextResponse.json(
      { ok: false, error: pricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    offer: refreshedOfferRes.data,
    companyPrices: pricesRes.data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}
