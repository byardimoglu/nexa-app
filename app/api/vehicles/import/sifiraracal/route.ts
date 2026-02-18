import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandModelsPage } from "@/lib/sifiraracal/parse";
import { ccToEngineVolume, extractEnginePowerHp, parseBrandPriceListPage } from "@/lib/sifiraracal/priceList";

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

async function findOrCreateVehicleId(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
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
}): Promise<{ id: string; created: boolean } | null> {
  const {
    supabase,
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

  // Best-effort de-dupe: treat (brand, model, model_year, package_name) as the identity.
  // Fuel/trans/engine can be corrected over time.
  const { data: existing, error: findErr } = await supabase
    .from("vehicles")
    .select("id,fuel_type,transmission,engine_volume,engine_power")
    .eq("brand", brand)
    .eq("model", model)
    .eq("model_year", modelYear)
    .eq("package_name", packageName)
    .order("created_at", { ascending: true })
    .limit(1);

  if (findErr) throw new Error(findErr.message);
  if (existing && existing.length) {
    const id = String(existing[0]?.id);

    // Keep attributes in sync (don’t create duplicates if they differ).
    const patch: Record<string, unknown> = {};
    if (fuelType && fuelType !== String(existing[0]?.fuel_type ?? "")) patch.fuel_type = fuelType;
    if (transmission && transmission !== String(existing[0]?.transmission ?? "")) patch.transmission = transmission;
    if (engineVolume && engineVolume !== String(existing[0]?.engine_volume ?? "")) patch.engine_volume = engineVolume;
    if (enginePower && enginePower !== String(existing[0]?.engine_power ?? "")) patch.engine_power = enginePower;

    if (!dryRun && Object.keys(patch).length) {
      const { error: updErr } = await supabase.from("vehicles").update(patch).eq("id", id);
      if (updErr) throw new Error(updErr.message);
    }

    return { id, created: false };
  }

  if (dryRun) return null;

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
  if (!inserted?.id) return null;

  return { id: String(inserted.id), created: true };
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

    const brandModelsUrl = `https://www.sifiraracal.com/${brandSlug}-modelleri`;
    const brandPriceListUrl = `https://www.sifiraracal.com/${brandSlug}-fiyat-listesi`;

    const [brandModelsHtml, brandPriceListHtml] = await Promise.all([
      fetchHtml(brandModelsUrl),
      fetchHtml(brandPriceListUrl),
    ]);

    const models = parseBrandModelsPage(brandModelsHtml);
    const modelByUrlPath = new Map<string, { brand: string; model: string }>();
    for (const m of models) {
      modelByUrlPath.set(m.urlPath, { brand: m.brand, model: m.model });
    }

    const entriesAll = parseBrandPriceListPage(brandPriceListHtml);

    // Limit by model count and max variants per model.
    const modelsPicked = new Set<string>();
    const perModelCount = new Map<string, number>();
    const entries: typeof entriesAll = [];

    for (const e of entriesAll) {
      const key = e.modelBasePath;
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

    const errors: Array<{ urlPath: string; error: string }> = [];

    const nowIso = new Date().toISOString();
    const priceDate = nowIso.slice(0, 10);

    variantsTotal = entries.length;

    for (const e of entries) {
      try {
        const info = modelByUrlPath.get(e.modelBasePath);

        const brand = String((info?.brand || brandSlug) ?? brandSlug).toUpperCase();
        const model = String(info?.model || "");

        const modelYear = e.modelYear ?? year;

        const engineVolume = ccToEngineVolume(e.engineCc);
        const enginePower = extractEnginePowerHp(e.packageName);

        const fuelType = e.fuel || "";
        const transmission = e.transmission || "";

        const vehicleRef = await findOrCreateVehicleId({
          supabase,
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

        if (!vehicleRef) continue;
        if (vehicleRef.created) vehiclesCreated += 1;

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
          urlPath: e.variantUrlPath,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    return NextResponse.json({
      ok: true,
      summary: {
        brandSlug,
        brandModelsUrl,
        brandPriceListUrl,
        modelsFound: models.length,
        modelsProcessed: modelsPicked.size,
        variantsTotal,
        vehiclesCreated,
        pricesInserted,
        pricesUpdated,
        dryRun,
        errors,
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
