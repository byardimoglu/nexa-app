import { promises as fs } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import { getVehicleImageCandidates, vehiclePhotoKey } from "@/lib/vehicles/images";

/**
 * Model photos live in two places:
 * - public/vehicle-images: the bundled set, shipped with the build.
 * - data/vehicle-images: photos downloaded by the daily fill or uploaded from the vehicle sheet.
 *   `next start` serves only the public files that existed at build time, so these are served
 *   by /api/vehicle-images/photo instead and show up without a rebuild.
 */
const BUNDLED_DIR = path.join(process.cwd(), "public", "vehicle-images");
const STORE_DIR = path.join(process.cwd(), "data", "vehicle-images");
const MANIFEST = path.join(STORE_DIR, "_photos.json");

export const MAX_PHOTO_INPUT_BYTES = 15 * 1024 * 1024;

export type PhotoSource = "site" | "upload";

type ManifestEntry = {
  brand: string;
  model: string;
  source: PhotoSource;
  sourceUrl?: string;
  savedAt: string;
};

export type ResolvedPhoto = {
  filePath: string;
  contentType: string;
  /** True for a downloaded or uploaded photo, false for a bundled one. */
  stored: boolean;
};

const CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

async function isFile(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isFile();
  } catch {
    return false;
  }
}

function storedPath(key: string): string {
  return path.join(STORE_DIR, `${key}.webp`);
}

/** The photo this model shows: a stored one first, then the bundled candidates. */
export async function resolveVehiclePhoto(brand: string, model: string): Promise<ResolvedPhoto | null> {
  const key = vehiclePhotoKey(brand, model);
  if (key) {
    const p = storedPath(key);
    if (await isFile(p)) return { filePath: p, contentType: "image/webp", stored: true };
  }

  for (const url of getVehicleImageCandidates({ brand, model })) {
    const name = url.replace(/^\/vehicle-images\//, "");
    // Candidates are built from slugs, but never let one step out of the folder.
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || name.includes("..")) continue;
    const p = path.join(BUNDLED_DIR, name);
    if (await isFile(p)) {
      const contentType = CONTENT_TYPES[path.extname(name).toLowerCase()];
      if (contentType) return { filePath: p, contentType, stored: false };
    }
  }

  return null;
}

async function readManifest(): Promise<Record<string, ManifestEntry>> {
  try {
    const parsed = JSON.parse(await fs.readFile(MANIFEST, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, ManifestEntry>) : {};
  } catch {
    return {};
  }
}

async function writeAtomic(target: string, data: Buffer | string) {
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data);
  try {
    await fs.rename(tmp, target);
  } catch {
    // Windows refuses the rename while a reader holds the old file open; write in place.
    await fs.writeFile(target, data);
    await fs.rm(tmp, { force: true });
  }
}

/** Converts any decodable image to a WebP no larger than 800×450 and stores it for the model. */
export async function saveVehiclePhoto(args: {
  brand: string;
  model: string;
  image: Buffer;
  source: PhotoSource;
  sourceUrl?: string;
  /** Uploads replace the current photo; the daily fill never does. */
  overwrite: boolean;
}): Promise<{ key: string; written: boolean }> {
  const key = vehiclePhotoKey(args.brand, args.model);
  if (!key) throw new Error("Marka ve model adı gerekli.");
  if (args.image.length > MAX_PHOTO_INPUT_BYTES) throw new Error("Görsel 15 MB'tan büyük olamaz.");

  const target = storedPath(key);
  if (!args.overwrite && (await isFile(target))) return { key, written: false };

  let meta: sharp.Metadata;
  try {
    meta = await sharp(args.image).metadata();
  } catch {
    throw new Error("Dosya okunabilir bir görsel değil.");
  }
  if (!meta.width || !meta.height || meta.width < 80 || meta.height < 40) {
    throw new Error("Görsel çok küçük.");
  }

  const webp = await sharp(args.image)
    .rotate() // telefon fotoğraflarındaki EXIF yönünü uygula
    .resize({ width: 800, height: 450, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85, alphaQuality: 90 })
    .toBuffer();

  await fs.mkdir(STORE_DIR, { recursive: true });
  await writeAtomic(target, webp);

  const manifest = await readManifest();
  manifest[key] = {
    brand: args.brand,
    model: args.model,
    source: args.source,
    ...(args.sourceUrl ? { sourceUrl: args.sourceUrl } : {}),
    savedAt: new Date().toISOString(),
  };
  await writeAtomic(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

  return { key, written: true };
}
