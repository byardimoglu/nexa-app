import { NextResponse } from "next/server";

import {
  isMissingRowVehicleColumn,
  normalizeDealerQuoteRows,
  rowVehicleMigrationMessage,
  syncResearchHeaderFromQuotes,
  type DealerQuoteInput,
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
  if (isLockedStatus(getString(researchRes.data, "status"))) {
    return NextResponse.json(
      { ok: false, error: "Research is locked (converted)", latencyMs: Date.now() - startedAt },
      { status: 409 },
    );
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

  const delRes = await supabase
    .from("price_research_dealer_quotes")
    .delete()
    .eq("research_id", researchId);

  if (delRes.error) {
    return NextResponse.json(
      { ok: false, error: errorMessage(delRes.error.message), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (normalized.rows.length > 0) {
    const insertRes = await supabase.from("price_research_dealer_quotes").insert(
      normalized.rows.map((row) => {
        // Drafts keep cash and credit separately; there is no single-price column.
        const { dealer_price, ...quote } = row;
        void dealer_price;
        return { ...quote, research_id: researchId };
      }),
    );

    if (insertRes.error) {
      return NextResponse.json(
        { ok: false, error: errorMessage(insertRes.error.message), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
  }

  // Keep the header in sync with the rows: the primary (cheapest) vehicle is
  // what list screens and legacy readers show.
  await syncResearchHeaderFromQuotes(supabase, researchId);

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
    latencyMs: Date.now() - startedAt,
  });
}
