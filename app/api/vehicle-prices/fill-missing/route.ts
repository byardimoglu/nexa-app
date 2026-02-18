import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandModelsPage } from "@/lib/sifiraracal/parse";
import { parseBrandPriceListPage } from "@/lib/sifiraracal/priceList";
import { normalizeKey, slugifyTr } from "@/lib/sifiraracal/text";

type VehicleRow = Record<string, unknown>;

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

async function fetchAllVehicleIdsWithPriceDate(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  priceDate: string;
  pageSize: number;
  maxPages: number;
}): Promise<Set<string>> {
  const { supabase, priceDate, pageSize, maxPages } = args;
  const out = new Set<string>();

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("vehicle_prices")
      .select("vehicle_id")
      .eq("price_date", priceDate)
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Array<{ vehicle_id?: unknown }>;
    for (const r of rows) {
      const id = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
      if (id) out.add(id);
    }

    if (rows.length < pageSize) break;
  }

  return out;
}

async function fetchAllVehicles(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  pageSize: number;
  maxPages: number;
}): Promise<VehicleRow[]> {
  const { supabase, pageSize, maxPages } = args;
  const out: VehicleRow[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("vehicles")
      .select("id,brand,model,model_year,package_name,fuel_type,transmission")
      .order("created_at", { ascending: true })
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as VehicleRow[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }

  return out;
}

function makeVehicleKey(v: VehicleRow) {
  const brand = normalizeKey(getString(v, "brand") || getString(v, "make"));
  const model = normalizeKey(getString(v, "model") || getString(v, "vehicle_model"));
  const year = String((v as Record<string, unknown>).model_year ?? "");
  const pkg = normalizeKey(getString(v, "package_name"));
  const fuel = normalizeKey(getString(v, "fuel_type"));
  const trans = normalizeKey(getString(v, "transmission"));
  return [brand, model, year, pkg, fuel, trans].join("|");
}

function makeVehicleKeyLoose(v: VehicleRow) {
  const brand = normalizeKey(getString(v, "brand") || getString(v, "make"));
  const model = normalizeKey(getString(v, "model") || getString(v, "vehicle_model"));
  const pkg = normalizeKey(getString(v, "package_name"));
  const fuel = normalizeKey(getString(v, "fuel_type"));
  const trans = normalizeKey(getString(v, "transmission"));
  return [brand, model, pkg, fuel, trans].join("|");
}

function makeEntryKey(args: {
  brand: string;
  model: string;
  modelYear: number | null;
  fallbackYear: number;
  packageName: string;
  fuel: string | null;
  transmission: string | null;
}) {
  const { brand, model, modelYear, fallbackYear, packageName, fuel, transmission } = args;
  const yearValue = modelYear ?? fallbackYear;
  return [
    normalizeKey(brand),
    normalizeKey(model),
    String(yearValue),
    normalizeKey(packageName),
    normalizeKey(fuel ?? ""),
    normalizeKey(transmission ?? ""),
  ].join("|");
}

function makeEntryKeyLoose(args: {
  brand: string;
  model: string;
  packageName: string;
  fuel: string | null;
  transmission: string | null;
}) {
  const { brand, model, packageName, fuel, transmission } = args;
  return [
    normalizeKey(brand),
    normalizeKey(model),
    normalizeKey(packageName),
    normalizeKey(fuel ?? ""),
    normalizeKey(transmission ?? ""),
  ].join("|");
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<{ price_date?: string; dryRun?: boolean }>;
    const priceDate = String(body.price_date || todayIsoDate());
    const dryRun = Boolean(body.dryRun);

    const vehicles = await fetchAllVehicles({ supabase, pageSize: 1000, maxPages: 50 });

    const pricedToday = await fetchAllVehicleIdsWithPriceDate({
      supabase,
      priceDate,
      pageSize: 10_000,
      maxPages: 200,
    });

    const missingVehicles = vehicles.filter((v) => {
      const id = getString(v, "id");
      return id && !pricedToday.has(id);
    });

    if (missingVehicles.length === 0) {
      return NextResponse.json({
        ok: true,
        priceDate,
        dryRun,
        summary: { missingVehicles: 0, brandsTouched: 0, inserted: 0, unmatched: 0 },
        latencyMs: Date.now() - startedAt,
      });
    }

    // Group missing by brand slug.
    const brands = new Map<string, { brandText: string; brandSlug: string }>();
    for (const v of missingVehicles) {
      const brandText = getString(v, "brand") || getString(v, "make");
      if (!brandText) continue;
      const k = normalizeKey(brandText);
      if (!k || brands.has(k)) continue;
      const brandSlug = slugifyTr(brandText);
      if (!brandSlug) continue;
      brands.set(k, { brandText, brandSlug });
    }

    // Build lookups for missing vehicles.
    // - strict key includes model_year (preferred when entry has a year)
    // - loose key ignores model_year (critical for entries without year)
    const missingKeyToVehicleId = new Map<string, string>();
    const missingLooseKeyToVehicleIds = new Map<string, string[]>();
    for (const v of missingVehicles) {
      const id = getString(v, "id");
      if (!id) continue;

      missingKeyToVehicleId.set(makeVehicleKey(v), id);

      const lk = makeVehicleKeyLoose(v);
      const prev = missingLooseKeyToVehicleIds.get(lk);
      if (prev) prev.push(id);
      else missingLooseKeyToVehicleIds.set(lk, [id]);
    }

    let inserted = 0;
    let unmatched = 0;

    const nowIso = new Date().toISOString();

    async function upsertPrice(args: { vehicleId: string; listPrice: number }) {
      const { vehicleId, listPrice } = args;
      const res = await supabase
        .from("vehicle_prices")
        .upsert(
          {
            vehicle_id: vehicleId,
            list_price: listPrice,
            price_date: priceDate,
            created_at: nowIso,
          },
          { onConflict: "vehicle_id,price_date", ignoreDuplicates: true },
        );
      if (res.error) throw new Error(res.error.message);
    }
    const fallbackYear = new Date().getFullYear();

    for (const info of brands.values()) {
      const priceListUrl = `https://www.sifiraracal.com/${info.brandSlug}-fiyat-listesi`;
      const brandModelsUrl = `https://www.sifiraracal.com/${info.brandSlug}-modelleri`;

      const [priceListHtml, brandModelsHtml] = await Promise.all([
        fetchHtml(priceListUrl),
        fetchHtml(brandModelsUrl),
      ]);

      const entries = parseBrandPriceListPage(priceListHtml);

      const models = parseBrandModelsPage(brandModelsHtml);
      const modelByUrlPath = new Map<string, { model: string }>();
      for (const m of models) {
        modelByUrlPath.set(m.urlPath, { model: m.model });
      }

      for (const e of entries) {
        const model = modelByUrlPath.get(e.modelBasePath)?.model ?? "";
        if (!model) {
          continue;
        }

        const key = makeEntryKey({
          brand: info.brandText,
          model,
          modelYear: e.modelYear ?? null,
          fallbackYear,
          packageName: e.packageName,
          fuel: e.fuel ?? null,
          transmission: e.transmission ?? null,
        });

        const maybeVehicleId = missingKeyToVehicleId.get(key);
        if (maybeVehicleId) {
          // Double-check still missing (may be filled by a previous insert in this run).
          if (!pricedToday.has(maybeVehicleId)) {
            if (!dryRun) await upsertPrice({ vehicleId: maybeVehicleId, listPrice: e.priceTry });
            pricedToday.add(maybeVehicleId);
            inserted += 1;
          }
          continue;
        }

        // If the entry has no explicit year, match all missing vehicles with the same
        // brand/model/package/fuel/trans regardless of model_year.
        const looseKey = makeEntryKeyLoose({
          brand: info.brandText,
          model,
          packageName: e.packageName,
          fuel: e.fuel ?? null,
          transmission: e.transmission ?? null,
        });
        const candidateIds = missingLooseKeyToVehicleIds.get(looseKey);
        if (!candidateIds?.length) continue;

        for (const vehicleId of candidateIds) {
          if (pricedToday.has(vehicleId)) continue;

          if (!dryRun) await upsertPrice({ vehicleId, listPrice: e.priceTry });

          pricedToday.add(vehicleId);
          inserted += 1;
        }
      }
    }

    // Count remaining missing after attempted fill.
    for (const v of missingVehicles) {
      const id = getString(v, "id");
      if (!id) continue;
      if (!pricedToday.has(id)) unmatched += 1;
    }

    return NextResponse.json({
      ok: true,
      priceDate,
      dryRun,
      summary: {
        missingVehicles: missingVehicles.length,
        brandsTouched: brands.size,
        inserted,
        unmatched,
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
