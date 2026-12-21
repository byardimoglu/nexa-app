import * as cheerio from "cheerio";

import { decodeHtmlEntities, normalizeKey } from "./text";

export type BrandModelPriceRange = {
  brand: string;
  model: string;
  urlPath: string;
  minPrice: number;
  maxPrice: number;
  modelKey: string;
};

function cleanText(s: string): string {
  return decodeHtmlEntities(s).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * The card prints "1,789,000 TL" alone, or "1,789,000 TL" and "- 2,013,000 TL" as two
 * cells of a range. Each cell is read on its own: joining the card's text first would
 * glue the model name's digits onto the price ("e-C3" + "1,640,000" -> 31,640,000).
 */
function parsePrices(cells: string[]): { minPrice: number; maxPrice: number } | null {
  const prices = cells
    .filter((c) => /TL/i.test(c))
    .map((c) => Number(c.replace(/[^0-9]/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!prices.length) return null;
  return { minPrice: Math.min(...prices), maxPrice: Math.max(...prices) };
}

/**
 * Parses brand models pages like https://www.sifiraracal.com/audi-modelleri
 *
 * Each model is a card linking to `/<brand>-modelleri/<model-slug>`, holding the brand
 * in an <h6>, the model name in the <span> right after it, and one or two TL prices.
 */
export function parseBrandModelsPage(html: string): BrandModelPriceRange[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const results: BrandModelPriceRange[] = [];
  const seen = new Set<string>();

  $("a[href*=\"-modelleri/\"]").each((_, a) => {
    const href = cleanText($(a).attr("href") ?? "");
    if (!href) return;

    const urlPath = href.startsWith("/") ? href : `/${href}`;
    // Model landing pages only: sub-pages like `.../berlingo-yorumlari` are not models.
    if (!/^\/[a-z0-9\-]+-modelleri\/[^\/]+$/i.test(urlPath)) return;
    if (seen.has(urlPath)) return;

    const heading = $(a).find("h6").first();
    if (!heading.length) return;

    const modelSpan = heading.next("span");
    const brand = cleanText(heading.text());
    const model = cleanText(modelSpan.text());
    if (!brand || !model) return;

    const priceCells = modelSpan
      .nextAll("div")
      .first()
      .children("span")
      .toArray()
      .map((s) => cleanText($(s).text()));

    const prices = parsePrices(priceCells);
    if (!prices) return;

    seen.add(urlPath);
    results.push({
      brand,
      model,
      urlPath,
      minPrice: prices.minPrice,
      maxPrice: prices.maxPrice,
      modelKey: normalizeKey(model),
    });
  });

  return results;
}
