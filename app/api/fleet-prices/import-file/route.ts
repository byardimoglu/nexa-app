import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

export const runtime = "nodejs";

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
  if (line.includes("\t")) return line.split("\t").map((x) => x.trim());
  return line
    .split(/\s{2,}/g)
    .map((x) => x.trim())
    .filter(Boolean);
}

function isExcelLike(name: string) {
  const n = name.toLowerCase();
  return n.endsWith(".xlsx") || n.endsWith(".xls");
}

function isCsvLike(name: string) {
  const n = name.toLowerCase();
  return n.endsWith(".csv") || n.endsWith(".tsv") || n.endsWith(".txt");
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    const form = await req.formData();
    const month = toMonthKey(String(form.get("month") ?? ""));
    const sourceRaw = form.get("source");
    const source = sourceRaw == null ? null : String(sourceRaw).trim() || null;

    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: "Dosya gerekli", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const filename = file.name || "";

    if (!(isExcelLike(filename) || isCsvLike(filename))) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Bu endpoint şu an sadece Excel/CSV/TSV destekliyor. Resim/PDF için OCR eklenebilir ama ayrıca entegrasyon gerekir.",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    let lines: string[] = [];

    if (isExcelLike(filename)) {
      const XLSX = await import("xlsx");
      const buf = Buffer.from(await file.arrayBuffer());
      const wb = XLSX.read(buf, { type: "buffer" });
      const firstName = wb.SheetNames[0];
      if (!firstName) throw new Error("Excel sayfası bulunamadı");
      const ws = wb.Sheets[firstName];
      const grid = XLSX.utils.sheet_to_json(ws, {
        header: 1,
        blankrows: false,
        defval: "",
      }) as unknown as Array<Array<unknown>>;

      // Convert grid to tab-separated lines to reuse existing parsing logic.
      lines = grid
        .map((row) => row.map((c) => String(c ?? "").trim()).join("\t").trim())
        .map((l) => l.trimEnd())
        .filter((l) => l.trim().length > 0);
    } else {
      const text = await file.text();
      lines = text
        .split(/\r?\n/g)
        .map((l) => l.trimEnd())
        .filter((l) => l.trim().length > 0);
    }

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
      return NextResponse.json({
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
      });
    }

    const { error } = await supabase
      .from("fleet_prices")
      .upsert(rowsToUpsert, { onConflict: "month,brand,category,vehicle_name,model_year" });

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
