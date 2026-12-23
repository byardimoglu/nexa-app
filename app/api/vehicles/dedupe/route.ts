import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { decodeHtmlEntities } from "@/lib/sifiraracal/text";

type VehicleRow = {
  id: string;
  brand: string | null;
  model: string | null;
  model_year: number | null;
  package_name: string | null;
  fuel_type: string | null;
  transmission: string | null;
  engine_volume: string | null;
  engine_power: string | null;
  created_at: string | null;
};

type Body = {
  dryRun?: boolean;
  maxGroups?: number;
};

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

function normalizeForKey(value: unknown): string {
  return decodeHtmlEntities(typeof value === "string" ? value : "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function makeCompositeKey(v: VehicleRow): string {
  return [
    normalizeForKey(v.brand),
    normalizeForKey(v.model),
    String(v.model_year ?? ""),
    normalizeForKey(v.package_name),
  ].join("|");
}

function pickCanonical(a: VehicleRow, b: VehicleRow): VehicleRow {
  // Prefer older record as canonical for stability.
  const ac = a.created_at ?? "";
  const bc = b.created_at ?? "";
  if (ac && bc) return ac.localeCompare(bc) <= 0 ? a : b;
  if (ac && !bc) return a;
  if (!ac && bc) return b;
  // fallback: stable by id
  return a.id.localeCompare(b.id) <= 0 ? a : b;
}

async function fetchAllVehicles(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  pageSize: number;
  maxPages: number;
}): Promise<VehicleRow[]> {
  const { supabase, pageSize, maxPages } = args;
  const out: VehicleRow[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("vehicles")
      .select("id,brand,model,model_year,package_name,fuel_type,transmission,engine_volume,engine_power,created_at")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as VehicleRow[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }

  return out;
}

async function moveVehiclePrices(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  fromVehicleId: string;
  toVehicleId: string;
  dryRun: boolean;
}): Promise<{ moved: number }>
{
  const { supabase, fromVehicleId, toVehicleId, dryRun } = args;

  const { data, error } = await supabase
    .from("vehicle_prices")
    .select("id,price_date,list_price,created_at")
    .eq("vehicle_id", fromVehicleId);

  if (error) throw new Error(error.message);

  const rows = (data ?? []) as Array<{ id: string; price_date: string; list_price: number; created_at: string | null }>;
  if (!rows.length) return { moved: 0 };

  if (dryRun) return { moved: rows.length };

  // Upsert into canonical (avoid unique conflicts) then delete originals.
  for (const r of rows) {
    const up = await supabase
      .from("vehicle_prices")
      .upsert(
        {
          vehicle_id: toVehicleId,
          price_date: r.price_date,
          list_price: r.list_price,
          created_at: r.created_at ?? new Date().toISOString(),
        },
        { onConflict: "vehicle_id,price_date", ignoreDuplicates: true },
      );
    if (up.error) throw new Error(up.error.message);

    const del = await supabase.from("vehicle_prices").delete().eq("id", r.id);
    if (del.error) throw new Error(del.error.message);
  }

  return { moved: rows.length };
}

async function moveOffers(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  fromVehicleId: string;
  toVehicleId: string;
  dryRun: boolean;
}): Promise<{ moved: number }>
{
  const { supabase, fromVehicleId, toVehicleId, dryRun } = args;

  const { data, error } = await supabase.from("offers").select("id").eq("vehicle_id", fromVehicleId);
  if (error) {
    // If offers table doesn't exist in some envs, don't block dedupe.
    if (/relation .* offers .* does not exist/i.test(error.message)) return { moved: 0 };
    throw new Error(error.message);
  }

  const rows = (data ?? []) as Array<{ id: string }>;
  if (!rows.length) return { moved: 0 };

  if (dryRun) return { moved: rows.length };

  const upd = await supabase.from("offers").update({ vehicle_id: toVehicleId }).eq("vehicle_id", fromVehicleId);
  if (upd.error) throw new Error(upd.error.message);

  return { moved: rows.length };
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  try {
    requireSyncKey(req);

    const body = (await req.json().catch(() => ({}))) as Partial<Body>;
    const dryRun = Boolean(body.dryRun);
    const maxGroups = Math.max(1, Math.min(10_000, Number(body.maxGroups ?? 500)));

    const vehicles = await fetchAllVehicles({ supabase, pageSize: 1000, maxPages: 50 });

    const groups = new Map<string, VehicleRow[]>();
    for (const v of vehicles) {
      if (!v.id) continue;
      const k = makeCompositeKey(v);
      const arr = groups.get(k) ?? [];
      arr.push(v);
      groups.set(k, arr);
    }

    const dupGroups = [...groups.values()].filter((arr) => arr.length > 1).slice(0, maxGroups);

    let groupsProcessed = 0;
    let vehiclesDeleted = 0;
    let pricesMoved = 0;
    let offersMoved = 0;

    for (const arr of dupGroups) {
      if (arr.length < 2) continue;

      let canonical = arr[0]!;
      for (const v of arr.slice(1)) canonical = pickCanonical(canonical, v);

      for (const v of arr) {
        if (v.id === canonical.id) continue;

        const movedPrices = await moveVehiclePrices({
          supabase,
          fromVehicleId: v.id,
          toVehicleId: canonical.id,
          dryRun,
        });
        pricesMoved += movedPrices.moved;

        const movedOffers = await moveOffers({
          supabase,
          fromVehicleId: v.id,
          toVehicleId: canonical.id,
          dryRun,
        });
        offersMoved += movedOffers.moved;

        if (!dryRun) {
          const del = await supabase.from("vehicles").delete().eq("id", v.id);
          if (del.error) throw new Error(del.error.message);
        }

        vehiclesDeleted += 1;
      }

      groupsProcessed += 1;
    }

    return NextResponse.json({
      ok: true,
      dryRun,
      summary: {
        vehiclesTotal: vehicles.length,
        dupGroups: [...groups.values()].filter((arr) => arr.length > 1).length,
        groupsProcessed,
        vehiclesDeleted,
        pricesMoved,
        offersMoved,
        maxGroups,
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
