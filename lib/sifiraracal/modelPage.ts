import * as cheerio from "cheerio";

import { fetchHtml } from "./fetch";
import { brandPriceListSlug } from "./priceList";
import { slugifyTr } from "./text";

const SITE = "https://www.sifiraracal.com";

/**
 * Exact-name key: "Ghıblı" and "Ghibli" meet, "ë-C5 Aircross" and "C5 Aircross" don't,
 * "Evolution  Turbo Tce\t" and "Evolution Turbo Tce" do. There is deliberately no partial
 * matching: the old image repair matched "Trafic Combi" to "Trafic", which is how wrong
 * photos got in.
 */
export function exactNameKey(value: string): string {
  return value
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type BrandModelCard = {
  /** Model name as the card prints it, e.g. "Boreal". */
  model: string;
  /** "/renault-modelleri/boreal" */
  urlPath: string;
  /** The card's side-view photo; null when the site has none for the model. */
  imageUrl: string | null;
};

/**
 * Model cards of a brand page (https://www.sifiraracal.com/renault-modelleri). A card is the
 * `<a href="/<marka>-modelleri/<model>">` holding the brand in an `h6`, the model name in the
 * `span` after it, and a 217×100 side-view image.
 */
export function parseBrandModelCards(html: string, baseUrl: string): BrandModelCard[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const out: BrandModelCard[] = [];
  const seen = new Set<string>();

  $('a[href*="-modelleri/"]').each((_, a) => {
    const href = ($(a).attr("href") ?? "").trim();
    const urlPath = href.startsWith("/") ? href : `/${href}`;
    // Model landing pages only: sub-pages like `.../berlingo-yorumlari` are not models.
    if (!/^\/[a-z0-9-]+-modelleri\/[^/]+$/i.test(urlPath)) return;

    const heading = $(a).find("h6").first();
    if (!heading.length) return;
    const model = heading.next("span").text().replace(/\s+/g, " ").trim();
    if (!model) return;

    const src =
      $(a).find('img[width="217"]').first().attr("src") ??
      $(a)
        .find("img")
        .toArray()
        .map((el) => $(el).attr("src") ?? "")
        .find((s) => /\/(resim\/model|images\/modelListImage)\//i.test(s));

    let imageUrl: string | null = null;
    if (src) {
      try {
        const u = new URL(src.trim(), baseUrl);
        // Cards with no photo on the site carry a bare ".../public" src, which redirects to a login page.
        if (/\.(webp|png|jpe?g|avif)$/i.test(u.pathname)) imageUrl = u.toString();
      } catch {
        imageUrl = null;
      }
    }

    const dedupe = `${model}|${urlPath}|${imageUrl ?? ""}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    out.push({ model, urlPath, imageUrl });
  });

  return out;
}

/** Model cards of a brand; tries the price list's slug first (SSANGYONG -> kgm-ssangyong). */
export async function fetchBrandModelCards(brand: string): Promise<BrandModelCard[]> {
  const slugs = Array.from(new Set([brandPriceListSlug(brand), slugifyTr(brand)].filter(Boolean)));
  let lastError: unknown = null;

  for (const slug of slugs) {
    const url = `${SITE}/${slug}-modelleri`;
    try {
      const cards = parseBrandModelCards(await fetchHtml(url), url);
      if (cards.length) return cards;
    } catch (e) {
      lastError = e;
    }
  }

  if (lastError) throw lastError;
  return [];
}

export type ModelPagePackage = {
  /** Whitespace collapsed; the site pads names with double spaces and tabs. */
  packageName: string;
  /** As the site prints it ("Benzin", "Mild Hibrit"); unreliable, see fillSpecs.ts. */
  fuel: string;
  /** Null when the card says "0 cc" (electric cars, and some rows the site got wrong). */
  engineCc: number | null;
  /** Null when the card says "0 hp". For hybrids it is the petrol engine alone. */
  powerHp: number | null;
};

function positiveInt(text: string): number | null {
  const m = text.match(/(\d{1,5})/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Package cards of a model page (https://www.sifiraracal.com/renault-modelleri/boreal): the
 * package name in a `p`, then "Yakıt", "Motor Hacmi 1332 cc", "Vites", "Motor Gücü 145 hp",
 * each a `div` with the label in a `b`. The price list has no displacement column; this is
 * the only place the site publishes it.
 */
export function parseModelPagePackages(html: string): ModelPagePackage[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const out: ModelPagePackage[] = [];

  $("b")
    .filter((_, b) => $(b).text().trim() === "Motor Hacmi")
    .each((_, b) => {
      let card = $(b).parent();
      for (let i = 0; i < 6 && !(card.find("p").length && card.text().includes("Liste Fiyatı")); i++) {
        card = card.parent();
      }
      const packageName = card.find("p").first().text().replace(/\s+/g, " ").trim();
      if (!packageName) return;

      const field = (label: string) => {
        const el = card
          .find("b")
          .filter((_, x) => $(x).text().trim() === label)
          .first();
        return el.length ? el.parent().text().replace(label, "").replace(/\s+/g, " ").trim() : "";
      };

      const power = field("Motor Gücü");
      out.push({
        packageName,
        fuel: field("Yakıt"),
        engineCc: positiveInt(field("Motor Hacmi")),
        // Only horsepower has been seen here; a kW figure is left alone rather than guessed at.
        powerHp: /\bhp\b/i.test(power) ? positiveInt(power) : null,
      });
    });

  return out;
}

export async function fetchModelPagePackages(urlPath: string): Promise<ModelPagePackage[]> {
  return parseModelPagePackages(await fetchHtml(new URL(urlPath, SITE).toString()));
}
