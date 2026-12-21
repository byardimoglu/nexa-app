/** Yeni taslak ve tekliflerde danışmanlık ücreti: avantajın %40'ı. */
export const DEFAULT_CONSULTANCY_RATE = 40;

/**
 * Oran kaydı olmayan eski taslak ve teklifler %20 ile hesaplanmıştı; değerleri
 * değişmesin diye oranı okunamayan kayıt bu oranla hesaplanır.
 */
export const LEGACY_CONSULTANCY_RATE = 20;

/** 0-100 arası yüzde mi? (37,5 gibi küsuratlı oran da geçerli.) */
export function isValidConsultancyRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

/**
 * Bir taslağın / teklifin kayıtlı danışmanlık oranı (yüzde). Kolon yoksa ya da
 * boşsa eski kural (%20) geçerlidir.
 */
export function consultancyRateOf(row: unknown): number {
  if (!row || typeof row !== "object") return LEGACY_CONSULTANCY_RATE;
  const raw = (row as Record<string, unknown>).consultancy_rate;
  const n = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
  return isValidConsultancyRate(n) ? n : LEGACY_CONSULTANCY_RATE;
}

/** "%40", "%37,5" */
export function formatConsultancyRate(rate: number): string {
  return `%${rate.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

export type OfferCalcInput = {
  vehicleCount?: number | null;
  referencePrice?: number | null;
  customerPrice?: number | null;
  dealerPrices?: Array<number | null | undefined>;
  consultancyTotalOverride?: number | null;
  /** Danışmanlık oranı, yüzde (40 = avantajın %40'ı). Verilmezse DEFAULT_CONSULTANCY_RATE. */
  consultancyRate?: number | null;
};

export type OfferCalcResult = {
  hasReferencePrice: boolean;
  hasCustomerPrice: boolean;
  minDealerPrice?: number;
  maxDealerPrice?: number;
  referencePrice?: number;
  vehicleAdvantage?: number;
  totalAdvantage?: number;
  consultancyPerVehicle?: number;
  consultancyTotal?: number;
  netTotalAdvantage?: number;
};

export function calcOffer(input: OfferCalcInput): OfferCalcResult {
  const vehicleCount = typeof input.vehicleCount === "number" ? input.vehicleCount : undefined;
  const referencePriceInput =
    typeof input.referencePrice === "number" ? input.referencePrice : undefined;
  const customerPrice = typeof input.customerPrice === "number" ? input.customerPrice : undefined;
  const consultancyTotalOverride =
    typeof input.consultancyTotalOverride === "number" && Number.isFinite(input.consultancyTotalOverride)
      ? Math.max(0, Math.round(input.consultancyTotalOverride))
      : undefined;
  const rate = isValidConsultancyRate(input.consultancyRate)
    ? input.consultancyRate / 100
    : DEFAULT_CONSULTANCY_RATE / 100;
  const prices = (input.dealerPrices ?? [])
    .filter((p): p is number => typeof p === "number" && Number.isFinite(p));

  const hasCustomerPrice = typeof customerPrice === "number";
  const hasReferencePrice = typeof referencePriceInput === "number" || hasCustomerPrice;

  const minDealerPrice = prices.length ? Math.min(...prices) : undefined;
  const maxDealerPrice = prices.length ? Math.max(...prices) : undefined;

  const referencePrice =
    typeof referencePriceInput === "number"
      ? referencePriceInput
      : hasCustomerPrice
        ? customerPrice
        : maxDealerPrice;

  const vehicleAdvantage =
    typeof referencePrice === "number" && typeof minDealerPrice === "number"
      ? referencePrice - minDealerPrice
      : undefined;

  const totalAdvantage =
    typeof vehicleAdvantage === "number" && typeof vehicleCount === "number"
      ? vehicleAdvantage * vehicleCount
      : undefined;

  const consultancyPerVehicle = (() => {
    if (typeof minDealerPrice !== "number" || typeof maxDealerPrice !== "number") return undefined;

    // Rule (rate = the draft's / offer's own consultancy rate):
    // - If reference price exists (explicit or customer price), consultancy = rate × (reference - min).
    // - If reference price does not exist, consultancy = rate × (max - min).
    // Ücret hiçbir koşulda negatif olamaz: referans fiyat en uygun bayi
    // fiyatının altındaysa avantaj yoktur, dolayısıyla ücret de sıfırdır.
    if (!hasReferencePrice) {
      return Math.max(0, Math.round((maxDealerPrice - minDealerPrice) * rate));
    }

    if (typeof referencePrice !== "number") return undefined;
    return Math.max(0, Math.round((referencePrice - minDealerPrice) * rate));
  })();

  const consultancyTotal =
    typeof consultancyPerVehicle === "number" && typeof vehicleCount === "number"
      ? consultancyPerVehicle * vehicleCount
      : undefined;

  const consultancyTotalEffective =
    typeof consultancyTotalOverride === "number" ? consultancyTotalOverride : consultancyTotal;

  const consultancyPerVehicleEffective = (() => {
    if (typeof consultancyTotalOverride !== "number") return consultancyPerVehicle;
    if (typeof vehicleCount !== "number" || vehicleCount <= 0) return undefined;
    return Math.round(consultancyTotalOverride / vehicleCount);
  })();

  const netTotalAdvantage =
    typeof totalAdvantage === "number" && typeof consultancyTotalEffective === "number"
      ? totalAdvantage - consultancyTotalEffective
      : undefined;

  return {
    hasReferencePrice,
    hasCustomerPrice,
    minDealerPrice,
    maxDealerPrice,
    referencePrice,
    vehicleAdvantage,
    totalAdvantage,
    consultancyPerVehicle: consultancyPerVehicleEffective,
    consultancyTotal: consultancyTotalEffective,
    netTotalAdvantage,
  };
}
