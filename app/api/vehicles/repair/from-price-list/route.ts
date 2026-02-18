import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandModelsPage } from "@/lib/sifiraracal/parse";
import { parseBrandPriceListPage } from "@/lib/sifiraracal/priceList";
import { ccToEngineVolume, extractEnginePowerHp } from "@/lib/sifiraracal/priceList";
import { decodeHtmlEntities, normalizeKey, slugifyTr } from "@/lib/sifiraracal/text";

type VehicleRow = {
  id: string;
  brand: string | null;
  model: string | null;
  model_year: number | null;
  package_name: string | null;
  fuel_type: string | null;
  transmission: string | null;
};

type PriceRow = { vehicle_id: string; list_price: number };

type RepairBody = {
  price_date?: string;
  brand?: string;
  dryRun?: boolean;
};

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

function isSuspiciousPackageName(value: string): boolean {
  const t = value.trim();
  if (!t) return true;

  // Entity artifacts
  if (/&#\d+;?/i.test(t) || /&#x[0-9a-f]+;?/i.test(t) || /&[a-z]+;/.test(t)) return true;

  // Looks truncated to a chassis label
  const chassis = /\b(uzun|kisa|orta)\s*sasi\b/i.test(t) || /\bjumbo\b/i.test(t);
  const hasDetail = /\d/.test(t) || /\(/.test(t) || /,/.test(t);
  if (chassis && !hasDetail && t.length <= 30) return true;

  return false;
}

async function fetchAllVehicles(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  pageSize: number;
  maxPages: number;
  brandFilter?: string;
}): Promise<VehicleRow[]> {
  const { supabase, pageSize, maxPages, brandFilter } = args;
  const out: VehicleRow[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    let q = supabase
      .from("vehicles")
      .select("id,brand,model,model_year,package_name,fuel_type,transmission")
      .order("created_at", { ascending: true })
      .range(from, to);

    if (brandFilter) q = q.eq("brand", brandFilter);

    const { data, error } = await q;
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as VehicleRow[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }

  return out;
}

async function fetchAllPricesForDate(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  priceDate: string;
  pageSize: number;
  maxPages: number;
}): Promise<PriceRow[]> {
  const { supabase, priceDate, pageSize, maxPages } = args;
  const out: PriceRow[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("vehicle_prices")
      .select("vehicle_id,list_price")
      .eq("price_date", priceDate)
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Array<{ vehicle_id?: unknown; list_price?: unknown }>;
    for (const r of rows) {
      const vehicleId = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
      const listPrice = typeof r.list_price === "number" ? r.list_price : null;
      if (!vehicleId || listPrice === null) continue;
      out.push({ vehicle_id: vehicleId, list_price: listPrice });
    }

    if (rows.length < pageSize) break;
  }

  return out;
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<RepairBody>;
    const priceDate = String(body.price_date || todayIsoDate());
    const dryRun = Boolean(body.dryRun);

    const brandFilterRaw = typeof body.brand === "string" ? body.brand.trim() : "";
    const brandFilter = brandFilterRaw ? brandFilterRaw.toUpperCase() : undefined;

    const [vehicles, prices] = await Promise.all([
      fetchAllVehicles({ supabase, pageSize: 1000, maxPages: 50, brandFilter }),
      fetchAllPricesForDate({ supabase, priceDate, pageSize: 1000, maxPages: 50 }),
    ]);

    const priceByVehicleId = new Map<string, number>();
    for (const p of prices) priceByVehicleId.set(p.vehicle_id, p.list_price);

    const candidates = vehicles.filter((v) => {
      const pkg = v.package_name ?? "";
      if (!priceByVehicleId.has(v.id)) return false;
      return isSuspiciousPackageName(pkg);
    });

    if (candidates.length === 0) {
      return NextResponse.json({
        ok: true,
        priceDate,
        dryRun,
        summary: { vehicles: vehicles.length, prices: prices.length, candidates: 0, updated: 0, unmatched: 0, ambiguous: 0 },
        latencyMs: Date.now() - startedAt,
      });
    }

    // Group candidates by brand for efficient fetch.
    const brands = new Map<string, { brandText: string; brandSlug: string }>();
    for (const v of candidates) {
      const brandText = (v.brand ?? "").trim();
      if (!brandText) continue;
      const k = normalizeKey(brandText);
      if (!k || brands.has(k)) continue;
      const brandSlug = slugifyTr(brandText);
      if (!brandSlug) continue;
      brands.set(k, { brandText, brandSlug });
    }

    // Build candidate lookup: brandKey -> modelKey+price -> vehicleIds
    const candByBrand = new Map<string, Map<string, string[]>>();
    for (const v of candidates) {
      const brandKey = normalizeKey(v.brand ?? "");
      if (!brandKey) continue;

      const modelKey = normalizeKey(v.model ?? "");
      const price = priceByVehicleId.get(v.id);
      if (!modelKey || price === undefined) continue;

      const k = `${modelKey}|${price}`;

      const bMap = candByBrand.get(brandKey) ?? new Map<string, string[]>();
      candByBrand.set(brandKey, bMap);

      const prev = bMap.get(k);
      if (prev) prev.push(v.id);
      else bMap.set(k, [v.id]);
    }

    let updated = 0;
    let unmatched = 0;
    let ambiguous = 0;

    for (const [brandKey, info] of brands.entries()) {
      const bMap = candByBrand.get(brandKey);
      if (!bMap || bMap.size === 0) continue;

      const priceListUrl = `https://www.sifiraracal.com/${info.brandSlug}-fiyat-listesi`;
      const brandModelsUrl = `https://www.sifiraracal.com/${info.brandSlug}-modelleri`;

      const [priceListHtml, brandModelsHtml] = await Promise.all([
        fetchHtml(priceListUrl),
        fetchHtml(brandModelsUrl),
      ]);

      const entries = parseBrandPriceListPage(priceListHtml);
      const models = parseBrandModelsPage(brandModelsHtml);
      const modelByUrlPath = new Map<string, { model: string }>();
      for (const m of models) modelByUrlPath.set(m.urlPath, { model: m.model });

      // entryKey -> packageName(s)
      const entryByKey = new Map<string, Set<{ packageName: string; fuel: string; transmission: string; engineCc: number | null }>>();

      for (const e of entries) {
        const model = modelByUrlPath.get(e.modelBasePath)?.model ?? "";
        if (!model) continue;

        const modelKey = normalizeKey(model);
        const k = `${modelKey}|${e.priceTry}`;

        const pkg = decodeHtmlEntities(e.packageName);
        if (!pkg) continue;

        const fuel = decodeHtmlEntities(e.fuel ?? "");
        const transmission = decodeHtmlEntities(e.transmission ?? "");

        const set = entryByKey.get(k) ?? new Set();
        set.add({ packageName: pkg, fuel, transmission, engineCc: e.engineCc ?? null });
        entryByKey.set(k, set);
      }

      for (const [k, vehicleIds] of bMap.entries()) {
        const entriesSet = entryByKey.get(k);
        if (!entriesSet || entriesSet.size === 0) {
          unmatched += vehicleIds.length;
          continue;
        }

        if (entriesSet.size > 1) {
          // Same price maps to multiple packages; skip to avoid wrong updates.
          ambiguous += vehicleIds.length;
          continue;
        }

        const entry = [...entriesSet][0];
        const pkg = entry?.packageName ?? "";
        if (!entry || !pkg) {
          unmatched += vehicleIds.length;
          continue;
        }

        const engineVolume = ccToEngineVolume(entry.engineCc ?? null);
        const enginePower = extractEnginePowerHp(pkg);

        const patch: Record<string, unknown> = {
          package_name: pkg,
          fuel_type: entry.fuel || null,
          transmission: entry.transmission || null,
          engine_volume: engineVolume ?? null,
          engine_power: enginePower ?? null,
        };

        if (!dryRun) {
          for (const vehicleId of vehicleIds) {
            const { error } = await supabase.from("vehicles").update(patch).eq("id", vehicleId);
            if (error) throw new Error(error.message);
            updated += 1;
          }
        } else {
          updated += vehicleIds.length;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      priceDate,
      dryRun,
      summary: {
        vehicles: vehicles.length,
        prices: prices.length,
        candidates: candidates.length,
        brandsTouched: brands.size,
        updated,
        unmatched,
        ambiguous,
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
