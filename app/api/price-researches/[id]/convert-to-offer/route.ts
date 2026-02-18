import { NextResponse } from "next/server";

import { calcOffer } from "@/lib/offers/calc";
import { createSupabaseClient } from "@/lib/supabase/client";

type ResearchRow = Record<string, unknown>;

type QuoteRow = Record<string, unknown>;

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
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

function isLockedStatus(status: string): boolean {
  return status.trim().toLowerCase() === "converted";
}

function deriveDealerPrice(q: QuoteRow): number | null {
  const cash = toNumber((q as any).cash_price);
  if (typeof cash === "number") return cash;
  const credit = toNumber((q as any).credit_price);
  if (typeof credit === "number") return credit;
  return null;
}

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
      const msg = researchRes.error.message;
      return NextResponse.json(
        { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    if (!researchRes.data) {
      return NextResponse.json(
        { ok: false, error: "Research not found", latencyMs: Date.now() - startedAt },
        { status: 404 },
      );
    }

    const currentStatus = getString(researchRes.data, "status");
    if (isLockedStatus(currentStatus)) {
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
      const msg = quotesRes.error.message;
      return NextResponse.json(
        { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const research = researchRes.data as ResearchRow;
    const quotes = (quotesRes.data ?? []) as QuoteRow[];

    const vehicleCount = toNumber((research as any).vehicle_count) ?? null;
    const customerPrice = toNumber((research as any).reference_price) ?? null;

    const derivedPrices = quotes
      .map((q) => deriveDealerPrice(q))
      .filter((p): p is number => typeof p === "number" && Number.isFinite(p));

    const calc = calcOffer({ vehicleCount, customerPrice, dealerPrices: derivedPrices });

    if (typeof calc.referencePrice !== "number") {
      return NextResponse.json(
        { ok: false, error: "Araştırmada referans fiyat veya en az 1 bayi fiyatı olmalı", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const offer_no = await nextOfferNo(supabase);

    const offerInsertPayload: Record<string, unknown> = {
      offer_no,
      customer_id: getString(research, "customer_id"),
      vehicle_id: getString(research, "vehicle_id"),
      vehicle_count: typeof vehicleCount === "number" ? vehicleCount : 1,
      status: "sent",

      customer_price: customerPrice,
      reference_price: calc.referencePrice,
      min_dealer_price: calc.minDealerPrice ?? calc.referencePrice,
      max_dealer_price: calc.maxDealerPrice ?? calc.referencePrice,
      vehicle_advantage: calc.vehicleAdvantage ?? 0,
      total_advantage: calc.totalAdvantage ?? 0,
      consultancy_per_vehicle: calc.consultancyPerVehicle ?? 0,
      consultancy_total: calc.consultancyTotal ?? 0,
      net_total_advantage: calc.netTotalAdvantage ?? 0,

      source_research_id: researchId,
    };

    const offerInsertRes = await supabase
      .from("offers")
      .insert(offerInsertPayload)
      .select("*")
      .single();

    if (offerInsertRes.error) {
      const msg = offerInsertRes.error.message;
      return NextResponse.json(
        { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const offer = offerInsertRes.data;
    const offerId = getString(offer, "id");
    if (!offerId) throw new Error("Offer created but id missing");

    if (quotes.length > 0) {
      const pricesPayload = quotes
        .map((q) => {
          const dealerId = getString(q, "dealer_id");
          if (!dealerId) return null;
          const cash = toNumber((q as any).cash_price) ?? null;
          const credit = toNumber((q as any).credit_price) ?? null;
          const derived = typeof cash === "number" ? cash : typeof credit === "number" ? credit : null;

          const creditAmount = credit === null ? null : (toNumber((q as any).credit_amount) ?? null);
          const creditTerm =
            credit === null
              ? null
              : (typeof toNumber((q as any).credit_term_months) === "number"
                  ? Math.trunc(toNumber((q as any).credit_term_months) as number)
                  : null);
          const creditRate = credit === null ? null : (toNumber((q as any).credit_interest_rate) ?? null);

          return {
            offer_id: offerId,
            dealer_id: dealerId,
            dealer_price: derived,
            cash_price: cash,
            credit_price: credit,
            credit_amount: creditAmount,
            credit_term_months: creditTerm,
            credit_interest_rate: creditRate,
            is_selected: false,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (pricesPayload.length > 0) {
        const pricesInsertRes = await supabase.from("offer_dealer_prices").insert(pricesPayload);
        if (pricesInsertRes.error) {
          await supabase.from("offer_dealer_prices").delete().eq("offer_id", offerId);
          await supabase.from("offers").delete().eq("id", offerId);

          const msg = pricesInsertRes.error.message;
          return NextResponse.json(
            { ok: false, error: msg, latencyMs: Date.now() - startedAt },
            { status: 500 },
          );
        }
      }
    }

    const researchUpdateRes = await supabase
      .from("price_researches")
      .update({ status: "converted" })
      .eq("id", researchId);

    if (researchUpdateRes.error) {
      // Offer exists; research remains unlocked. Return success but include warning.
      return NextResponse.json({
        ok: true,
        offer,
        offerId,
        offerNo: offer_no,
        warning: researchUpdateRes.error.message,
        latencyMs: Date.now() - startedAt,
      });
    }

    return NextResponse.json({
      ok: true,
      offer,
      offerId,
      offerNo: offer_no,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
