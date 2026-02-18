import { NextResponse } from "next/server";

import { calcLeaseBuy, type LeaseBuyInputs } from "@/lib/leaseBuy/calc";
import { createSupabaseClient } from "@/lib/supabase/client";

function isSchemaMissing(message: string): boolean {
  const m = message || "";
  const ml = m.toLowerCase();
  return (
    m.includes("lease_buy_reports") &&
    (ml.includes("does not exist") ||
      ml.includes("relation") ||
      ml.includes("schema cache") ||
      ml.includes("could not find the table"))
  );
}

function migrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: lease_buy_reports tablosu yok. Supabase SQL Editor'da scripts/sql/lease_buy_reports.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

function safeReportNo(): string {
  const d = new Date();
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";

  const res = await supabase
    .from("lease_buy_reports")
    .select("id, created_at, report_no, vehicle_id, vehicle_count, vehicle_label, results")
    .order("created_at", { ascending: false });

  if (res.error) {
    if (isSchemaMissing(res.error.message)) {
      return NextResponse.json(
        { ok: false, error: migrationMessage(), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    return NextResponse.json(
      { ok: false, error: res.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const data = (res.data ?? []).filter((row: any) => {
    if (!q) return true;
    const hay = [row.report_no, row.vehicle_label, String(row.vehicle_count ?? ""), JSON.stringify(row.results ?? {})]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

  return NextResponse.json({ ok: true, data, latencyMs: Date.now() - startedAt });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => null)) as { inputs?: LeaseBuyInputs } | null;
  if (!body?.inputs) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  let results: unknown;
  try {
    results = calcLeaseBuy(body.inputs);
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Hesaplama hatası", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const reportNo = body.inputs.reportNo?.trim() || safeReportNo();
  const vehicleCount = Math.max(1, Math.trunc(body.inputs.buy?.vehicleCount ?? 1));

  const insertRes = await supabase
    .from("lease_buy_reports")
    .insert({
      report_no: reportNo,
      vehicle_id: body.inputs.vehicleId || null,
      vehicle_count: vehicleCount,
      vehicle_label: body.inputs.vehicleLabel || null,
      inputs: body.inputs,
      results,
    })
    .select("id")
    .maybeSingle();

  if (insertRes.error) {
    if (isSchemaMissing(insertRes.error.message)) {
      return NextResponse.json(
        { ok: false, error: migrationMessage(), latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    return NextResponse.json(
      { ok: false, error: insertRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, id: insertRes.data?.id, latencyMs: Date.now() - startedAt });
}
