import { promises as fs } from "node:fs";

import { resolveVehiclePhoto } from "@/lib/vehicles/photoStore";

export const dynamic = "force-dynamic";

/**
 * GET /api/vehicle-images/photo?brand=RENAULT&model=Boreal
 * The model's photo, or 404 when it has none (the page then shows the placeholder).
 * `no-cache` + ETag: the browser revalidates, so an uploaded photo shows up at once.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const brand = (url.searchParams.get("brand") ?? "").trim();
  const model = (url.searchParams.get("model") ?? "").trim();
  if (!brand || !model) return new Response("brand ve model gerekli", { status: 400 });

  const photo = await resolveVehiclePhoto(brand, model);
  if (!photo) return new Response("Fotoğraf yok", { status: 404, headers: { "Cache-Control": "no-cache" } });

  const stat = await fs.stat(photo.filePath);
  const etag = `"${stat.size.toString(36)}-${Math.trunc(stat.mtimeMs).toString(36)}"`;
  const headers = {
    "Content-Type": photo.contentType,
    "Cache-Control": "no-cache",
    ETag: etag,
  };

  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });

  const body = await fs.readFile(photo.filePath);
  return new Response(new Uint8Array(body), { status: 200, headers });
}
