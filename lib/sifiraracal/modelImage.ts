import * as cheerio from "cheerio";

export function parseModelPageImageUrl(html: string, baseUrl: string): string | null {
  if (!html) return null;

  const $ = cheerio.load(html);

  const candidates = [
    $("meta[property=\"og:image\"]").attr("content"),
    $("meta[name=\"twitter:image\"]").attr("content"),
    $("meta[property=\"og:image:url\"]").attr("content"),
  ]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  const first = candidates[0];
  if (!first) return null;

  try {
    return new URL(first, baseUrl).toString();
  } catch {
    return null;
  }
}

export type ModelCardImage = { model: string; imageUrl: string };

/**
 * The photo on each model card of a brand page (https://www.sifiraracal.com/renault-modelleri).
 * A card is the `<a href="/<marka>-modelleri/<model>">` holding the brand in an `h6`, the model
 * name in the `span` after it, and a 217×100 side-view image. The bundled photos in
 * public/vehicle-images were taken from these cards by hand.
 *
 * Unlike the model page's og:image (often a news or banner shot), the card image always shows
 * the model named on the same card.
 */
export function parseBrandModelCardImages(html: string, baseUrl: string): ModelCardImage[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const out: ModelCardImage[] = [];
  const seen = new Set<string>();

  $('a[href*="-modelleri/"]').each((_, a) => {
    const heading = $(a).find("h6").first();
    if (!heading.length) return;
    const model = heading.next("span").text().replace(/\s+/g, " ").trim();
    if (!model) return;

    const img =
      $(a).find('img[width="217"]').first().attr("src") ??
      $(a)
        .find("img")
        .toArray()
        .map((el) => $(el).attr("src") ?? "")
        .find((src) => /\/(resim\/model|images\/modelListImage)\//i.test(src));
    if (!img) return;

    let imageUrl: string;
    try {
      const u = new URL(img.trim(), baseUrl);
      // Cards with no photo on the site carry a bare ".../public" src, which redirects to a login page.
      if (!/\.(webp|png|jpe?g|avif)$/i.test(u.pathname)) return;
      imageUrl = u.toString();
    } catch {
      return;
    }

    const dedupe = `${model}|${imageUrl}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    out.push({ model, imageUrl });
  });

  return out;
}
