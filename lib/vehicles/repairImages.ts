import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandModelsPage } from "@/lib/sifiraracal/parse";
import { parseModelPageImageUrl } from "@/lib/sifiraracal/modelImage";
import { normalizeKey, slugifyTr } from "@/lib/sifiraracal/text";

type VehicleRow = { id: string; brand: string; model: string; image_url?: string | null };

export type RepairImagesArgs = {
  supabase: ReturnType<typeof createSupabaseClient>;
  limitVehicles: number;
  dryRun: boolean;
  delayMs: number;
};

export type RepairImagesSummary = {
  considered: number;
  updated: number;
  skipped: number;
  errorsCount: number;
  errors: Array<{ id: string; brand: string; model: string; error: string }>;
  dryRun: boolean;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function isMissingImageUrl(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  return !value.trim();
}

function bestModelPath(modelMap: Map<string, string>, model: string): string {
  const key = normalizeKey(model);
  if (!key) return "";

  const exact = modelMap.get(key);
  if (exact) return exact;

  // Fuzzy fallback: choose the longest key contained in the model string.
  // Example: DB model "Trafic Combi" vs site model "Trafic".
  let best: { k: string; path: string } | null = null;
  for (const [k, path] of modelMap.entries()) {
    if (!k) continue;
    if (key.includes(k) || k.includes(key)) {
      if (!best || k.length > best.k.length) best = { k, path };
    }
  }
  return best?.path ?? "";
}

export async function repairVehicleImages(args: RepairImagesArgs): Promise<RepairImagesSummary> {
  const { supabase, limitVehicles, delayMs, dryRun } = args;

  const { data: vehicles, error: selErr } = await supabase
    .from("vehicles")
    .select("id,brand,model,image_url")
    .or('image_url.is.null,image_url.eq.""')
    .order("created_at", { ascending: false })
    .limit(limitVehicles);

  if (selErr) {
    const msg = selErr.message || "Query failed";
    const isSchema = /column\s+.*image_url|Could not find the 'image_url' column/i.test(msg);
    throw new Error(
      isSchema
        ? "DB migration required: vehicles.image_url kolonunu ekleyin (scripts/sql/vehicles_add_image_url.sql)."
        : msg,
    );
  }

  const missing = ((vehicles ?? []) as VehicleRow[]).filter((v) => isMissingImageUrl((v as any).image_url));

  // De-dupe by brand+model to avoid fetching the same model page many times.
  // Many rows differ only by year/package but share the same hero image.
  const groups = new Map<
    string,
    {
      brand: string;
      model: string;
      ids: string[];
    }
  >();

  for (const v of missing) {
    const id = String((v as any).id ?? "");
    const brand = String((v as any).brand ?? "").trim();
    const model = String((v as any).model ?? "").trim();
    if (!id || !brand || !model) continue;

    const k = `${normalizeKey(brand)}|${normalizeKey(model)}`;
    const prev = groups.get(k);
    if (prev) prev.ids.push(id);
    else groups.set(k, { brand, model, ids: [id] });
  }

  // brandKey -> (modelKey -> urlPath)
  const brandToModelPath = new Map<string, Map<string, string>>();

  async function getModelPathFor(brand: string): Promise<Map<string, string>> {
    const brandKey = normalizeKey(brand);
    const cached = brandToModelPath.get(brandKey);
    if (cached) return cached;

    const brandSlug = slugifyTr(brand);
    if (!brandSlug) {
      const empty = new Map<string, string>();
      brandToModelPath.set(brandKey, empty);
      return empty;
    }

    const url = `https://www.sifiraracal.com/${brandSlug}-modelleri`;
    const html = await fetchHtml(url);
    const models = parseBrandModelsPage(html);

    const map = new Map<string, string>();
    for (const m of models) {
      const modelKey = normalizeKey(m.model);
      if (!modelKey) continue;
      if (m.urlPath) map.set(modelKey, m.urlPath);
    }

    brandToModelPath.set(brandKey, map);
    return map;
  }

  let updated = 0;
  let skipped = 0;
  const errors: Array<{ id: string; brand: string; model: string; error: string }> = [];

  // Count invalid rows as skipped.
  skipped += Math.max(0, missing.length - Array.from(groups.values()).reduce((acc, g) => acc + g.ids.length, 0));

  for (const g of groups.values()) {
    const brand = g.brand;
    const model = g.model;

    try {
      const modelMap = await getModelPathFor(brand);
      const urlPath = bestModelPath(modelMap, model);
      if (!urlPath) {
        skipped += g.ids.length;
        continue;
      }

      const modelUrl = new URL(urlPath, "https://www.sifiraracal.com").toString();
      const html = await fetchHtml(modelUrl);
      const imageUrl = parseModelPageImageUrl(html, modelUrl);

      if (!imageUrl) {
        skipped += g.ids.length;
        continue;
      }

      if (!dryRun) {
        const { error: updErr } = await supabase.from("vehicles").update({ image_url: imageUrl }).in("id", g.ids);
        if (updErr) throw new Error(updErr.message);
      }

      updated += g.ids.length;
    } catch (e) {
      for (const id of g.ids) {
        errors.push({
          id,
          brand,
          model,
          error: e instanceof Error ? e.message : "Unknown error",
        });
      }
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  return {
    considered: (vehicles ?? []).length,
    updated,
    skipped,
    errorsCount: errors.length,
    errors: errors.slice(0, 20),
    dryRun,
  };
}
