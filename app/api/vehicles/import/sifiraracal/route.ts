import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandNameFromPriceListPage, parseBrandPriceListPage } from "@/lib/sifiraracal/priceList";
import { decodeHtmlEntities, normalizeKey } from "@/lib/sifiraracal/text";

type ImportBody = {
  brandSlug: string;
  year?: number;
  maxModels?: number;
  maxVariantsPerModel?: number;
  dryRun?: boolean;
  delayMs?: number;
};

function clampInt(value: unknown, fallback: number, min: number, max: number) {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

type ExistingVehicle = {
  id: string;
  fuel_type: string | null;
  transmission: string | null;
  engine_volume: string | null;
  engine_power: string | null;
};

type ExistingIndex = {
  /** brand|model|year|package */
  byYear: Map<string, ExistingVehicle>;
  /** brand|model|package -- the same trim filed under any model year */
  anyYear: Map<string, ExistingVehicle>;
};

/**
 * Identity of a vehicle: brand, model, package and optionally year, compared loosely.
 *
 * Loosely matters. Package names reach the table from several imports over time and
 * differ in ways that mean nothing to a reader -- "Minib&#252;s" against "Minibüs",
 * a doubled space, a stray capital. Comparing the raw strings makes those look like
 * different cars and fills the vehicle list with duplicates of the same trim.
 */
function vehicleIdentity(args: {
  brand: string;
  model: string;
  modelYear: number | null;
  packageName: string;
}): string {
  const { brand, model, modelYear, packageName } = args;
  return [
    normalizeKey(decodeHtmlEntities(brand)),
    normalizeKey(decodeHtmlEntities(model)),
    modelYear === null ? "" : String(modelYear),
    normalizeKey(decodeHtmlEntities(packageName)),
  ].join("|");
}

/** Every vehicle we already hold for the brand, indexed for both lookups. */
async function fetchExistingIndex(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  brand: string;
  pageSize: number;
  maxPages: number;
}): Promise<ExistingIndex> {
  const { supabase, brand, pageSize, maxPages } = args;
  const index: ExistingIndex = { byYear: new Map(), anyYear: new Map() };

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;

    const { data, error } = await supabase
      .from("vehicles")
      .select("id,brand,model,model_year,package_name,fuel_type,transmission,engine_volume,engine_power")
      .eq("brand", brand)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const modelYearRaw = Number(r.model_year);
      const modelYear = Number.isFinite(modelYearRaw) ? modelYearRaw : null;

      const parts = {
        brand: String(r.brand ?? ""),
        model: String(r.model ?? ""),
        packageName: String(r.package_name ?? ""),
      };

      const vehicle: ExistingVehicle = {
        id: String(r.id),
        fuel_type: (r.fuel_type as string | null) ?? null,
        transmission: (r.transmission as string | null) ?? null,
        engine_volume: (r.engine_volume as string | null) ?? null,
        engine_power: (r.engine_power as string | null) ?? null,
      };

      // Oldest row wins in both maps: it is the one other tables already point at.
      if (modelYear !== null) {
        const yearKey = vehicleIdentity({ ...parts, modelYear });
        if (!index.byYear.has(yearKey)) index.byYear.set(yearKey, vehicle);
      }

      const anyKey = vehicleIdentity({ ...parts, modelYear: null });
      if (!index.anyYear.has(anyKey)) index.anyYear.set(anyKey, vehicle);
    }

    if (rows.length < pageSize) break;
  }

  return index;
}

async function findOrCreateVehicleId(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  existing: ExistingIndex;
  brand: string;
  model: string;
  modelYear: number;
  packageName: string;
  fuelType: string;
  transmission: string;
  engineVolume: string | null;
  enginePower: string | null;
  createdAtIso: string;
  dryRun: boolean;
}): Promise<{ id: string; created: boolean; changedFields: string[] }> {
  const {
    supabase,
    existing: index,
    brand,
    model,
    modelYear,
    packageName,
    fuelType,
    transmission,
    engineVolume,
    enginePower,
    createdAtIso,
    dryRun,
  } = args;

  const yearKey = vehicleIdentity({ brand, model, modelYear, packageName });
  const anyYearKey = vehicleIdentity({ brand, model, modelYear: null, packageName });

  // Fall back to any model year, because the price list stopped publishing one. Filing
  // a trim we already carry under 2025 as a fresh 2026 row would just show the same car
  // twice in the vehicle list, once with a stale price.
  const existing = index.byYear.get(yearKey) ?? index.anyYear.get(anyYearKey);

  if (existing) {
    // Fill in what the vehicle lacks; never overwrite what it has. The price list's fuel
    // and power columns are unreliable (it lists an Audi S5 TFSI as "Elektrik, 18 kW"),
    // and syncing them blindly replaced correct data with that.
    const patch: Record<string, unknown> = {};
    if (fuelType && !existing.fuel_type) patch.fuel_type = fuelType;
    if (transmission && !existing.transmission) patch.transmission = transmission;
    if (engineVolume && !existing.engine_volume) patch.engine_volume = engineVolume;
    if (enginePower && !existing.engine_power) patch.engine_power = enginePower;

    if (!dryRun && Object.keys(patch).length) {
      const { error: updErr } = await supabase.from("vehicles").update(patch).eq("id", existing.id);
      if (updErr) throw new Error(updErr.message);
    }

    return { id: existing.id, created: false, changedFields: Object.keys(patch) };
  }

  // Counted as created even on a dry run, so a dry run can answer "how many new cars
  // would this add?" -- the whole reason to run one.
  if (dryRun) return { id: "", created: true, changedFields: [] };

  const insertRow: Record<string, unknown> = {
    brand,
    model,
    model_year: modelYear,
    package_name: packageName,
    fuel_type: fuelType,
    transmission,
    engine_volume: engineVolume ?? null,
    engine_power: enginePower ?? null,
    created_at: createdAtIso,
  };

  const { data: inserted, error: insErr } = await supabase
    .from("vehicles")
    .insert(insertRow)
    .select("id")
    .single();

  if (insErr) throw new Error(insErr.message);
  if (!inserted?.id) throw new Error(`Vehicle insert returned no id: ${brand} ${model} ${packageName}`);

  const created: ExistingVehicle = {
    id: String(inserted.id),
    fuel_type: fuelType || null,
    transmission: transmission || null,
    engine_volume: engineVolume,
    engine_power: enginePower,
  };
  // So a second price list row for the same trim reuses this one instead of inserting again.
  index.byYear.set(yearKey, created);
  index.anyYear.set(anyYearKey, created);

  return { id: created.id, created: true, changedFields: [] };
}

async function upsertVehiclePrice(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  vehicleId: string;
  priceTry: number;
  priceDate: string;
  createdAtIso: string;
  dryRun: boolean;
}): Promise<"inserted" | "updated" | "skipped"> {
  const { supabase, vehicleId, priceTry, priceDate, createdAtIso, dryRun } = args;

  const { data: existing, error: findErr } = await supabase
    .from("vehicle_prices")
    .select("id,created_at")
    .eq("vehicle_id", vehicleId)
    .eq("price_date", priceDate)
    .order("created_at", { ascending: false })
    .limit(1);

  if (findErr) throw new Error(findErr.message);

  if (existing && existing.length) {
    if (dryRun) return "skipped";
    const id = String(existing[0]?.id);
    const { error: updErr } = await supabase
      .from("vehicle_prices")
      .update({ list_price: priceTry })
      .eq("id", id);
    if (updErr) throw new Error(updErr.message);
    return "updated";
  }

  if (dryRun) return "skipped";

  const { error: insErr } = await supabase.from("vehicle_prices").insert({
    vehicle_id: vehicleId,
    list_price: priceTry,
    price_date: priceDate,
    created_at: createdAtIso,
  });

  if (insErr) throw new Error(insErr.message);
  return "inserted";
}

export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<ImportBody>;
    const brandSlug = String(body.brandSlug ?? "").trim().toLowerCase();
    if (!brandSlug) {
      return NextResponse.json(
        { ok: false, error: "brandSlug is required", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const year = clampInt(body.year, new Date().getFullYear(), 2000, 2100);
    const maxModels = clampInt(body.maxModels, 30, 1, 200);
    const maxVariantsPerModel = clampInt(body.maxVariantsPerModel, 50, 1, 300);
    const delayMs = clampInt(body.delayMs, 250, 0, 5000);
    const dryRun = Boolean(body.dryRun);

    const supabase = createSupabaseClient();

    const brandPriceListUrl = `https://www.sifiraracal.com/${brandSlug}-fiyat-listesi`;
    const brandPriceListHtml = await fetchHtml(brandPriceListUrl);

    const brandName = parseBrandNameFromPriceListPage(brandPriceListHtml) ?? brandSlug;
    const entriesAll = parseBrandPriceListPage(brandPriceListHtml);

    // Limit by model count and max variants per model.
    const modelsPicked = new Set<string>();
    const perModelCount = new Map<string, number>();
    const entries: typeof entriesAll = [];

    for (const e of entriesAll) {
      const key = e.model;
      if (!modelsPicked.has(key)) {
        if (modelsPicked.size >= maxModels) continue;
        modelsPicked.add(key);
      }

      const n = perModelCount.get(key) ?? 0;
      if (n >= maxVariantsPerModel) continue;
      perModelCount.set(key, n + 1);
      entries.push(e);
    }

    let vehiclesCreated = 0;
    let pricesInserted = 0;
    let pricesUpdated = 0;
    let variantsTotal = 0;
    // What the run adds or changes, by name, so a dry run can be reviewed before the real one.
    const newVehicles: Array<{
      model: string;
      packageName: string;
      priceTry: number;
      fuel: string;
      transmission: string;
      engineVolume: string | null;
      enginePower: string | null;
    }> = [];
    const changedVehicles: Array<{ model: string; packageName: string; fields: string[] }> = [];

    const errors: Array<{ variant: string; error: string }> = [];

    const nowIso = new Date().toISOString();
    const priceDate = nowIso.slice(0, 10);

    variantsTotal = entries.length;

    const brand = brandName.toUpperCase();
    const existing = await fetchExistingIndex({
      supabase,
      brand,
      pageSize: 1000,
      maxPages: 20,
    });

    for (const e of entries) {
      try {
        const model = e.model;

        // The price list dropped its per-variant model year, so everything imported now
        // is filed under the requested year (defaults to the current one).
        const modelYear = year;

        const engineVolume = e.engineVolume;
        const enginePower = e.enginePower;

        const fuelType = e.fuel || "";
        const transmission = e.transmission || "";

        const vehicleRef = await findOrCreateVehicleId({
          supabase,
          existing,
          brand,
          model,
          modelYear,
          packageName: e.packageName,
          fuelType,
          transmission,
          engineVolume,
          enginePower,
          createdAtIso: nowIso,
          dryRun,
        });

        if (vehicleRef.created) {
          vehiclesCreated += 1;
          newVehicles.push({
            model,
            packageName: e.packageName,
            priceTry: e.priceTry,
            fuel: fuelType,
            transmission,
            engineVolume,
            enginePower,
          });
        } else if (vehicleRef.changedFields.length) {
          changedVehicles.push({ model, packageName: e.packageName, fields: vehicleRef.changedFields });
        }
        // A dry run has no row to hang a price on.
        if (!vehicleRef.id) continue;

        const upsertRes = await upsertVehiclePrice({
          supabase,
          vehicleId: vehicleRef.id,
          priceTry: e.priceTry,
          priceDate,
          createdAtIso: nowIso,
          dryRun,
        });

        if (upsertRes === "inserted") pricesInserted += 1;
        if (upsertRes === "updated") pricesUpdated += 1;

        if (delayMs > 0) await sleep(delayMs);
      } catch (err) {
        errors.push({
          variant: `${e.model} ${e.packageName}`.trim(),
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    return NextResponse.json({
      ok: true,
      summary: {
        brandSlug,
        brandName,
        brandPriceListUrl,
        modelsFound: new Set(entriesAll.map((e) => e.model)).size,
        modelsProcessed: modelsPicked.size,
        variantsTotal,
        vehiclesCreated,
        pricesInserted,
        pricesUpdated,
        dryRun,
        errors,
        newVehicles,
        changedVehicles,
      },
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
