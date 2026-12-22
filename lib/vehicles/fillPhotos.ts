import type { createSupabaseClient } from "@/lib/supabase/client";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { parseBrandModelCardImages, type ModelCardImage } from "@/lib/sifiraracal/modelImage";
import { brandPriceListSlug } from "@/lib/sifiraracal/priceList";
import { slugifyTr } from "@/lib/sifiraracal/text";
import { MAX_PHOTO_INPUT_BYTES, resolveVehiclePhoto, saveVehiclePhoto } from "@/lib/vehicles/photoStore";

export type FillPhotosSummary = {
  /** Distinct brand + model pairs in the vehicles table. */
  models: number;
  alreadyHad: number;
  downloaded: string[];
  /** No card on the brand page carries exactly this model name; needs an upload. */
  notOnSite: string[];
  errors: Array<{ model: string; error: string }>;
  dryRun: boolean;
};

const SITE = "https://www.sifiraracal.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Exact-name key: "Ghıblı" and "Ghibli" meet, "ë-C5 Aircross" and "C5 Aircross" don't.
 * There is deliberately no partial matching: the old image repair matched "Trafic Combi" to
 * "Trafic" and similar, which is how wrong photos got in.
 */
function matchKey(value: string): string {
  return value
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function loadModels(supabase: ReturnType<typeof createSupabaseClient>) {
  const groups = new Map<string, { brand: string; model: string }>();
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("vehicles")
      .select("id,brand,model")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);

    for (const row of (data ?? []) as Array<{ brand?: unknown; model?: unknown }>) {
      const brand = typeof row.brand === "string" ? row.brand.trim() : "";
      const model = typeof row.model === "string" ? row.model.trim() : "";
      if (!brand || !model) continue;
      const k = `${matchKey(brand)}|${matchKey(model)}`;
      if (!groups.has(k)) groups.set(k, { brand, model });
    }

    if (!data || data.length < pageSize) break;
  }

  return Array.from(groups.values());
}

/** Model cards of a brand page; tries the price list's slug first (SSANGYONG -> kgm-ssangyong). */
async function loadBrandCards(brand: string): Promise<ModelCardImage[]> {
  const slugs = Array.from(new Set([brandPriceListSlug(brand), slugifyTr(brand)].filter(Boolean)));
  let lastError: unknown = null;

  for (const slug of slugs) {
    const url = `${SITE}/${slug}-modelleri`;
    try {
      const cards = parseBrandModelCardImages(await fetchHtml(url), url);
      if (cards.length) return cards;
    } catch (e) {
      lastError = e;
    }
  }

  if (lastError) throw lastError;
  return [];
}

async function downloadImage(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "image/*" }, cache: "no-store" });
  if (!res.ok) throw new Error(`Görsel indirilemedi (${res.status})`);
  const type = res.headers.get("content-type") ?? "";
  if (type && !type.startsWith("image/")) throw new Error(`Görsel değil (${type})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("Görsel boş geldi");
  if (buf.length > MAX_PHOTO_INPUT_BYTES) throw new Error("Görsel çok büyük");
  return buf;
}

/**
 * For every brand + model without a photo, takes the image from the model's own card on the
 * brand's sifiraracal.com page and stores it. Never replaces a photo that is already there,
 * bundled or uploaded.
 */
export async function fillMissingVehiclePhotos(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  dryRun: boolean;
  delayMs: number;
}): Promise<FillPhotosSummary> {
  const { supabase, dryRun, delayMs } = args;
  const models = await loadModels(supabase);

  const missingByBrand = new Map<string, Array<{ brand: string; model: string }>>();
  let alreadyHad = 0;
  for (const m of models) {
    if (await resolveVehiclePhoto(m.brand, m.model)) {
      alreadyHad += 1;
      continue;
    }
    const k = matchKey(m.brand);
    const list = missingByBrand.get(k) ?? [];
    list.push(m);
    missingByBrand.set(k, list);
  }

  const downloaded: string[] = [];
  const notOnSite: string[] = [];
  const errors: FillPhotosSummary["errors"] = [];

  for (const list of missingByBrand.values()) {
    const brand = list[0].brand;

    let cards: ModelCardImage[];
    try {
      cards = await loadBrandCards(brand);
    } catch (e) {
      const error = e instanceof Error ? e.message : "Bilinmeyen hata";
      for (const m of list) errors.push({ model: `${m.brand} ${m.model}`, error: `Marka sayfası: ${error}` });
      continue;
    }

    // Two different images under one name would be a guess; leave those to an upload.
    const byName = new Map<string, string | null>();
    for (const c of cards) {
      const k = matchKey(c.model);
      const prev = byName.get(k);
      byName.set(k, prev === undefined || prev === c.imageUrl ? c.imageUrl : null);
    }

    for (const m of list) {
      const label = `${m.brand} ${m.model}`;
      const imageUrl = byName.get(matchKey(m.model));
      if (!imageUrl) {
        notOnSite.push(label);
        continue;
      }
      if (dryRun) {
        downloaded.push(label);
        continue;
      }
      try {
        const image = await downloadImage(imageUrl);
        const { written } = await saveVehiclePhoto({
          brand: m.brand,
          model: m.model,
          image,
          source: "site",
          sourceUrl: imageUrl,
          overwrite: false,
        });
        if (written) downloaded.push(label);
        else alreadyHad += 1;
      } catch (e) {
        errors.push({ model: label, error: e instanceof Error ? e.message : "Bilinmeyen hata" });
      }
      if (delayMs > 0) await sleep(delayMs);
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  return { models: models.length, alreadyHad, downloaded, notOnSite, errors, dryRun };
}
