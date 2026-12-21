import { NextResponse } from "next/server";

import { consultancyRateOf } from "@/lib/offers/calc";
import { groupQuoteRows, sumGroupTotals } from "@/lib/offers/groups";
import {
  isMissingConsultancyRateColumn,
  isMissingRowVehicleColumn,
  markCheapestPerVehicle,
  recomputeOfferAggregates,
  rowVehicleMigrationMessage,
  type NormalizedDealerQuote,
} from "@/lib/offers/server";
import { createSupabaseClient } from "@/lib/supabase/client";

type QuoteRow = Record<string, unknown>;

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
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

function isMissingResearchSchema(message: string): boolean {
  const m = message || "";
  return /price_researches|price_research_dealer_quotes|offers\.source_research_id|source_research_id|schema cache/i.test(m);
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/price_researches.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function isMissingOfferDealerPriceNoteColumn(message: string): boolean {
  const m = message || "";
  return (
    m.includes("Could not find the 'note' column") ||
    m.includes('Could not find the "note" column')
  );
}

function offerDealerPriceNoteMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offer_dealer_prices tablosuna note kolonu ekleyin. Supabase SQL Editor'da scripts/sql/offer_dealer_prices_note.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function errorMessage(message: string): string {
  if (isMissingRowVehicleColumn(message)) return rowVehicleMigrationMessage();
  if (isMissingOfferDealerPriceNoteColumn(message)) return offerDealerPriceNoteMigrationMessage();
  if (isMissingResearchSchema(message)) return migrationMessage();
  return message;
}

function isLockedStatus(status: string): boolean {
  return status.trim().toLowerCase() === "converted";
}

/**
 * Turns a draft into a customer-facing offer.
 *
 * Every quote row is copied as-is, vehicle included, so an offer can present
 * several brands/models side by side. Advantage and consultancy are computed
 * per vehicle and summed onto the offer header.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id: researchId } = await params;
  const supabase = createSupabaseClient();

  try {
    const researchRes = await supabase.from("price_researches").select("*").eq("id", researchId).maybeSingle();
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

    const research = researchRes.data as Record<string, unknown>;

    if (isLockedStatus(getString(research, "status"))) {
      return NextResponse.json(
        { ok: false, error: "Research is locked (converted)", latencyMs: Date.now() - startedAt },
        { status: 409 },
      );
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

    const quotes = (quotesRes.data ?? []) as QuoteRow[];
    const headerVehicleId = getString(research, "vehicle_id");
    // Teklif, taslakta belirlenen danışmanlık oranını taşır.
    const consultancyRate = consultancyRateOf(research);
    const hasRateColumn = "consultancy_rate" in research;
    const groups = groupQuoteRows(quotes, headerVehicleId, consultancyRate);
    const totals = sumGroupTotals(groups);

    if (typeof totals.minDealerPrice !== "number" && typeof totals.referencePrice !== "number") {
      return NextResponse.json(
        {
          ok: false,
          error: "Teklife çevirmek için en az 1 satıra fiyat girin",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    const primary = groups[0];
    const offerVehicleId = primary?.vehicleId || headerVehicleId;
    if (!offerVehicleId) {
      return NextResponse.json(
        { ok: false, error: "Teklife çevirmek için en az 1 satırda araç seçin", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const offer_no = await nextOfferNo(supabase);

    const offerInsertPayload: Record<string, unknown> = {
      offer_no,
      customer_id: getString(research, "customer_id"),
      vehicle_id: offerVehicleId,
      vehicle_count: totals.totalVehicleCount || 1,
      status: "sent",

      customer_price: primary?.referencePrice ?? getNumber(research, "reference_price"),
      reference_price: totals.referencePrice ?? null,
      min_dealer_price: totals.minDealerPrice ?? null,
      max_dealer_price: totals.maxDealerPrice ?? null,
      vehicle_advantage: totals.vehicleAdvantage ?? 0,
      total_advantage: totals.totalAdvantage ?? 0,
      consultancy_per_vehicle: totals.consultancyPerVehicle ?? 0,
      consultancy_total: totals.consultancyTotal ?? 0,
      net_total_advantage: totals.netTotalAdvantage ?? 0,

      source_research_id: researchId,
    };
    if (hasRateColumn) offerInsertPayload.consultancy_rate = consultancyRate;

    let offerInsertRes = await supabase
      .from("offers")
      .insert(offerInsertPayload)
      .select("*")
      .single();

    // offers tablosuna oran kolonu henüz eklenmediyse çevirme bloke olmasın:
    // oransız yazılan teklif eski kuralla (%20) hesaplanır.
    if (offerInsertRes.error && isMissingConsultancyRateColumn(offerInsertRes.error.message)) {
      delete offerInsertPayload.consultancy_rate;
      offerInsertRes = await supabase.from("offers").insert(offerInsertPayload).select("*").single();
    }

    if (offerInsertRes.error) {
      return NextResponse.json(
        { ok: false, error: errorMessage(offerInsertRes.error.message), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const offer = offerInsertRes.data;
    const offerId = getString(offer, "id");
    if (!offerId) throw new Error("Offer created but id missing");

    const copied = quotes
      .map((q): NormalizedDealerQuote | null => {
        const dealerId = getString(q, "dealer_id");
        if (!dealerId) return null;

        const cash = getNumber(q, "cash_price");
        const credit = getNumber(q, "credit_price");
        const term = getNumber(q, "credit_term_months");

        return {
          dealer_id: dealerId,
          vehicle_id: getString(q, "vehicle_id") || headerVehicleId || null,
          model_year: getNumber(q, "model_year"),
          vehicle_count: Math.max(1, Math.trunc(getNumber(q, "vehicle_count") ?? 1)),
          reference_price: getNumber(q, "reference_price"),
          cash_price: cash,
          credit_price: credit,
          credit_amount: credit === null ? null : getNumber(q, "credit_amount"),
          credit_term_months: credit === null || term === null ? null : Math.trunc(term),
          credit_interest_rate: credit === null ? null : getNumber(q, "credit_interest_rate"),
          note: getString(q, "note") || null,
          is_selected: false,
          dealer_price: cash ?? credit,
        };
      })
      .filter((x): x is NormalizedDealerQuote => x !== null);

    // The cheapest dealer of EVERY vehicle is the recommended one.
    const pricesPayload = markCheapestPerVehicle(copied).map((row) => ({
      ...row,
      offer_id: offerId,
    }));

    if (pricesPayload.length > 0) {
      const pricesInsertRes = await supabase.from("offer_dealer_prices").insert(pricesPayload);
      if (pricesInsertRes.error) {
        await supabase.from("offer_dealer_prices").delete().eq("offer_id", offerId);
        await supabase.from("offers").delete().eq("id", offerId);

        return NextResponse.json(
          { ok: false, error: errorMessage(pricesInsertRes.error.message), latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
    }

    // Rows are the source of truth; refresh the cached header numbers from them.
    const recomputed = await recomputeOfferAggregates(supabase, offerId);

    const researchUpdateRes = await supabase
      .from("price_researches")
      .update({ status: "converted" })
      .eq("id", researchId);

    return NextResponse.json({
      ok: true,
      offer: recomputed.ok ? recomputed.data.offer : offer,
      offerId,
      offerNo: offer_no,
      warning: researchUpdateRes.error?.message ?? (recomputed.ok ? undefined : recomputed.error),
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
