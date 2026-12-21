// Liste fiyatları ve ÖTV dilimleri sayfalarının ortak veri katmanı (tarayıcıda çalışır):
// araçları ve güncel fiyatları API'den çeker, tekrar eden araçları ayıklar, her araç için
// ÖTV hesabını yapar ve veri durumu işaretlerini (eski fiyat, eksik motor bilgisi…) çıkarır.

import otvRules from "@/db/otv_rules.json";
import {
  DEFAULT_SCENARIO,
  calculateFromTotalPrice,
  scenarioFlags,
  type OtvCalcResult,
  type OtvRuleSet,
  type OtvScenario,
} from "@/lib/otv/calc";
import { detectOtvVehicle } from "@/lib/otv/detect";
import { unknownReasonKey } from "@/lib/otv/format";
import { normalizeFuelType, normalizeTransmission } from "@/lib/sifiraracal/priceList";
import { decodeHtmlEntities } from "@/lib/sifiraracal/text";

export type RawRow = Record<string, unknown>;

type ApiOk = { ok: true; data: RawRow[]; count?: number; nextOffset?: number | null };
type ApiErr = { ok: false; error: string; code?: string };

/** /api/vehicle-prices?latest=1, vehicle_prices_latest görünümü yoksa bunu fırlatır. */
class LatestViewMissingError extends Error {}

export const OTV_RULES = otvRules as unknown as OtvRuleSet;

export async function fetchAllPages(path: string, pageLimit: number, maxPages: number): Promise<RawRow[]> {
  const all: RawRow[] = [];
  let offset: number | null = 0;

  for (let page = 0; offset !== null; page += 1) {
    if (page >= maxPages) {
      throw new Error(`${path}: Sayfalama sınırına takıldı (maxPages=${maxPages}). Eksik veri göstermemek için durduruldu.`);
    }

    const res = await fetch(`${path}${path.includes("?") ? "&" : "?"}limit=${pageLimit}&offset=${offset}`, {
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as ApiOk | ApiErr | null;
    if (!json) throw new Error(`${path}: geçersiz yanıt`);
    if (json.ok === false) {
      if (json.code === "LATEST_VIEW_MISSING") throw new LatestViewMissingError(json.error);
      throw new Error(json.error);
    }

    const chunk = json.data ?? [];
    all.push(...chunk);

    if (typeof json.nextOffset === "number") offset = json.nextOffset;
    else offset = chunk.length === pageLimit ? offset + pageLimit : null;
  }

  return all;
}

/**
 * Araç başına güncel fiyat (~1,5 bin satır, 2 istek): vehicle_prices_latest görünümü.
 * Görünüm yoksa tüm geçmiş sayfalanır (~90 bin satır). Bkz. scripts/sql/vehicle_prices_latest.sql.
 */
async function fetchLatestPrices(): Promise<RawRow[]> {
  try {
    return await fetchAllPages("/api/vehicle-prices?latest=1", 1000, 50);
  } catch (e) {
    if (!(e instanceof LatestViewMissingError)) throw e;
    return await fetchAllPages("/api/vehicle-prices", 1000, 1000);
  }
}

export function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as RawRow)[key];
  return typeof value === "string" ? value : "";
}

export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function formatTransmissionOnly(raw: string): string {
  const t = raw.trim();
  if (/\bManuel\b/i.test(t)) return "Manuel";
  if (/\bOtomatik\b/i.test(t)) return "Otomatik";
  return "";
}

function formatFuelOnly(raw: string): string {
  const t = raw.trim();
  if (/\bDizel\b/i.test(t)) return "Dizel";
  if (/\bElektrik\b/i.test(t)) return "Elektrik";
  if (/\bBenzin\b/i.test(t) || /\bHibrit\b/i.test(t) || /\bPlug-?in\b/i.test(t)) return "Benzin";
  return "";
}

function normalizeForDedupe(value: unknown): string {
  return decodeHtmlEntities(typeof value === "string" ? value : "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function compositeKey(v: RawRow): string {
  return [
    normalizeForDedupe(getString(v, "brand")),
    normalizeForDedupe(getString(v, "model")),
    String(v.model_year ?? ""),
    normalizeForDedupe(getString(v, "package_name")),
  ].join("|");
}

function pickNewerByCreatedAt(a: RawRow, b: RawRow): RawRow {
  const ac = getString(a, "created_at");
  const bc = getString(b, "created_at");
  if (ac && bc) return bc.localeCompare(ac) > 0 ? b : a;
  if (bc && !ac) return b;
  return a;
}

function dedupeById(rows: RawRow[]): RawRow[] {
  const byId = new Map<string, RawRow>();
  const noId: RawRow[] = [];
  for (const r of rows) {
    const id = getString(r, "id");
    if (!id) {
      noId.push(r);
      continue;
    }
    const prev = byId.get(id);
    byId.set(id, prev ? pickNewerByCreatedAt(prev, r) : r);
  }
  return [...byId.values(), ...noId];
}

function pickLatestPrice(rows: RawRow[]): RawRow | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => {
    const ad = getString(a, "price_date");
    const bd = getString(b, "price_date");
    if (ad !== bd) return bd.localeCompare(ad);
    return getString(b, "created_at").localeCompare(getString(a, "created_at"));
  });
  return sorted[0] ?? null;
}

/** "1.5" → "1,5 L"; paket adında "1598cc" varsa ondan. */
function formatVolume(vehicle: RawRow, pkg: string): string {
  const cc = pkg.match(/\b(\d{3,5})\s*cc\b/i);
  if (cc?.[1]) return `${(Number(cc[1]) / 1000).toFixed(1).replace(".", ",")} L`;
  const litersText = getString(vehicle, "engine_volume");
  const liters = litersText ? Number(litersText.replace(",", ".")) : NaN;
  if (Number.isFinite(liters) && liters > 0) {
    const l = liters >= 20 ? liters / 1000 : liters;
    return `${l.toFixed(1).replace(".", ",")} L`;
  }
  return "";
}

export type VehicleFlags = {
  /** Fiyatı son eşitlemede gelmedi (güncel fiyat tarihi en yeni tarihten eski). */
  stale: boolean;
  /** Motor hacmi alanı boş (elektrikliler hariç). */
  noVolume: boolean;
  /** Motor gücü alanı boş. */
  noPower: boolean;
  /** Fiyat var ama ÖTV dilimi belirlenemedi. */
  otvUnknown: boolean;
  /** Hiç fiyat kaydı yok. */
  noPrice: boolean;
};

export type VehicleRow = {
  key: string;
  id: string;
  raw: RawRow;
  /** Ekrandaki marka adı ("Volkswagen"). */
  brand: string;
  /** Verideki marka adı ("VOLKSWAGEN"); logo bununla bulunur. */
  brandRaw: string;
  model: string;
  pkg: string;
  /** "Volkswagen Golf" */
  name: string;
  /** Arama ve sıralama için tam ad. */
  label: string;
  fuel: string;
  transmission: string;
  /** "1,5 L · 116 HP", elektrikli için "150 kW" */
  spec: string;
  price: number | null;
  priceDate: string;
  otv: OtvCalcResult | null;
  flags: VehicleFlags;
  searchText: string;
};

export type VehicleData = {
  rows: VehicleRow[];
  brandCount: number;
  /** En yeni fiyat tarihi (YYYY-MM-DD). */
  latestDate: string;
  /** En yeni tarihte fiyatı gelen araç sayısı. */
  latestCount: number;
  /** Eski fiyatlı araçlar arasında en sık görülen fiyat tarihi ve sayısı. */
  staleMode: { date: string; count: number } | null;
};

/** Kısaltma ya da kendine özgü yazılan markalar. */
const BRAND_DISPLAY: Record<string, string> = {
  BMW: "BMW",
  BYD: "BYD",
  DFSK: "DFSK",
  MG: "MG",
  "DS AUTOMOBILES": "DS Automobiles",
  SSANGYONG: "SsangYong",
};

function titleCaseBrand(brand: string): string {
  // Veride markalar büyük harfle ("VOLKSWAGEN"); ekranda "Volkswagen" gösterilir. Marka
  // adları yabancı olduğundan Türkçe kural kullanılmaz: "AUDI" → "Audi", "Audı" değil.
  const special = BRAND_DISPLAY[brand.toUpperCase()];
  if (special) return special;
  if (brand !== brand.toUpperCase()) return brand;
  return brand
    .toLowerCase()
    .split(/(\s|-)/)
    .map((part) => (part.length > 0 && !/\s|-/.test(part) ? part[0].toUpperCase() + part.slice(1) : part))
    .join("");
}

function searchNormalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export { searchNormalize };

export function buildRows(vehiclesRaw: RawRow[], pricesRaw: RawRow[]): VehicleData {
  // Sayfalama çakışırsa aynı kimlik iki kez gelebilir; tekrar eden araçlar (yalnızca
  // veritabanı kimliği farklı) listede bir kez gösterilir.
  const vehiclesUniq = dedupeById(vehiclesRaw);
  const byComposite = new Map<string, RawRow>();
  for (const v of vehiclesUniq) {
    const k = compositeKey(v);
    const prev = byComposite.get(k);
    byComposite.set(k, prev ? pickNewerByCreatedAt(prev, v) : v);
  }

  const pricesByVehicle = new Map<string, RawRow[]>();
  for (const p of dedupeById(pricesRaw)) {
    const vid = getString(p, "vehicle_id");
    if (!vid) continue;
    const list = pricesByVehicle.get(vid) ?? [];
    list.push(p);
    pricesByVehicle.set(vid, list);
  }

  const base = [...byComposite.values()].map((v, index) => {
    const id = getString(v, "id");
    const latest = pickLatestPrice(id ? pricesByVehicle.get(id) ?? [] : []);
    const price = latest ? toNumber(latest.list_price) : null;
    return { v, id, index, latest, price: price != null && price > 0 ? price : null };
  });

  let latestDate = "";
  for (const b of base) {
    const d = b.latest ? getString(b.latest, "price_date") : "";
    if (d > latestDate) latestDate = d;
  }

  const brands = new Set<string>();
  let latestCount = 0;
  const staleDates = new Map<string, number>();

  const rows: VehicleRow[] = base.map(({ v, id, index, latest, price }) => {
    const brandRaw = decodeHtmlEntities(getString(v, "brand")).trim();
    const model = decodeHtmlEntities(getString(v, "model")).trim();
    const pkg = decodeHtmlEntities(getString(v, "package_name")).trim();
    const brand = titleCaseBrand(brandRaw);
    if (brandRaw) brands.add(brandRaw);

    const fuel = formatFuelOnly(getString(v, "fuel_type") || normalizeFuelType(pkg) || "");
    const transmission = formatTransmissionOnly(normalizeTransmission(pkg) || getString(v, "transmission"));
    const isEv = fuel === "Elektrik";
    const volume = isEv ? "" : formatVolume(v, pkg);
    const power = getString(v, "engine_power").trim();
    const spec = [volume, power].filter(Boolean).join(" · ");

    const priceDate = latest ? getString(latest, "price_date") : "";
    if (priceDate && priceDate === latestDate) latestCount += 1;

    let otv: OtvCalcResult | null = null;
    if (price != null) {
      const input = detectOtvVehicle({
        brand: brandRaw,
        model,
        packageName: pkg,
        fuelType: getString(v, "fuel_type"),
        engineVolume: getString(v, "engine_volume") || null,
        enginePower: power || null,
      });
      // Zam ve indirim oranları ekranda ayarlanır; satırlar varsayılanla hesaplanır, liste
      // scenarioFlags ile kullanıcının oranlarına göre yeniden değerlendirir.
      otv = calculateFromTotalPrice({ ...input, totalPrice: price }, OTV_RULES);
    }

    const stale = Boolean(priceDate) && priceDate < latestDate;
    if (stale) staleDates.set(priceDate, (staleDates.get(priceDate) ?? 0) + 1);

    const flags: VehicleFlags = {
      stale,
      noVolume: !isEv && !getString(v, "engine_volume").trim(),
      noPower: !power,
      otvUnknown: Boolean(otv && otv.status !== "OK"),
      noPrice: price == null,
    };

    const name = [brand, model].filter(Boolean).join(" ") || getString(v, "name") || id || "Araç";
    const label = [brand, model, pkg].filter(Boolean).join(" ");

    return {
      key: id || `row-${index}`,
      id,
      raw: v,
      brand,
      brandRaw,
      model,
      pkg,
      name,
      label,
      fuel,
      transmission,
      spec,
      price,
      priceDate,
      otv,
      flags,
      searchText: searchNormalize([label, brandRaw, fuel, transmission, getString(v, "engine_volume"), price ?? ""].join(" ")),
    };
  });

  rows.sort((a, b) => a.label.localeCompare(b.label, "tr"));

  let staleMode: VehicleData["staleMode"] = null;
  for (const [date, count] of staleDates) {
    if (!staleMode || count > staleMode.count) staleMode = { date, count };
  }

  return { rows, brandCount: brands.size, latestDate, latestCount, staleMode };
}

export async function loadVehicleData(): Promise<VehicleData> {
  const [vehicles, prices] = await Promise.all([fetchAllPages("/api/vehicles", 500, 50), fetchLatestPrices()]);
  return buildRows(vehicles, prices);
}

export type DataStats = {
  total: number;
  /** Zam senaryosuyla üst dilime çıkan (ya da dilim sınırındaki) araç sayısı. */
  upper: number;
  /** Bayi indirim payıyla alt dilime inebilen araç sayısı. */
  lower: number;
  otvUnknown: number;
  stale: number;
  noVolume: number;
  noPower: number;
  noPrice: number;
  noVolumeByFuel: Array<[string, number]>;
  unknownByReason: Record<ReturnType<typeof unknownReasonKey>, number>;
  fuelTypes: string[];
};

export function computeStats(rows: VehicleRow[], scenario: OtvScenario = DEFAULT_SCENARIO): DataStats {
  const stats: DataStats = {
    total: rows.length,
    upper: 0,
    lower: 0,
    otvUnknown: 0,
    stale: 0,
    noVolume: 0,
    noPower: 0,
    noPrice: 0,
    noVolumeByFuel: [],
    unknownByReason: { cc: 0, class: 0, evKw: 0, hybridKw: 0, other: 0 },
    fuelTypes: [],
  };
  const byFuel = new Map<string, number>();
  const fuels = new Set<string>();
  for (const r of rows) {
    const otvFlags = scenarioFlags(r.otv, scenario);
    if (otvFlags.upper) stats.upper += 1;
    if (otvFlags.lower) stats.lower += 1;
    if (r.flags.otvUnknown) {
      stats.otvUnknown += 1;
      stats.unknownByReason[unknownReasonKey(r.otv?.unknownReason)] += 1;
    }
    if (r.flags.stale) stats.stale += 1;
    if (r.flags.noVolume) {
      stats.noVolume += 1;
      const f = r.fuel || "Yakıt bilinmiyor";
      byFuel.set(f, (byFuel.get(f) ?? 0) + 1);
    }
    if (r.flags.noPower) stats.noPower += 1;
    if (r.flags.noPrice) stats.noPrice += 1;
    const ft = getString(r.raw, "fuel_type").trim();
    if (ft) fuels.add(ft);
  }
  stats.noVolumeByFuel = [...byFuel.entries()].sort((a, b) => b[1] - a[1]);
  stats.fuelTypes = [...fuels].sort((a, b) => a.localeCompare(b, "tr"));
  return stats;
}
