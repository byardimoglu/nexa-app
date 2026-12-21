import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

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

function isMissingOpportunitiesSchema(message: string): boolean {
  const m = message || "";
  return (
    /Could not find the table 'public\.opportunities'|Could not find the table "public\.opportunities"/i.test(m) ||
    /schema cache/i.test(m)
  );
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/opportunities.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

type UpdateBody = {
  deal_date?: string;
  vehicle_id?: string;
  dealer_id?: string | null;
  min_vehicle_count?: number | string;
  special_price?: number | string;
  dealer_price?: number | string;
  list_price?: number | string | null;
  note?: string | null;
  model_year?: number | null; // Added model_year to UpdateBody
};

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const { id } = await params;
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "Missing id", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const body = (await req.json().catch(() => null)) as UpdateBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const patch: Record<string, unknown> = {};

  if (typeof body.deal_date === "string" && body.deal_date.trim()) patch.deal_date = body.deal_date.trim();
  if (typeof body.vehicle_id === "string" && body.vehicle_id.trim()) patch.vehicle_id = body.vehicle_id.trim();

  if (body.dealer_id === null) patch.dealer_id = null;
  else if (typeof body.dealer_id === "string") patch.dealer_id = body.dealer_id.trim() || null;

  const mvc = toNumber(body.min_vehicle_count);
  if (mvc !== undefined) patch.min_vehicle_count = Math.max(1, Math.min(1_000_000, Math.trunc(mvc)));

  const sp = toNumber(body.special_price);
  if (sp !== undefined) patch.special_price = Math.max(0, Math.trunc(sp));

  const dp = toNumber(body.dealer_price);
  if (dp !== undefined) patch.dealer_price = Math.max(0, Math.trunc(dp));

  if (body.list_price === null) patch.list_price = null;
  else {
    const lp = toNumber(body.list_price);
    if (lp !== undefined) patch.list_price = Math.max(0, Math.trunc(lp));
  }

  if (typeof body.note === "string") patch.note = body.note;
  
  // Optional explicit model year for the opportunity
  if (Object.prototype.hasOwnProperty.call(body as any, "model_year")) {
    const raw = (body as any).model_year;
    if (raw === null) {
      patch.model_year = null;
    } else {
      const my = toNumber(raw);
      if (my !== undefined) {
        patch.model_year = my;
      }
    }
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { ok: false, error: "No fields to update", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const res = await supabase.from("opportunities").update(patch).eq("id", id).select("*").limit(1).single();

  if (res.error) {
    const msg = res.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingOpportunitiesSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, opportunity: res.data, latencyMs: Date.now() - startedAt });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const { id } = await params;
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "Missing id", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const res = await supabase.from("opportunities").delete().eq("id", id).select("id");
  if (res.error) {
    const msg = res.error.message;
    return NextResponse.json(
      { ok: false, error: isMissingOpportunitiesSchema(msg) ? migrationMessage() : msg, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const deletedId = (res.data?.[0] && getString(res.data[0], "id")) || id;
  return NextResponse.json({ ok: true, id: deletedId, latencyMs: Date.now() - startedAt });
}
