import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function requireSyncKey(req: Request) {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return;
  const got = req.headers.get("x-sync-key");
  if (!got || got !== expected) {
    throw new Error("Unauthorized: missing or invalid x-sync-key");
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    requireSyncKey(req);

    const supabase = createSupabaseClient();

    const countLike = async (column: string, pattern: string) => {
      const res = await supabase
        .from("vehicles")
        .select("id", { count: "exact", head: true })
        .ilike(column, pattern);
      if (res.error) throw new Error(res.error.message);
      return res.count ?? 0;
    };

    const before = {
      transmissionHasOtomatik: await countLike("transmission", "%Otomatik%"),
      transmissionHasManuel: await countLike("transmission", "%Manuel%"),
      fuelHasDizel: await countLike("fuel_type", "%Dizel%"),
      fuelHasElektrik: await countLike("fuel_type", "%Elektrik%"),
      fuelHasBenzinOrHybrid: (await countLike("fuel_type", "%Benzin%")) +
        (await countLike("fuel_type", "%Hibrit%")) +
        (await countLike("fuel_type", "%Plug%")),
    };

    // Normalize transmission to exactly Otomatik/Manuel (when detectable)
    const updTransmissionManuel = await supabase
      .from("vehicles")
      .update({ transmission: "Manuel" })
      .ilike("transmission", "%Manuel%");
    if (updTransmissionManuel.error) throw new Error(updTransmissionManuel.error.message);

    const updTransmissionAuto = await supabase
      .from("vehicles")
      .update({ transmission: "Otomatik" })
      .ilike("transmission", "%Otomatik%");
    if (updTransmissionAuto.error) throw new Error(updTransmissionAuto.error.message);

    // Normalize fuel_type to exactly Benzin/Dizel/Elektrik.
    // Order matters: Dizel/Elektrik first; hybrids and plug-ins bucket to Benzin.
    const updFuelDizel = await supabase.from("vehicles").update({ fuel_type: "Dizel" }).ilike("fuel_type", "%Dizel%");
    if (updFuelDizel.error) throw new Error(updFuelDizel.error.message);

    const updFuelElektrik = await supabase
      .from("vehicles")
      .update({ fuel_type: "Elektrik" })
      .ilike("fuel_type", "%Elektrik%");
    if (updFuelElektrik.error) throw new Error(updFuelElektrik.error.message);

    const updFuelBenzin = await supabase
      .from("vehicles")
      .update({ fuel_type: "Benzin" })
      .or("fuel_type.ilike.%Benzin%,fuel_type.ilike.%Hibrit%,fuel_type.ilike.%Plug%");
    if (updFuelBenzin.error) throw new Error(updFuelBenzin.error.message);

    return NextResponse.json({
      ok: true,
      before,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 401 },
    );
  }
}
