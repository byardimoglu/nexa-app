import { decodeHtmlEntities, slugifyTr } from "@/lib/sifiraracal/text";

type VehicleLike = {
  brand?: unknown;
  model?: unknown;
  image_url?: unknown;
};

function norm(value: unknown): string {
  return decodeHtmlEntities(typeof value === "string" ? value : "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Optional explicit mapping (prevents 404 spam and makes it easy to manage local assets).
// Key format: "<brand>|<model>" (normalized).
const VEHICLE_IMAGE_MAP: Record<string, string> = {
  // Example:
  // "ford|ranger": "/vehicle-images/ford-ranger.jpg",
};

export function getVehicleImageUrl(vehicle: VehicleLike): string {
  const explicit = typeof vehicle.image_url === "string" ? vehicle.image_url.trim() : "";
  if (explicit) return explicit;

  const key = `${norm(vehicle.brand)}|${norm(vehicle.model)}`;
  const mapped = VEHICLE_IMAGE_MAP[key];
  if (mapped) return mapped;

  // Convention-based local image path if you drop assets into /public/vehicle-images.
  const brandSlug = slugifyTr(vehicle.brand);
  const modelSlug = slugifyTr(vehicle.model);
  if (brandSlug && modelSlug) return `/vehicle-images/${brandSlug}-${modelSlug}.jpg`;

  return "/vehicle-images/_placeholder.svg";
}
