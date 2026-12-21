import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  clampInt,
  getNumber,
  getString,
  nextRentalOfferNo,
  normalizeRentalRows,
  rentalErrorMessage,
  todayInIstanbulYYYYMMDD,
  type RentalRowInput,
} from "@/lib/rental/server";

type CreateBody = {
  customer_id?: string;
  note?: string | null;
  rows?: RentalRowInput[];
};

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 50, 1, 200);

  const offersRes = await supabase
    .from("rental_offers")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (offersRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(offersRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const offers = offersRes.data ?? [];
  const offerIds = offers.map((o) => getString(o, "id")).filter(Boolean);

  let companyPrices: Array<Record<string, unknown>> = [];
  if (offerIds.length) {
    const pricesRes = await supabase
      .from("rental_offer_company_prices")
      .select("*")
      .in("offer_id", offerIds)
      .order("created_at", { ascending: true });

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
    companyPrices = (pricesRes.data ?? []) as Array<Record<string, unknown>>;
  }

  const customerIds = Array.from(
    new Set([
      ...offers.map((o) => getString(o, "customer_id")),
      ...companyPrices.map((p) => getString(p, "company_id")),
    ]),
  ).filter(Boolean);

  const vehicleIds = Array.from(
    new Set(companyPrices.map((p) => getString(p, "vehicle_id")).filter(Boolean)),
  );

  let customers: unknown[] = [];
  if (customerIds.length) {
    const customersRes = await supabase.from("customers").select("*").in("id", customerIds);
    if (customersRes.error) {
      return NextResponse.json(
        { ok: false, error: customersRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    customers = customersRes.data ?? [];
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

  const customersById = new Map<string, unknown>();
  for (const c of customers) {
    const id = getString(c, "id");
    if (id) customersById.set(id, c);
  }

  const vehiclesById = new Map<string, unknown>();
  for (const v of vehicles) {
    const id = getString(v, "id");
    if (id) vehiclesById.set(id, v);
  }

  const pricesByOfferId = new Map<string, Array<Record<string, unknown>>>();
  for (const p of companyPrices) {
    const offerId = getString(p, "offer_id");
    if (!offerId) continue;
    const list = pricesByOfferId.get(offerId) ?? [];
    list.push({
      ...p,
      company: customersById.get(getString(p, "company_id")) ?? null,
      vehicle: vehiclesById.get(getString(p, "vehicle_id")) ?? null,
    });
    pricesByOfferId.set(offerId, list);
  }

  const enriched = offers.map((o) => {
    const rows = pricesByOfferId.get(getString(o, "id")) ?? [];
    const prices = rows
      .map((r) => getNumber(r, "monthly_price"))
      .filter((p): p is number => typeof p === "number");
    const selected = rows.find((r) => Boolean(r.is_selected)) ?? null;

    return {
      ...o,
      customer: customersById.get(getString(o, "customer_id")) ?? null,
      company_prices: rows,
      row_count: rows.length,
      company_count: new Set(rows.map((r) => getString(r, "company_id"))).size,
      min_monthly_price: prices.length ? Math.min(...prices) : null,
      max_monthly_price: prices.length ? Math.max(...prices) : null,
      selected_row: selected,
    };
  });

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => null)) as CreateBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const customer_id = typeof body.customer_id === "string" ? body.customer_id.trim() : "";
  if (!customer_id) {
    return NextResponse.json(
      { ok: false, error: "Müşteri zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const normalized = normalizeRentalRows(Array.isArray(body.rows) ? body.rows : []);
  if ("error" in normalized) {
    return NextResponse.json(
      { ok: false, error: normalized.error, latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  if (!normalized.rows.some((r) => typeof r.monthly_price === "number")) {
    return NextResponse.json(
      {
        ok: false,
        error: "Teklif oluşturmak için en az 1 satıra aylık kira bedeli girin",
        latencyMs: Date.now() - startedAt,
      },
      { status: 400 },
    );
  }

  const selectedRow = normalized.rows.find((r) => r.is_selected);

  let offer_no = "";
  try {
    offer_no = await nextRentalOfferNo(supabase);
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Teklif numarası üretilemedi",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const offerInsertRes = await supabase
    .from("rental_offers")
    .insert({
      offer_no,
      customer_id,
      status: "draft",
      offer_date: todayInIstanbulYYYYMMDD(),
      note: typeof body.note === "string" ? body.note.trim() || null : null,
      selected_monthly_price: selectedRow?.monthly_price ?? null,
    })
    .select("*")
    .single();

  if (offerInsertRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(offerInsertRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const offer = offerInsertRes.data as Record<string, unknown>;
  const offerId = getString(offer, "id");
  if (!offerId) {
    return NextResponse.json(
      { ok: false, error: "Teklif oluşturuldu ama id dönmedi", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const insertPricesRes = await supabase
    .from("rental_offer_company_prices")
    .insert(normalized.rows.map((r) => ({ ...r, offer_id: offerId })));

  if (insertPricesRes.error) {
    await supabase.from("rental_offer_company_prices").delete().eq("offer_id", offerId);
    await supabase.from("rental_offers").delete().eq("id", offerId);

    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(insertPricesRes.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const pricesRes = await supabase
    .from("rental_offer_company_prices")
    .select("*")
    .eq("offer_id", offerId)
    .order("created_at", { ascending: true });

  if (pricesRes.error) {
    return NextResponse.json(
      { ok: false, error: pricesRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    offer,
    companyPrices: pricesRes.data ?? [],
    latencyMs: Date.now() - startedAt,
  });
}
