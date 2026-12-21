/** TRY / percent input helpers shared by the purchase (satın alma) screens. */

const trNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

/** "1250000" -> "1.250.000 ₺" (bölünmez boşluklu) */
export function formatTryCurrencyInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${trNumber.format(n)}\u00a0₺`;
}

export function parseTryCurrencyInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

const PERCENT_MAX_DECIMALS = 2;

/**
 * "15" -> "%15", "1,77" / "1.77" -> "%1,77"; clamped to 0..100.
 *
 * Bank rates carry decimals (%1,77), so the first comma or dot is kept as the
 * decimal separator — a trailing one too, so the user can keep typing after
 * "1,". Stored numbers come back as "1.77" and land on the same form.
 */
export function formatPercentInput(value: string): string {
  const cleaned = value.replace(/[^\d.,]+/g, "");
  const sep = cleaned.search(/[.,]/);
  const intDigits = digitsOnly(sep === -1 ? cleaned : cleaned.slice(0, sep));
  if (!intDigits && sep === -1) return "";

  const int = Number(intDigits || "0");
  if (!Number.isFinite(int)) return "";
  if (int >= 100) return "%100";
  if (sep === -1) return `%${int}`;

  const fracDigits = digitsOnly(cleaned.slice(sep + 1)).slice(0, PERCENT_MAX_DECIMALS);
  return `%${int},${fracDigits}`;
}

/** "%1,77" -> 1.77 */
export function parsePercentInput(value: string): number | null {
  const formatted = formatPercentInput(value);
  if (!formatted) return null;
  const n = Number(formatted.slice(1).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Display money, no input formatting: 1250000 -> "1.250.000 ₺" (bölünmez boşluklu) */
export function formatTry(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${trNumber.format(Math.round(value))}\u00a0₺`;
}

/**
 * Referans fiyat en uygun bayi fiyatının altındaysa avantaj negatif çıkar.
 * Bu bir tutar değil, "avantaj yok" durumudur: eksi rakam yazmak yerine
 * sebebini yazıyoruz.
 */
export const NO_ADVANTAGE_SHORT = "Avantaj yok";
export const NO_ADVANTAGE_LONG = "Referans fiyata göre avantaj oluşmadı";

export function hasAdvantage(value: number | null | undefined): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
