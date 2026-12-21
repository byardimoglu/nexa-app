function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function getScalarString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(Math.trunc(v));
  return "";
}

/**
 * Catalog model year of a vehicle record: model_year, falling back to
 * registration_year / year.
 *
 * No longer part of any label. It survives because the quote-row editors use it to
 * pre-fill their "Model Yılı" selector (DealerQuoteRows, RentalQuoteRows), and the
 * list pages use it as the fallback for their own model-year columns.
 */
export function vehicleModelYear(vehicle: unknown): string {
  return (
    getScalarString(vehicle, "model_year") ||
    getScalarString(vehicle, "registration_year") ||
    getScalarString(vehicle, "year")
  );
}

/**
 * "CITROEN C4 Shine 130 HP" — used in select options.
 *
 * Deliberately carries no model year. The year that matters is the one the user
 * picks per quote row ("Model Yılı"), not the catalog year on the vehicle record,
 * and printing the catalog year here contradicted that selection whenever the two
 * differed. Surfaces that need a year read it from the row instead.
 */
export function vehicleOptionLabel(vehicle: unknown, fallbackId = ""): string {
  const parts = [
    getString(vehicle, "brand"),
    getString(vehicle, "model"),
    getString(vehicle, "package_name"),
    getString(vehicle, "engine_power"),
  ].filter(Boolean);

  const base = parts.length ? parts.join(" ") : fallbackId;
  if (!base) return fallbackId || "Araç";
  return base;
}

/** Same as vehicleOptionLabel but without the engine power, for tables/documents. */
export function vehicleDisplayLabel(vehicle: unknown, fallbackId = ""): string {
  const parts = [
    getString(vehicle, "brand"),
    getString(vehicle, "model"),
    getString(vehicle, "package_name"),
  ].filter(Boolean);

  if (!parts.length) {
    return getString(vehicle, "vehicle_name") || getString(vehicle, "name") || fallbackId || "-";
  }

  return parts.join(" ");
}
