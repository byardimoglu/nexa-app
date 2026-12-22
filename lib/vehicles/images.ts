import { decodeHtmlEntities, slugifyTr } from "@/lib/sifiraracal/text";

type VehicleLike = {
  brand?: unknown;
  model?: unknown;
  image_url?: unknown;
  // Fallback alanlar (bazı tablolarda model yerine paket/araç adı kullanılıyor).
  package_name?: unknown;
  vehicle_name?: unknown;
  name?: unknown;
};

function norm(value: unknown): string {
  return decodeHtmlEntities(typeof value === "string" ? value : "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Produce a stable, "base" model slug so that different package/engine variants
// ("S line", "Performance", motor gücü vb.) aynı gövde fotoğrafını paylaşabilsin.
function slugifyModelForImage(model: unknown, brand?: unknown): string {
  let base = norm(model);
  if (!base) return "";

  const brandNorm = norm(brand);
  if (brandNorm && base.startsWith(brandNorm + " ")) {
    base = base.slice(brandNorm.length).trim();
  }

  const tokens = base.split(" ").filter(Boolean);
  const filtered: string[] = [];

  const IGNORE = new Set([
    "base",
    "performance",
    "advanced",
    "turbo",
    "fsi",
    "tfsi",
    "tdi",
    "hp",
    "ps",
    "kw",
    "kwh",
    "bg",
    "cc",
  ]);

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1] ?? "";

    // Skip helper words like "S line", "S tronic".
    if (t === "s" && (next === "line" || next === "tronic")) continue;
    if (t === "line" || t === "tronic") continue;

    if (IGNORE.has(t)) continue;

    const isNumeric = /^[0-9]+(?:[.,][0-9]+)?$/.test(t);

    if (isNumeric) {
      // Sayı model adının hemen başında ise ("RS 3", "A3", "Q4" vb.) tut,
      // ilerideki motor gücü / kW bilgilerine geldiğimizde ise kır.
      if (filtered.length <= 1) {
        filtered.push(t);
        continue;
      }
      break;
    }

    filtered.push(t);

    // Model adı çok uzamadan ilk birkaç kelimeyle sınırlayalım.
    if (filtered.length >= 4) break;
  }

  if (!filtered.length) return "";

  // Çoğu görsel adı 2-3 kelimeden oluşuyor ("rs 3 sedan", "q3 sportback" vb.).
  const kept = filtered.slice(0, 3);
  return slugifyTr(kept.join(" "));
}

// Optional explicit mapping (prevents 404 spam and makes it easy to manage local assets).
// Key format: "<brand>|<model>" (normalized via norm()).
const VEHICLE_IMAGE_MAP: Record<string, string> = {
  // Examples:
  // "ford|ranger": "/vehicle-images/ford-ranger.jpg",

  // BYD Han EV – bazı kayıtlar "BYD" bazıları "BYD Han" markası ile gelebilir.
  "byd|han ev 380 kw": "/vehicle-images/byd-han-.webp",
  "byd han|han ev 380 kw": "/vehicle-images/byd-han-.webp",
};

export const VEHICLE_PHOTO_PLACEHOLDER = "/vehicle-images/_placeholder.svg";

function modelOf(vehicle: VehicleLike): unknown {
  return vehicle.model ?? vehicle.package_name ?? vehicle.vehicle_name ?? vehicle.name ?? "";
}

/**
 * File name (without extension) a model's photo is stored under: "<marka>-<model adının tamamı>",
 * e.g. "renault-boreal", "bmw-2-serisi-active-tourer". One photo per brand + model, shared by
 * every package and year of it.
 */
export function vehiclePhotoKey(brand: unknown, model: unknown): string {
  const brandSlug = slugifyTr(foldAccents(brand));
  const modelSlug = slugifyTr(foldAccents(model));
  return brandSlug && modelSlug ? `${brandSlug}-${modelSlug}` : "";
}

/**
 * "ë-C5 Aircross" -> "e-C5 Aircross". slugifyTr alone drops letters it has no mapping for,
 * which would file "ë-C5 Aircross" under the same name as "C5 Aircross".
 */
function foldAccents(value: unknown): string {
  return decodeHtmlEntities(typeof value === "string" ? value : "")
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/**
 * Bundled photos under /public/vehicle-images that may belong to this vehicle, best first.
 * The full model name comes first; the shortened slugs after it are the older naming, kept
 * so photos that are found today still are.
 */
export function getVehicleImageCandidates(vehicle: VehicleLike): string[] {
  const urls: string[] = [];

  const modelForKey = modelOf(vehicle);
  const key = `${norm(vehicle.brand)}|${norm(modelForKey)}`;
  const mapped = VEHICLE_IMAGE_MAP[key];
  if (mapped) urls.push(mapped);

  const full = vehiclePhotoKey(vehicle.brand, modelForKey);
  if (full) {
    urls.push(`/vehicle-images/${full}.webp`);
    // A few files were saved with a trailing dash ("byd-han-.webp").
    urls.push(`/vehicle-images/${full}-.webp`);
  }

  // Convention-based local image path if you drop assets into /public/vehicle-images.
  // Assets are stored as WebP: /public/vehicle-images/<brandSlug>-<modelSlug>.webp
  const brandSlug = slugifyTr(vehicle.brand);
  const modelSlug = slugifyModelForImage(modelForKey, vehicle.brand);
  if (brandSlug && modelSlug) {
    const base = `/vehicle-images/${brandSlug}-${modelSlug}.webp`;
    urls.push(base);

    const parts = modelSlug.split("-");
    if (parts.length > 1) {
      const short = parts.slice(0, -1).join("-");
      if (short) {
        urls.push(`/vehicle-images/${brandSlug}-${short}.webp`);
        urls.push(`/vehicle-images/${brandSlug}-${short}-.webp`);
      }
    }
  }

  // De-duplicate while preserving order.
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const u of urls) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    unique.push(u);
  }

  return unique;
}

/**
 * The photo's address. The server picks the file (an uploaded or downloaded photo first, then
 * the bundled ones) and answers 404 when the model has none, so callers fall back to
 * VEHICLE_PHOTO_PLACEHOLDER in onError. `version` busts the browser cache after an upload.
 */
export function getVehicleImageUrl(vehicle: VehicleLike, version?: number | string): string {
  const brand = typeof vehicle.brand === "string" ? vehicle.brand.trim() : "";
  const modelRaw = modelOf(vehicle);
  const model = typeof modelRaw === "string" ? modelRaw.trim() : "";
  if (!brand || !model) return VEHICLE_PHOTO_PLACEHOLDER;

  const params = new URLSearchParams({ brand, model });
  if (version !== undefined && version !== "") params.set("v", String(version));
  return `/api/vehicle-images/photo?${params.toString()}`;
}
