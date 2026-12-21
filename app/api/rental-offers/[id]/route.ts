import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  RENTAL_OFFER_STATUSES,
  getString,
  isIsoDate,
  rentalErrorMessage,
  syncSelectedMonthlyPrice,
  todayInIstanbulYYYYMMDD,
} from "@/lib/rental/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const offerRes = await supabase.from("rental_offers").select("*").eq("id", id).maybeSingle();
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

  const offer = offerRes.data as Record<string, unknown>;
  const customerId = getString(offer, "customer_id");

  const [customerRes, pricesRes] = await Promise.all([
    customerId
      ? supabase.from("customers").select("*").eq("id", customerId).maybeSingle()
      : Promise.resolve({ data: null, error: null } as {
          data: unknown | null;
          error: { message: string } | null;
        }),
    supabase
      .from("rental_offer_company_prices")
      .select("*")
      .eq("offer_id", id)
      .order("created_at", { ascending: true }),
  ]);

  if (customerRes.error) {
    return NextResponse.json(
      { ok: false, error: customerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (pricesRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(pricesRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const companyPrices = (pricesRes.data ?? []) as Array<Record<string, unknown>>;

  const companyIds = Array.from(
    new Set(companyPrices.map((p) => getString(p, "company_id")).filter(Boolean)),
  );
  const vehicleIds = Array.from(
    new Set(companyPrices.map((p) => getString(p, "vehicle_id")).filter(Boolean)),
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
    offer,
    customer: customerRes.data ?? null,
    companyPrices,
    companies,
    vehicles,
    latencyMs: Date.now() - startedAt,
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const beforeRes = await supabase
    .from("rental_offers")
    .select("id,status,approved_date")
    .eq("id", id)
    .maybeSingle();

  if (beforeRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(beforeRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
  if (!beforeRes.data) {
    return NextResponse.json(
      { ok: false, error: "Teklif bulunamadı", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const prevStatus = getString(beforeRes.data, "status");
  const prevApprovedDate = getString(beforeRes.data, "approved_date");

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

  if (typeof body.status === "string" && body.status.trim()) {
    const next = body.status.trim();
    if (!RENTAL_OFFER_STATUSES.has(next)) {
      return NextResponse.json(
        { ok: false, error: "Geçersiz durum", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    updatePayload.status = next;
  }

  for (const key of ["offer_date", "approved_date"] as const) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
    const raw = body[key];
    if (raw === null) {
      updatePayload[key] = null;
      continue;
    }
    if (typeof raw !== "string") {
      return NextResponse.json(
        { ok: false, error: "Tarih değeri geçersiz", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    const v = raw.trim();
    if (!v) {
      updatePayload[key] = null;
    } else if (!isIsoDate(v)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Tarih formatı geçersiz. Beklenen: YYYY-MM-DD",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    } else {
      updatePayload[key] = v;
    }
  }

  // Stamp the approval date the first time an offer is approved.
  if (
    !Object.prototype.hasOwnProperty.call(body, "approved_date") &&
    updatePayload.status === "approved" &&
    prevStatus !== "approved" &&
    !prevApprovedDate
  ) {
    updatePayload.approved_date = todayInIstanbulYYYYMMDD();
  }

  if (Object.keys(updatePayload).length > 0) {
    const updateRes = await supabase.from("rental_offers").update(updatePayload).eq("id", id);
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
  }

  const sync = await syncSelectedMonthlyPrice(supabase, id);
  if (sync.error) {
    return NextResponse.json(
      { ok: false, error: sync.error, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const offerRes = await supabase.from("rental_offers").select("*").eq("id", id).maybeSingle();
  if (offerRes.error) {
    return NextResponse.json(
      { ok: false, error: offerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    offer: offerRes.data,
    latencyMs: Date.now() - startedAt,
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const offerRes = await supabase
    .from("rental_offers")
    .select("id,source_research_id")
    .eq("id", id)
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

  const sourceResearchId = getString(offerRes.data, "source_research_id");

  const delPricesRes = await supabase
    .from("rental_offer_company_prices")
    .delete()
    .eq("offer_id", id);

  if (delPricesRes.error) {
    return NextResponse.json(
      { ok: false, error: delPricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const delOfferRes = await supabase.from("rental_offers").delete().eq("id", id);
  if (delOfferRes.error) {
    return NextResponse.json(
      { ok: false, error: delOfferRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (sourceResearchId) {
    const healRes = await supabase
      .from("rental_researches")
      .update({ status: "draft" })
      .eq("id", sourceResearchId)
      .eq("status", "converted");

    if (healRes.error) {
      return NextResponse.json({
        ok: true,
        warning: healRes.error.message,
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  return NextResponse.json({ ok: true, latencyMs: Date.now() - startedAt });
}
