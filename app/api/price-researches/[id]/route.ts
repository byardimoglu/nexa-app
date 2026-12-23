import { NextResponse } from "next/server";

import { isValidConsultancyRate } from "@/lib/offers/calc";
import {
  consultancyRateMigrationMessage,
  fetchLinkedOffer,
  fetchRowVehicles,
  isMissingConsultancyRateColumn,
  isOfferOpenForPrices,
  type LinkedOffer,
} from "@/lib/offers/server";
import { createSupabaseClient } from "@/lib/supabase/client";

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

function isMissingResearchSchema(message: string): boolean {
  const m = message || "";
  return /price_researches|price_research_dealer_quotes|schema cache/i.test(m);
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/price_researches.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function isConvertedStatus(status: string): boolean {
  return status.trim().toLowerCase() === "converted";
}

const allowedStatuses = new Set(["draft", "in_progress", "completed", "converted"]);

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const researchRes = await supabase.from("price_researches").select("*").eq("id", id).maybeSingle();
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

  let linkedOffer: LinkedOffer | null = null;
  try {
    linkedOffer = await fetchLinkedOffer(supabase, id);
  } catch {
    // ignore
  }
  const hasLinkedOffer = linkedOffer !== null;

  const currentStatus = getString(researchRes.data, "status");
  if (isConvertedStatus(currentStatus) && !hasLinkedOffer) {
    // Best-effort heal.
    try {
      await supabase
        .from("price_researches")
        .update({ status: "draft" })
        .eq("id", id)
        .eq("status", "converted");
      (researchRes.data as any).status = "draft";
    } catch {
      // ignore
    }
  }

  const customerId = getString(researchRes.data, "customer_id");
  const vehicleId = getString(researchRes.data, "vehicle_id");

  const [customerRes, vehicleRes, quotesRes] = await Promise.all([
    customerId
      ? supabase.from("customers").select("*").eq("id", customerId).maybeSingle()
      : Promise.resolve({ data: null, error: null } as { data: unknown | null; error: { message: string } | null }),
    vehicleId
      ? supabase.from("vehicles").select("*").eq("id", vehicleId).maybeSingle()
      : Promise.resolve({ data: null, error: null } as { data: unknown | null; error: { message: string } | null }),
    supabase
      .from("price_research_dealer_quotes")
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

  if (vehicleRes.error) {
    return NextResponse.json(
      { ok: false, error: vehicleRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (quotesRes.error) {
    const msg = quotesRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const locked = isConvertedStatus(getString(researchRes.data, "status")) && hasLinkedOffer;

  // Çevrildikten sonra teklif esas kayıttır: teklif ekranında değiştirilen
  // fiyatlar taslakta da görünsün ve "Teklifi güncelle" onları ezmesin diye
  // satırlar teklifin güncel bayi fiyatlarından okunur.
  let quoteRows = (quotesRes.data ?? []) as Array<Record<string, unknown>>;
  if (locked && linkedOffer) {
    const offerRowsRes = await supabase
      .from("offer_dealer_prices")
      .select("*")
      .eq("offer_id", linkedOffer.id)
      .order("created_at", { ascending: true });
    const offerRows = (offerRowsRes.data ?? []) as Array<Record<string, unknown>>;
    if (!offerRowsRes.error && offerRows.length) {
      // Araç bilgisi satıra taşınmadan önce yazılmış eski satırlar başlıktaki aracı alır.
      quoteRows = offerRows.map((row) =>
        getString(row, "vehicle_id") || !vehicleId ? row : { ...row, vehicle_id: vehicleId },
      );
    }
  }

  const dealerIds = Array.from(
    new Set(quoteRows.map((q) => getString(q, "dealer_id")).filter(Boolean)),
  );

  let dealers: unknown[] = [];
  if (dealerIds.length) {
    const dealersRes = await supabase.from("dealers").select("*").in("id", dealerIds);
    if (dealersRes.error) {
      return NextResponse.json(
        { ok: false, error: dealersRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    dealers = dealersRes.data ?? [];
  }

  // Each quote row carries its own vehicle, so a draft can cover several
  // different brands/models at once.
  const rowVehiclesRes = await fetchRowVehicles(supabase, quoteRows, vehicleId);
  if (!rowVehiclesRes.ok) {
    return NextResponse.json(
      { ok: false, error: rowVehiclesRes.error, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    research: researchRes.data,
    customer: customerRes.data ?? null,
    vehicle: vehicleRes.data ?? null,
    quotes: quoteRows,
    vehicles: rowVehiclesRes.vehicles,
    dealers,
    locked,
    offer: linkedOffer,
    // Kilitli taslağa yine de bayi fiyatı eklenebilir mi (teklif Taslak / Gönderildi)?
    offerOpen: locked && linkedOffer !== null && isOfferOpenForPrices(linkedOffer.status),
    latencyMs: Date.now() - startedAt,
  });
}

async function hasOfferForResearch(supabase: ReturnType<typeof createSupabaseClient>, researchId: string): Promise<boolean> {
  const res = await supabase
    .from("offers")
    .select("id")
    .eq("source_research_id", researchId)
    .limit(1)
    .maybeSingle();
  return !res.error && Boolean(res.data);
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const existingRes = await supabase.from("price_researches").select("*").eq("id", id).maybeSingle();
  if (existingRes.error) {
    const msg = existingRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!existingRes.data) {
    return NextResponse.json(
      { ok: false, error: "Research not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const currentStatus = getString(existingRes.data, "status");
  if (isConvertedStatus(currentStatus) && (await hasOfferForResearch(supabase, id))) {
    return NextResponse.json(
      { ok: false, error: "Research is locked (converted)", latencyMs: Date.now() - startedAt },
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
  // Vehicles live on the quote rows now; the header only mirrors the primary one.
  if (typeof body.vehicle_id === "string") {
    updatePayload.vehicle_id = body.vehicle_id.trim() || null;
  }
  if (body.vehicle_id === null) updatePayload.vehicle_id = null;

  const vehicleCount = toNumber(body.vehicle_count);
  if (typeof vehicleCount === "number") updatePayload.vehicle_count = Math.max(1, Math.trunc(vehicleCount));

  const ref = toNumber(body.reference_price);
  if (typeof ref === "number") updatePayload.reference_price = ref;
  if (body.reference_price === null) updatePayload.reference_price = null;

  const modelYear = toNumber((body as any).model_year);
  if (typeof modelYear === "number") updatePayload.model_year = Math.trunc(modelYear);
  if ((body as any).model_year === null) updatePayload.model_year = null;

  // Danışmanlık oranı yüzde olarak tutulur (40 = avantajın %40'ı).
  if (body.consultancy_rate !== undefined) {
    const rate = toNumber(body.consultancy_rate);
    if (rate === undefined || !isValidConsultancyRate(rate)) {
      return NextResponse.json(
        { ok: false, error: "Danışmanlık oranı 0 ile 100 arasında olmalı", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    updatePayload.consultancy_rate = Math.round(rate * 100) / 100;
  }

  if (typeof body.note === "string") updatePayload.note = body.note.trim();
  if (body.note === null) updatePayload.note = null;

  if (typeof body.status === "string") {
    const next = body.status.trim();
    if (!next) {
      // ignore
    } else if (!allowedStatuses.has(next)) {
      return NextResponse.json(
        { ok: false, error: "Invalid status", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    } else {
      updatePayload.status = next;
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json({ ok: true, research: existingRes.data, latencyMs: Date.now() - startedAt });
  }

  const updateRes = await supabase
    .from("price_researches")
    .update(updatePayload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (updateRes.error) {
    const msg = updateRes.error.message;
    const error = isMissingConsultancyRateColumn(msg)
      ? consultancyRateMigrationMessage()
      : isMissingResearchSchema(msg)
        ? migrationMessage()
        : msg;
    return NextResponse.json({ ok: false, error, latencyMs: Date.now() - startedAt }, { status: 500 });
  }

  return NextResponse.json({ ok: true, research: updateRes.data ?? existingRes.data, latencyMs: Date.now() - startedAt });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const existingRes = await supabase.from("price_researches").select("id,status").eq("id", id).maybeSingle();
  if (existingRes.error) {
    const msg = existingRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!existingRes.data) {
    return NextResponse.json(
      { ok: false, error: "Research not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  if (isConvertedStatus(getString(existingRes.data, "status"))) {
    // Only lock if there is still a linked offer.
    if (await hasOfferForResearch(supabase, id)) {
      return NextResponse.json(
        { ok: false, error: "Research is locked (converted)", latencyMs: Date.now() - startedAt },
        { status: 409 },
      );
    }

    // Heal converted -> draft (best-effort) so UI reflects reality.
    await supabase.from("price_researches").update({ status: "draft" }).eq("id", id).eq("status", "converted");
  }

  const delQuotesRes = await supabase.from("price_research_dealer_quotes").delete().eq("research_id", id);
  if (delQuotesRes.error) {
    const msg = delQuotesRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const delResearchRes = await supabase.from("price_researches").delete().eq("id", id);
  if (delResearchRes.error) {
    const msg = delResearchRes.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, latencyMs: Date.now() - startedAt });
}
