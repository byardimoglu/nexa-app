import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

type ImportBody = {
  month: string;
  source?: string | null;
  text: string;
};

function toMonthKey(value: string): string {
  const t = (value || "").trim();
  if (!/^\d{4}-\d{2}$/.test(t)) {
    throw new Error("Ay formatı geçersiz. Örn: 2026-02");
  }
  return t;
}

function normalizeHeader(value: string): string {
  return value
    .toUpperCase()
    .replace(/İ/g, "I")
    .replace(/Ş/g, "S")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTryMoney(value: string): number | null {
  const t = (value || "").trim();
  if (!t) return null;
  // Accept "1.450.000" or "1450000" or "1 450 000" etc.
  const digits = t.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function parseIntSafe(value: string): number | null {
  const t = (value || "").trim();
  if (!t) return null;
  const n = Number(t.replace(/[^0-9]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function splitRow(line: string): string[] {
  // Prefer TSV from Excel; fallback to multiple spaces.
  if (line.includes("\t")) {
    return line.split("\t").map((x) => x.trim());
  }
  return line
    .split(/\s{2,}/g)
    .map((x) => x.trim())
    .filter(Boolean);
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    const body = (await req.json().catch(() => ({}))) as Partial<ImportBody>;
    const month = toMonthKey(String(body.month ?? ""));
    const text = String(body.text ?? "");
    const source = body.source == null ? null : String(body.source).trim() || null;

    const lines = text
      .split(/\r?\n/g)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);

    if (!lines.length) {
      return NextResponse.json(
        { ok: false, error: "Boş içerik", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    let currentCategory = "ARACLAR";
    let skipped = 0;

    const rowsToUpsert: Array<Record<string, unknown>> = [];
    const parseErrors: Array<{ line: string; error: string }> = [];

    for (const line of lines) {
      const cells = splitRow(line);
      if (cells.length < 2) {
        skipped += 1;
        continue;
      }

      // Header detection: "MARKA | ELEKTRIKLI ARACLAR | MODEL YILI | ..."
      if (normalizeHeader(cells[0]) === "MARKA") {
        const maybeCategory = cells[1] ? normalizeHeader(cells[1]) : "";
        if (maybeCategory) currentCategory = maybeCategory;
        continue;
      }

      try {
        const brand = String(cells[0] ?? "").trim().toUpperCase();
        const vehicleName = String(cells[1] ?? "").trim();
        if (!brand || !vehicleName) {
          skipped += 1;
          continue;
        }

        const modelYear = cells[2] != null ? parseIntSafe(cells[2]) : null;
        const fleetPrice = cells[3] != null ? parseTryMoney(cells[3]) : null;
        const cashPrice = cells[4] != null ? parseTryMoney(cells[4]) : null;

        rowsToUpsert.push({
          month,
          brand,
          category: currentCategory,
          vehicle_name: vehicleName,
          model_year: modelYear,
          fleet_price_try: fleetPrice,
          cash_price_try: cashPrice,
          source,
        });
      } catch (e) {
        parseErrors.push({ line, error: e instanceof Error ? e.message : "Unknown error" });
      }
    }

    if (!rowsToUpsert.length) {
      return NextResponse.json(
        {
          ok: true,
          data: {
            summary: {
              month,
              parsed: 0,
              upserted: 0,
              skipped,
              parseErrors,
            },
          },
          latencyMs: Date.now() - startedAt,
        },
      );
    }

    const { error } = await supabase
      .from("fleet_prices")
      .upsert(rowsToUpsert, {
        onConflict: "month,brand,category,vehicle_name,model_year",
      });

    if (error) {
      const msg = error.message || "";
      if (/relation\s+"fleet_prices"\s+does\s+not\s+exist/i.test(msg)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Veritabanı güncellemesi gerekli: fleet_prices tablosu yok. Supabase SQL Editor'da scripts/sql/fleet_prices.sql çalıştırın ve 30-60sn sonra tekrar deneyin.",
            latencyMs: Date.now() - startedAt,
          },
          { status: 500 },
        );
      }

      return NextResponse.json(
        { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      data: {
        summary: {
          month,
          parsed: rowsToUpsert.length,
          upserted: rowsToUpsert.length,
          skipped,
          parseErrors,
        },
      },
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
