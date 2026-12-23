import { NextResponse } from "next/server";

import {
  fetchLinkedOffer,
  isMissingRowVehicleColumn,
  isOfferOpenForPrices,
  normalizeDealerQuoteRows,
  offerClosedForPricesMessage,
  recomputeOfferAggregates,
  replaceOfferDealerPrices,
  replaceResearchQuotes,
  rowVehicleMigrationMessage,
  syncResearchHeaderFromQuotes,
  type DealerQuoteInput,
  type LinkedOffer,
} from "@/lib/offers/server";
import { createSupabaseClient } from "@/lib/supabase/client";

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function isMissingResearchSchema(message: string): boolean {
  const m = message || "";
  return /price_researches|price_research_dealer_quotes|schema cache/i.test(m);
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/price_researches.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function errorMessage(message: string): string {
  if (isMissingRowVehicleColumn(message)) return rowVehicleMigrationMessage();
  if (isMissingResearchSchema(message)) return migrationMessage();
  return message;
}

function isLockedStatus(status: string): boolean {
  return status.trim().toLowerCase() === "converted";
}

/**
 * Replaces the whole quote set of a draft.
 *
 * Rows carry their own vehicle now, so the same dealer may appear several
 * times (one car each) and there is no natural key to upsert on. The simplest
 * consistent write is delete-then-insert inside one request.
 *
 * Teklife çevrilmiş taslakta da çalışır: teklif "Taslak" ya da "Müşteriye
 * gönderildi" durumundaysa aynı satırlar teklife de yazılır, teklif numarası
 * değişmeden yeniden hesaplanır. Onaylanan ya da reddedilen teklifte kilitlidir.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id: researchId } = await params;
  const supabase = createSupabaseClient();

  const researchRes = await supabase
    .from("price_researches")
    .select("id,status")
    .eq("id", researchId)
    .maybeSingle();

  if (researchRes.error) {
    return NextResponse.json(
      { ok: false, error: errorMessage(researchRes.error.message), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!researchRes.data) {
    return NextResponse.json(
      { ok: false, error: "Research not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  let linkedOffer: LinkedOffer | null = null;
  if (isLockedStatus(getString(researchRes.data, "status"))) {
    linkedOffer = await fetchLinkedOffer(supabase, researchId);
    if (!linkedOffer) {
      return NextResponse.json(
        { ok: false, error: "Research is locked (converted)", latencyMs: Date.now() - startedAt },
        { status: 409 },
      );
    }
    if (!isOfferOpenForPrices(linkedOffer.status)) {
      return NextResponse.json(
        { ok: false, error: offerClosedForPricesMessage(linkedOffer.status), latencyMs: Date.now() - startedAt },
        { status: 409 },
      );
    }
  }

  const body = (await req.json().catch(() => null)) as { items?: DealerQuoteInput[] } | null;
  const items = body?.items;
  if (!items || !Array.isArray(items)) {
    return NextResponse.json(
      { ok: false, error: "Invalid body: items[] required", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const normalized = normalizeDealerQuoteRows(items);
  if ("error" in normalized) {
    return NextResponse.json(
      { ok: false, error: normalized.error, latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  // Teklifin bayi satırları olmadan kalmasın: müşteri dosyası boş görünürdü.
  if (linkedOffer && normalized.rows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Teklifte en az 1 bayi fiyatı kalmalı", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const writeRes = await replaceResearchQuotes(supabase, researchId, normalized.rows);
  if (!writeRes.ok) {
    return NextResponse.json(
      { ok: false, error: errorMessage(writeRes.error), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  // Keep the header in sync with the rows: the primary (cheapest) vehicle is
  // what list screens and legacy readers show.
  await syncResearchHeaderFromQuotes(supabase, researchId);

  if (linkedOffer) {
    const offerWrite = await replaceOfferDealerPrices(supabase, linkedOffer.id, normalized.rows);
    const recomputed = offerWrite.ok ? await recomputeOfferAggregates(supabase, linkedOffer.id) : null;
    const offerError = !offerWrite.ok ? offerWrite.error : recomputed && !recomputed.ok ? recomputed.error : "";
    if (offerError) {
      return NextResponse.json(
        {
          ok: false,
          error: `Taslak kaydedildi ama teklif güncellenemedi: ${errorMessage(offerError)}. Tekrar deneyin.`,
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }
  }

  const quotesRes = await supabase
    .from("price_research_dealer_quotes")
    .select("*")
    .eq("research_id", researchId)
    .order("created_at", { ascending: true });

  if (quotesRes.error) {
    return NextResponse.json(
      { ok: false, error: errorMessage(quotesRes.error.message), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    quotes: quotesRes.data ?? [],
    offer: linkedOffer,
    latencyMs: Date.now() - startedAt,
  });
}
