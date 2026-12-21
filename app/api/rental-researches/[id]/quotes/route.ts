import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  getString,
  isConvertedStatus,
  normalizeRentalRows,
  rentalErrorMessage,
  type RentalRowInput,
} from "@/lib/rental/server";

/**
 * Replaces the whole row set of a draft.
 * Rows carry their own vehicle and conditions and have no natural key, so the
 * simplest consistent write is delete-then-insert inside one request.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id: researchId } = await params;
  const supabase = createSupabaseClient();

  const researchRes = await supabase
    .from("rental_researches")
    .select("id,status")
    .eq("id", researchId)
    .maybeSingle();

  if (researchRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(researchRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
  if (!researchRes.data) {
    return NextResponse.json(
      { ok: false, error: "Taslak bulunamadı", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }
  if (isConvertedStatus(getString(researchRes.data, "status"))) {
    return NextResponse.json(
      {
        ok: false,
        error: "Taslak teklife çevrildiği için kilitli",
        latencyMs: Date.now() - startedAt,
      },
      { status: 409 },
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
    .from("rental_research_company_quotes")
    .delete()
    .eq("research_id", researchId);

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
      .from("rental_research_company_quotes")
      .insert(normalized.rows.map((r) => ({ ...r, research_id: researchId })));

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

  const quotesRes = await supabase
    .from("rental_research_company_quotes")
    .select("*")
    .eq("research_id", researchId)
    .order("created_at", { ascending: true });

  if (quotesRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(quotesRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    quotes: quotesRes.data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}
