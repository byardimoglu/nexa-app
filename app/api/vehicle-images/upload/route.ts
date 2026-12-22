import { NextResponse } from "next/server";

import { getVehicleImageUrl } from "@/lib/vehicles/images";
import { MAX_PHOTO_INPUT_BYTES, saveVehiclePhoto } from "@/lib/vehicles/photoStore";

/**
 * POST /api/vehicle-images/upload (multipart: brand, model, file)
 * Stores the photo for the brand + model, replacing the current one. Every package and
 * year of the model shows it.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json({ ok: false, error: "Form verisi okunamadı." }, { status: 400 });
    }

    const brand = String(form.get("brand") ?? "").trim();
    const model = String(form.get("model") ?? "").trim();
    const file = form.get("file");

    if (!brand || !model) {
      return NextResponse.json({ ok: false, error: "Marka ve model gerekli." }, { status: 400 });
    }
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ ok: false, error: "Bir görsel dosyası seçin." }, { status: 400 });
    }
    if (file.size > MAX_PHOTO_INPUT_BYTES) {
      return NextResponse.json({ ok: false, error: "Görsel 15 MB'tan büyük olamaz." }, { status: 413 });
    }
    if (file.type && !file.type.startsWith("image/")) {
      return NextResponse.json({ ok: false, error: "Yalnızca görsel dosyası yüklenebilir." }, { status: 400 });
    }

    const image = Buffer.from(await file.arrayBuffer());
    const { key } = await saveVehiclePhoto({ brand, model, image, source: "upload", overwrite: true });

    return NextResponse.json({
      ok: true,
      key,
      url: getVehicleImageUrl({ brand, model }, Date.now()),
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Bilinmeyen hata", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
