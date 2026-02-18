import { fetchHtml } from "./fetch";

export function parseBrandSlugsFromSitemap(xml: string): string[] {
  if (!xml) return [];

  // Match e.g. <loc>https://www.sifiraracal.com/citroen-modelleri</loc>
  const re = /<loc>https:\/\/www\.sifiraracal\.com\/([^<\/]+)-modelleri<\/loc>/gi;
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

export async function fetchBrandSlugsFromSitemap(): Promise<string[]> {
  const xml = await fetchHtml("https://www.sifiraracal.com/sitemap.xml");
  return parseBrandSlugsFromSitemap(xml);
}
