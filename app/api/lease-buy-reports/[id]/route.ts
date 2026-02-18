import { NextResponse } from "next/server";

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

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const res = await supabase
    .from("lease_buy_reports")
    .select("*")
    .eq("id", id)
    .maybeSingle();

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

  if (!res.data) {
    return NextResponse.json(
      { ok: false, error: "Rapor bulunamadı", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  return NextResponse.json({ ok: true, report: res.data, latencyMs: Date.now() - startedAt });
}
