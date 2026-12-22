import * as cheerio from "cheerio";
import type { Element } from "domhandler";

import { decodeHtmlEntities, slugifyTr } from "./text";

/**
 * Brands whose price list moved to an address that isn't their own name. The old
 * address still answers 200 with an empty template, so nothing fails: the brand just
 * silently gets no prices.
 */
const PRICE_LIST_SLUGS: Record<string, string> = {
  ssangyong: "kgm-ssangyong",
};

/** "SSANGYONG" -> "kgm-ssangyong", "LAND ROVER" -> "land-rover" */
export function brandPriceListSlug(brand: string): string {
  const slug = slugifyTr(brand);
  return PRICE_LIST_SLUGS[slug] ?? slug;
}

export type BrandPriceListEntry = {
  /** Model name as printed in the "<Model> Fiyat Listesi" heading, e.g. "Jumpy Panelvan". */
  model: string;
  packageName: string;
  engineVolume: string | null;
  enginePower: string | null;
  transmission: string;
  fuel: string;
  priceTry: number;
};

function cleanText(s: string): string {
  return decodeHtmlEntities(s).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseTryPrice(text: string): number | null {
  const t = cleanText(text);
  if (!t) return null;
  if (!/\bTL\b/i.test(t) && !/₺/.test(t)) return null;

  // Common formats: "1.836.000 TL", "1,836,000 TL", "1836000 TL"
  const digits = t.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n) || n <= 0) return null;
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
 * Engine displacement in liters, read out of the package name ("1.5 eTSI" -> "1.5").
 *
 * The price list used to publish a dedicated cc column; the current layout replaced
 * it with power, so the package name is the only place displacement survives. Names
 * carry other decimals too -- "9.5m3" is a van's cargo volume, not an engine -- so
 * numbers followed by m3/m³ are skipped and the first plausible displacement wins.
 * Without that skip, "5+1, 7.6m3, 2.0L EcoBlue" read as a 7.6-litre engine. Electric
 * variants and Mercedes-style names ("AMG 220 4MATIC") legitimately have none.
 */
export function extractEngineVolume(packageName: string): string | null {
  const t = cleanText(packageName);

  for (const m of t.matchAll(/(?:^|[\s(])(\d\.\d)(?![\d.])(?!\s*m[3³])/gi)) {
    const liters = Number(m[1]);
    if (liters >= 0.6 && liters <= 8.0) return m[1] ?? null;
  }

  return null;
}

export function extractEnginePowerHp(text: string): string | null {
  const t = cleanText(text);
  const m = t.match(/\b(\d{2,4})\s*(?:HP|PS|bg)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return `${Math.trunc(n)} HP`;
}

/**
 * Power as the package name states it: "TFSI 110 kW S tronic" -> "110 kW",
 * "1.6L 180 PS DCT" -> "180 HP". kW wins when both appear ("83 kW/113 HP").
 * Battery sizes ("44 kWh") are not power and don't match.
 */
export function extractEnginePowerFromName(packageName: string): string | null {
  const t = cleanText(packageName);
  const kw = t.match(/\b(\d{2,4})(?:[.,]\d+)?\s*kW\b/i);
  if (kw) return `${Number(kw[1])} kW`;
  return extractEnginePowerHp(t);
}

/**
 * Reads the "Güç" cell.
 *
 * The cell is a bare number whose unit depends on the drivetrain: kW for electric
 * cars, horsepower for everything else. Some rows spell "160 kW" out; empty rows
 * are written as "-" or "0".
 */
function parseEnginePower(cell: string, fuel: string): string | null {
  const t = cleanText(cell);
  if (!t) return null;

  const kw = t.match(/\b(\d{1,4})\s*kW\b/i);
  if (kw) return `${Number(kw[1])} kW`;

  const m = t.match(/^(\d{1,4})$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;

  return fuel === "Elektrik" ? `${n} kW` : `${n} HP`;
}

/**
 * Brand name as the price list page prints it ("DS Automobiles", "Mercedes").
 *
 * The first <h1> on the page holds nothing but the brand; later <h1>s belong to the SEO
 * copy at the bottom. Used so an imported vehicle lands under the same brand spelling
 * the rest of the table already uses.
 */
export function parseBrandNameFromPriceListPage(html: string): string | null {
  if (!html) return null;

  const $ = cheerio.load(html);
  const name = cleanText($("h1").first().text());
  if (!name || name.length > 40) return null;
  return name;
}

/**
 * Parses brand price list pages like https://www.sifiraracal.com/citroen-fiyat-listesi
 *
 * The page prints one block per model: an "<Model> Fiyat Listesi" heading followed by a
 * table whose header row labels the columns (Versiyon / Güç / Vites / Yakıt / Liste Fiyatı
 * / Kampanya Fiyatı) and whose rows are <span> cells in the same order.
 *
 * Columns are located by their header label rather than by position, so an added or
 * reordered column doesn't silently shift the price into the wrong field.
 *
 * NOTE: the layout carries no model year and no link to the variant page. Callers match
 * on brand/model/package alone and apply a price to every model year of that package.
 */
export function parseBrandPriceListPage(html: string): BrandPriceListEntry[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const results: BrandPriceListEntry[] = [];

  const isVersionLabel = (el: Element) => /^Versiyon$/i.test(cleanText($(el).text()));

  $("h5").each((_, h5) => {
    const heading = cleanText($(h5).text());
    const headingMatch = heading.match(/^(.*?)\s*Fiyat\s*Listesi$/i);
    if (!headingMatch) return;

    const model = (headingMatch[1] ?? "").trim();
    if (!model) return;

    // Climb to the nearest ancestor that also holds this model's table. Stopping at the
    // first match matters: a higher ancestor would cover every model on the page.
    let block: cheerio.Cheerio<Element> | null = null;
    let cur: cheerio.Cheerio<Element> = $(h5);
    for (let i = 0; i < 6; i += 1) {
      const parent = cur.parent();
      if (!parent.length) break;
      if (parent.find("span").toArray().some(isVersionLabel)) {
        block = parent;
        break;
      }
      cur = parent;
    }
    if (!block) return;

    const headerRow = block
      .find("div")
      .filter((_i, d) => $(d).children("span").toArray().some(isVersionLabel))
      .first();
    if (!headerRow.length) return;

    const labels = headerRow
      .children("span")
      .toArray()
      .map((s) => cleanText($(s).text()));

    const findCol = (re: RegExp) => labels.findIndex((l) => re.test(l));
    const iPackage = findCol(/^Versiyon$/i);
    const iPower = findCol(/^Güç$/i);
    const iTransmission = findCol(/^Vites$/i);
    const iFuel = findCol(/^Yakıt$/i);
    // "Kampanya Fiyatı" must not win here; anchor on the list price.
    const iPrice = findCol(/^Liste\s*Fiyat/i);
    if (iPackage < 0 || iPrice < 0) return;

    headerRow.nextAll("div").each((_i, row) => {
      const cells = $(row)
        .children("span")
        .toArray()
        .map((s) => cleanText($(s).text()));
      if (!cells.length) return;

      const packageName = cells[iPackage] ?? "";
      if (!packageName) return;

      const priceTry = parseTryPrice(cells[iPrice] ?? "");
      if (priceTry === null) return;

      const fuel = normalizeFuelType(iFuel >= 0 ? cells[iFuel] ?? "" : "");
      const transmission = normalizeTransmission(iTransmission >= 0 ? cells[iTransmission] ?? "" : "");

      results.push({
        model,
        packageName,
        engineVolume: extractEngineVolume(packageName),
        // The name first: the "Güç" column mixes units (an Avenger listed as 25 kW, an
        // A3 "110 kW" as 110 HP), while the name carries what the dealer sells.
        enginePower:
          extractEnginePowerFromName(packageName) ??
          (iPower >= 0 ? parseEnginePower(cells[iPower] ?? "", fuel) : null),
        transmission,
        fuel,
        priceTry,
      });
    });
  });

  return results;
}
