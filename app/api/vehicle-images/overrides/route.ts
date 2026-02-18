import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

type OverrideRow = {
  vehicle_id: string;
  image_url: string;
  note: string | null;
};

type PostBody = {
  vehicleId?: string;
  brand?: string;
  model?: string;
  modelYear?: number;
  imageUrl: string;
  note?: string;
  applyToAllMatches?: boolean;
};

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

function cleanText(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function isAllowedImageUrl(v: string): boolean {
  const s = v.trim();
  if (!s) return false;
  if (/^data:image\/(png|jpe?g|webp);base64,/i.test(s)) return true;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    const url = new URL(req.url);
    const vehicleId = cleanText(url.searchParams.get("vehicleId"));

    let q = supabase.from("vehicle_image_overrides").select("vehicle_id,image_url,note").order("updated_at", { ascending: false });
    if (vehicleId) q = q.eq("vehicle_id", vehicleId);

    const { data, error } = await q.limit(vehicleId ? 1 : 500);
    if (error) throw new Error(error.message);

    return NextResponse.json({ ok: true, data: (data ?? []) as OverrideRow[], latencyMs: Date.now() - startedAt });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<PostBody>;

    const imageUrl = cleanText(body.imageUrl);
    if (!isAllowedImageUrl(imageUrl)) {
      return NextResponse.json(
        {
          ok: false,
          error: "imageUrl is required and must be a valid http(s) URL or a data:image/* base64 URL",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    let vehicleId = cleanText(body.vehicleId);

    const note = cleanText(body.note);

    if (vehicleId) {
      const { error } = await supabase
        .from("vehicle_image_overrides")
        .upsert({ vehicle_id: vehicleId, image_url: imageUrl, note: note || null }, { onConflict: "vehicle_id" });

      if (error) throw new Error(error.message);

      return NextResponse.json({ ok: true, vehicleIds: [vehicleId], imageUrl, latencyMs: Date.now() - startedAt });
    }

    const brand = cleanText(body.brand);
    const model = cleanText(body.model);
    const modelYear = typeof body.modelYear === "number" ? body.modelYear : null;
    const applyToAllMatches = Boolean(body.applyToAllMatches);

    if (!brand || !model) {
      return NextResponse.json(
        {
          ok: false,
          error: "Provide either vehicleId or (brand, model[, modelYear])",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    let q = supabase.from("vehicles").select("id,brand,model,model_year,package_name").ilike("brand", brand).ilike("model", model);
    if (modelYear !== null) q = q.eq("model_year", modelYear);

    const { data: found, error: findErr } = await q.order("created_at", { ascending: false }).limit(500);
    if (findErr) throw new Error(findErr.message);

    const rows = (found ?? []) as Array<{ id?: unknown }>;
    const vehicleIds = rows.map((r) => (typeof r.id === "string" ? r.id : "")).filter(Boolean);
    if (vehicleIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No vehicles matched brand/model", latencyMs: Date.now() - startedAt },
        { status: 404 },
      );
    }

    const targetIds = applyToAllMatches ? vehicleIds : [vehicleIds[0] as string];

    const payload = targetIds.map((id) => ({ vehicle_id: id, image_url: imageUrl, note: note || null }));
    const { error: upErr } = await supabase
      .from("vehicle_image_overrides")
      .upsert(payload, { onConflict: "vehicle_id" });
    if (upErr) throw new Error(upErr.message);

    return NextResponse.json({
      ok: true,
      vehicleIds: targetIds,
      matchedVehicleIds: vehicleIds,
      appliedToAllMatches: applyToAllMatches,
      imageUrl,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
