import * as cheerio from "cheerio";

export type ExtractedPriceItem = {
  label: string;
  priceText: string;
  priceTry: number;
  currency: "TRY";
  otvPct: number | null;
};

const PRICE_RE = /(?:(?:₺|TL)\s*([0-9][0-9\s\.]*(?:,[0-9]{1,2})?))|(?:([0-9][0-9\s\.]*(?:,[0-9]{1,2})?)\s*(?:₺|TL))/g;

function cleanLabel(label: string): string {
  return label.replace(/\s+/g, " ").trim();
}

function extractOtvPct(text: string): number | null {
  const t = text || "";
  // Common patterns: "ÖTV %80" or "%80 ÖTV"
  const m1 = /\bÖTV\b\s*%?\s*(\d{1,3})/i.exec(t);
  const m2 = /%(\d{1,3})\s*\bÖTV\b/i.exec(t);
  const raw = m1?.[1] ?? m2?.[1] ?? null;
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (n <= 0 || n > 200) return null;
  return Math.trunc(n);
}

export function parseTryFromPriceText(priceText: string): number | null {
  const raw = priceText.trim();
  if (!raw) return null;

  // Keep digits + separators; drop currency text.
  const only = raw.replace(/[^0-9.,\s]/g, "");
  if (!only.trim()) return null;

  // Turkish formatting: thousands '.' and decimals ','; we store integer TRY.
  const [intPart] = only.trim().split(",");
  const digits = intPart.replace(/[^0-9]/g, "");
  if (!digits) return null;

  const n = Number(digits);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.trunc(n);
}

export function extractPricesFromHtml(html: string): ExtractedPriceItem[] {
  const $ = cheerio.load(html);
  const out: ExtractedPriceItem[] = [];
  const seen = new Set<string>();

  function push(labelRaw: string, priceRaw: string, contextText?: string) {
    const label = cleanLabel(labelRaw);
    const priceText = cleanLabel(priceRaw);
    const priceTry = parseTryFromPriceText(priceText);
    if (!label || !priceTry) return;
    const otvPct = extractOtvPct(contextText ?? labelRaw);
    const key = `${label}|${priceTry}|${otvPct ?? "-"}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label, priceText, priceTry, currency: "TRY", otvPct });
  }

  // 1) Table rows are the most common structure.
  $("table tr").each((_, tr) => {
    const cells = $(tr).find("th,td");
    if (cells.length < 2) return;

    const cellTexts = cells
      .toArray()
      .map((c) => cleanLabel($(c).text()))
      .filter(Boolean);

    if (cellTexts.length < 2) return;

    const rowText = cellTexts.join(" | ");
    const matches: string[] = [];
    PRICE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PRICE_RE.exec(rowText))) {
      const v = m[1] || m[2] || "";
      if (v) matches.push(v);
    }
    if (matches.length === 0) return;

    const priceText = matches[0];
    // Label: first cell usually has model/trim info.
    const label = cellTexts[0];
    push(label, priceText, rowText);
  });

  // 2) Fallback: scan common blocks (avoid huge noise by limiting to short-ish text nodes).
  const candidates: Array<{ label: string; price: string }> = [];
  $("*").each((_, el) => {
    const tag = (el as any).tagName as string | undefined;
    if (!tag) return;
    if (["script", "style", "noscript"].includes(tag)) return;

    const text = cleanLabel($(el).text());
    if (!text) return;
    if (text.length > 160) return;

    PRICE_RE.lastIndex = 0;
    const mm = PRICE_RE.exec(text);
    if (!mm) return;

    const price = mm[1] || mm[2] || "";
    if (!price) return;

    const label = text.replace(mm[0], "").trim();
    if (!label || label.length < 2) return;
    candidates.push({ label, price });
  });

  for (const c of candidates.slice(0, 300)) {
    push(c.label, c.price, `${c.label} ${c.price}`);
  }

  // Prefer bigger prices first (usually full vehicle prices).
  return out.sort((a, b) => b.priceTry - a.priceTry);
}
