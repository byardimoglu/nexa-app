import { decodeHtmlEntities, normalizeKey } from "./text";

export type BrandModelPriceRange = {
  brand: string;
  model: string;
  urlPath: string;
  minPrice: number;
  maxPrice: number;
  modelKey: string;
};

function safeInt(value: string): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

/**
 * Parses brand models pages like https://www.sifiraracal.com/audi-modelleri
 * which contain JS calls like: add('Audi','Q7','/audi-modelleri/q7', ..., 123, 456, ...)
 */
export function parseBrandModelsPage(html: string): BrandModelPriceRange[] {
  if (!html) return [];

  const results: BrandModelPriceRange[] = [];

  // Capture: brand, model, urlPath, minPrice, maxPrice
  // We keep this permissive because the add(...) signature has many params.
  const re =
    /add\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'(\/[^']+)'[\s\S]*?,\s*(\d{4,})\s*,\s*(\d{4,})\s*,/g;

  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const brand = decodeHtmlEntities(m[1] ?? "");
    const model = decodeHtmlEntities(m[2] ?? "");
    const urlPath = m[3] ?? "";
    const minRaw = m[4] ?? "";
    const maxRaw = m[5] ?? "";

    const minPrice = safeInt(minRaw);
    const maxPrice = safeInt(maxRaw);
    if (!brand || !model || !urlPath) continue;
    if (minPrice === null || maxPrice === null) continue;

    results.push({
      brand,
      model,
      urlPath,
      minPrice,
      maxPrice,
      modelKey: normalizeKey(model),
    });
  }

  return results;
}
