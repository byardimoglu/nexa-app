import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  RENTAL_RESEARCH_STATUSES,
  getString,
  isConvertedStatus,
  rentalErrorMessage,
} from "@/lib/rental/server";

type Supabase = ReturnType<typeof createSupabaseClient>;

async function hasOfferForResearch(supabase: Supabase, researchId: string): Promise<boolean> {
  const res = await supabase
    .from("rental_offers")
    .select("id")
    .eq("source_research_id", researchId)
    .limit(1)
    .maybeSingle();
  return !res.error && Boolean(res.data);
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const researchRes = await supabase
    .from("rental_researches")
    .select("*")
    .eq("id", id)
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

  const hasLinkedOffer = await hasOfferForResearch(supabase, id);

  if (isConvertedStatus(getString(researchRes.data, "status")) && !hasLinkedOffer) {
    // Best-effort heal so a draft whose offer was deleted becomes editable again.
    try {
      await supabase
        .from("rental_researches")
        .update({ status: "draft" })
        .eq("id", id)
        .eq("status", "converted");
      (researchRes.data as Record<string, unknown>).status = "draft";
    } catch {
      // ignore
    }
  }

  const customerId = getString(researchRes.data, "customer_id");

  const [customerRes, quotesRes] = await Promise.all([
    customerId
      ? supabase.from("customers").select("*").eq("id", customerId).maybeSingle()
      : Promise.resolve({ data: null, error: null } as {
          data: unknown | null;
          error: { message: string } | null;
        }),
    supabase
      .from("rental_research_company_quotes")
      .select("*")
      .eq("research_id", id)
      .order("created_at", { ascending: true }),
  ]);

  if (customerRes.error) {
    return NextResponse.json(
      { ok: false, error: customerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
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

  const quotes = (quotesRes.data ?? []) as Array<Record<string, unknown>>;

  const companyIds = Array.from(
    new Set(quotes.map((q) => getString(q, "company_id")).filter(Boolean)),
  );
  const vehicleIds = Array.from(
    new Set(quotes.map((q) => getString(q, "vehicle_id")).filter(Boolean)),
  );

  let companies: unknown[] = [];
  if (companyIds.length) {
    const companiesRes = await supabase.from("customers").select("*").in("id", companyIds);
    if (companiesRes.error) {
      return NextResponse.json(
        { ok: false, error: companiesRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    companies = companiesRes.data ?? [];
  }

  let vehicles: unknown[] = [];
  if (vehicleIds.length) {
    const vehiclesRes = await supabase.from("vehicles").select("*").in("id", vehicleIds);
    if (vehiclesRes.error) {
      return NextResponse.json(
        { ok: false, error: vehiclesRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    vehicles = vehiclesRes.data ?? [];
  }

  return NextResponse.json({
    ok: true,
    research: researchRes.data,
    customer: customerRes.data ?? null,
    quotes,
    companies,
    vehicles,
    locked: isConvertedStatus(getString(researchRes.data, "status")) && hasLinkedOffer,
    latencyMs: Date.now() - startedAt,
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const existingRes = await supabase
    .from("rental_researches")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (existingRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(existingRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
  if (!existingRes.data) {
    return NextResponse.json(
      { ok: false, error: "Taslak bulunamadı", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  if (
    isConvertedStatus(getString(existingRes.data, "status")) &&
    (await hasOfferForResearch(supabase, id))
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "Taslak teklife çevrildiği için kilitli",
        latencyMs: Date.now() - startedAt,
      },
      { status: 409 },
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const updatePayload: Record<string, unknown> = {};

  if (typeof body.customer_id === "string") updatePayload.customer_id = body.customer_id.trim();

  if (typeof body.note === "string") updatePayload.note = body.note.trim();
  if (body.note === null) updatePayload.note = null;

  if (typeof body.status === "string") {
    const next = body.status.trim();
    if (next) {
      if (!RENTAL_RESEARCH_STATUSES.has(next)) {
        return NextResponse.json(
          { ok: false, error: "Geçersiz durum", latencyMs: Date.now() - startedAt },
          { status: 400 },
        );
      }
      updatePayload.status = next;
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json({
      ok: true,
      research: existingRes.data,
      latencyMs: Date.now() - startedAt,
    });
  }

  const updateRes = await supabase
    .from("rental_researches")
    .update(updatePayload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (updateRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(updateRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    research: updateRes.data ?? existingRes.data,
    latencyMs: Date.now() - startedAt,
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const existingRes = await supabase
    .from("rental_researches")
    .select("id,status")
    .eq("id", id)
    .maybeSingle();

  if (existingRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(existingRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
  if (!existingRes.data) {
    return NextResponse.json(
      { ok: false, error: "Taslak bulunamadı", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  if (isConvertedStatus(getString(existingRes.data, "status"))) {
    if (await hasOfferForResearch(supabase, id)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Taslak teklife çevrildiği için silinemez",
          latencyMs: Date.now() - startedAt,
        },
        { status: 409 },
      );
    }

    await supabase
      .from("rental_researches")
      .update({ status: "draft" })
      .eq("id", id)
      .eq("status", "converted");
  }

  const delQuotesRes = await supabase
    .from("rental_research_company_quotes")
    .delete()
    .eq("research_id", id);

  if (delQuotesRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(delQuotesRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const delRes = await supabase.from("rental_researches").delete().eq("id", id);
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

  return NextResponse.json({ ok: true, latencyMs: Date.now() - startedAt });
}
