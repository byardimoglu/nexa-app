import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  clampInt,
  getNumber,
  getString,
  isConvertedStatus,
  nextRentalResearchNo,
  rentalErrorMessage,
} from "@/lib/rental/server";

type CreateBody = {
  customer_id?: string;
  note?: string | null;
};

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 50, 1, 200);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, 1_000_000);
  const status = (url.searchParams.get("status") ?? "").trim();

  let q = supabase
    .from("rental_researches")
    .select("*")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) q = q.eq("status", status);

  const res = await q;
  if (res.error) {
    return NextResponse.json(
      {
        ok: false,
        error: rentalErrorMessage(res.error.message),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  const researches = res.data ?? [];
  const researchIds = researches.map((r) => getString(r, "id")).filter(Boolean);

  // Self-heal: a draft marked as converted whose offer was deleted becomes editable again.
  try {
    const convertedIds = researches
      .filter((r) => isConvertedStatus((r as Record<string, unknown>).status))
      .map((r) => getString(r, "id"))
      .filter(Boolean);

    if (convertedIds.length) {
      const offersRes = await supabase
        .from("rental_offers")
        .select("source_research_id")
        .in("source_research_id", convertedIds);

      if (!offersRes.error) {
        const linked = new Set(
          (offersRes.data ?? []).map((r) => getString(r, "source_research_id")).filter(Boolean),
        );

        const orphanConverted = convertedIds.filter((id) => !linked.has(id));
        if (orphanConverted.length) {
          await supabase
            .from("rental_researches")
            .update({ status: "draft" })
            .in("id", orphanConverted)
            .eq("status", "converted");

          for (const r of researches as Array<Record<string, unknown>>) {
            const rid = getString(r, "id");
            if (rid && orphanConverted.includes(rid)) r.status = "draft";
          }
        }
      }
    }
  } catch {
    // ignore healing errors; listing should still work
  }

  let quotes: Array<Record<string, unknown>> = [];
  if (researchIds.length) {
    const quotesRes = await supabase
      .from("rental_research_company_quotes")
      .select("*")
      .in("research_id", researchIds)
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
    quotes = (quotesRes.data ?? []) as Array<Record<string, unknown>>;
  }

  const customerIds = Array.from(
    new Set([
      ...researches.map((r) => getString(r, "customer_id")),
      ...quotes.map((q) => getString(q, "company_id")),
    ]),
  ).filter(Boolean);

  const vehicleIds = Array.from(
    new Set(quotes.map((q) => getString(q, "vehicle_id")).filter(Boolean)),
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

  const quotesByResearchId = new Map<string, Array<Record<string, unknown>>>();
  for (const q of quotes) {
    const rid = getString(q, "research_id");
    if (!rid) continue;
    const list = quotesByResearchId.get(rid) ?? [];
    list.push({
      ...q,
      company: customersById.get(getString(q, "company_id")) ?? null,
      vehicle: vehiclesById.get(getString(q, "vehicle_id")) ?? null,
    });
    quotesByResearchId.set(rid, list);
  }

  const enriched = researches.map((r) => {
    const rows = quotesByResearchId.get(getString(r, "id")) ?? [];
    const prices = rows
      .map((row) => getNumber(row, "monthly_price"))
      .filter((p): p is number => typeof p === "number");

    return {
      ...r,
      customer: customersById.get(getString(r, "customer_id")) ?? null,
      quotes: rows,
      row_count: rows.length,
      company_count: new Set(rows.map((row) => getString(row, "company_id"))).size,
      min_monthly_price: prices.length ? Math.min(...prices) : null,
      max_monthly_price: prices.length ? Math.max(...prices) : null,
    };
  });

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    offset,
    limit,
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

  const note = typeof body.note === "string" ? body.note.trim() || null : null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let research_no = "";
    try {
      research_no = await nextRentalResearchNo(supabase);
    } catch (e) {
      return NextResponse.json(
        {
          ok: false,
          error: e instanceof Error ? e.message : "Taslak numarası üretilemedi",
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }

    const insertRes = await supabase
      .from("rental_researches")
      .insert({ research_no, customer_id, status: "draft", note })
      .select("*")
      .single();

    if (!insertRes.error) {
      return NextResponse.json({
        ok: true,
        research: insertRes.data,
        latencyMs: Date.now() - startedAt,
      });
    }

    const msg = insertRes.error.message;

    // Best-effort retry on unique constraint races.
    if (/duplicate key value|unique constraint/i.test(msg) && attempt < 2) continue;

    return NextResponse.json(
      { ok: false, error: rentalErrorMessage(msg), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { ok: false, error: "Taslak numarası üretilemedi (retry)", latencyMs: Date.now() - startedAt },
    { status: 500 },
  );
}
