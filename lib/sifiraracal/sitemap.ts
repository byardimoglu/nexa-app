import { fetchHtml } from "./fetch";

/**
 * Brand slugs, read from `<loc>` entries like
 * `https://www.sifiraracal.com/citroen-fiyat-listesi`.
 *
 * Anchored on the price list page rather than `-modelleri`, because that is the page
 * the price sync actually reads; a brand without one is of no use to us.
 */
export function parseBrandSlugsFromSitemap(xml: string): string[] {
  if (!xml) return [];

  const re = /<loc>\s*https:\/\/www\.sifiraracal\.com\/([^<\/\s]+)-fiyat-listesi\s*<\/loc>/gi;
  const slugs = new Set<string>();

  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const raw = (m[1] ?? "").trim();
    if (!raw) continue;
    // Sitemap may include UTF-8 BOM; keep only sane slug chars.
    const slug = decodeURIComponent(raw).toLowerCase().replace(/[^a-z0-9\-]/g, "");
    if (slug) slugs.add(slug);
  }

  return Array.from(slugs);
}

/** Child sitemap URLs of a `<sitemapindex>`; empty for a plain `<urlset>`. */
export function parseSitemapIndex(xml: string): string[] {
  if (!/<sitemapindex/i.test(xml)) return [];

  const re = /<loc>\s*(https:\/\/www\.sifiraracal\.com\/[^<\s]+\.xml)\s*<\/loc>/gi;
  const out = new Set<string>();

  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const url = (m[1] ?? "").trim();
    if (url) out.add(url);
  }

  return Array.from(out);
}

/**
 * The site's /sitemap.xml is an index that points at per-section sitemaps
 * (brand_list.xml, model_list.xml, blog_list.xml). Brand slugs live in the brand list,
 * so follow the index. A flat sitemap is still handled, in case it goes back.
 */
export async function fetchBrandSlugsFromSitemap(): Promise<string[]> {
  const root = await fetchHtml("https://www.sifiraracal.com/sitemap.xml");

  const direct = parseBrandSlugsFromSitemap(root);
  if (direct.length) return direct;

  const children = parseSitemapIndex(root);
  // model_list.xml is ~23k urls and holds no brand slugs; skip everything but the brands.
  const brandSitemaps = children.filter((u) => /brand/i.test(u));
  const toFetch = brandSitemaps.length ? brandSitemaps : children;

  const slugs = new Set<string>();
  for (const url of toFetch) {
    const xml = await fetchHtml(url);
    for (const slug of parseBrandSlugsFromSitemap(xml)) slugs.add(slug);
  }

  return Array.from(slugs);
}
