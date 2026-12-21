import type { createSupabaseClient } from "@/lib/supabase/client";


type Supabase = ReturnType<typeof createSupabaseClient>;

export const RENTAL_RESEARCH_PREFIX = "NX-KA";
export const RENTAL_OFFER_PREFIX = "NX-KR";

export const RENTAL_RESEARCH_STATUSES = new Set([
  "draft",
  "in_progress",
  "completed",
  "converted",
]);

export const RENTAL_OFFER_STATUSES = new Set(["draft", "sent", "approved", "rejected"]);

export function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

export function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function clampInt(
  value: string | null,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

/**
 * True only when the rental tables/columns are genuinely absent.
 * Deliberately narrow: matching every error that merely mentions a rental table
 * would hide real failures (RLS, constraint violations) behind a misleading
 * "run the migration" message.
 */
export function isMissingRentalSchema(message: string): boolean {
  const m = message || "";
  const mentionsRentalTable =
    /rental_researches|rental_research_company_quotes|rental_offers|rental_offer_company_prices/i.test(
      m,
    );

  // PostgREST schema-cache errors do not always name the table.
  if (!mentionsRentalTable) return /schema cache/i.test(m);

  return (
    /could not find the table/i.test(m) ||
    /could not find the .*column/i.test(m) ||
    /does not exist/i.test(m) ||
    /schema cache/i.test(m)
  );
}

/** True when Supabase row level security blocks the write. */
export function isRlsDenied(message: string): boolean {
  return /row.level security/i.test(message || "");
}

export function rentalMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/rental.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

export function rentalRlsMessage(): string {
  return "Kiralama tablolarında Row Level Security açık ve yazma engelliyor. Supabase SQL Editor'da scripts/sql/rental_disable_rls.sql çalıştırın (diğer Nexa tablolarıyla aynı ayar) ve tekrar deneyin.";
}

/** Maps a Supabase error message onto the message the user should see. */
export function rentalErrorMessage(message: string): string {
  if (isMissingRentalSchema(message)) return rentalMigrationMessage();
  if (isRlsDenied(message)) return rentalRlsMessage();
  return message;
}

export function isConvertedStatus(status: unknown): boolean {
  return typeof status === "string" && status.trim().toLowerCase() === "converted";
}

function padLeft(value: number, width: number): string {
  const s = String(value);
  return s.length >= width ? s : s.padStart(width, "0");
}

/** YYYYDDMM in Europe/Istanbul — same shape the purchase flow uses. */
export function istanbulDateKeyYYYYDDMM(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${year}${day}${month}`;
}

export function todayInIstanbulYYYYMMDD(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** NX-KA + YYYYDDMM + 4-digit counter that restarts every day. */
export async function nextRentalResearchNo(supabase: Supabase): Promise<string> {
  const prefix = `${RENTAL_RESEARCH_PREFIX}${istanbulDateKeyYYYYDDMM()}`;

  const lastRes = await supabase
    .from("rental_researches")
    .select("research_no")
    .like("research_no", `${prefix}%`)
    .order("research_no", { ascending: false })
    .limit(1);

  if (lastRes.error) {
    const msg = lastRes.error.message;
    throw new Error(isMissingRentalSchema(msg) ? rentalMigrationMessage() : msg);
  }

  const lastNo =
    lastRes.data && lastRes.data.length > 0 && typeof lastRes.data[0].research_no === "string"
      ? String(lastRes.data[0].research_no)
      : "";

  const lastSeqStr = lastNo.startsWith(prefix) ? lastNo.slice(prefix.length) : "";
  const lastSeq = lastSeqStr && /^\d+$/.test(lastSeqStr) ? Number(lastSeqStr) : 0;
  const next = lastSeq + 1;

  if (!Number.isFinite(next) || next <= 0) throw new Error("Taslak numarası üretilemedi");
  if (next > 9999) throw new Error("Günlük taslak sayacı limiti aşıldı (9999)");

  return `${prefix}${padLeft(next, 4)}`;
}

function parseRentalOfferCounter(offerNo: string): number | null {
  if (!offerNo.startsWith(RENTAL_OFFER_PREFIX)) return null;
  const rest = offerNo.slice(RENTAL_OFFER_PREFIX.length);
  if (!/^\d{12,}$/.test(rest)) return null;
  const n = Number(rest.slice(8));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.trunc(n);
}

/**
 * NX-KR + YYYYDDMM + 4-digit running counter.
 * Mirrors the purchase offer numbering, but keeps its own prefixed series.
 */
export async function nextRentalOfferNo(supabase: Supabase): Promise<string> {
  const latestRes = await supabase
    .from("rental_offers")
    .select("offer_no")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestRes.error) {
    const msg = latestRes.error.message;
    throw new Error(isMissingRentalSchema(msg) ? rentalMigrationMessage() : msg);
  }

  const lastOfferNo =
    typeof latestRes.data?.offer_no === "string" ? String(latestRes.data.offer_no) : "";
  const lastCounter = lastOfferNo ? parseRentalOfferCounter(lastOfferNo) : null;
  const nextCounter = (lastCounter ?? 0) + 1;

  return `${RENTAL_OFFER_PREFIX}${istanbulDateKeyYYYYDDMM()}${padLeft(nextCounter, 4)}`;
}

/**
 * Keeps rental_offers.selected_monthly_price in sync with the row the user
 * marked as recommended. Rows describe different vehicles, so there is no
 * "cheapest wins" fallback — an unmarked offer simply has no recommendation.
 */
export async function syncSelectedMonthlyPrice(
  supabase: Supabase,
  offerId: string,
): Promise<{ error?: string; selected: number | null }> {
  const pricesRes = await supabase
    .from("rental_offer_company_prices")
    .select("*")
    .eq("offer_id", offerId)
    .order("created_at", { ascending: true });

  if (pricesRes.error) return { error: pricesRes.error.message, selected: null };

  const prices = (pricesRes.data ?? []) as Array<Record<string, unknown>>;
  const selectedRow = prices.find((p) => Boolean(p.is_selected));
  const selected = selectedRow ? getNumber(selectedRow, "monthly_price") : null;

  const updateRes = await supabase
    .from("rental_offers")
    .update({ selected_monthly_price: selected })
    .eq("id", offerId);

  if (updateRes.error) return { error: updateRes.error.message, selected };
  return { selected };
}

export type RentalRowInput = {
  id?: string;
  company_id?: string;
  vehicle_id?: string | null;
  model_year?: number | string | null;
  vehicle_count?: number | string | null;
  term_months?: number | string | null;
  annual_km?: number | string | null;
  vehicle_condition?: string | null;
  vehicle_km?: number | string | null;
  monthly_price?: number | string | null;
  note?: string | null;
  is_selected?: boolean;
};

export type NormalizedRentalRow = {
  company_id: string;
  vehicle_id: string | null;
  model_year: number | null;
  vehicle_count: number;
  term_months: number | null;
  annual_km: number | null;
  vehicle_condition: "new" | "used" | null;
  vehicle_km: number | null;
  monthly_price: number | null;
  note: string | null;
  is_selected: boolean;
};

/** A row the user added but never filled in; safe to drop on save. */
function isBlankRentalRow(row: RentalRowInput): boolean {
  const has = (v: unknown) => typeof v === "string" ? Boolean(v.trim()) : v !== null && v !== undefined;
  return (
    !has(row.company_id) &&
    !has(row.vehicle_id) &&
    !has(row.monthly_price) &&
    !has(row.note)
  );
}

/**
 * Normalizes one leasing option. Each row is self-contained: its own vehicle,
 * condition, term, annual km, count and price. `vehicle_km` only survives for
 * second-hand vehicles.
 *
 * Returns a string when the row is unusable, so the caller can answer 400.
 */
export function normalizeRentalRow(
  row: RentalRowInput,
): { row: NormalizedRentalRow } | { error: string } | { skip: true } {
  if (isBlankRentalRow(row)) return { skip: true };

  const company_id = typeof row.company_id === "string" ? row.company_id.trim() : "";
  if (!company_id) return { error: "Kiralama firması seçilmemiş satır var" };

  const vehicle_id = typeof row.vehicle_id === "string" && row.vehicle_id.trim()
    ? row.vehicle_id.trim()
    : null;
  if (!vehicle_id) return { error: "Araç seçilmemiş satır var" };

  const price = toNumber(row.monthly_price);
  if (typeof price === "number" && price < 0) {
    return { error: "Aylık kira bedeli negatif olamaz" };
  }

  const rawCondition =
    typeof row.vehicle_condition === "string" ? row.vehicle_condition.trim() : "";
  const vehicle_condition = rawCondition === "new" || rawCondition === "used" ? rawCondition : null;

  const term = toNumber(row.term_months);
  const annual = toNumber(row.annual_km);
  const km = toNumber(row.vehicle_km);
  const count = toNumber(row.vehicle_count);
  const modelYear = toNumber(row.model_year);

  return {
    row: {
      company_id,
      vehicle_id,
      model_year: typeof modelYear === "number" ? Math.trunc(modelYear) : null,
      vehicle_count: typeof count === "number" ? Math.max(1, Math.trunc(count)) : 1,
      term_months:
        typeof term === "number" ? Math.max(1, Math.min(120, Math.trunc(term))) : null,
      annual_km: typeof annual === "number" ? Math.max(0, Math.trunc(annual)) : null,
      vehicle_condition,
      vehicle_km:
        vehicle_condition === "used" && typeof km === "number"
          ? Math.max(0, Math.trunc(km))
          : null,
      monthly_price: typeof price === "number" ? price : null,
      note: typeof row.note === "string" ? row.note.trim() || null : null,
      is_selected: Boolean(row.is_selected),
    },
  };
}

/**
 * Normalizes a whole row set and keeps at most one recommended row.
 */
export function normalizeRentalRows(
  items: RentalRowInput[],
): { rows: NormalizedRentalRow[] } | { error: string } {
  const rows: NormalizedRentalRow[] = [];

  for (const item of items) {
    const result = normalizeRentalRow(item ?? {});
    if ("error" in result) return { error: result.error };
    if ("skip" in result) continue;
    rows.push(result.row);
  }

  const firstSelected = rows.findIndex((r) => r.is_selected);
  return {
    rows: rows.map((r, i) => ({ ...r, is_selected: i === firstSelected })),
  };
}
