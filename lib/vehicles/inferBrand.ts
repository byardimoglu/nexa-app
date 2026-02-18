import { brandKey, normalizeForCompare } from "@/lib/text/normalize";

export function isGazelleVehicle(vehicle: Record<string, unknown>): boolean {
  const hay = [
    normalizeForCompare(vehicle.brand),
    normalizeForCompare(vehicle.model),
    normalizeForCompare(vehicle.package_name),
    normalizeForCompare(vehicle.name),
    normalizeForCompare(vehicle.vehicle_name),
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleUpperCase("tr-TR");

  // Covers: "GAZELLE Next ...", "GAZELLE NEXT ...", etc.
  return hay.startsWith("GAZELLE ") || hay.includes("GAZELLE NEXT");
}

export function inferVehicleBrandKey(vehicle: Record<string, unknown>): string {
  const explicit = brandKey(vehicle.brand);

  // Defensive inference: some rows are imported with wrong/empty brand,
  // but the label fields contain the true brand (e.g., "GAZELLE Next").
  const hay = [
    normalizeForCompare(vehicle.model),
    normalizeForCompare(vehicle.package_name),
    normalizeForCompare(vehicle.name),
    normalizeForCompare(vehicle.vehicle_name),
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleUpperCase("tr-TR");

  if (isGazelleVehicle(vehicle)) return "GAZELLE";

  return explicit;
}
