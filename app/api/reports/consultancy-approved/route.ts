import { NextResponse } from "next/server";

import { parseApprovedSelection } from "@/lib/offers/groups";
import { isMissingApprovedVehiclesColumn } from "@/lib/offers/server";
import { createSupabaseClient } from "@/lib/supabase/client";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function getString(row: unknown, key: string): string | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : null;
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(req.url);
  const limit = clampInt(url.searchParams.get("limit"), 2000, 1, 5000);

  const BASE_COLUMNS =
    "id, offer_no, created_at, offer_date, approved_date, status, consultancy_total, vehicle_count, customer_id, vehicle_id";
  const WITH_APPROVAL = `${BASE_COLUMNS}, approved_vehicles, approved_consultancy_total, approved_vehicle_count`;

  async function selectApprovedOffers(columns: string) {
    return supabase
      .from("offers")
      .select(columns)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(limit);
  }

  let offersRes = await selectApprovedOffers(WITH_APPROVAL);

  // Kısmi onay migration'ı çalıştırılmadıysa rapor boş dönmesin.
  if (offersRes.error && isMissingApprovedVehiclesColumn(offersRes.error.message)) {
    offersRes = await selectApprovedOffers(BASE_COLUMNS);
  }

  if (offersRes.error) {
    return NextResponse.json(
      { ok: false, error: offersRes.error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const offers = (offersRes.data ?? []) as unknown as Array<Record<string, unknown>>;

  const customerIds = Array.from(
    new Set(offers.map((o) => getString(o, "customer_id")).filter((v): v is string => Boolean(v))),
  );

  // Başlıktaki araç teklifin EN UCUZ grubudur, müşterinin aldığı araç değil.
  // Rapor onaylanan aracı göstereceği için onların id'lerini de çözmeliyiz.
  const vehicleIds = Array.from(
    new Set(
      offers.flatMap((o) => [
        getString(o, "vehicle_id"),
        ...(parseApprovedSelection(o.approved_vehicles) ?? []).map((entry) => entry.vehicle_id),
      ]).filter((v): v is string => Boolean(v)),
    ),
  );

  let customers: unknown[] = [];
  if (customerIds.length) {
    const customersRes = await supabase.from("customers").select("*").in("id", customerIds);
    if (customersRes.error) {
      return NextResponse.json(
        { ok: false, error: customersRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    customers = customersRes.data ?? [];
  }

  let vehicles: unknown[] = [];
  if (vehicleIds.length) {
    const vehiclesRes = await supabase.from("vehicles").select("*").in("id", vehicleIds);
    if (vehiclesRes.error) {
      return NextResponse.json(
        { ok: false, error: vehiclesRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }
    vehicles = vehiclesRes.data ?? [];
  }

  const customersById = new Map<string, unknown>();
  for (const c of customers) {
    const id = getString(c, "id");
    if (id) customersById.set(id, c);
  }

  const vehiclesById = new Map<string, unknown>();
  for (const v of vehicles) {
    const id = getString(v, "id");
    if (id) vehiclesById.set(id, v);
  }

  const enriched = offers.map((o) => {
    const customerId = getString(o, "customer_id");
    const vehicleId = getString(o, "vehicle_id");

    // Müşteri teklifteki araçlardan yalnızca bir kısmını almış olabilir. Bu rapor
    // gerçekleşen danışmanlık gelirini gösterir, teklifin tamamını değil. Seçim
    // kaydedilmemişse (approved_vehicles null) teklifin tamamı alınmış sayılır.
    const selection = parseApprovedSelection(o.approved_vehicles);
    const hasSelection = selection !== null;
    const offerConsultancy = getNumber(o, "consultancy_total") ?? 0;
    const offerVehicleCount = getNumber(o, "vehicle_count") ?? 0;

    const effectiveConsultancy = hasSelection
      ? getNumber(o, "approved_consultancy_total") ?? offerConsultancy
      : offerConsultancy;
    const effectiveVehicleCount = hasSelection
      ? getNumber(o, "approved_vehicle_count") ?? offerVehicleCount
      : offerVehicleCount;

    return {
      ...o,
      customer: customerId ? customersById.get(customerId) ?? null : null,
      vehicle: vehicleId ? vehiclesById.get(vehicleId) ?? null : null,
      /** Gerçekleşen tutar/adet: rapor bu alanları gösterir. */
      effective_consultancy_total: effectiveConsultancy,
      effective_vehicle_count: effectiveVehicleCount,
      /** Teklifin tamamı alınmadıysa arayüz bunu ayrıca belirtir. */
      is_partially_approved: hasSelection && effectiveVehicleCount < offerVehicleCount,
      /** Müşterinin aldığı araçlar; rapor "Araç" sütununda bunları gösterir. */
      approved_vehicle_rows:
        selection === null
          ? null
          : selection.map((entry) => ({
              vehicle_id: entry.vehicle_id,
              count: entry.count,
              vehicle: vehiclesById.get(entry.vehicle_id) ?? null,
            })),
    };
  });

  const consultancyTotal = enriched.reduce(
    (acc, r) => acc + (getNumber(r, "effective_consultancy_total") ?? 0),
    0,
  );

  return NextResponse.json({
    ok: true,
    count: enriched.length,
    totals: {
      offerCount: enriched.length,
      consultancyTotal,
    },
    data: enriched,
    latencyMs: Date.now() - startedAt,
  });
}
