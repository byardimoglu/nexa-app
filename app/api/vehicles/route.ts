import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { chunkForInFilter } from "@/lib/supabase/inFilter";
import { brandKey, normalizeForCompare } from "@/lib/text/normalize";

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function inferVehicleBrandAndModel(v: Record<string, unknown>): Record<string, unknown> {
  const brandRaw = getString(v, "brand");
  const modelRaw = getString(v, "model");
  const packageRaw = getString(v, "package_name");
  const nameRaw = getString(v, "name");
  const vehicleNameRaw = getString(v, "vehicle_name");

  const brand = brandKey(brandRaw);
  const modelNorm = normalizeForCompare(modelRaw);
  const modelUpper = modelNorm.toLocaleUpperCase("tr-TR");

  const pkgUpper = normalizeForCompare(packageRaw).toLocaleUpperCase("tr-TR");
  const nameUpper = normalizeForCompare(nameRaw).toLocaleUpperCase("tr-TR");
  const vehicleNameUpper = normalizeForCompare(vehicleNameRaw).toLocaleUpperCase("tr-TR");

  const looksLikeGazelle =
    modelUpper.startsWith("GAZELLE ") ||
    pkgUpper.startsWith("GAZELLE ") ||
    nameUpper.startsWith("GAZELLE ") ||
    vehicleNameUpper.startsWith("GAZELLE ") ||
    modelUpper.includes("GAZELLE NEXT") ||
    pkgUpper.includes("GAZELLE NEXT") ||
    nameUpper.includes("GAZELLE NEXT") ||
    vehicleNameUpper.includes("GAZELLE NEXT");

  // Heuristic repair: some imported vehicles miss the brand OR have it wrong,
  // but include it in model/package/name (most commonly: GAZELLE Next).
  if (looksLikeGazelle && brand !== "GAZELLE") {
    const nextBrand = "GAZELLE";
    const nextModel = modelUpper.startsWith("GAZELLE ") ? modelNorm.replace(/^GAZELLE\s+/i, "").trim() : modelRaw;
    return { ...v, brand: nextBrand, model: nextModel };
  }

  return v;
}

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 200, 1, 2000);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, 1_000_000);
  const qRaw = url.searchParams.get("q");
  const q = typeof qRaw === "string" ? qRaw.trim() : "";

  const from = offset;
  const to = offset + limit - 1;

  let query = supabase
    .from("vehicles")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    // Toplu içe aktarılan araçlar aynı created_at değerini paylaşıyor; ikinci anahtar olmadan
    // sayfalar arasında aynı satır iki kez gelir, bazıları hiç gelmez.
    .order("id", { ascending: true });

  if (q) {
    // Defensive: avoid breaking PostgREST `or` parsing on commas/parens.
    const qSafe = q.replace(/[(),]/g, " ").trim();
    const pattern = `%${qSafe}%`;
    query = query.or(
      [
        `brand.ilike.${pattern}`,
        `model.ilike.${pattern}`,
        `package_name.ilike.${pattern}`,
        `engine_power.ilike.${pattern}`,
        `name.ilike.${pattern}`,
        `vehicle_name.ilike.${pattern}`,
      ].join(","),
    );
  }

  const { data, error, count } = await query.range(from, to);

  if (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error.message,
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  // Apply curated image overrides if the table exists.
  // If it doesn't exist (migration not applied), we silently ignore.
  const vehicles = ((data ?? []) as Array<Record<string, unknown>>).map((v) => inferVehicleBrandAndModel(v));
  const ids = vehicles.map((v) => (typeof v.id === "string" ? v.id : "")).filter(Boolean);

  const overridesByVehicleId = new Map<string, { image_url: string; note: string | null }>();
  if (ids.length) {
    const results = await Promise.all(
      chunkForInFilter(ids).map((group) =>
        supabase.from("vehicle_image_overrides").select("vehicle_id,image_url,note").in("vehicle_id", group),
      ),
    );

    for (const { data: overrides, error: oErr } of results) {
      if (oErr) continue;
      for (const r of (overrides ?? []) as Array<{ vehicle_id?: unknown; image_url?: unknown; note?: unknown }>) {
        const vehicleId = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
        const imageUrl = typeof r.image_url === "string" ? r.image_url : "";
        const note = typeof r.note === "string" ? r.note : null;
        if (vehicleId && imageUrl) overridesByVehicleId.set(vehicleId, { image_url: imageUrl, note });
      }
    }
  }

  const enriched = vehicles.map((v) => {
    const id = typeof v.id === "string" ? v.id : "";
    const o = id ? overridesByVehicleId.get(id) : undefined;
    if (!o) return v;
    return {
      ...v,
      image_url_original: v.image_url,
      image_url: o.image_url,
      image_override_note: o.note,
      image_url_source: "override",
    };
  });

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    total: count ?? null,
    offset,
    limit,
    nextOffset:
      typeof count === "number" && offset + enriched.length < count ? offset + enriched.length : null,
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}
