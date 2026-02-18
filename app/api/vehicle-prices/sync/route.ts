import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandModelsPage } from "@/lib/sifiraracal/parse";
import { parseBrandPriceListPage } from "@/lib/sifiraracal/priceList";
import { normalizeKey, slugifyTr } from "@/lib/sifiraracal/text";

type VehicleRow = Record<string, unknown>;

type SyncBody = {
  dryRun?: boolean;
  price_date?: string;
  carryForwardMissing?: boolean;
  carryForwardMax?: number;
};

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function todayIsoDate(): string {
  // Local date in YYYY-MM-DD
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function upsertCarryForward(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  rows: Array<{ vehicle_id: string; list_price: number; price_date: string; created_at: string }>;
}): Promise<void> {
  const { supabase, rows } = args;
  if (!rows.length) return;

  // Prefer writing a `source` marker if the column exists. Some installs may not have it.
  const withSource = rows.map((r) => ({ ...r, source: "carry_forward" }));
  const res1 = await supabase.from("vehicle_prices").upsert(withSource, {
    onConflict: "vehicle_id,price_date",
  });

  if (!res1.error) return;

  const msg = res1.error.message || "";
  if (/column\s+"source"/i.test(msg) && /does not exist/i.test(msg)) {
    const res2 = await supabase.from("vehicle_prices").upsert(rows, {
      onConflict: "vehicle_id,price_date",
    });
    if (res2.error) throw new Error(res2.error.message);
    return;
  }

  throw new Error(res1.error.message);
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

function makeVehicleKeyStrict(v: VehicleRow) {
  const brand = normalizeKey(getString(v, "brand"));
  const model = normalizeKey(getString(v, "model"));
  const year = String((v as Record<string, unknown>).model_year ?? "");
  const pkg = normalizeKey(getString(v, "package_name"));
  return [brand, model, year, pkg].join("|");
}

function makeVehicleKeyLoose(v: VehicleRow) {
  const brand = normalizeKey(getString(v, "brand"));
  const model = normalizeKey(getString(v, "model"));
  const pkg = normalizeKey(getString(v, "package_name"));
  return [brand, model, pkg].join("|");
}

function makeEntryKeyStrict(args: {
  brand: string;
  model: string;
  modelYear: number;
  packageName: string;
}) {
  const { brand, model, modelYear, packageName } = args;
  return [
    normalizeKey(brand),
    normalizeKey(model),
    String(modelYear),
    normalizeKey(packageName),
  ].join("|");
}

function makeEntryKeyLoose(args: {
  brand: string;
  model: string;
  packageName: string;
}) {
  const { brand, model, packageName } = args;
  return [
    normalizeKey(brand),
    normalizeKey(model),
    normalizeKey(packageName),
  ].join("|");
}

function requireSyncKey(req: Request): string | null {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return null;
  const provided = req.headers.get("x-sync-key") ?? "";
  return provided === expected ? null : "Unauthorized";
}

export async function POST(req: Request) {
  const startedAt = Date.now();

  const authError = requireSyncKey(req);
  if (authError) {
    return NextResponse.json(
      { ok: false, error: authError, latencyMs: Date.now() - startedAt },
      { status: 401 },
    );
  }

  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => ({}))) as SyncBody;
  const dryRun = Boolean(body.dryRun);

  const priceDate = String(body.price_date || todayIsoDate());
  const carryForwardMissing = body.carryForwardMissing !== false;
  const carryForwardMax = (() => {
    const n = typeof body.carryForwardMax === "number" ? body.carryForwardMax : Number(body.carryForwardMax);
    if (!Number.isFinite(n)) return 10_000;
    return Math.max(0, Math.min(100_000, Math.trunc(n)));
  })();
  const nowIso = new Date().toISOString();

  const vehicles = await fetchAllVehicles({ supabase, pageSize: 1000, maxPages: 50 });

  const brands = new Map<string, { brandText: string; brandSlug: string }>();

  // brandKey -> strictKey -> vehicleIds
  const brandStrict = new Map<string, Map<string, string[]>>();
  const brandLoose = new Map<string, Map<string, string[]>>();

  for (const v of vehicles) {
    const vehicleId = getString(v, "id");
    const brandText = getString(v, "brand");
    const model = getString(v, "model");
    if (!vehicleId || !brandText || !model) continue;

    const brandKey = normalizeKey(brandText);
    if (!brandKey) continue;

    if (!brands.has(brandKey)) {
      const slug = slugifyTr(brandText);
      if (slug) brands.set(brandKey, { brandText, brandSlug: slug });
    }

    const strictKey = makeVehicleKeyStrict(v);
    const looseKey = makeVehicleKeyLoose(v);

    const sMap = brandStrict.get(brandKey) ?? new Map<string, string[]>();
    const lMap = brandLoose.get(brandKey) ?? new Map<string, string[]>();
    brandStrict.set(brandKey, sMap);
    brandLoose.set(brandKey, lMap);

    const sPrev = sMap.get(strictKey);
    if (sPrev) sPrev.push(vehicleId);
    else sMap.set(strictKey, [vehicleId]);

    const lPrev = lMap.get(looseKey);
    if (lPrev) lPrev.push(vehicleId);
    else lMap.set(looseKey, [vehicleId]);
  }

  let matchedVehicles = 0;
  let writes = 0;
  let brandsTouched = 0;
  let unmatchedEntries = 0;

  const brandErrors: Array<{ brandSlug: string; error: string }> = [];

  for (const [brandKey, info] of brands.entries()) {
    try {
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

      const sMap = brandStrict.get(brandKey) ?? new Map<string, string[]>();
      const lMap = brandLoose.get(brandKey) ?? new Map<string, string[]>();

      let brandHadMatch = false;

      for (const e of entries) {
        const model = modelByUrlPath.get(e.modelBasePath)?.model ?? "";
        if (!model) continue;

        if (typeof e.modelYear === "number") {
          const key = makeEntryKeyStrict({
            brand: info.brandText,
            model,
            modelYear: e.modelYear,
            packageName: e.packageName,
          });
          const ids = sMap.get(key);
          if (!ids?.length) {
            unmatchedEntries += 1;
            continue;
          }

          brandHadMatch = true;
          matchedVehicles += ids.length;

          if (!dryRun) {
            for (const vehicleId of ids) {
              const res = await supabase
                .from("vehicle_prices")
                .upsert(
                  {
                    vehicle_id: vehicleId,
                    list_price: e.priceTry,
                    price_date: priceDate,
                    created_at: nowIso,
                  },
                  { onConflict: "vehicle_id,price_date" },
                );
              if (res.error) throw new Error(res.error.message);
              writes += 1;
            }
          }
          continue;
        }

        // No explicit year on entry: match by loose key and update all matching years.
        const looseKey = makeEntryKeyLoose({
          brand: info.brandText,
          model,
          packageName: e.packageName,
        });

        const ids = lMap.get(looseKey);
        if (!ids?.length) {
          unmatchedEntries += 1;
          continue;
        }

        brandHadMatch = true;
        matchedVehicles += ids.length;

        if (!dryRun) {
          for (const vehicleId of ids) {
            const res = await supabase
              .from("vehicle_prices")
              .upsert(
                {
                  vehicle_id: vehicleId,
                  list_price: e.priceTry,
                  price_date: priceDate,
                  created_at: nowIso,
                },
                { onConflict: "vehicle_id,price_date" },
              );
            if (res.error) throw new Error(res.error.message);
            writes += 1;
          }
        }
      }

      if (brandHadMatch) brandsTouched += 1;
    } catch (e) {
      brandErrors.push({
        brandSlug: info.brandSlug,
        error: e instanceof Error ? e.message : "Unknown error",
      });
      // Continue with other brands instead of failing the whole sync.
    }
  }

  // Ensure every vehicle has a record for this date (even if price didn't change).
  // This prevents the UI from showing "02" or "04" when today's sync missed a few rows.
  let carryForwarded = 0;
  let carryForwardSkippedNoHistory = 0;
  let missingAfterSync = 0;
  let missingBeforeCarryForward = 0;
  let missingAfterCarryForward = 0;

  if (carryForwardMissing) {
    const pricedIds = await fetchAllVehicleIdsWithPriceDate({
      supabase,
      priceDate,
      pageSize: 10_000,
      maxPages: 200,
    });

    const allVehicleIds = vehicles
      .map((v) => getString(v, "id"))
      .filter(Boolean);

    const missingIdsAll = allVehicleIds.filter((id) => !pricedIds.has(id));
    missingAfterSync = missingIdsAll.length;
    missingBeforeCarryForward = missingIdsAll.length;

    const missingIds = carryForwardMax > 0 ? missingIdsAll.slice(0, carryForwardMax) : [];

    if (!dryRun && missingIds.length) {
      // Fetch latest known price per vehicle, then write it for `priceDate`.
      // Chunk to avoid huge `in(...)` lists.
      for (const group of chunk(missingIds, 500)) {
        const { data: rows, error } = await supabase
          .from("vehicle_prices")
          .select("vehicle_id,list_price,price_date,created_at")
          .in("vehicle_id", group)
          .order("price_date", { ascending: false })
          .order("created_at", { ascending: false });

        if (error) throw new Error(error.message);

        const latestById = new Map<string, { vehicle_id: string; list_price: number }>();
        for (const r of (rows ?? []) as Array<{ vehicle_id?: unknown; list_price?: unknown }>) {
          const id = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
          const price = (() => {
            const v = r.list_price;
            if (typeof v === "number" && Number.isFinite(v)) return v;
            if (typeof v === "string" && v.trim()) {
              const n = Number(v);
              if (Number.isFinite(n)) return n;
            }
            return null;
          })();
          if (!id || price === null) continue;
          if (!latestById.has(id)) latestById.set(id, { vehicle_id: id, list_price: price });
        }

        const toWrite: Array<{ vehicle_id: string; list_price: number; price_date: string; created_at: string }> = [];
        for (const id of group) {
          const latest = latestById.get(id);
          if (!latest) {
            carryForwardSkippedNoHistory += 1;
            continue;
          }
          toWrite.push({
            vehicle_id: id,
            list_price: latest.list_price,
            price_date: priceDate,
            created_at: nowIso,
          });
        }

        await upsertCarryForward({ supabase, rows: toWrite });
        carryForwarded += toWrite.length;
      }
    }

    // Estimate remaining missing after carry-forward.
    missingAfterCarryForward = Math.max(0, missingBeforeCarryForward - carryForwarded);
  }

  // NOTE: Vehicle image scraping/backfill is intentionally disabled.
  // User reported incorrect images and requested we stop updating images.
  const imageSummary: unknown = { ok: false, disabled: true };

  return NextResponse.json({
    ok: true,
    dryRun,
    priceDate,
    summary: {
      vehiclesTotal: vehicles.length,
      brandsTotal: brands.size,
      brandsTouched,
      matchedVehicles,
      writes,
      unmatchedEntries,
      carryForwardMissing,
      carryForwardMax,
      missingAfterSync,
      missingBeforeCarryForward,
      missingAfterCarryForward,
      carryForwarded,
      carryForwardSkippedNoHistory,
      brandErrors,
      imageSummary,
    },
    latencyMs: Date.now() - startedAt,
  });
}
