import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function getString(row: unknown, key: string): string | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : null;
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
  return (
    /Could not find the table 'public\.price_researches'|Could not find the table "public\.price_researches"/i.test(m) ||
    /Could not find the table 'public\.price_research_dealer_quotes'|Could not find the table "public\.price_research_dealer_quotes"/i.test(m) ||
    /column .*research_no|research_no.*does not exist|price_researches\.research_no/i.test(m) ||
    /schema cache/i.test(m)
  );
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/price_researches.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function isConverted(status: unknown): boolean {
  return typeof status === "string" && status.trim().toLowerCase() === "converted";
}

type CreateBody = {
  customer_id?: string;
  vehicle_id?: string;
  vehicle_count?: number | string;
  reference_price?: number | string | null;
  note?: string | null;
  model_year?: number | string | null;
};

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 50, 1, 200);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, 1_000_000);
  const status = (url.searchParams.get("status") ?? "").trim();

  const from = offset;
  const to = offset + limit - 1;

  let q = supabase
    .from("price_researches")
    .select("*")
    .order("created_at", { ascending: false })
    .range(from, to);

  if (status) q = q.eq("status", status);

  const res = await q;
  if (res.error) {
    const msg = res.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const researches = res.data ?? [];

  // Self-heal: if a research is marked as converted but the linked offer was deleted,
  // flip it back to draft so it becomes editable/deletable again.
  try {
    const convertedIds = researches
      .filter((r) => isConverted((r as any).status))
      .map((r) => getString(r, "id"))
      .filter((v): v is string => Boolean(v));

    if (convertedIds.length) {
      const offersRes = await supabase
        .from("offers")
        .select("source_research_id")
        .in("source_research_id", convertedIds);

      if (!offersRes.error) {
        const linked = new Set(
          (offersRes.data ?? [])
            .map((r) => getString(r, "source_research_id"))
            .filter((v): v is string => Boolean(v)),
        );

        const orphanConverted = convertedIds.filter((id) => !linked.has(id));
        if (orphanConverted.length) {
          await supabase
            .from("price_researches")
            .update({ status: "draft" })
            .in("id", orphanConverted)
            .eq("status", "converted");

          for (const r of researches as any[]) {
            const rid = getString(r, "id");
            if (rid && orphanConverted.includes(rid)) r.status = "draft";
          }
        }
      }
    }
  } catch {
    // ignore healing errors; listing should still work
  }

  const researchIds = researches
    .map((r) => getString(r, "id"))
    .filter((v): v is string => Boolean(v));

  let quotes: Array<Record<string, unknown>> = [];
  if (researchIds.length) {
    const quotesRes = await supabase
      .from("price_research_dealer_quotes")
      .select("*")
      .in("research_id", researchIds)
      .order("created_at", { ascending: true });

    if (quotesRes.error) {
      const msg = quotesRes.error.message;
      return NextResponse.json(
        { ok: false, error: isMissingResearchSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    quotes = (quotesRes.data ?? []) as Array<Record<string, unknown>>;
  }

  const customerIds = Array.from(
    new Set(researches.map((r) => getString(r, "customer_id")).filter((v): v is string => Boolean(v))),
  );
  // A draft can cover several vehicles, one per quote row.
  const vehicleIds = Array.from(
    new Set(
      [
        ...researches.map((r) => getString(r, "vehicle_id")),
        ...quotes.map((q) => getString(q, "vehicle_id")),
      ].filter((v): v is string => Boolean(v)),
    ),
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
    list.push({ ...q, vehicle: vehiclesById.get(getString(q, "vehicle_id") ?? "") ?? null });
    quotesByResearchId.set(rid, list);
  }

  const enriched = researches.map((r) => {
    const customerId = getString(r, "customer_id");
    const vehicleId = getString(r, "vehicle_id");
    const rows = quotesByResearchId.get(getString(r, "id") ?? "") ?? [];

    return {
      ...r,
      customer: customerId ? customersById.get(customerId) ?? null : null,
      vehicle: vehicleId ? vehiclesById.get(vehicleId) ?? null : null,
      quotes: rows,
      row_count: rows.length,
      vehicle_variety: new Set(
        rows.map((row) => getString(row, "vehicle_id")).filter(Boolean),
      ).size,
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

  function istanbulDateKeyYYYYDDMM(date: Date): string {
    const parts = new Intl.DateTimeFormat("tr-TR", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);

    const year = parts.find((p) => p.type === "year")?.value ?? "";
    const month = parts.find((p) => p.type === "month")?.value ?? "";
    const day = parts.find((p) => p.type === "day")?.value ?? "";
    return `${year}${day}${month}`;
  }

  async function getNextResearchNo(): Promise<string> {
    const key = istanbulDateKeyYYYYDDMM(new Date());
    const prefix = `NX-FA${key}`;

    const lastRes = await supabase
      .from("price_researches")
      .select("research_no")
      .like("research_no", `${prefix}%`)
      .order("research_no", { ascending: false })
      .limit(1);

    if (lastRes.error) {
      const msg = lastRes.error.message;
      throw new Error(isMissingResearchSchema(msg) ? migrationMessage() : msg);
    }

    const lastNo =
      lastRes.data && lastRes.data.length > 0 && typeof (lastRes.data[0] as any).research_no === "string"
        ? String((lastRes.data[0] as any).research_no)
        : "";

    const lastSeqStr = lastNo.startsWith(prefix) ? lastNo.slice(prefix.length) : "";
    const lastSeq = lastSeqStr && /^\d+$/.test(lastSeqStr) ? Number(lastSeqStr) : 0;
    const next = lastSeq + 1;
    if (!Number.isFinite(next) || next <= 0) throw new Error("Araştırma numarası üretilemedi");
    if (next > 9999) throw new Error("Günlük araştırma sayacı limiti aşıldı (9999)");

    return `${prefix}${String(next).padStart(4, "0")}`;
  }

  const body = (await req.json().catch(() => null)) as CreateBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const customer_id = typeof body.customer_id === "string" ? body.customer_id.trim() : "";
  const vehicle_id = typeof body.vehicle_id === "string" ? body.vehicle_id.trim() : "";
  const vehicle_count =
    typeof body.vehicle_count === "number" && Number.isFinite(body.vehicle_count)
      ? Math.trunc(body.vehicle_count)
      : typeof body.vehicle_count === "string" && body.vehicle_count.trim()
        ? Math.trunc(Number(body.vehicle_count))
        : NaN;

  if (!customer_id) {
    return NextResponse.json(
      { ok: false, error: "Müşteri zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  // The vehicle lives on the quote rows; the header only mirrors the primary
  // one, so a draft may start with nothing but a customer.
  if (Number.isFinite(vehicle_count) && vehicle_count <= 0) {
    return NextResponse.json(
      { ok: false, error: "Araç adedi 1+ olmalı", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const reference_price = toNumber(body.reference_price) ?? null;
  const note = typeof body.note === "string" ? body.note.trim() : null;

  const model_year = toNumber(body.model_year);

  // Generate a human-friendly research number:
  // NX-FA + YYYYDDMM + 4-digit daily counter (Europe/Istanbul)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let research_no = "";
    try {
      research_no = await getNextResearchNo();
    } catch (e) {
      return NextResponse.json(
        { ok: false, error: e instanceof Error ? e.message : "Araştırma numarası üretilemedi", latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const insertRes = await supabase
      .from("price_researches")
      .insert({
        research_no,
        customer_id,
        vehicle_id: vehicle_id || null,
        vehicle_count: Number.isFinite(vehicle_count) ? vehicle_count : 1,
        reference_price,
        status: "draft",
        note,
        model_year,
      })
      .select("*")
      .single();

    if (!insertRes.error) {
      return NextResponse.json({ ok: true, research: insertRes.data, latencyMs: Date.now() - startedAt });
    }

    const msg = insertRes.error.message;
    if (isMissingResearchSchema(msg)) {
      return NextResponse.json(
        { ok: false, error: migrationMessage(), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    // Best-effort retry on race (unique constraint collisions)
    if (/duplicate key value|unique constraint/i.test(msg) && attempt < 2) continue;

    return NextResponse.json(
      { ok: false, error: msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { ok: false, error: "Araştırma numarası üretilemedi (retry)", latencyMs: Date.now() - startedAt },
    { status: 500 },
  );
}
