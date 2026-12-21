/**
 * A rental draft/offer holds several independent options for one customer.
 * Rows are alternatives, not a basket: totals are always computed for a single
 * row, never summed across rows.
 */
export type RentalRow = {
  monthlyPrice?: number | null;
  vehicleCount?: number | null;
  termMonths?: number | null;
  isSelected?: boolean;
};

export type RentalRowTotals = {
  /** monthlyPrice x vehicleCount */
  monthlyTotal?: number;
  /** monthlyTotal x termMonths */
  contractTotal?: number;
};

export type RentalCalcResult = {
  rowCount: number;
  /** Rows that actually carry a price. */
  pricedCount: number;
  minMonthlyPrice?: number;
  maxMonthlyPrice?: number;
  /** Index of the row marked as recommended, -1 when none is marked. */
  selectedIndex: number;
  selectedMonthlyPrice?: number;
  selectedTotals: RentalRowTotals;
};

function usableNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function rentalRowTotals(row: RentalRow): RentalRowTotals {
  const price = usableNumber(row.monthlyPrice);
  const count = usableNumber(row.vehicleCount);
  const term = usableNumber(row.termMonths);

  const monthlyTotal = typeof price === "number" ? price * (count ?? 1) : undefined;
  const contractTotal =
    typeof monthlyTotal === "number" && typeof term === "number" ? monthlyTotal * term : undefined;

  return { monthlyTotal, contractTotal };
}

export function calcRental(rows: RentalRow[]): RentalCalcResult {
  const prices = rows
    .map((r) => usableNumber(r.monthlyPrice))
    .filter((p): p is number => typeof p === "number");

  // Rows describe different vehicles, so the cheapest one is not automatically
  // the best deal — the recommended row is always an explicit human choice.
  const selectedIndex = rows.findIndex((r) => Boolean(r.isSelected));
  const selectedRow = selectedIndex >= 0 ? rows[selectedIndex] : undefined;

  return {
    rowCount: rows.length,
    pricedCount: prices.length,
    minMonthlyPrice: prices.length ? Math.min(...prices) : undefined,
    maxMonthlyPrice: prices.length ? Math.max(...prices) : undefined,
    selectedIndex,
    selectedMonthlyPrice: selectedRow ? usableNumber(selectedRow.monthlyPrice) : undefined,
    selectedTotals: selectedRow ? rentalRowTotals(selectedRow) : {},
  };
}
