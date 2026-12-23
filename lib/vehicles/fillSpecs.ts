import type { createSupabaseClient } from "@/lib/supabase/client";
import { detectEngineCcInfo, detectEngineType } from "@/lib/otv/detect";
import {
  exactNameKey,
  fetchBrandModelCards,
  fetchModelPagePackages,
  type ModelPagePackage,
} from "@/lib/sifiraracal/modelPage";
import { extractEnginePowerFromName } from "@/lib/sifiraracal/priceList";

type Field = "engine_volume" | "engine_power";
type Source = "paket adı" | "model sayfası";

export type SpecChange = { id: string; vehicle: string; field: Field; value: string; source: Source };

/** A model page volume left unwritten because our other rows with the same engine disagree. */
export type SpecConflict = { id: string; vehicle: string; siteValue: string; ourRows: Record<string, number> };

export type FillSpecsSummary = {
  vehicles: number;
  /** Electric cars are not counted for engine volume; they have none. */
  missingBefore: { engine_volume: number; engine_power: number };
  missingAfter: { engine_volume: number; engine_power: number };
  changes: SpecChange[];
  conflicts: SpecConflict[];
  errors: Array<{ model: string; error: string }>;
  dryRun: boolean;
};

type Row = {
  id: string;
  brand: string;
  model: string;
  package_name: string;
  fuel_type: string;
  engine_volume: string | null;
  engine_power: string | null;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

const isEmpty = (v: string | null) => v == null || !v.trim();

async function loadVehicles(supabase: ReturnType<typeof createSupabaseClient>): Promise<Row[]> {
  const rows: Row[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("vehicles")
      .select("id,brand,model,package_name,fuel_type,engine_volume,engine_power")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
      rows.push({
        id: s("id"),
        brand: s("brand").trim(),
        model: s("model").trim(),
        package_name: s("package_name"),
        fuel_type: s("fuel_type"),
        engine_volume: typeof r.engine_volume === "string" ? r.engine_volume : null,
        engine_power: typeof r.engine_power === "string" ? r.engine_power : null,
      });
    }
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

/**
 * 1332 -> "1.3": the table stores litres with one decimal. Same rounding as the attribute repair
 * (1950 -> "1.9"), so one engine is spelled one way across rows.
 */
const ccToLitres = (cc: number) => (cc / 1000).toFixed(1);

/** "110 kW" -> 110, "150 HP" -> 110.3. */
function powerKw(power: string | null): number | null {
  const m = String(power ?? "").match(/(\d{1,4}(?:[.,]\d+)?)\s*(kW|HP|PS|bg)\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  return /kw/i.test(m[2]) ? n : n * 0.7355;
}

const fuelKey = (fuel: string) => exactNameKey(fuel);

/**
 * Fills empty engine_volume and engine_power; a filled value is never changed.
 *
 * 1. From the package name, as the importer does for new rows ("Style 2.0 TDI 205 PS").
 *    Volume is read with the ÖTV reader, which skips tonnage ("3.5T") and cargo volume
 *    ("7.2m3"); the importer's reader takes "3.5T" for a 3.5-litre engine.
 * 2. From the model page on sifiraracal.com, for a package whose name matches exactly. The
 *    page is right about displacement and horsepower nearly always (660 of 691 volumes and 869
 *    of 873 powers matched our filled rows, and most volume misses were our rows holding a
 *    tonnage), but:
 *    - electric cars show "0 cc / 0 hp", as do some combustion cars it marks electric (AMG GT);
 *      zeros are skipped and electric cars get nothing from it;
 *    - for hybrids it gives the petrol engine alone (Yaris Cross 92 hp, not 130), so their
 *      power is not taken from it;
 *    - about 2% of its volumes are wrong (A3 allstreet TFSI 110 kW as 2.0, the 1.5 engine
 *      everywhere else). A volume that the most common volume among our filled rows of the same
 *      brand, fuel, engine type and power (±3%) contradicts is left empty and reported as a
 *      conflict: a confident wrong ÖTV rate is worse than "belirsiz".
 */
export async function fillMissingVehicleSpecs(args: {
  supabase: ReturnType<typeof createSupabaseClient>;
  dryRun: boolean;
  delayMs: number;
}): Promise<FillSpecsSummary> {
  const { supabase, dryRun, delayMs } = args;
  const rows = await loadVehicles(supabase);

  const facts = rows.map((r) => {
    const fields = { brand: r.brand, model: r.model, packageName: r.package_name, fuelType: r.fuel_type };
    const engineType = detectEngineType(fields);
    return { row: r, engineType, isEv: engineType === "EV" };
  });

  const wantsVolume = (f: (typeof facts)[number]) => !f.isEv && isEmpty(f.row.engine_volume);
  const wantsPower = (f: (typeof facts)[number]) => isEmpty(f.row.engine_power);

  const missingBefore = {
    engine_volume: facts.filter(wantsVolume).length,
    engine_power: facts.filter(wantsPower).length,
  };

  const planned = new Map<string, Partial<Record<Field, { value: string; source: Source }>>>();
  const plan = (id: string, field: Field, value: string, source: Source) => {
    const p = planned.get(id) ?? {};
    if (!p[field]) p[field] = { value, source };
    planned.set(id, p);
  };
  const stillWants = (f: (typeof facts)[number], field: Field) =>
    (field === "engine_volume" ? wantsVolume(f) : wantsPower(f)) && !planned.get(f.row.id)?.[field];

  // 1. Package name.
  for (const f of facts) {
    if (wantsVolume(f)) {
      const cc = detectEngineCcInfo({ packageName: f.row.package_name, engineVolume: null }).cc;
      if (cc != null && cc >= 600 && cc <= 8000) plan(f.row.id, "engine_volume", ccToLitres(cc), "paket adı");
    }
    if (wantsPower(f)) {
      const power = extractEnginePowerFromName(f.row.package_name);
      if (power) plan(f.row.id, "engine_power", power, "paket adı");
    }
  }

  // Volumes we already hold, by engine, to check the model page's figures against.
  const engineKey = (f: (typeof facts)[number]) => `${exactNameKey(f.row.brand)}|${fuelKey(f.row.fuel_type)}|${f.engineType}`;
  const kwOf = (f: (typeof facts)[number]) =>
    powerKw(f.row.engine_power) ?? powerKw(extractEnginePowerFromName(f.row.package_name));
  const known = new Map<string, Array<{ kw: number; litres: string }>>();
  for (const f of facts) {
    if (isEmpty(f.row.engine_volume)) continue;
    const kw = kwOf(f);
    if (kw == null) continue;
    const litres = f.row.engine_volume!.trim();
    // Some van rows hold the tonnage ("Panelvan 3.5T" saved as "3.5"); they are no reference.
    if (new RegExp(`(?:^|[^\\d.,])${litres.replace(".", "[.,]")}\\s*T\\b`, "i").test(f.row.package_name)) continue;
    const k = engineKey(f);
    known.set(k, [...(known.get(k) ?? []), { kw, litres }]);
  }
  const conflicts: SpecConflict[] = [];
  /** Null when the site's volume agrees with our rows of the same engine, or there are none. */
  const contradiction = (f: (typeof facts)[number], litres: string): Record<string, number> | null => {
    const kw = kwOf(f);
    if (kw == null) return null;
    const tolerance = Math.max(3, kw * 0.03);
    const counts: Record<string, number> = {};
    for (const k of known.get(engineKey(f)) ?? []) {
      if (Math.abs(k.kw - kw) <= tolerance) counts[k.litres] = (counts[k.litres] ?? 0) + 1;
    }
    const top = Math.max(0, ...Object.values(counts));
    if (top === 0 || counts[litres] === top) return null;
    return counts;
  };

  // 2. Model page, only for models that still have gaps the page can fill.
  const errors: FillSpecsSummary["errors"] = [];
  const pending = facts.filter(
    (f) => !f.isEv && f.row.brand && f.row.model && (stillWants(f, "engine_volume") || stillWants(f, "engine_power")),
  );
  const byBrand = new Map<string, typeof pending>();
  for (const f of pending) {
    const k = exactNameKey(f.row.brand);
    byBrand.set(k, [...(byBrand.get(k) ?? []), f]);
  }

  for (const list of byBrand.values()) {
    const brand = list[0].row.brand;
    let cards;
    try {
      cards = await fetchBrandModelCards(brand);
    } catch (e) {
      errors.push({ model: brand, error: `Marka sayfası: ${e instanceof Error ? e.message : "Bilinmeyen hata"}` });
      continue;
    }

    const byModel = new Map<string, typeof list>();
    for (const f of list) {
      const k = exactNameKey(f.row.model);
      byModel.set(k, [...(byModel.get(k) ?? []), f]);
    }

    for (const [modelKey, vehicles] of byModel) {
      const paths = Array.from(new Set(cards.filter((c) => exactNameKey(c.model) === modelKey).map((c) => c.urlPath)));
      if (paths.length !== 1) continue;

      let packages: ModelPagePackage[];
      try {
        await sleep(delayMs);
        packages = await fetchModelPagePackages(paths[0]);
      } catch (e) {
        errors.push({
          model: `${brand} ${vehicles[0].row.model}`,
          error: `Model sayfası: ${e instanceof Error ? e.message : "Bilinmeyen hata"}`,
        });
        continue;
      }

      const byPackage = new Map<string, ModelPagePackage[]>();
      for (const p of packages) {
        const k = exactNameKey(p.packageName);
        byPackage.set(k, [...(byPackage.get(k) ?? []), p]);
      }

      for (const f of vehicles) {
        const found = byPackage.get(exactNameKey(f.row.package_name)) ?? [];
        // Same name twice with different figures would be a guess.
        const distinct = new Set(found.map((p) => `${p.engineCc}|${p.powerHp}`));
        if (found.length === 0 || distinct.size !== 1) continue;
        const p = found[0];
        if (/elektrik/i.test(p.fuel)) continue;

        if (stillWants(f, "engine_volume") && p.engineCc != null && p.engineCc >= 600 && p.engineCc <= 8000) {
          const litres = ccToLitres(p.engineCc);
          const ourRows = contradiction(f, litres);
          if (ourRows) {
            const vehicle = `${f.row.brand} ${f.row.model} ${f.row.package_name}`.replace(/\s+/g, " ").trim();
            conflicts.push({ id: f.row.id, vehicle, siteValue: litres, ourRows });
          } else {
            plan(f.row.id, "engine_volume", litres, "model sayfası");
          }
        }
        const hybrid = f.engineType === "HYBRID" || f.engineType === "PLUG_IN";
        if (stillWants(f, "engine_power") && !hybrid && p.powerHp != null && p.powerHp >= 30 && p.powerHp <= 1600) {
          plan(f.row.id, "engine_power", `${p.powerHp} HP`, "model sayfası");
        }
      }
    }
    await sleep(delayMs);
  }

  // Write. The filter on the old (empty) value keeps a value someone filled meanwhile.
  const changes: SpecChange[] = [];
  const rowById = new Map(rows.map((r) => [r.id, r]));
  for (const [id, fields] of planned) {
    const row = rowById.get(id)!;
    for (const field of ["engine_volume", "engine_power"] as const) {
      const p = fields[field];
      if (!p) continue;
      const label = `${row.brand} ${row.model} ${row.package_name}`.replace(/\s+/g, " ").trim();
      if (!dryRun) {
        const old = row[field];
        let q = supabase.from("vehicles").update({ [field]: p.value }).eq("id", id);
        q = old == null ? q.is(field, null) : q.eq(field, old);
        const { error } = await q;
        if (error) {
          errors.push({ model: label, error: error.message });
          continue;
        }
      }
      changes.push({ id, vehicle: label, field, value: p.value, source: p.source });
    }
  }

  const filled = (field: Field) => changes.filter((c) => c.field === field).length;
  return {
    vehicles: rows.length,
    missingBefore,
    missingAfter: {
      engine_volume: missingBefore.engine_volume - filled("engine_volume"),
      engine_power: missingBefore.engine_power - filled("engine_power"),
    },
    changes,
    conflicts,
    errors,
    dryRun,
  };
}
