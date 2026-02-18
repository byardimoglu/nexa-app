export function normalizeForCompare(value: unknown): string {
  const s = typeof value === "string" ? value : value == null ? "" : String(value);

  // Normalize and remove invisible/zero-width characters that commonly break sorting/filtering.
  return s
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function brandKey(value: unknown): string {
  const normalized = normalizeForCompare(value);
  return normalized ? normalized.toLocaleUpperCase("tr-TR") : "";
}
