const TR_MAP: Record<string, string> = {
  "ı": "i",
  "İ": "i",
  "ş": "s",
  "Ş": "s",
  "ğ": "g",
  "Ğ": "g",
  "ü": "u",
  "Ü": "u",
  "ö": "o",
  "Ö": "o",
  "ç": "c",
  "Ç": "c",
};

export function normalizeKey(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  if (!raw) return "";

  const mapped = raw
    .trim()
    .split("")
    .map((ch) => TR_MAP[ch] ?? ch)
    .join("");

  return mapped
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9 ]+/g, "")
    .trim();
}

export function slugifyTr(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  if (!raw) return "";

  const mapped = raw
    .trim()
    .split("")
    .map((ch) => TR_MAP[ch] ?? ch)
    .join("");

  return mapped
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function decodeHtmlEntities(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  if (!raw) return "";

  // Numeric entities are the main culprit in the scraped JS strings (e.g. &#252;).
  const numericDecoded = raw
    .replace(/&#x([0-9a-fA-F]+);?/g, (_, hex) => {
      const cp = Number.parseInt(String(hex), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : _;
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const cp = Number.parseInt(String(dec), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : _;
    });

  // Minimal named entities that may appear.
  return numericDecoded
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}
