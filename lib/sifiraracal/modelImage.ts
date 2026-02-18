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
