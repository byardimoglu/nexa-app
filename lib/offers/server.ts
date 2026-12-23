import type { createSupabaseClient } from "@/lib/supabase/client";

import { consultancyRateOf } from "./calc";
import {
  buildVehicleGroups,
  comparableQuotePrice,
  parseApprovedSelection,
  quoteVehicleKey,
  sumApprovedTotals,
  sumGroupTotals,
  toNumberOrNull,
} from "./groups";

type Supabase = ReturnType<typeof createSupabaseClient>;

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function isMissingRowVehicleColumn(message: string): boolean {
  const m = message || "";
  if (!/could not find the .?(vehicle_id|vehicle_count|reference_price|model_year).? column/i.test(m)) {
    return false;
  }
  return /offer_dealer_prices|price_research_dealer_quotes|schema cache/i.test(m);
}

const APPROVAL_COLUMNS = [
  "approved_vehicles",
  "approved_vehicle_count",
  "approved_total_advantage",
  "approved_consultancy_total",
];

export function isMissingApprovedVehiclesColumn(message: string): boolean {
  const m = (message || "").toLowerCase();
  // Yazma yolunda PostgREST "Could not find the 'x' column" der, okuma yolunda
  // Postgres "column offers.x does not exist" der. İkisini de tanımamız gerek,
  // yoksa migration çalıştırılana kadar dashboard ve gelir raporu hata verir.
  if (!m.includes("does not exist") && !m.includes("could not find")) return false;
  return APPROVAL_COLUMNS.some((column) => m.includes(column));
}

export function approvedVehiclesMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: offers tablosuna araç bazlı onay kolonları eklenmeli. Supabase SQL Editor'da scripts/sql/offers_approved_vehicles.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

/** consultancy_rate kolonu henüz eklenmemiş mi? (scripts/sql/consultancy_rate.sql) */
export function isMissingConsultancyRateColumn(message: string): boolean {
  const m = (message || "").toLowerCase();
  if (!m.includes("consultancy_rate")) return false;
  return m.includes("could not find") || m.includes("does not exist") || m.includes("schema cache");
}

export function consultancyRateMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: danışmanlık oranı kolonu eklenmeli. Supabase SQL Editor'da scripts/sql/consultancy_rate.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

export function rowVehicleMigrationMessage(): string {
  return "Veritabanı güncellemesi gerekli: bayi satırlarına araç alanları eklenmeli. Supabase SQL Editor'da scripts/sql/price_research_v2_per_row_vehicle.sql çalıştırın ve 30-60sn sonra tekrar deneyin.";
}

export type OfferAggregates = {
  offer: Record<string, unknown>;
  offerDealerPrices: Array<Record<string, unknown>>;
};

/**
 * Recomputes everything the offers table caches from its dealer rows.
 *
 * Rows may describe several different vehicles, so advantage and consultancy
 * are calculated per vehicle and then summed. The header keeps a summary of
 * the primary (cheapest) vehicle so the offer list, dashboard and PDF naming
 * keep working unchanged.
 */
export async function recomputeOfferAggregates(
  supabase: Supabase,
  offerId: string,
): Promise<{ ok: true; data: OfferAggregates } | { ok: false; error: string; status: number }> {
  const offerRes = await supabase.from("offers").select("*").eq("id", offerId).maybeSingle();
  if (offerRes.error) return { ok: false, error: offerRes.error.message, status: 500 };
  if (!offerRes.data) return { ok: false, error: "Offer not found", status: 404 };

  const offer = offerRes.data as Record<string, unknown>;

  const pricesRes = await supabase
    .from("offer_dealer_prices")
    .select("*")
    .eq("offer_id", offerId)
    .order("created_at", { ascending: true });

  if (pricesRes.error) return { ok: false, error: pricesRes.error.message, status: 500 };

  const rows = (pricesRes.data ?? []) as Array<Record<string, unknown>>;
  const headerVehicleId = getString(offer, "vehicle_id");

  // Rows written before the per-row vehicle existed inherit the header values.
  // Bu yalnızca teklifte TEK araç varken doğrudur: birden çok araçta başlıktaki
  // tek referans fiyatı bütün araçlara yaymak, farklı araçları aynı fiyatla
  // kıyaslayıp negatif avantaj üretir.
  const rowVehicleIds = new Set(
    rows.map((row) => quoteVehicleKey(row, headerVehicleId)).filter(Boolean),
  );
  const canInheritHeader = rowVehicleIds.size <= 1;

  const groups = buildVehicleGroups(
    rows.map((row) => ({
      item: row,
      vehicleId: quoteVehicleKey(row, headerVehicleId),
      price: comparableQuotePrice(row),
      vehicleCount:
        toNumberOrNull(row.vehicle_count) ??
        (canInheritHeader ? getNumber(offer, "vehicle_count") : null),
      referencePrice:
        toNumberOrNull(row.reference_price) ??
        (canInheritHeader ? getNumber(offer, "customer_price") : null),
      modelYear: toNumberOrNull(row.model_year),
    })),
    // Teklif, taslaktan gelen kendi oranıyla hesaplanır; oranı olmayan eski
    // teklifler %20'de kalır.
    { consultancyRate: consultancyRateOf(offer) },
  );

  const override = getNumber(offer, "consultancy_total_override");
  const totals = sumGroupTotals(groups, override);

  const primary = groups[0];
  const primaryVehicleId = primary?.vehicleId || headerVehicleId;

  const computedPayload: Record<string, unknown> = {
    reference_price: totals.referencePrice ?? null,
    min_dealer_price: totals.minDealerPrice ?? null,
    max_dealer_price: totals.maxDealerPrice ?? null,
    vehicle_advantage: totals.vehicleAdvantage ?? null,
    total_advantage: totals.totalAdvantage ?? null,
    consultancy_per_vehicle: totals.consultancyPerVehicle ?? null,
    consultancy_total: totals.consultancyTotal ?? null,
    net_total_advantage: totals.netTotalAdvantage ?? null,
  };

  // Header vehicle / count / reference mirror the rows so legacy readers
  // (teklif listesi, dashboard, PDF adı) still see a sensible summary.
  if (primaryVehicleId) computedPayload.vehicle_id = primaryVehicleId;
  if (totals.totalVehicleCount > 0) computedPayload.vehicle_count = totals.totalVehicleCount;
  if (primary && primary.referencePrice !== null) {
    computedPayload.customer_price = primary.referencePrice;
  }

  // Kısmen onaylanan teklifin gerçekleşen kısmı. Seçim kaydedilmemişse
  // (approved_vehicles NULL) teklifin tamamı alınmış sayılır, dolayısıyla bu
  // rakamlar başlıktaki toplamlarla birebir aynı çıkar.
  const approved = sumApprovedTotals(groups, parseApprovedSelection(offer.approved_vehicles), override);

  const approvedPayload: Record<string, unknown> = {
    approved_vehicle_count: approved.vehicleCount,
    approved_total_advantage: approved.totalAdvantage ?? null,
    approved_consultancy_total: approved.consultancyTotal ?? null,
  };

  async function writeOffer(payload: Record<string, unknown>) {
    return supabase.from("offers").update(payload).eq("id", offerId).select("*").maybeSingle();
  }

  let updateRes = await writeOffer({ ...computedPayload, ...approvedPayload });

  // Migration henüz çalıştırılmadıysa teklif kaydetmek tamamen bloke olmasın;
  // onay kolonları olmadan yaz, raporlar da eski alanlara düşer.
  if (updateRes.error && isMissingApprovedVehiclesColumn(updateRes.error.message)) {
    updateRes = await writeOffer(computedPayload);
  }

  if (updateRes.error) return { ok: false, error: updateRes.error.message, status: 500 };

  return {
    ok: true,
    data: {
      offer: (updateRes.data ?? offer) as Record<string, unknown>,
      offerDealerPrices: rows,
    },
  };
}

/** Loads the vehicles referenced by a set of quote/price rows. */
export async function fetchRowVehicles(
  supabase: Supabase,
  rows: Array<Record<string, unknown>>,
  extraVehicleId = "",
): Promise<{ ok: true; vehicles: unknown[] } | { ok: false; error: string }> {
  const ids = Array.from(
    new Set(
      [...rows.map((r) => getString(r, "vehicle_id")), extraVehicleId].filter(Boolean),
    ),
  );

  if (!ids.length) return { ok: true, vehicles: [] };

  const res = await supabase.from("vehicles").select("*").in("id", ids);
  if (res.error) return { ok: false, error: res.error.message };
  return { ok: true, vehicles: res.data ?? [] };
}

export type DealerQuoteInput = {
  dealer_id?: unknown;
  vehicle_id?: unknown;
  model_year?: unknown;
  vehicle_count?: unknown;
  reference_price?: unknown;
  cash_price?: unknown;
  credit_price?: unknown;
  credit_amount?: unknown;
  credit_term_months?: unknown;
  credit_interest_rate?: unknown;
  note?: unknown;
  is_selected?: unknown;
};

export type NormalizedDealerQuote = {
  dealer_id: string;
  vehicle_id: string | null;
  model_year: number | null;
  vehicle_count: number;
  reference_price: number | null;
  cash_price: number | null;
  credit_price: number | null;
  credit_amount: number | null;
  credit_term_months: number | null;
  credit_interest_rate: number | null;
  note: string | null;
  is_selected: boolean;
  /** Kept for readers that still only understand a single price column. */
  dealer_price: number | null;
};

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function isBlankQuoteInput(item: DealerQuoteInput): boolean {
  const filled = (v: unknown) =>
    typeof v === "string" ? Boolean(v.trim()) : v !== null && v !== undefined;
  return (
    !filled(item.dealer_id) &&
    !filled(item.vehicle_id) &&
    !filled(item.cash_price) &&
    !filled(item.credit_price) &&
    !filled(item.note)
  );
}

/**
 * Normalizes a whole quote set for one draft or offer.
 *
 * Rows carry their own vehicle, so the cheapest row of EACH vehicle is flagged
 * as selected — an offer covering three cars recommends three dealers, one per
 * car. Rows the user added but never filled in are dropped.
 */
export function normalizeDealerQuoteRows(
  items: DealerQuoteInput[],
): { rows: NormalizedDealerQuote[] } | { error: string } {
  const rows: NormalizedDealerQuote[] = [];

  for (const raw of items) {
    const item = raw ?? {};
    if (isBlankQuoteInput(item)) continue;

    const dealer_id = typeof item.dealer_id === "string" ? item.dealer_id.trim() : "";
    if (!dealer_id) return { error: "Bayi seçilmemiş satır var" };

    const vehicle_id =
      typeof item.vehicle_id === "string" && item.vehicle_id.trim() ? item.vehicle_id.trim() : null;
    if (!vehicle_id) return { error: "Araç seçilmemiş satır var" };

    const cash = toNumber(item.cash_price);
    const credit = toNumber(item.credit_price);
    if (cash !== null && cash < 0) return { error: "Nakit fiyat negatif olamaz" };
    if (credit !== null && credit < 0) return { error: "Kredili fiyat negatif olamaz" };

    const term = toNumber(item.credit_term_months);
    if (term !== null && (term < 1 || term > 60)) {
      return { error: "Vade 1-60 ay arasında olmalı" };
    }

    const rate = toNumber(item.credit_interest_rate);
    if (rate !== null && (rate < 0 || rate > 100)) {
      return { error: "Faiz oranı 0-100 arasında olmalı" };
    }

    const count = toNumber(item.vehicle_count);
    const modelYear = toNumber(item.model_year);
    const reference = toNumber(item.reference_price);

    rows.push({
      dealer_id,
      vehicle_id,
      model_year: modelYear !== null ? Math.trunc(modelYear) : null,
      vehicle_count: count !== null ? Math.max(1, Math.trunc(count)) : 1,
      reference_price: reference,
      cash_price: cash,
      // Credit detail only means something next to a credit price.
      credit_price: credit,
      credit_amount: credit === null ? null : toNumber(item.credit_amount),
      credit_term_months: credit === null || term === null ? null : Math.trunc(term),
      credit_interest_rate: credit === null ? null : rate,
      note: typeof item.note === "string" ? item.note.trim() || null : null,
      is_selected: false,
      dealer_price: cash ?? credit,
    });
  }

  return { rows: markCheapestPerVehicle(rows) };
}

/** Flags the cheapest priced row of every vehicle as the recommended one. */
export function markCheapestPerVehicle(
  rows: NormalizedDealerQuote[],
): NormalizedDealerQuote[] {
  const bestIndexByVehicle = new Map<string, number>();

  rows.forEach((row, index) => {
    const price = row.cash_price ?? row.credit_price;
    if (price === null) return;
    const key = row.vehicle_id ?? "";
    const bestIndex = bestIndexByVehicle.get(key);
    if (bestIndex === undefined) {
      bestIndexByVehicle.set(key, index);
      return;
    }
    const best = rows[bestIndex];
    const bestPrice = best.cash_price ?? best.credit_price;
    if (bestPrice === null || price < bestPrice) bestIndexByVehicle.set(key, index);
  });

  const selected = new Set(bestIndexByVehicle.values());
  return rows.map((row, index) => ({ ...row, is_selected: selected.has(index) }));
}

/** Taslaktan oluşturulmuş teklif: numarası ve durumu. */
export type LinkedOffer = { id: string; offer_no: string; status: string };

/** Taslağın teklife çevrilmiş hâli; yoksa ya da okunamazsa null. */
export async function fetchLinkedOffer(supabase: Supabase, researchId: string): Promise<LinkedOffer | null> {
  const res = await supabase
    .from("offers")
    .select("id, offer_no, status")
    .eq("source_research_id", researchId)
    .limit(1)
    .maybeSingle();
  if (res.error || !res.data) return null;
  return {
    id: String(res.data.id),
    offer_no: getString(res.data, "offer_no"),
    status: getString(res.data, "status"),
  };
}

/**
 * Teklife çevrilmiş taslağa yeni bayi fiyatı yalnızca teklif "Taslak" ya da
 * "Müşteriye gönderildi" durumundayken eklenir. Onaylanan teklifte fiyat
 * değişirse gelir ve danışmanlık raporları geriye dönük değişirdi.
 */
export function isOfferOpenForPrices(status: string): boolean {
  const s = status.trim().toLowerCase();
  return s === "" || s === "draft" || s === "sent";
}

export function offerClosedForPricesMessage(status: string): string {
  const s = status.trim().toLowerCase();
  const state = s === "approved" ? "onaylandığı" : s === "rejected" ? "reddedildiği" : "kapandığı";
  return `Teklif ${state} için taslaktan fiyat eklenemez.`;
}

/** Teklifin bütün bayi satırlarını verilen satırlarla değiştirir (sil + ekle). */
export async function replaceOfferDealerPrices(
  supabase: Supabase,
  offerId: string,
  rows: NormalizedDealerQuote[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const delRes = await supabase.from("offer_dealer_prices").delete().eq("offer_id", offerId);
  if (delRes.error) return { ok: false, error: delRes.error.message };

  if (rows.length > 0) {
    const insertRes = await supabase
      .from("offer_dealer_prices")
      .insert(rows.map((row) => ({ ...row, offer_id: offerId })));
    if (insertRes.error) return { ok: false, error: insertRes.error.message };
  }

  return { ok: true };
}

/** Taslağın bütün bayi satırlarını verilen satırlarla değiştirir (sil + ekle). */
export async function replaceResearchQuotes(
  supabase: Supabase,
  researchId: string,
  rows: NormalizedDealerQuote[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const delRes = await supabase.from("price_research_dealer_quotes").delete().eq("research_id", researchId);
  if (delRes.error) return { ok: false, error: delRes.error.message };

  if (rows.length > 0) {
    const insertRes = await supabase.from("price_research_dealer_quotes").insert(
      rows.map((row) => {
        // Drafts keep cash and credit separately; there is no single-price column.
        const { dealer_price, ...quote } = row;
        void dealer_price;
        return { ...quote, research_id: researchId };
      }),
    );
    if (insertRes.error) return { ok: false, error: insertRes.error.message };
  }

  return { ok: true };
}

/**
 * Mirrors the quote rows onto the draft header (primary vehicle, total count,
 * its reference price) so list screens and the conversion keep a usable
 * summary without reading every quote.
 */
export async function syncResearchHeaderFromQuotes(
  supabase: Supabase,
  researchId: string,
): Promise<void> {
  const quotesRes = await supabase
    .from("price_research_dealer_quotes")
    .select("*")
    .eq("research_id", researchId)
    .order("created_at", { ascending: true });

  if (quotesRes.error) return;

  const rows = (quotesRes.data ?? []) as Array<Record<string, unknown>>;
  if (!rows.length) return;

  const researchRes = await supabase
    .from("price_researches")
    .select("vehicle_id,vehicle_count,reference_price")
    .eq("id", researchId)
    .maybeSingle();

  const research = (researchRes.data ?? {}) as Record<string, unknown>;

  // Same fallback as the offers side: unmigrated rows inherit the header.
  const groups = buildVehicleGroups(
    rows.map((row) => ({
      item: row,
      vehicleId: quoteVehicleKey(row, getString(research, "vehicle_id")),
      price: comparableQuotePrice(row),
      vehicleCount: toNumberOrNull(row.vehicle_count) ?? getNumber(research, "vehicle_count"),
      referencePrice: toNumberOrNull(row.reference_price) ?? getNumber(research, "reference_price"),
      modelYear: toNumberOrNull(row.model_year),
    })),
  );

  const primary = groups[0];
  if (!primary) return;

  const payload: Record<string, unknown> = {
    vehicle_count: groups.reduce((sum, g) => sum + g.vehicleCount, 0) || 1,
  };
  if (primary.vehicleId) payload.vehicle_id = primary.vehicleId;
  if (primary.referencePrice !== null) payload.reference_price = primary.referencePrice;

  // Same rule the offer document and the comparison table read: first year the
  // group's rows name, cheapest first.
  if (primary.modelYear !== null) payload.model_year = Math.trunc(primary.modelYear);

  await supabase.from("price_researches").update(payload).eq("id", researchId);
}
