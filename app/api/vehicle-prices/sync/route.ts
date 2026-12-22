import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import { chunkForInFilter } from "@/lib/supabase/inFilter";
import { fetchHtml } from "@/lib/sifiraracal/fetch";
import { brandPriceListSlug, parseBrandPriceListPage } from "@/lib/sifiraracal/priceList";
import { normalizeKey } from "@/lib/sifiraracal/text";

type VehicleRow = Record<string, unknown>;

type SyncBody = {
  dryRun?: boolean;
  price_date?: string;
  carryForwardMissing?: boolean;
  carryForwardMax?: number;
};

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function todayIsoDate(): string {
  // Local date in YYYY-MM-DD
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function fetchAllVehicleIdsWithPriceDate(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  priceDate: string;
  pageSize: number;
  maxPages: number;
}): Promise<Set<string>> {
  const { supabase, priceDate, pageSize, maxPages } = args;
  const out = new Set<string>();

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    // Paging needs a fixed order: without one, pages can overlap and a vehicle
    // that already has today's price looks missing and gets carried forward.
    const { data, error } = await supabase
      .from("vehicle_prices")
      .select("vehicle_id")
      .eq("price_date", priceDate)
      .order("vehicle_id", { ascending: true })
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Array<{ vehicle_id?: unknown }>;
    for (const r of rows) {
      const id = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
      if (id) out.add(id);
    }

    if (rows.length < pageSize) break;
  }

  return out;
}

/**
 * Newest known price per vehicle for the given ids.
 *
 * Prefers the vehicle_prices_latest view (one row per vehicle). Reading the raw
 * table instead means ordering ~77 history rows per vehicle and letting
 * PostgREST cut the result at 1000 rows, which silently drops vehicles.
 * See scripts/sql/vehicle_prices_latest.sql.
 */
async function selectLatestPricesFor(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  vehicleIds: string[];
}): Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }> {
  const { supabase, vehicleIds } = args;

  const viaView = await supabase
    .from("vehicle_prices_latest")
    .select("vehicle_id,list_price,price_date,created_at")
    .in("vehicle_id", vehicleIds);

  if (!viaView.error) return { data: viaView.data as Array<Record<string, unknown>>, error: null };

  const msg = viaView.error.message || "";
  const viewMissing =
    viaView.error.code === "42P01" ||
    viaView.error.code === "PGRST205" ||
    /schema cache|does not exist/i.test(msg);

  if (!viewMissing) return { data: null, error: viaView.error };

  // Fallback while the view migration hasn't been run: one request per vehicle
  // so the row cap can't truncate anyone out of the result.
  const out: Array<Record<string, unknown>> = [];
  for (const id of vehicleIds) {
    const { data, error } = await supabase
      .from("vehicle_prices")
      .select("vehicle_id,list_price,price_date,created_at")
      .eq("vehicle_id", id)
      .order("price_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) return { data: null, error };
    if (data?.length) out.push(data[0] as Record<string, unknown>);
  }

  return { data: out, error: null };
}

type PriceRowToWrite = { vehicle_id: string; list_price: number; price_date: string; created_at: string };

function isMissingSourceColumn(message: string): boolean {
  return /column\s+"source"/i.test(message) && /does not exist/i.test(message);
}

/**
 * Upserts price rows, marking where they came from.
 *
 * The marker is what tells "the scrape ran and produced this price" apart from "the
 * scrape found nothing, so yesterday's price was repeated". Without it a broken parser
 * looks exactly like an unchanged price list. It is written best-effort: some installs
 * have no `source` column, and `sourceUnavailable` remembers that for the rest of the run
 * so every row doesn't pay for the failed attempt.
 */
async function upsertPrices(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  rows: PriceRowToWrite[];
  source: "sifiraracal" | "carry_forward";
  sourceUnavailable: { value: boolean };
}): Promise<void> {
  const { supabase, rows, source, sourceUnavailable } = args;
  if (!rows.length) return;

  if (!sourceUnavailable.value) {
    const withSource = rows.map((r) => ({ ...r, source }));
    const res = await supabase.from("vehicle_prices").upsert(withSource, {
      onConflict: "vehicle_id,price_date",
    });

    if (!res.error) return;
    if (!isMissingSourceColumn(res.error.message || "")) throw new Error(res.error.message);

    sourceUnavailable.value = true;
  }

  const res = await supabase.from("vehicle_prices").upsert(rows, {
    onConflict: "vehicle_id,price_date",
  });
  if (res.error) throw new Error(res.error.message);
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
      .select("id,brand,model,model_year,package_name,fuel_type,transmission")
      .order("created_at", { ascending: true })
      // Bulk imports share a created_at (~1000 vehicles do); id keeps pages from overlapping.
      .order("id", { ascending: true })
      .range(from, to);

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as VehicleRow[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }

  return out;
}

// The price list no longer publishes a model year, so brand/model/package is the whole
// identity: a package's price applies to every model year we hold for it.
function makeVehicleKeyLoose(v: VehicleRow) {
  const brand = normalizeKey(getString(v, "brand"));
  const model = normalizeKey(getString(v, "model"));
  const pkg = normalizeKey(getString(v, "package_name"));
  return [brand, model, pkg].join("|");
}

function makeEntryKeyLoose(args: {
  brand: string;
  model: string;
  packageName: string;
}) {
  const { brand, model, packageName } = args;
  return [
    normalizeKey(brand),
    normalizeKey(model),
    normalizeKey(packageName),
  ].join("|");
}

function requireSyncKey(req: Request): string | null {
  const expected = process.env.VEHICLE_PRICE_SYNC_KEY;
  if (!expected) return null;
  const provided = req.headers.get("x-sync-key") ?? "";
  return provided === expected ? null : "Unauthorized";
}

export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    return await runSync(req, startedAt);
  } catch (e) {
    // Without this the handler throws, Next answers with a non-JSON 500 and the
    // UI can only say "Sync: geçersiz yanıt" -- the real cause never reaches the
    // operator or the scheduled job's log.
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Bilinmeyen sync hatası",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}

async function runSync(req: Request, startedAt: number) {

  const authError = requireSyncKey(req);
  if (authError) {
    return NextResponse.json(
      { ok: false, error: authError, latencyMs: Date.now() - startedAt },
      { status: 401 },
    );
  }

  const supabase = createSupabaseClient();

  const body = (await req.json().catch(() => ({}))) as SyncBody;
  const dryRun = Boolean(body.dryRun);

  const priceDate = String(body.price_date || todayIsoDate());
  const carryForwardMissing = body.carryForwardMissing !== false;
  const carryForwardMax = (() => {
    const n = typeof body.carryForwardMax === "number" ? body.carryForwardMax : Number(body.carryForwardMax);
    if (!Number.isFinite(n)) return 10_000;
    return Math.max(0, Math.min(100_000, Math.trunc(n)));
  })();
  const nowIso = new Date().toISOString();
  // Shared by every write in this run; see upsertPrices.
  const sourceUnavailable = { value: false };

  const vehicles = await fetchAllVehicles({ supabase, pageSize: 1000, maxPages: 50 });

  const brands = new Map<string, { brandText: string; brandSlug: string }>();

  // brandKey -> looseKey -> vehicleIds
  const brandLoose = new Map<string, Map<string, string[]>>();

  for (const v of vehicles) {
    const vehicleId = getString(v, "id");
    const brandText = getString(v, "brand");
    const model = getString(v, "model");
    if (!vehicleId || !brandText || !model) continue;

    const brandKey = normalizeKey(brandText);
    if (!brandKey) continue;

    if (!brands.has(brandKey)) {
      const slug = brandPriceListSlug(brandText);
      if (slug) brands.set(brandKey, { brandText, brandSlug: slug });
    }

    const looseKey = makeVehicleKeyLoose(v);

    const lMap = brandLoose.get(brandKey) ?? new Map<string, string[]>();
    brandLoose.set(brandKey, lMap);

    const lPrev = lMap.get(looseKey);
    if (lPrev) lPrev.push(vehicleId);
    else lMap.set(looseKey, [vehicleId]);
  }

  let matchedVehicles = 0;
  let writes = 0;
  let brandsTouched = 0;
  let unmatchedEntries = 0;

  const brandErrors: Array<{ brandSlug: string; error: string }> = [];

  for (const [brandKey, info] of brands.entries()) {
    try {
      const priceListUrl = `https://www.sifiraracal.com/${info.brandSlug}-fiyat-listesi`;
      const priceListHtml = await fetchHtml(priceListUrl);

      const entries = parseBrandPriceListPage(priceListHtml);

      const lMap = brandLoose.get(brandKey) ?? new Map<string, string[]>();

      let brandHadMatch = false;
      // Keyed by vehicle id: two price list rows can land on the same vehicle, and
      // Postgres rejects an upsert that touches one row twice in a single statement.
      const brandRows = new Map<string, PriceRowToWrite>();

      for (const e of entries) {
        const model = e.model;
        if (!model) continue;

        // The entry carries no model year, so this updates every model year we hold
        // for the package.
        const looseKey = makeEntryKeyLoose({
          brand: info.brandText,
          model,
          packageName: e.packageName,
        });

        const ids = lMap.get(looseKey);
        if (!ids?.length) {
          unmatchedEntries += 1;
          continue;
        }

        brandHadMatch = true;
        matchedVehicles += ids.length;

        for (const vehicleId of ids) {
          brandRows.set(vehicleId, {
            vehicle_id: vehicleId,
            list_price: e.priceTry,
            price_date: priceDate,
            created_at: nowIso,
          });
        }
      }

      if (!dryRun && brandRows.size) {
        await upsertPrices({
          supabase,
          rows: [...brandRows.values()],
          source: "sifiraracal",
          sourceUnavailable,
        });
        writes += brandRows.size;
      }

      if (brandHadMatch) brandsTouched += 1;
    } catch (e) {
      brandErrors.push({
        brandSlug: info.brandSlug,
        error: e instanceof Error ? e.message : "Unknown error",
      });
      // Continue with other brands instead of failing the whole sync.
    }
  }

  // Ensure every vehicle has a record for this date (even if price didn't change).
  // This prevents the UI from showing "02" or "04" when today's sync missed a few rows.
  let carryForwarded = 0;
  let carryForwardSkippedNoHistory = 0;
  let missingAfterSync = 0;
  let missingBeforeCarryForward = 0;
  let missingAfterCarryForward = 0;

  if (carryForwardMissing) {
    const pricedIds = await fetchAllVehicleIdsWithPriceDate({
      supabase,
      priceDate,
      // PostgREST caps a response at 1000 rows; a larger page size makes the
      // first short page look like the end of the list.
      pageSize: 1000,
      maxPages: 200,
    });

    const allVehicleIds = vehicles
      .map((v) => getString(v, "id"))
      .filter(Boolean);

    const missingIdsAll = allVehicleIds.filter((id) => !pricedIds.has(id));
    missingAfterSync = missingIdsAll.length;
    missingBeforeCarryForward = missingIdsAll.length;

    const missingIds = carryForwardMax > 0 ? missingIdsAll.slice(0, carryForwardMax) : [];

    if (!dryRun && missingIds.length) {
      // Fetch latest known price per vehicle, then write it for `priceDate`.
      // Chunked: a long `in(...)` list makes the response headers too big for fetch.
      for (const group of chunkForInFilter(missingIds)) {
        const { data: rows, error } = await selectLatestPricesFor({ supabase, vehicleIds: group });

        if (error) throw new Error(error.message);

        const latestById = new Map<string, { vehicle_id: string; list_price: number }>();
        for (const r of (rows ?? []) as Array<{ vehicle_id?: unknown; list_price?: unknown }>) {
          const id = typeof r.vehicle_id === "string" ? r.vehicle_id : "";
          const price = (() => {
            const v = r.list_price;
            if (typeof v === "number" && Number.isFinite(v)) return v;
            if (typeof v === "string" && v.trim()) {
              const n = Number(v);
              if (Number.isFinite(n)) return n;
            }
            return null;
          })();
          if (!id || price === null) continue;
          if (!latestById.has(id)) latestById.set(id, { vehicle_id: id, list_price: price });
        }

        const toWrite: Array<{ vehicle_id: string; list_price: number; price_date: string; created_at: string }> = [];
        for (const id of group) {
          const latest = latestById.get(id);
          if (!latest) {
            carryForwardSkippedNoHistory += 1;
            continue;
          }
          toWrite.push({
            vehicle_id: id,
            list_price: latest.list_price,
            price_date: priceDate,
            created_at: nowIso,
          });
        }

        await upsertPrices({ supabase, rows: toWrite, source: "carry_forward", sourceUnavailable });
        carryForwarded += toWrite.length;
      }
    }

    // Estimate remaining missing after carry-forward.
    missingAfterCarryForward = Math.max(0, missingBeforeCarryForward - carryForwarded);
  }

  // NOTE: Vehicle image scraping/backfill is intentionally disabled.
  // User reported incorrect images and requested we stop updating images.
  const imageSummary: unknown = { ok: false, disabled: true };

  const summary = {
    vehiclesTotal: vehicles.length,
    brandsTotal: brands.size,
    brandsTouched,
    matchedVehicles,
    writes,
    unmatchedEntries,
    carryForwardMissing,
    carryForwardMax,
    missingAfterSync,
    missingBeforeCarryForward,
    missingAfterCarryForward,
    carryForwarded,
    carryForwardSkippedNoHistory,
    brandErrors,
    imageSummary,
  };

  // A scrape that matches nothing is how this broke before: sifiraracal.com changed its
  // markup, the parser quietly returned zero rows, carry-forward repeated yesterday's
  // prices onto every vehicle, and the run still reported success -- so the price list
  // sat frozen for months with nobody alerted. Matching nothing at all is never a real
  // outcome while we hold vehicles for brands the site lists, so say so loudly.
  if (!dryRun && vehicles.length > 0 && brands.size > 0 && matchedVehicles === 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          `Fiyat listesinden hiçbir araç eşleşmedi (${brands.size} marka tarandı). ` +
          "sifiraracal.com sayfa yapısı değişmiş olabilir; lib/sifiraracal/priceList.ts güncellenmeli.",
        dryRun,
        priceDate,
        summary,
        latencyMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    dryRun,
    priceDate,
    summary,
    latencyMs: Date.now() - startedAt,
  });
}
