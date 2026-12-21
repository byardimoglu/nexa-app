/** Shared display helpers for the rental (kiralama) module. */

export type RentalVehicleCondition = "new" | "used";

/** Contract lengths offered by leasing companies (months). */
export const RENTAL_TERM_OPTIONS = [6, 12, 18, 24, 30, 36, 48, 60] as const;

/** Common annual mileage packages (km / year). */
export const RENTAL_ANNUAL_KM_OPTIONS = [
  10_000, 15_000, 20_000, 25_000, 30_000, 40_000, 50_000,
] as const;

export const RENTAL_DEFAULT_TERM_MONTHS = 24;
export const RENTAL_DEFAULT_ANNUAL_KM = 30_000;

const trNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

/** "45000" -> "45.000₺" (integer TRY, no kuruş) */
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

/** "30000" -> "30.000" */
export function formatKmInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return trNumber.format(n);
}

export function parseKmInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

/** Money as printed on rental offers: always VAT excluded. */
export function formatMonthlyRent(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${trNumber.format(Math.round(value))}\u00a0₺ + KDV`;
}

export function formatTry(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${trNumber.format(Math.round(value))}\u00a0₺`;
}

export function formatTermMonths(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${Math.trunc(value)} Ay`;
}

export function formatAnnualKm(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `Yıllık ${trNumber.format(Math.trunc(value))} km`;
}

export function formatKm(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${trNumber.format(Math.trunc(value))} km`;
}

export function conditionLabel(value: unknown): string {
  if (value === "used") return "İkinci El";
  if (value === "new") return "Sıfır";
  return "-";
}

/** "Sıfır" / "İkinci El (72.000 km)" */
export function vehicleConditionLabel(
  condition: unknown,
  km: number | null | undefined,
): string {
  if (condition === "used") {
    return typeof km === "number" && Number.isFinite(km)
      ? `İkinci El (${formatKm(km)})`
      : "İkinci El";
  }
  if (condition === "new") return "Sıfır";
  return "-";
}

export function normalizeCondition(value: unknown): RentalVehicleCondition | null {
  if (value === "new" || value === "used") return value;
  return null;
}

export function rentalStatusLabel(status: unknown): string {
  const s = typeof status === "string" ? status : "";
  if (s === "draft") return "Taslak";
  if (s === "in_progress") return "Devam";
  if (s === "completed") return "Tamamlandı";
  if (s === "converted") return "Teklife Çevrildi";
  if (s === "sent") return "Müşteriye Gönderildi";
  if (s === "approved") return "Onaylandı";
  if (s === "rejected") return "Reddedildi";
  return s || "-";
}
