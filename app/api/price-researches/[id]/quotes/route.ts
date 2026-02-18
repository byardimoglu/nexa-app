import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

type QuoteInput = {
  dealer_id: string;
  cash_price?: number | string | null;
  credit_price?: number | string | null;
  credit_amount?: number | string | null;
  credit_term_months?: number | string | null;
  credit_interest_rate?: number | string | null;
  note?: string | null;
  is_selected?: boolean;
};

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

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

function isLockedStatus(status: string): boolean {
  return status.trim().toLowerCase() === "converted";
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id: researchId } = await params;
  const supabase = createSupabaseClient();

  const researchRes = await supabase.from("price_researches").select("id,status").eq("id", researchId).maybeSingle();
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
  if (isLockedStatus(getString(researchRes.data, "status"))) {
    return NextResponse.json(
      { ok: false, error: "Research is locked (converted)", latencyMs: Date.now() - startedAt },
      { status: 409 },
    );
  }

  const body = (await req.json().catch(() => null)) as { items?: QuoteInput[] } | null;
  const items = body?.items;
  if (!items || !Array.isArray(items)) {
    return NextResponse.json(
      { ok: false, error: "Invalid body: items[] required", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  for (const item of items) {
    if (!item || typeof item.dealer_id !== "string" || !item.dealer_id.trim()) {
      return NextResponse.json(
        { ok: false, error: "Invalid item: dealer_id required", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const creditPrice = toNumber(item.credit_price);

    const term = toNumber(item.credit_term_months);
    if (typeof term === "number" && (term < 1 || term > 60)) {
      return NextResponse.json(
        { ok: false, error: "Invalid item: credit_term_months must be 1..60", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const rate = toNumber(item.credit_interest_rate);
    if (typeof rate === "number" && (rate < 0 || rate > 100)) {
      return NextResponse.json(
        { ok: false, error: "Invalid item: credit_interest_rate must be 0..100", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    // If there is no credit price, credit detail fields must be stored as NULL.
    const effectiveCreditPrice = typeof creditPrice === "number" ? creditPrice : null;
    const effectiveCreditAmount = effectiveCreditPrice === null ? null : (toNumber(item.credit_amount) ?? null);
    const effectiveCreditTermMonths =
      effectiveCreditPrice === null ? null : (typeof term === "number" ? Math.trunc(term) : null);
    const effectiveCreditInterestRate = effectiveCreditPrice === null ? null : (typeof rate === "number" ? rate : null);

    const payload = {
      research_id: researchId,
      dealer_id: item.dealer_id.trim(),
      cash_price: toNumber(item.cash_price) ?? null,
      credit_price: effectiveCreditPrice,
      credit_amount: effectiveCreditAmount,
      credit_term_months: effectiveCreditTermMonths,
      credit_interest_rate: effectiveCreditInterestRate,
      note: typeof item.note === "string" ? item.note.trim() : null,
      is_selected: Boolean(item.is_selected),
    };

    const upRes = await supabase
      .from("price_research_dealer_quotes")
      .upsert(payload, { onConflict: "research_id,dealer_id" });

    if (upRes.error) {
      const msg = upRes.error.message;
      return NextResponse.json(
        { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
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
    const msg = quotesRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, quotes: quotesRes.data ?? [], latencyMs: Date.now() - startedAt });
}
