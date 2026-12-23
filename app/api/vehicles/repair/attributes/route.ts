import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  extractEnginePowerHp,
  normalizeFuelType,
  normalizeTransmission,
} from "@/lib/sifiraracal/priceList";
import { decodeHtmlEntities } from "@/lib/sifiraracal/text";

type Body = {
  dryRun?: boolean;
  brand?: string;
};

type VehicleRow = {
  id: string;
  brand: string | null;
  model: string | null;
  package_name: string | null;
  fuel_type: string | null;
  transmission: string | null;
  engine_volume: string | null;
  engine_power: string | null;
};

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

/** 1499cc -> "1.5" */
function ccToEngineVolume(engineCc: number | null): string | null {
  if (typeof engineCc !== "number" || !Number.isFinite(engineCc) || engineCc <= 0) return null;
  return (engineCc / 1000).toFixed(1);
}

function parseCcFromPackageName(packageName: string): number | null {
  const m = packageName.match(/\b(\d{3,5})\s*cc\b/i);
  if (!m?.[1]) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function parseLitersFromPackageName(packageName: string): number | null {
  const m = packageName.match(/\b(\d(?:[\.,]\d)?)\s*[lL]\b/);
  if (!m?.[1]) return null;
  const liters = Number(String(m[1]).replace(",", "."));
  if (!Number.isFinite(liters) || liters <= 0) return null;
  return liters;
}

async function fetchAllVehicles(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  pageSize: number;
  maxPages: number;
  brand?: string;
}): Promise<VehicleRow[]> {
  const { supabase, pageSize, maxPages, brand } = args;
  const out: VehicleRow[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    let q = supabase
      .from("vehicles")
      .select("id,brand,model,package_name,fuel_type,transmission,engine_volume,engine_power")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

    if (brand) q = q.eq("brand", brand);

    const { data, error } = await q;
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as VehicleRow[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }

  return out;
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<Body>;
    const dryRun = Boolean(body.dryRun);
    const brand = typeof body.brand === "string" && body.brand.trim() ? body.brand.trim().toUpperCase() : undefined;

    const vehicles = await fetchAllVehicles({ supabase, pageSize: 1000, maxPages: 50, brand });

    let candidates = 0;
    let updated = 0;

    for (const v of vehicles) {
      const pkgRaw = v.package_name ?? "";
      const pkg = decodeHtmlEntities(pkgRaw);
      if (!pkg) continue;

      const nextFuel = normalizeFuelType(pkg) || null;
      const nextTrans = normalizeTransmission(pkg) || null;

      const cc = parseCcFromPackageName(pkg) ?? (() => {
        const liters = parseLitersFromPackageName(pkg);
        if (!liters) return null;
        return Math.round(liters * 1000);
      })();
      const nextEngineVolume = ccToEngineVolume(cc) ?? null;
      const nextEnginePower = extractEnginePowerHp(pkg) ?? null;

      const patch: Record<string, unknown> = {};
      if (nextFuel && nextFuel !== (v.fuel_type ?? "")) patch.fuel_type = nextFuel;
      if (nextTrans && nextTrans !== (v.transmission ?? "")) patch.transmission = nextTrans;
      if (nextEngineVolume && nextEngineVolume !== (v.engine_volume ?? "")) patch.engine_volume = nextEngineVolume;
      if (nextEnginePower && nextEnginePower !== (v.engine_power ?? "")) patch.engine_power = nextEnginePower;

      const keys = Object.keys(patch);
      if (keys.length === 0) continue;

      candidates += 1;

      if (!dryRun) {
        const { error } = await supabase.from("vehicles").update(patch).eq("id", v.id);
        if (error) throw new Error(error.message);
      }

      updated += 1;
    }

    return NextResponse.json({
      ok: true,
      dryRun,
      summary: {
        brand: brand ?? null,
        vehiclesChecked: vehicles.length,
        candidates,
        updated,
      },
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error", latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
