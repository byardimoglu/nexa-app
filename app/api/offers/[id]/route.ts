import { NextResponse } from "next/server";

import { calcOffer } from "@/lib/offers/calc";
import { createSupabaseClient } from "@/lib/supabase/client";

function getString(row: unknown, key: string): string | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : null;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const offerRes = await supabase.from("offers").select("*").eq("id", id).maybeSingle();
  if (offerRes.error) {
    return NextResponse.json(
      { ok: false, error: offerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!offerRes.data) {
    return NextResponse.json(
      { ok: false, error: "Offer not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const customerId = getString(offerRes.data, "customer_id");
  const vehicleId = getString(offerRes.data, "vehicle_id");

  const [customerRes, vehicleRes] = await Promise.all([
    customerId
      ? supabase.from("customers").select("*").eq("id", customerId).maybeSingle()
      : Promise.resolve({ data: null, error: null } as {
          data: unknown | null;
          error: { message: string } | null;
        }),
    vehicleId
      ? supabase.from("vehicles").select("*").eq("id", vehicleId).maybeSingle()
      : Promise.resolve({ data: null, error: null } as {
          data: unknown | null;
          error: { message: string } | null;
        }),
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

  const pricesRes = await supabase
    .from("offer_dealer_prices")
    .select("*")
    .eq("offer_id", id)
    .order("created_at", { ascending: true });

  if (pricesRes.error) {
    return NextResponse.json(
      { ok: false, error: pricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const dealerIds = Array.from(
    new Set(
      (pricesRes.data ?? [])
        .map((p) => getString(p, "dealer_id"))
        .filter((v): v is string => Boolean(v)),
    ),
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

  return NextResponse.json({
    ok: true,
    offer: offerRes.data,
    customer: customerRes.data ?? null,
    vehicle: vehicleRes.data ?? null,
    offerDealerPrices: pricesRes.data ?? [],
    dealers,
    latencyMs: Date.now() - startedAt,
  });
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function isSchemaMissingConsultancyOverrideColumn(message: string): boolean {
  const m = message || "";
  return (
    m.includes("Could not find the 'consultancy_total_override' column") ||
    m.includes('Could not find the "consultancy_total_override" column')
  );
}

function isOffersStatusCheckConstraintViolation(message: string): boolean {
  const m = message || "";
  return m.includes("offers_status_check") && m.toLowerCase().includes("check constraint");
}

function consultancyOverrideMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offers tablosuna consultancy_total_override kolonu ekleyin. Supabase SQL Editor'da scripts/sql/offers_consultancy_total_override.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function offersStatusMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offers.status alanı 'rejected' değerini kabul etmiyor. Supabase SQL Editor'da scripts/sql/offers_status_add_rejected.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function isSchemaMissingApprovedDateColumn(message: string): boolean {
  const m = message || "";
  return (
    m.includes("Could not find the 'approved_date' column") ||
    m.includes('Could not find the "approved_date" column')
  );
}

function isSchemaMissingOfferDateColumn(message: string): boolean {
  const m = message || "";
  return (
    m.includes("Could not find the 'offer_date' column") ||
    m.includes('Could not find the "offer_date" column')
  );
}

function approvedDateMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offers tablosuna approved_date kolonu ekleyin. Supabase SQL Editor'da scripts/sql/offers_approved_date.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function offerDateMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offers tablosuna offer_date (date) kolonu ekleyin ve tekrar deneyin.";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function todayInIstanbulYYYYMMDD(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? String(now.getFullYear());
  const month = parts.find((p) => p.type === "month")?.value ?? pad2(now.getMonth() + 1);
  const day = parts.find((p) => p.type === "day")?.value ?? pad2(now.getDate());
  return `${year}-${month}-${day}`;
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const beforeRes = await supabase
    .from("offers")
    .select("id,status,approved_date")
    .eq("id", id)
    .maybeSingle();

  if (beforeRes.error) {
    if (isSchemaMissingApprovedDateColumn(beforeRes.error.message)) {
      return NextResponse.json(
        { ok: false, error: approvedDateMigrationMessage(), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    return NextResponse.json(
      { ok: false, error: beforeRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!beforeRes.data) {
    return NextResponse.json(
      { ok: false, error: "Offer not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const prevStatus = typeof (beforeRes.data as any).status === "string" ? String((beforeRes.data as any).status) : "";
  const prevApprovedDate = typeof (beforeRes.data as any).approved_date === "string" ? String((beforeRes.data as any).approved_date) : "";

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const updatePayload: Record<string, unknown> = {};

  if (typeof body.customer_id === "string") updatePayload.customer_id = body.customer_id.trim();
  if (typeof body.vehicle_id === "string") updatePayload.vehicle_id = body.vehicle_id.trim();
  if (typeof body.vehicle_count === "number" && Number.isFinite(body.vehicle_count)) {
    updatePayload.vehicle_count = Math.trunc(body.vehicle_count);
  }

  // Keep previous semantics: UI sends reference_price as customer_price.
  const customerPrice = toNumber(body.customer_price ?? body.reference_price);
  if (typeof customerPrice === "number") updatePayload.customer_price = customerPrice;
  if (body.customer_price === null || body.reference_price === null) updatePayload.customer_price = null;

  if (typeof body.status === "string" && body.status.trim()) updatePayload.status = body.status.trim();

  if (Object.prototype.hasOwnProperty.call(body, "offer_date")) {
    const raw = (body as any).offer_date;
    if (raw === null) {
      updatePayload.offer_date = null;
    } else if (typeof raw === "string") {
      const v = raw.trim();
      if (!v) {
        updatePayload.offer_date = null;
      } else if (!isIsoDate(v)) {
        return NextResponse.json(
          { ok: false, error: "Teklif tarihi formatı geçersiz. Beklenen: YYYY-MM-DD", latencyMs: Date.now() - startedAt },
          { status: 400 },
        );
      } else {
        updatePayload.offer_date = v;
      }
    } else {
      return NextResponse.json(
        { ok: false, error: "Teklif tarihi geçersiz", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "approved_date")) {
    const raw = (body as any).approved_date;
    if (raw === null) {
      updatePayload.approved_date = null;
    } else if (typeof raw === "string") {
      const v = raw.trim();
      if (!v) {
        updatePayload.approved_date = null;
      } else if (!isIsoDate(v)) {
        return NextResponse.json(
          { ok: false, error: "Onay tarihi formatı geçersiz. Beklenen: YYYY-MM-DD", latencyMs: Date.now() - startedAt },
          { status: 400 },
        );
      } else {
        updatePayload.approved_date = v;
      }
    } else {
      return NextResponse.json(
        { ok: false, error: "Onay tarihi geçersiz", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
  } else {
    const nextStatus = typeof updatePayload.status === "string" ? String(updatePayload.status) : "";
    if (nextStatus === "approved" && prevStatus !== "approved" && !prevApprovedDate) {
      updatePayload.approved_date = todayInIstanbulYYYYMMDD();
    }
  }

  const consultancyOverride = toNumber((body as any).consultancy_total_override);
  if (typeof consultancyOverride === "number") {
    updatePayload.consultancy_total_override = Math.max(0, Math.round(consultancyOverride));
  }
  if ((body as any).consultancy_total_override === null) updatePayload.consultancy_total_override = null;

  if (Object.keys(updatePayload).length > 0) {
    const updateRes = await supabase
      .from("offers")
      .update(updatePayload)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (updateRes.error) {
      if (isSchemaMissingConsultancyOverrideColumn(updateRes.error.message)) {
        return NextResponse.json(
          { ok: false, error: consultancyOverrideMigrationMessage(), latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
      if (isSchemaMissingApprovedDateColumn(updateRes.error.message)) {
        return NextResponse.json(
          { ok: false, error: approvedDateMigrationMessage(), latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
      if (isSchemaMissingOfferDateColumn(updateRes.error.message)) {
        return NextResponse.json(
          { ok: false, error: offerDateMigrationMessage(), latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
      if (isOffersStatusCheckConstraintViolation(updateRes.error.message)) {
        return NextResponse.json(
          { ok: false, error: offersStatusMigrationMessage(), latencyMs: Date.now() - startedAt },
          { status: 500 },
        );
      }
      return NextResponse.json(
        { ok: false, error: updateRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
  }

  const offerRes = await supabase.from("offers").select("*").eq("id", id).maybeSingle();
  if (offerRes.error) {
    return NextResponse.json(
      { ok: false, error: offerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
  if (!offerRes.data) {
    return NextResponse.json(
      { ok: false, error: "Offer not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const pricesRes = await supabase
    .from("offer_dealer_prices")
    .select("*")
    .eq("offer_id", id);

  if (pricesRes.error) {
    return NextResponse.json(
      { ok: false, error: pricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const calc = calcOffer({
    vehicleCount:
      typeof offerRes.data.vehicle_count === "number" ? offerRes.data.vehicle_count : null,
    customerPrice:
      typeof offerRes.data.customer_price === "number" ? offerRes.data.customer_price : null,
    dealerPrices: (pricesRes.data ?? []).map((r) => (r as any).dealer_price),
    consultancyTotalOverride:
      typeof (offerRes.data as any).consultancy_total_override === "number"
        ? (offerRes.data as any).consultancy_total_override
        : null,
  });

  const computedPayload: Record<string, unknown> = {
    reference_price: calc.referencePrice ?? null,
    min_dealer_price: calc.minDealerPrice ?? null,
    max_dealer_price: calc.maxDealerPrice ?? null,
    vehicle_advantage: calc.vehicleAdvantage ?? null,
    total_advantage: calc.totalAdvantage ?? null,
    consultancy_per_vehicle: calc.consultancyPerVehicle ?? null,
    consultancy_total: calc.consultancyTotal ?? null,
    net_total_advantage: calc.netTotalAdvantage ?? null,
  };

  const computedUpdateRes = await supabase
    .from("offers")
    .update(computedPayload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (computedUpdateRes.error) {
    return NextResponse.json(
      { ok: false, error: computedUpdateRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    offer: computedUpdateRes.data ?? offerRes.data,
    offerDealerPrices: pricesRes.data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const offerRes = await supabase
    .from("offers")
    .select("id,source_research_id")
    .eq("id", id)
    .maybeSingle();

  if (offerRes.error) {
    return NextResponse.json(
      { ok: false, error: offerRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (!offerRes.data) {
    return NextResponse.json(
      { ok: false, error: "Offer not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const sourceResearchId = getString(offerRes.data, "source_research_id");

  const delPricesRes = await supabase
    .from("offer_dealer_prices")
    .delete()
    .eq("offer_id", id);

  if (delPricesRes.error) {
    return NextResponse.json(
      { ok: false, error: delPricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const delOfferRes = await supabase.from("offers").delete().eq("id", id);
  if (delOfferRes.error) {
    return NextResponse.json(
      { ok: false, error: delOfferRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if (sourceResearchId) {
    const researchUpdateRes = await supabase
      .from("price_researches")
      .update({ status: "draft" })
      .eq("id", sourceResearchId)
      .eq("status", "converted");

    if (researchUpdateRes.error) {
      return NextResponse.json({
        ok: true,
        warning: researchUpdateRes.error.message,
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  return NextResponse.json({ ok: true, latencyMs: Date.now() - startedAt });
}
