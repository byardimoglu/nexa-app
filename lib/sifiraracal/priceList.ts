import * as cheerio from "cheerio";

import { decodeHtmlEntities } from "./text";

export type PriceListVariant = {
  packageName: string;
  engineCc: number | null;
  transmission: string;
  fuel: string;
  priceTry: number;
};

export type BrandPriceListEntry = {
  variantUrlPath: string;
  modelBasePath: string;
  modelYear: number | null;
  packageName: string;
  engineCc: number | null;
  transmission: string;
  fuel: string;
  priceTry: number;
};

function cleanText(s: string): string {
  return decodeHtmlEntities(s).replace(/\s+/g, " ").trim();
}

function findPriceListRow($: cheerio.CheerioAPI, a: any): cheerio.Cheerio<any> | null {
  // We want the container that represents a single price row:
  // <div>
  //   <div><a ...>Package</a></div>
  //   <div>1996cc</div>
  //   <div>Otomatik</div>
  //   <div>Dizel</div>
  //   <div>4.065.900 TL</div>
  // </div>
  // The DOM varies a bit by page, so climb up until we find a node whose direct children
  // include a TL/₺ cell and have a reasonable number of direct <div> cells.
  let cur: cheerio.Cheerio<any> = $(a).parent();
  for (let i = 0; i < 8; i += 1) {
    const parent = cur.parent();
    if (!parent || !parent.length) break;

    const cells = parent
      .children("div")
      .toArray()
      .map((d) => cleanText($(d).text()))
      .filter(Boolean);

    if (cells.length >= 3 && cells.length <= 12) {
      const hasPrice = cells.some((c) => /\bTL\b/i.test(c) || /₺/.test(c));
      if (hasPrice) return parent;
    }

    cur = parent;
  }
  return null;
}

function parseTryPrice(text: string): number | null {
  const t = cleanText(text);
  if (!t) return null;
  if (!/\bTL\b/i.test(t) && !/₺/.test(t)) return null;

  // Common formats: "1.836.000 TL", "1,836,000 TL", "1836000 TL"
  const digits = t.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function parseCc(text: string): number | null {
  const t = cleanText(text);
  if (!t) return null;
  const m = t.match(/(\d{3,5})\s*cc\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function parseModelBasePathFromVariantUrlPath(variantUrlPath: string): {
  modelBasePath: string;
  modelYear: number | null;
} | null {
  // Examples:
  // /citroen-modelleri/jumper-ozellikleri/...  -> /citroen-modelleri/jumper
  // /citroen-modelleri/2025/c5-aircross-hybrid-ozellikleri/... -> /citroen-modelleri/2025/c5-aircross-hybrid
  const m = variantUrlPath.match(/^(\/[a-z0-9\-]+-modelleri\/(?:\d{4}\/)?)([^\/]+)-ozellikleri\//i);
  if (!m) return null;
  const prefix = m[1] ?? "";
  const slug = m[2] ?? "";
  if (!prefix || !slug) return null;
  const yearMatch = prefix.match(/-modelleri\/(\d{4})\//);
  const modelYear = yearMatch ? Number(yearMatch[1]) : null;
  return { modelBasePath: `${prefix}${slug}`.replace(/\/$/, ""), modelYear };
}

function parseTryFromCompactPrice(text: string): number | null {
  const t = cleanText(text);
  if (!t) return null;
  const digits = t.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

export function normalizeTransmission(text: string): string {
  const t = cleanText(text);
  if (!t) return "";
  if (/\bManuel\b/i.test(t)) return "Manuel";
  if (/\bOtomatik\b/i.test(t)) return "Otomatik";
  return "";
}

export function normalizeFuelType(text: string): string {
  const t = cleanText(text);
  if (!t) return "";

  // Desired buckets: Benzin / Dizel / Elektrik
  if (/\bDizel\b/i.test(t)) return "Dizel";
  if (/\bElektrik\b/i.test(t)) return "Elektrik";
  if (/\bBenzin\b/i.test(t) || /\bHibrit\b/i.test(t) || /\bPlug-?in\b/i.test(t)) return "Benzin";
  return "";
}

/**
 * Parses brand price list pages like https://www.sifiraracal.com/citroen-fiyat-listesi
 * which contain repeated patterns:
 *   <a href="/citroen-modelleri/jumper-ozellikleri/...">Package</a> 2184cc Manuel Dizel 1.836.000 TL
 */
export function parseBrandPriceListPage(html: string): BrandPriceListEntry[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const results: BrandPriceListEntry[] = [];

  // NOTE: Use double-quotes inside the CSS attribute selector. Some selector engines
  // can be picky about quote types.
  $("a[href*=\"-ozellikleri/\"]").each((_, a) => {
    const hrefRaw = $(a).attr("href") ?? "";
    let variantUrlPath = cleanText(hrefRaw);
    if (!variantUrlPath) return;
    if (!variantUrlPath.startsWith("/")) variantUrlPath = `/${variantUrlPath}`;

    const row = findPriceListRow($, a);
    if (!row) return;

    // Package name: the first cell only (don't mix cc/fuel/trans/price into it).
    const firstCellText = cleanText(row.children("div").first().text());
    const packageName = firstCellText || cleanText($(a).text());
    if (!packageName) return;

    // Typical structure is a row with multiple <div> siblings, but some rows (e.g. BEV)
    // may omit the cc cell.
    const cells = row
      .children("div")
      .toArray()
      .map((d) => cleanText($(d).text()))
      .filter(Boolean);

    const textAll = cleanText(row.text());

    const priceCell = cells.find((c) => /\bTL\b/i.test(c) || /₺/.test(c)) ?? "";
    const priceTry = parseTryPrice(priceCell) ?? parseTryPrice(textAll) ?? parseTryFromCompactPrice(priceCell);
    if (priceTry === null) return;

    const engineCc = (() => {
      for (const c of cells) {
        const cc = parseCc(c);
        if (cc !== null) return cc;
      }
      return null;
    })();

    // Prefer dedicated cells for transmission/fuel so package suffixes don't override.
    const transmission = (() => {
      for (const c of cells) {
        const t = normalizeTransmission(c);
        if (t) return t;
      }
      return normalizeTransmission(`${cells.join(" ")} ${textAll}`);
    })();

    const fuel = (() => {
      for (const c of cells) {
        const f = normalizeFuelType(c);
        if (f) return f;
      }
      return normalizeFuelType(`${cells.join(" ")} ${textAll}`);
    })();

    const base = parseModelBasePathFromVariantUrlPath(variantUrlPath);
    if (!base) return;

    results.push({
      variantUrlPath,
      modelBasePath: base.modelBasePath,
      modelYear: base.modelYear,
      packageName,
      engineCc,
      transmission,
      fuel,
      priceTry,
    });
  });

  return results;
}

/**
 * Parses model pages like https://www.sifiraracal.com/citroen-modelleri/jumpy-panelvan
 * that contain a "Fiyat Listesi" table with rows like:
 *  - Package | 2184cc | Manuel | Dizel | 1.836.000 TL
 */
export function parseModelPriceListPage(html: string): PriceListVariant[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const variants: PriceListVariant[] = [];

  $("table tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 3) return;

    const cells = tds
      .toArray()
      .map((td) => cleanText($(td).text()))
      .filter(Boolean);

    if (cells.length < 3) return;

    const priceTry = parseTryPrice(cells[cells.length - 1] ?? "");
    if (priceTry === null) return;

    const packageName = cells[0] ?? "";
    if (!packageName) return;

    // Best-effort positional parse. Normalize to consistent buckets.
    const engineCc = parseCc(cells[1] ?? "");
    const transmission = normalizeTransmission(cells.join(" "));
    const fuel = normalizeFuelType(cells.join(" "));

    variants.push({
      packageName,
      engineCc,
      transmission,
      fuel,
      priceTry,
    });
  });

  return variants;
}

export function ccToEngineVolume(engineCc: number | null): string | null {
  if (typeof engineCc !== "number" || !Number.isFinite(engineCc) || engineCc <= 0) return null;
  const liters = engineCc / 1000;
  // 1499cc -> 1.5, 2184cc -> 2.2
  return liters.toFixed(1);
}

export function extractEnginePowerHp(text: string): string | null {
  const t = cleanText(text);
  const m = t.match(/\b(\d{2,3})\s*HP\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return `${Math.trunc(n)} HP`;
}
