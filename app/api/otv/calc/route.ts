import { NextResponse } from "next/server";

import rules from "@/db/otv_rules.json";
import {
  calculateFromTotalPrice,
  type EngineType,
  type OtvRuleSet,
  type OtvVehicleClass,
  type VehicleForOtv,
} from "@/lib/otv/calc";

const ENGINE_TYPES: readonly EngineType[] = ["ICE", "HYBRID", "PLUG_IN", "EV"];
const VEHICLE_CLASSES: readonly OtvVehicleClass[] = [
  "PASSENGER",
  "COMMERCIAL_PASSENGER",
  "COMMERCIAL_PANEL_VAN",
  "COMMERCIAL_OTHER",
];

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

type Body = {
  engineType?: EngineType;
  vehicleClass?: OtvVehicleClass;
  engineCc?: number | string | null;
  /** Elektrik motoru gücü, kW. */
  electricPower?: number | string | null;
  totalPrice?: number | string;
  /** Zam senaryosu, oran (0.05 = %5). Varsayılan 0.05. */
  increasePct?: number | string;
  /** Bayi indirim payı, matrah üzerinden oran (0.03 = %3). Varsayılan 0.03. */
  discountPct?: number | string;
};

export async function POST(req: Request) {
  const startedAt = Date.now();

  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const engineType = body.engineType;
  if (!engineType || !ENGINE_TYPES.includes(engineType)) {
    return NextResponse.json(
      {
        ok: false,
        error: `engineType zorunludur: ${ENGINE_TYPES.join(", ")}`,
        latencyMs: Date.now() - startedAt,
      },
      { status: 400 },
    );
  }

  if (body.vehicleClass != null && !VEHICLE_CLASSES.includes(body.vehicleClass)) {
    return NextResponse.json(
      {
        ok: false,
        error: `vehicleClass geçersiz: ${VEHICLE_CLASSES.join(", ")}`,
        latencyMs: Date.now() - startedAt,
      },
      { status: 400 },
    );
  }

  const totalPrice = toNumber(body.totalPrice);
  if (totalPrice === undefined || totalPrice <= 0) {
    return NextResponse.json(
      { ok: false, error: "totalPrice geçersiz", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const engineCc = body.engineCc == null ? null : toNumber(body.engineCc) ?? null;
  const electricPower = body.electricPower == null ? null : toNumber(body.electricPower) ?? null;

  const vehicle: VehicleForOtv = {
    engineType,
    vehicleClass: body.vehicleClass,
    engineCc,
    electricPower,
    totalPrice,
  };

  const increasePct = toNumber(body.increasePct);
  const discountPct = toNumber(body.discountPct);
  const result = calculateFromTotalPrice(vehicle, rules as unknown as OtvRuleSet, {
    increasePct: increasePct != null && increasePct >= 0 ? increasePct : undefined,
    discountPct: discountPct != null && discountPct >= 0 ? discountPct : undefined,
  });

  return NextResponse.json({ ok: true, result, latencyMs: Date.now() - startedAt });
}
