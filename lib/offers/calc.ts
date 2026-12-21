export type OfferCalcInput = {
  vehicleCount?: number | null;
  referencePrice?: number | null;
  customerPrice?: number | null;
  dealerPrices?: Array<number | null | undefined>;
  consultancyTotalOverride?: number | null;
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

    // Rule:
    // - If reference price exists (explicit or customer price), consultancy = 20% of (reference - min).
    // - If reference price does not exist, consultancy = 20% of (max - min).
    // Ücret hiçbir koşulda negatif olamaz: referans fiyat en uygun bayi
    // fiyatının altındaysa avantaj yoktur, dolayısıyla ücret de sıfırdır.
    if (!hasReferencePrice) {
      return Math.max(0, Math.round((maxDealerPrice - minDealerPrice) * 0.2));
    }

    if (typeof referencePrice !== "number") return undefined;
    return Math.max(0, Math.round((referencePrice - minDealerPrice) * 0.2));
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
