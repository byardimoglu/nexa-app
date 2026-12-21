// Araç kaydından ÖTV hesabına girdi çıkarır: motor tipi, silindir hacmi, elektrik motoru
// gücü ve araç sınıfı. Bilinmeyen değer tahmin edilmez, null bırakılır; hesap motoru o
// durumda "belirsiz" döner.
//
// Yalnızca tip içe aktarır (çalışma zamanında bağımlılık yok); Node ile doğrudan test edilebilir.

import type { EngineType, OtvVehicleClass } from "./calc";

export interface OtvVehicleFields {
  brand?: string | null;
  model?: string | null;
  packageName?: string | null;
  fuelType?: string | null;
  /** Litre ("1.5") ya da cc ("1498"). */
  engineVolume?: string | number | null;
  /** "150 kW", "204 HP" gibi. */
  enginePower?: string | number | null;
}

export interface OtvVehicleInput {
  engineType: EngineType;
  vehicleClass: OtvVehicleClass;
  engineCc: number | null;
  /** Yalnızca elektrikli araçlarda doldurulur (kW). */
  electricPower: number | null;
  /** Girdi çıkarılırken yapılan varsayımlar; hesap sonucunda gösterilir. */
  inputAssumptions: string[];
}

const PS_TO_KW = 0.7355;

/** "Minib&#252;s" gibi HTML karakter kodlarını çözer. */
function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function norm(value: unknown): string {
  return decodeEntities(String(value ?? ""))
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(text: string): number | null {
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const STELLANTIS = /\b(jeep|fiat|peugeot|citroen|opel|alfa romeo|lancia|ds automobiles|ds)\b/;

/**
 * Paket adında içten yanmalı ya da plug-in motor işareti. Kaynak listede yakıt türü yanlışlıkla
 * "Elektrik" yazabiliyor (ör. "Leon VZ 1.5 eTSI", "Karoq 1.5 TSI"); bu işaret varsa araç
 * tamamen elektrikli sayılmaz.
 */
const COMBUSTION_MARKERS =
  /\b(e-?tsi|tsi|tfsi|tdi|tce|dci|puretech|bluehdi|ecoboost|ecoblue|skyactiv|t-?gdi|crdi|mhev|benzin|dizel|plug[\s-]?in|phev|e-?hybrid)\b/;

/** Yakıt türü "Elektrik" kayıtlı ama paket adı içten yanmalı/plug-in motor gösteriyor. */
export function fuelContradictsPackage(fields: OtvVehicleFields): boolean {
  const fuel = norm(fields.fuelType);
  const text = norm(`${fields.model ?? ""} ${fields.packageName ?? ""}`);
  return /elektrik|electric/.test(fuel) && COMBUSTION_MARKERS.test(text);
}

export function detectEngineType(fields: OtvVehicleFields): EngineType {
  const fuel = norm(fields.fuelType);
  const text = norm(`${fields.model ?? ""} ${fields.packageName ?? ""}`);

  if (/elektrik|electric/.test(fuel) && !fuelContradictsPackage(fields)) return "EV";
  if (!fuel && /\b(elektrik|electric|bev)\b/.test(text)) return "EV";

  if (/plug[\s-]?in|\bphev\b|e-tense|\brecharge\b/.test(text)) return "PLUG_IN";

  // Hafif (mild, 48V) hibritlerin elektrik motoru Karar'daki 50/100 kW eşiklerinin çok
  // altındadır; ÖTV açısından içten yanmalı gibi değerlendirilir.
  if (/\bmild\b|\bmhev\b|\b48\s?v\b|\be-?tsi\b|hybrid power/.test(text)) return "ICE";
  // Stellantis markalarında "e-Hybrid" ve Avenger "4xe" 48V hafif hibrittir; VW, Seat,
  // Porsche ve Audi'de "eHybrid/E-Hybrid", Jeep Compass/Renegade'de "4xe" plug-in'dir.
  const brand = norm(fields.brand);
  if (STELLANTIS.test(brand) && /\be-?\s?hybrid\b|\bavenger\b.*\b4xe\b|\b4xe\b.*\bavenger\b/.test(text)) return "ICE";
  if (/\be-?hybrid\b|\b4xe\b/.test(text)) return "PLUG_IN";

  if (/hybrid|hibrit|\bibrid|\be:?hev\b|\bhev\b|e-tech|e-cvt/.test(text)) return "HYBRID";

  return "ICE";
}

/** Silindir hacmi (cc). Önce motor hacmi kolonu, sonra paket adındaki açık ifade. */
export function detectEngineCc(fields: OtvVehicleFields): number | null {
  const raw = fields.engineVolume;
  if (raw != null && String(raw).trim()) {
    const n = typeof raw === "number" ? raw : toNumber(String(raw).trim());
    if (n != null && n > 0) {
      if (n < 20) return Math.round(n * 1000); // litre
      if (n >= 500) return Math.round(n); // zaten cc
    }
  }

  const pkg = String(fields.packageName ?? "");

  // "2.997 cc", "1598 cc", "2184cc"
  const cc = pkg.match(/\b(\d{1,2})[.,]?(\d{3})\s*cc\b/i);
  if (cc) {
    const n = Number(`${cc[1]}${cc[2]}`);
    if (n >= 500 && n < 20000) return n;
  }

  // "1.5 TSI", "1.8L Hybrid", "2,0 TDI": paket adındaki ilk litre ifadesi.
  const liters = pkg.match(/(?:^|[\s(/-])(\d)[.,](\d)(?=\s|l\b|L\b|$|[)/-])/);
  if (liters) {
    const l = Number(`${liters[1]}.${liters[2]}`);
    if (l >= 0.6 && l <= 8) return Math.round(l * 1000);
  }

  return null;
}

/** Karar'daki elektrik motoru gücü eşikleri (kW). */
const KW_THRESHOLDS = [50, 100, 160];
/**
 * Üreticiler beygir gücünü yukarı yuvarlar: 160 kW = 217,5 PS, ama "220 HP" yazılır.
 * Beygirden çevrilen değer bir eşiği en fazla %2,5 aşıyorsa araç eşikte kabul edilir.
 */
const HP_ROUNDING_TOLERANCE = 0.025;

/**
 * Metindeki en büyük kW değeri ("kWh" sayılmaz). En büyüğü alınır, çünkü paket adında motor
 * gücünün yanında şarj gücü de yazabilir ("150 kW … 11 kW AC şarj").
 */
function largestKw(text: string): number | null {
  let best: number | null = null;
  for (const m of text.matchAll(/(\d{2,4}(?:[.,]\d+)?)\s*kw\b/gi)) {
    const n = toNumber(m[1]);
    if (n != null && n > 0 && (best == null || n > best)) best = n;
  }
  return best == null ? null : Math.round(best);
}

export interface ElectricPowerInfo {
  kw: number | null;
  assumption: string | null;
}

/** Elektrik motoru gücü (kW). Yalnızca elektrikli araçlar için anlamlıdır. */
export function detectElectricPower(fields: OtvVehicleFields): ElectricPowerInfo {
  const sources = [String(fields.enginePower ?? ""), String(fields.packageName ?? "")];

  // Paket adındaki kW, fiyat listesinden geldiği için motor gücü alanından önce gelir: alanda
  // beygir değeri "kW" diye yazılmış kayıtlar var (ör. 157 kW yerine "210 kW").
  const packageKw = largestKw(String(fields.packageName ?? ""));
  const fieldKw = largestKw(String(fields.enginePower ?? ""));
  if (packageKw != null) {
    if (fieldKw != null && Math.abs(fieldKw - packageKw) > 2) {
      return {
        kw: packageKw,
        assumption: `Motor gücü alanında ${fieldKw} kW, paket adında ${packageKw} kW yazıyor; paket adı esas alındı.`,
      };
    }
    return { kw: packageKw, assumption: null };
  }
  if (fieldKw != null) return { kw: fieldKw, assumption: null };

  let hp: number | null = null;
  for (const s of sources) {
    const ps = s.match(/(\d{2,4})\s*(?:hp|ps|bg|hb)\b/i);
    if (ps) {
      const n = Number(ps[1]);
      if (Number.isFinite(n) && n > 0) {
        hp = n;
        break;
      }
    }
  }
  // Birimsiz sayı: beygir gücü kabul edilir.
  if (hp == null && typeof fields.enginePower === "number" && fields.enginePower > 0) hp = fields.enginePower;
  if (hp == null) return { kw: null, assumption: null };

  const converted = hp * PS_TO_KW;
  for (const t of KW_THRESHOLDS) {
    if (converted > t && converted <= t * (1 + HP_ROUNDING_TOLERANCE)) {
      return {
        kw: t,
        assumption: `Motor gücü yalnızca beygir olarak kayıtlı (${hp} HP ≈ ${Math.round(converted)} kW); üretici yuvarlaması sayılarak ${t} kW kabul edildi.`,
      };
    }
  }
  return { kw: Math.round(converted), assumption: null };
}

export function detectElectricKw(fields: OtvVehicleFields): number | null {
  return detectElectricPower(fields).kw;
}

const PICKUP =
  /\b(pick ?-?up|kamyonet|hilux|ranger|navara|amarok|l200|d-?max|musso|tunland|fullback|t60|gladiator|tek kabin|cift kabin|acik kasa|kasali|kasasiz)\b/;
const HEAVY = /\b(arocs|actros|atego|axor|econic|unimog|tourismo|travego)\b/;
const PANEL_VAN = /\b(panel ?van|panelvan|van|cargo|furgon)\b|kapali (kasa|van|panel van|yuk)/;
const GLAZED_VAN = /\b(camli van|city van|multix|minibus)\b/;
// "Combi/Kombi" Skoda'da station wagon binek otomobil demektir; yalnızca ticari van
// modelleriyle birlikte camlı van sayılır.
const GLAZED_VAN_WORD = /\b(combi|kombi|panorama|servis|okul|personel)\b/;
/** "(16+1)" gibi koltuk düzeni; sürücü dahil 10 ve üzeri koltuk minibüs demektir. */
const SEATS = /\((\d{1,2})\s*\+\s*1\)/;
/** Yük hacmi ("15m³", "2.9m3") ya da uzunluk/yükseklik kodu ("L4H2"): kapalı yük aracı. */
const CARGO_SIGN = /\b\d+(?:[.,]\d+)?\s*m[3³](?![\w])|\bl\dh\d\b/;
const VAN_MODELS =
  /\b(?:e-?)?(caddy|transporter|doblo|transit|partner|berlingo|kangoo|combo|proace|rifter|courier|connect|crafter|sprinter|vito|tourneo|express|fiorino|nv200|townstar|ducato|jumper|boxer|master|trafic|movano|vivaro)\b/;

export function detectVehicleClass(fields: OtvVehicleFields, engineCc: number | null): OtvVehicleClass {
  const text = norm(`${fields.brand ?? ""} ${fields.model ?? ""} ${fields.packageName ?? ""}`);
  if (!text) return "PASSENGER";
  if ((engineCc != null && engineCc > 7000) || HEAVY.test(text)) return "COMMERCIAL_OTHER";
  if (PICKUP.test(text)) return "COMMERCIAL_OTHER";
  // Camlı/yolcu işaretleri önce: "Transit Van … Camlı Van", "eSprinter Panelvan Okul 14+1".
  if (GLAZED_VAN.test(text) || (GLAZED_VAN_WORD.test(text) && VAN_MODELS.test(text))) return "COMMERCIAL_PASSENGER";
  if (PANEL_VAN.test(text)) return "COMMERCIAL_PANEL_VAN";
  const seats = text.match(SEATS);
  if (seats && Number(seats[1]) + 1 >= 10) return "COMMERCIAL_PASSENGER";
  if (CARGO_SIGN.test(text) && VAN_MODELS.test(text)) return "COMMERCIAL_PANEL_VAN";
  return "PASSENGER";
}

export function detectOtvVehicle(fields: OtvVehicleFields): OtvVehicleInput {
  const engineType = detectEngineType(fields);
  const engineCc = engineType === "EV" ? null : detectEngineCc(fields);
  const vehicleClass = detectVehicleClass(fields, engineCc);
  const power = engineType === "EV" ? detectElectricPower(fields) : { kw: null, assumption: null };
  const inputAssumptions: string[] = [];
  if (fuelContradictsPackage(fields)) {
    inputAssumptions.push("Yakıt türü Elektrik kayıtlı ama paket adı içten yanmalı ya da plug-in motor gösteriyor; tam elektrikli sayılmadı.");
  }
  if (power.assumption) inputAssumptions.push(power.assumption);
  return {
    engineType,
    vehicleClass,
    engineCc,
    electricPower: power.kw,
    inputAssumptions,
  };
}
