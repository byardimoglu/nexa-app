import { calcOffer, type OfferCalcResult } from "./calc";

/**
 * A purchase draft/offer holds several dealer quotes for ONE customer, and
 * those quotes may describe different vehicles: three dealers for an OPEL
 * COMBO, two more for a CITROEN BERLINGO. Prices are only comparable inside
 * one vehicle, so everything (sorting, advantage, consultancy) is computed per
 * vehicle group and only then summed for the offer header.
 */

export type GroupItem<T> = {
  /** The caller's own row; returned untouched inside the group. */
  item: T;
  /** Group key. Rows without a vehicle fall into a single "unknown" group. */
  vehicleId: string;
  /** Comparable price: cash when present, otherwise credit. */
  price: number | null;
  /** How many of this vehicle the customer wants. */
  vehicleCount?: number | null;
  /** Customer/list price this vehicle is compared against. */
  referencePrice?: number | null;
  /**
   * Model year the user picked for this row.
   *
   * A string here is normal — the row editors hold it as the value of a `<select>`,
   * blank until chosen — so it is normalized rather than assumed numeric.
   */
  modelYear?: number | string | null;
};

export type GroupedItem<T> = {
  item: T;
  price: number | null;
  /** 1-based rank inside the group, cheapest first. Unpriced rows get 0. */
  rank: number;
  /** True for the cheapest priced row of the group. */
  isBest: boolean;
};

export type VehicleGroup<T> = {
  vehicleId: string;
  /** Rows sorted cheapest first; rows without a price come last. */
  items: Array<GroupedItem<T>>;
  vehicleCount: number;
  referencePrice: number | null;
  /**
   * The model year shown for this vehicle: the first one any row of the group
   * actually carries, cheapest row first. Null when no row names a year.
   */
  modelYear: number | null;
  minPrice?: number;
  maxPrice?: number;
  /** The cheapest priced row, when the group has any price at all. */
  best?: GroupedItem<T>;
  /** Danışmanlık oranı (yüzde) — gruptaki bütün hesaplar bu oranla yapılır. */
  consultancyRate?: number;
  calc: OfferCalcResult;
};

export type OfferTotals = {
  groupCount: number;
  /** Total units across every vehicle in the offer. */
  totalVehicleCount: number;
  minDealerPrice?: number;
  maxDealerPrice?: number;
  /**
   * Sum of each vehicle's own per-unit advantage. With a single vehicle this
   * is exactly the old "araç başı avantaj".
   */
  vehicleAdvantage?: number;
  totalAdvantage?: number;
  consultancyTotal?: number;
  consultancyPerVehicle?: number;
  netTotalAdvantage?: number;
  /** Reference of the primary (cheapest) group, kept for the offer header. */
  referencePrice?: number;
};

function usable(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * The price a quote is ranked by: cash first, credit as fallback — the same
 * rule the offer document already used to pick the best dealer.
 */
export function comparableQuotePrice(row: unknown): number | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const cash = toNumberOrNull(r.cash_price);
  if (cash !== null) return cash;
  const credit = toNumberOrNull(r.credit_price);
  if (credit !== null) return credit;
  return toNumberOrNull(r.dealer_price);
}

/** Group key for a stored quote row, falling back to the header vehicle. */
export function quoteVehicleKey(row: unknown, fallbackVehicleId = ""): string {
  if (!row || typeof row !== "object") return fallbackVehicleId;
  const v = (row as Record<string, unknown>).vehicle_id;
  return typeof v === "string" && v.trim() ? v.trim() : fallbackVehicleId;
}

/**
 * Groups quotes by vehicle, sorts each group cheapest first, and runs the
 * existing offer math once per group.
 *
 * Group order is cheapest-vehicle first so the customer reads the list top
 * down; groups with no price at all sink to the bottom.
 *
 * `vehicleCount` and `referencePrice` are stored on every row of a group and
 * are expected to be identical there; the largest value wins so a row left
 * blank never silently lowers the whole group.
 */
export function buildVehicleGroups<T>(
  inputs: Array<GroupItem<T>>,
  options: { consultancyRate?: number | null } = {},
): Array<VehicleGroup<T>> {
  const consultancyRate =
    typeof options.consultancyRate === "number" ? options.consultancyRate : undefined;
  const order: string[] = [];
  const byVehicle = new Map<string, Array<GroupItem<T>>>();

  for (const input of inputs) {
    const key = input.vehicleId || "";
    if (!byVehicle.has(key)) {
      byVehicle.set(key, []);
      order.push(key);
    }
    byVehicle.get(key)!.push(input);
  }

  const groups = order.map((vehicleId, groupIndex) => {
    const raw = byVehicle.get(vehicleId) ?? [];

    const sorted = raw
      .map((input, index) => ({ input, index }))
      .sort((a, b) => {
        const ap = a.input.price;
        const bp = b.input.price;
        if (ap === null && bp === null) return a.index - b.index;
        if (ap === null) return 1;
        if (bp === null) return -1;
        if (ap !== bp) return ap - bp;
        return a.index - b.index;
      });

    let rank = 0;
    const items: Array<GroupedItem<T>> = sorted.map(({ input }) => {
      const priced = input.price !== null;
      if (priced) rank += 1;
      return {
        item: input.item,
        price: input.price,
        rank: priced ? rank : 0,
        isBest: priced && rank === 1,
      };
    });

    const prices = items
      .map((i) => i.price)
      .filter((p): p is number => typeof p === "number");

    const counts = raw
      .map((i) => usable(i.vehicleCount))
      .filter((c): c is number => typeof c === "number" && c > 0);
    const vehicleCount = counts.length ? Math.max(...counts) : 1;

    const references = raw
      .map((i) => usable(i.referencePrice))
      .filter((r): r is number => typeof r === "number");
    const referencePrice = references.length ? Math.max(...references) : null;

    // First year any row names, cheapest row first — NOT the Math.max used above for
    // count and reference. Rows of one group are meant to agree (a new row inherits
    // the previous row's year), so picking the largest would only ever surface a
    // typo as "the" year; taking the first non-blank keeps the group showing what
    // the recommended quote says.
    const modelYear =
      sorted.map(({ input }) => toNumberOrNull(input.modelYear)).find((y) => y !== null) ?? null;

    return {
      vehicleId,
      items,
      vehicleCount,
      referencePrice,
      modelYear,
      minPrice: prices.length ? Math.min(...prices) : undefined,
      maxPrice: prices.length ? Math.max(...prices) : undefined,
      best: items.find((i) => i.isBest),
      consultancyRate,
      calc: calcOffer({
        vehicleCount,
        customerPrice: referencePrice,
        dealerPrices: prices,
        consultancyRate,
      }),
      groupIndex,
    };
  });

  groups.sort((a, b) => {
    const ap = a.minPrice;
    const bp = b.minPrice;
    if (ap === undefined && bp === undefined) return a.groupIndex - b.groupIndex;
    if (ap === undefined) return 1;
    if (bp === undefined) return -1;
    if (ap !== bp) return ap - bp;
    return a.groupIndex - b.groupIndex;
  });

  return groups;
}

export type PriceKindRank<T> = {
  group: VehicleGroup<T>;
  /** Cheapest row of the group for this price kind, with that price. */
  best: { item: T; price: number } | null;
  /** 1-based, cheapest vehicle first. Vehicles without this kind of price get 0. */
  rank: number;
  /** The group's offer math rerun on this price kind alone. */
  calc: OfferCalcResult;
};

/**
 * Ranks vehicles by ONE price kind — cash or credit.
 *
 * The group order above uses cash with credit as fallback, which puts a
 * credit-only quote next to cash quotes. Comparing vehicles needs the two
 * apart: the cheapest car in cash is not necessarily the cheapest on credit,
 * and the best dealer for each can differ. Vehicles with no such price sink to
 * the bottom unranked.
 *
 * Advantage and consultancy are recomputed from this price kind only, so each
 * ranking says what the customer gains paying that way. `group.calc` stays the
 * figure the offer is billed on.
 */
export function rankVehicleGroupsByPrice<T>(
  groups: Array<VehicleGroup<T>>,
  priceOf: (item: T) => number | null,
): Array<PriceKindRank<T>> {
  const entries = groups.map((group, index) => {
    let best: { item: T; price: number } | null = null;
    const prices: number[] = [];
    for (const { item } of group.items) {
      const price = priceOf(item);
      if (price === null) continue;
      prices.push(price);
      if (!best || price < best.price) best = { item, price };
    }
    const calc = calcOffer({
      vehicleCount: group.vehicleCount,
      customerPrice: group.referencePrice,
      dealerPrices: prices,
      consultancyRate: group.consultancyRate,
    });
    return { group, best, calc, index };
  });

  entries.sort((a, b) => {
    if (!a.best && !b.best) return a.index - b.index;
    if (!a.best) return 1;
    if (!b.best) return -1;
    if (a.best.price !== b.best.price) return a.best.price - b.best.price;
    return a.index - b.index;
  });

  let rank = 0;
  return entries.map(({ group, best, calc }) => ({ group, best, calc, rank: best ? ++rank : 0 }));
}

/**
 * Rolls the per-vehicle results up into the numbers the offer header and the
 * summary block show. A manual consultancy override replaces the computed
 * total for the whole offer, exactly as before.
 */
export function sumGroupTotals<T>(
  groups: Array<VehicleGroup<T>>,
  consultancyTotalOverride?: number | null,
): OfferTotals {
  const allPrices = groups.flatMap((g) =>
    g.items.map((i) => i.price).filter((p): p is number => typeof p === "number"),
  );

  const totalVehicleCount = groups.reduce((sum, g) => sum + g.vehicleCount, 0);

  function sumDefined(pick: (g: VehicleGroup<T>) => number | undefined): number | undefined {
    let total = 0;
    let seen = false;
    for (const g of groups) {
      const v = pick(g);
      if (typeof v !== "number") continue;
      total += v;
      seen = true;
    }
    return seen ? total : undefined;
  }

  const vehicleAdvantage = sumDefined((g) => g.calc.vehicleAdvantage);
  const totalAdvantage = sumDefined((g) => g.calc.totalAdvantage);
  const computedConsultancy = sumDefined((g) => g.calc.consultancyTotal);

  // Manuel danışmanlık ücreti teklifin tamamına tek rakam yazar. Birden çok
  // araç varsa her aracın kendi ücreti gösterildiği için bu rakam satır
  // toplamlarıyla çelişir; o yüzden yalnızca tek araçlı teklifte uygulanır.
  const override =
    groups.length <= 1 &&
    typeof consultancyTotalOverride === "number" &&
    Number.isFinite(consultancyTotalOverride)
      ? Math.max(0, Math.round(consultancyTotalOverride))
      : undefined;

  const consultancyTotal = override ?? computedConsultancy;

  const consultancyPerVehicle =
    typeof consultancyTotal === "number" && totalVehicleCount > 0
      ? Math.round(consultancyTotal / totalVehicleCount)
      : undefined;

  const netTotalAdvantage =
    typeof totalAdvantage === "number" && typeof consultancyTotal === "number"
      ? totalAdvantage - consultancyTotal
      : undefined;

  return {
    groupCount: groups.length,
    totalVehicleCount,
    minDealerPrice: allPrices.length ? Math.min(...allPrices) : undefined,
    maxDealerPrice: allPrices.length ? Math.max(...allPrices) : undefined,
    vehicleAdvantage,
    totalAdvantage,
    consultancyTotal,
    consultancyPerVehicle,
    netTotalAdvantage,
    referencePrice: groups[0]?.calc.referencePrice,
  };
}

/**
 * What the customer actually bought out of the offer.
 *
 * `null` means no distinction was made — the whole offer counts as taken, which
 * is how every offer approved before per-vehicle approval existed behaves. An
 * empty array means nothing was bought; a vehicle missing from a non-null array
 * was not bought.
 */
export type ApprovedVehicleSelection = Array<{ vehicle_id: string; count: number }>;

export type ApprovedTotals = {
  /** Units actually bought, across every vehicle. */
  vehicleCount: number;
  totalAdvantage?: number;
  consultancyTotal?: number;
  netTotalAdvantage?: number;
};

/** Reads a stored `approved_vehicles` value, ignoring anything malformed. */
export function parseApprovedSelection(value: unknown): ApprovedVehicleSelection | null {
  if (value === null || value === undefined) return null;

  const raw = typeof value === "string" ? safeJsonParse(value) : value;
  if (!Array.isArray(raw)) return null;

  const out: ApprovedVehicleSelection = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const vehicleId = typeof record.vehicle_id === "string" ? record.vehicle_id.trim() : "";
    if (!vehicleId) continue;

    const count = toNumberOrNull(record.count);
    out.push({ vehicle_id: vehicleId, count: count === null ? 0 : Math.max(0, Math.trunc(count)) });
  }

  return out;
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * The part of the offer that turned into revenue.
 *
 * Each vehicle keeps its own per-unit advantage and fee — the numbers the offer
 * document already shows — and only the bought quantity is counted. Taking one
 * of three vehicles therefore books that vehicle's fee, not a third of the
 * offer's total.
 */
export function sumApprovedTotals<T>(
  groups: Array<VehicleGroup<T>>,
  selection: ApprovedVehicleSelection | null,
  consultancyTotalOverride?: number | null,
): ApprovedTotals {
  const offeredCount = groups.reduce((sum, g) => sum + g.vehicleCount, 0);

  const countByVehicleId = new Map<string, number>();
  if (selection) {
    for (const entry of selection) {
      countByVehicleId.set(entry.vehicle_id, (countByVehicleId.get(entry.vehicle_id) ?? 0) + entry.count);
    }
  }

  /** Bought units for a group: everything when no selection was recorded. */
  function approvedCountOf(group: VehicleGroup<T>): number {
    if (!selection) return group.vehicleCount;
    const raw = countByVehicleId.get(group.vehicleId) ?? 0;
    return Math.max(0, Math.min(group.vehicleCount, Math.trunc(raw)));
  }

  let vehicleCount = 0;
  let totalAdvantage: number | undefined;
  let consultancyTotal: number | undefined;

  for (const group of groups) {
    const count = approvedCountOf(group);
    vehicleCount += count;

    const unitAdvantage = group.calc.vehicleAdvantage;
    if (typeof unitAdvantage === "number") {
      totalAdvantage = (totalAdvantage ?? 0) + unitAdvantage * count;
    }

    const unitConsultancy = group.calc.consultancyPerVehicle;
    if (typeof unitConsultancy === "number") {
      consultancyTotal = (consultancyTotal ?? 0) + unitConsultancy * count;
    }
  }

  // Manuel danışmanlık ücreti tek araçlı tekliflerde teklifin tamamına yazılır
  // (bkz. sumGroupTotals). Kısmen alınan bir adette bu rakamı olduğu gibi
  // yazmak fazla tahsil olur, o yüzden alınan adet oranında bölünür.
  if (
    groups.length <= 1 &&
    typeof consultancyTotalOverride === "number" &&
    Number.isFinite(consultancyTotalOverride) &&
    offeredCount > 0
  ) {
    const override = Math.max(0, Math.round(consultancyTotalOverride));
    consultancyTotal = Math.round((override * vehicleCount) / offeredCount);
  }

  const netTotalAdvantage =
    typeof totalAdvantage === "number" && typeof consultancyTotal === "number"
      ? totalAdvantage - consultancyTotal
      : undefined;

  return { vehicleCount, totalAdvantage, consultancyTotal, netTotalAdvantage };
}

/** Convenience wrapper for stored quote/price rows. */
export function groupQuoteRows<T extends Record<string, unknown>>(
  rows: T[],
  fallbackVehicleId = "",
  consultancyRate?: number | null,
): Array<VehicleGroup<T>> {
  return buildVehicleGroups(
    rows.map((row) => ({
      item: row,
      vehicleId: quoteVehicleKey(row, fallbackVehicleId),
      price: comparableQuotePrice(row),
      vehicleCount: toNumberOrNull(row.vehicle_count),
      referencePrice: toNumberOrNull(row.reference_price),
      modelYear: toNumberOrNull(row.model_year),
    })),
    { consultancyRate },
  );
}
