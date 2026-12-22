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
  /** Sınıf satırını seçecek bilgi (çekiş, koltuk sayısı) yoksa nedeni; hesap "belirsiz" döner. */
  classUnknownReason: string | null;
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

/** Motor hacmi kolonundaki değer (cc). Litre ("1.5") ya da cc ("1498") olabilir. */
function columnCc(raw: OtvVehicleFields["engineVolume"]): number | null {
  if (raw == null || !String(raw).trim()) return null;
  const n = typeof raw === "number" ? raw : toNumber(String(raw).trim());
  if (n == null || n <= 0) return null;
  if (n < 20) return Math.round(n * 1000); // litre
  if (n >= 500) return Math.round(n); // zaten cc
  return null;
}

/** Paket adındaki açık motor hacmi (cc): "2.997 cc" ya da ilk litre ifadesi ("1.5 TSI"). */
function packageCc(packageName: OtvVehicleFields["packageName"]): number | null {
  const pkg = String(packageName ?? "");

  // "2.997 cc", "1598 cc", "2184cc"
  const cc = pkg.match(/\b(\d{1,2})[.,]?(\d{3})\s*cc\b/i);
  if (cc) {
    const n = Number(`${cc[1]}${cc[2]}`);
    if (n >= 500 && n < 20000) return n;
  }

  // "1.5 TSI", "1.8L Hybrid", "2,0 TDI": paket adındaki ilk litre ifadesi. "3.5T" (tonaj) ve
  // "7.2m3" (yük hacmi) sayılmaz.
  const liters = pkg.match(/(?:^|[\s(/-])(\d)[.,](\d)(?=\s|l\b|L\b|$|[)/,-])/);
  if (liters) {
    const l = Number(`${liters[1]}.${liters[2]}`);
    if (l >= 0.6 && l <= 8) return Math.round(l * 1000);
  }

  return null;
}

/** Litre olarak yuvarlanmış hacimlerin (1.5 = 1498 cc) farkı bu payı aşarsa iki değer çelişir. */
const CC_CONFLICT_TOLERANCE = 150;

export interface EngineCcInfo {
  cc: number | null;
  assumption: string | null;
}

/**
 * Silindir hacmi (cc). Paket adı fiyat listesinden geldiği için motor hacmi kolonuyla
 * çelişirse paket adı esas alınır: kolonda tonaj ("3.5T" → 3.5) ya da başka bir motorun
 * hacmi yazan kayıtlar var. Çelişki yoksa kolon, kolon boşsa paket adı.
 */
export function detectEngineCcInfo(fields: OtvVehicleFields): EngineCcInfo {
  const fromColumn = columnCc(fields.engineVolume);
  const fromPackage = packageCc(fields.packageName);
  if (fromColumn != null && fromPackage != null && Math.abs(fromColumn - fromPackage) > CC_CONFLICT_TOLERANCE) {
    const l = (cc: number) => (cc / 1000).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return {
      cc: fromPackage,
      assumption: `Motor hacmi alanında ${l(fromColumn)} L, paket adında ${l(fromPackage)} L yazıyor; paket adı esas alındı.`,
    };
  }
  return { cc: fromColumn ?? fromPackage, assumption: null };
}

export function detectEngineCc(fields: OtvVehicleFields): number | null {
  return detectEngineCcInfo(fields).cc;
}

/** Karar'daki elektrik motoru gücü eşikleri (kW). */
const KW_THRESHOLDS = [50, 100, 160];
/**
 * Üreticiler beygir gücünü yukarı yuvarlar: 160 kW = 217,5 PS, ama "220 HP" yazılır.
 * Beygirden çevrilen değer bir eşiği en fazla %2,5 aşıyorsa araç eşikte kabul edilir.
 */
const HP_ROUNDING_TOLERANCE = 0.025;

/** Binek ve hafif ticari araçlarda motor gücü bunu geçmez; "1100kW (136 Hp)" gibi yazım hatası sayılır. */
const MAX_PLAUSIBLE_KW = 1000;

/**
 * Metindeki en büyük kW değeri ("kWh" ve "11 kW AC" gibi şarj gücü sayılmaz). En büyüğü alınır,
 * çünkü paket adında motor gücünün yanında şarj gücü de yazabilir ("150 kW … 11 kW şarj").
 * Küçük araçlarda tek haneli de olabilir ("Ami 6 kW").
 */
function largestKw(text: string): number | null {
  // "Pure 125 (170) KW (PS)": parantezdeki beygirdir, kW öndeki sayıdır.
  const t = text.replace(/(\d{1,4})\s*\(\s*\d{1,4}\s*\)\s*kw\s*\(\s*ps\s*\)/gi, "$1 kW");
  let best: number | null = null;
  for (const m of t.matchAll(/(\d{1,4}(?:[.,]\d+)?)\s*kw\b(?!\s*(?:ac|dc|şarj|sarj|charg|on-?board))/gi)) {
    const n = toNumber(m[1]);
    if (n != null && n > 0 && n <= MAX_PLAUSIBLE_KW && (best == null || n > best)) best = n;
  }
  return best == null ? null : Math.round(best * 10) / 10;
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

// ---------------------------------------------------------------------------------------------
// Araç sınıfı: (II) sayılı listede hangi satıra girdiği. Ruhsat sınıfı (M1/N1), koltuk düzeni,
// istiap haddi veride yok; paket ve model adındaki işaretlerden çıkarılır. Binek dışındaki her
// sınıf sonuçta varsayım olarak yazılır.

const HEAVY = /\b(arocs|actros|atego|axor|econic|unimog)\b/;
const COACH = /\b(tourismo|travego|intouro|citaro|conecto)\b/;
/** Çift kabin pick-up modelleri. */
const PICKUP =
  /\b(pick ?-?up|hilux|ranger|navara|amarok|l200|d-?max|musso|tunland|fullback|t60|t90|gladiator|bt-?50|frontier)\b/;
const FOUR_BY_FOUR = /\b(4x4|4wd|awd|4motion|4matic|quattro|xdrive|all4)\b/;
const TWO_WHEEL_DRIVE = /\b(4x2|2wd|rwd|fwd)\b/;
/** Kasa/şasi ifadeleri: kamyonet, açık kasa, tek/çift kabin şasi, kamyon. */
const GOODS_BODY =
  /\b(kamyonet|kamyone|kamyon|kasali|kasasiz|acik kasa|platform|sasi kabin|kabin sasi|tek kabin|cift kabin|damperli|cekici)\b/;
/** İkinci sıra koltuklu ya da yan camlı kapalı kasa van (87.04 ilk satır). */
const CREW_VAN_WORDS = /\b(camli van|city van|kombi van|combi van|mixto|combimix|cift kabin van|crew ?van)\b/;
const PANEL_VAN_WORDS = /\b(panel ?van|panelvan|van|cargo|furgon|frigo)\b|kapali (kasa|van|panel van|yuk)/;
/** Yük hacmi ("15m³", "2.9m3") ya da uzunluk/yükseklik kodu ("L4H2"): kapalı yük aracı. */
const CARGO_SIGN = /\b\d+(?:[.,]\d+)?\s*m[3³](?![\w])|\bl\dh\d\b/;
/** Okul/servis/personel taşıtı ya da minibüs: koltuk sayısına göre 87.02. */
const BUS_WORDS = /\b(minibus|midibus|otobus|okul|servis|personel)\b/;
/** Küçük kombi gövdeli hafif ticari modeller (Türkiye'de 87.03 çok amaçlı taşıt olarak satılır). */
const SMALL_VAN =
  /\b(?:e-?)?(doblo|kangoo|caddy|courier|connect|combo|berlingo|partner|rifter|proace city|townstar|citan|nv200|fiorino)\b/;
/** Orta ve büyük boy van modelleri. */
const LARGE_VAN =
  /\b(?:e-?)?(transit|transporter|trafic|vivaro|jumpy|expert|scudo|vito|proace|talento|primastar|crafter|sprinter|ducato|jumper|boxer|master|movano|h350|daily|deliver|tourneo custom)\b/;
/**
 * Türkiye'de sürücü dahil 9 kişilik (8+1) satılan yolcu van aileleri. Paket adında koltuk
 * düzeni yazmıyorsa 8+1 kabul edilir ve varsayım yazılır.
 */
const NINE_SEAT_FAMILY =
  /\b(spacetourer|traveller|caravelle|zafira life|zafira elektrik|zafira-?e|vito tourer|vito select|proace verso|staria|tourneo custom|ulysse)\b/;

/** "8+1", "(16+1)", "14 + 1": sürücü dahil kişi sayısı. Birden fazla yazıyorsa en büyüğü. */
function personCount(text: string): number | null {
  let best: number | null = null;
  for (const m of text.matchAll(/(?:^|[^\d.,])(\d{1,2})\s*\+\s*1(?!\d)/g)) {
    const n = Number(m[1]) + 1;
    if (n >= 2 && n <= 80 && (best == null || n > best)) best = n;
  }
  return best;
}

export interface VehicleClassInfo {
  vehicleClass: OtvVehicleClass;
  /** Sınıf çıkarılırken yapılan varsayım; sonuçta gösterilir. */
  assumption: string | null;
  /** Sınıf içindeki satırı seçecek bilgi yoksa nedeni. */
  unknownReason: string | null;
}

const ok = (vehicleClass: OtvVehicleClass, assumption: string | null = null): VehicleClassInfo => ({
  vehicleClass,
  assumption,
  unknownReason: null,
});

function busClass(persons: number): VehicleClassInfo {
  if (persons >= 26) return ok("BUS");
  if (persons >= 16) return ok("MIDIBUS");
  return ok("MINIBUS");
}

export function classifyVehicle(fields: OtvVehicleFields, engineCc: number | null, engineType: EngineType): VehicleClassInfo {
  const text = norm(`${fields.brand ?? ""} ${fields.model ?? ""} ${fields.packageName ?? ""}`);
  if (!text) return ok("PASSENGER");
  const persons = personCount(text);

  if (COACH.test(text)) return ok("BUS");
  if ((engineCc != null && engineCc > 7000) || HEAVY.test(text)) return ok("GOODS_OTHER");

  // 87.02: sürücü dahil 10 kişi ve üzeri.
  if (persons != null && persons >= 10) return busClass(persons);

  // 87.03: sürücü dahil 9 kişilik; 3200 cm³'ü geçen içten yanmalılar binek oranına tabidir.
  const nineSeat = (assumption: string | null): VehicleClassInfo =>
    engineType !== "EV" && engineCc != null && engineCc > 3200
      ? ok("PASSENGER", "9 kişilik ama motor silindir hacmi 3200 cm³'ü geçiyor; binek oranı uygulandı.")
      : ok("NINE_SEATER", assumption);
  if (persons === 9) return nineSeat(null);

  // Pick-up: 4x4 olanlar arazi taşıtı (N1G, %50), 4x2 olanlar "Diğerleri" (%4).
  if (PICKUP.test(text)) {
    if (FOUR_BY_FOUR.test(text)) return ok("OFFROAD_GOODS");
    if (TWO_WHEEL_DRIVE.test(text)) return ok("GOODS_OTHER");
    return {
      vehicleClass: "GOODS_OTHER",
      assumption: null,
      unknownReason: "Pick-up'ın çekişi veride yok: 4x4 ise %50, 4x2 ise %4.",
    };
  }

  // Yan camlı ya da ikinci sıra koltuklu kapalı kasa van: "Çift Kabin Van 5+1", "Kombi Van".
  if (CREW_VAN_WORDS.test(text)) return ok("CREW_VAN");
  // Kamyonet, açık kasa, şasi kabin (çift kabinli olsa da kapalı kasası yoksa "Diğerleri").
  if (GOODS_BODY.test(text)) return ok("GOODS_OTHER");

  // "Servis", "okul" binek paket adında da geçebilir (kampanya notu); yalnızca van gövdesinde ya da
  // açıkça minibüs yazıyorsa sayılır.
  if (BUS_WORDS.test(text) && (LARGE_VAN.test(text) || /\b(minibus|midibus|otobus)\b/.test(text))) {
    if (NINE_SEAT_FAMILY.test(text)) {
      return nineSeat("Koltuk düzeni veride yok; sürücü dahil 9 kişilik (8+1) kabul edildi.");
    }
    return {
      vehicleClass: "MINIBUS",
      assumption: null,
      unknownReason: "Koltuk sayısı veride yok: sürücü dahil 10–15 kişi %9, 16–25 kişi %4.",
    };
  }

  // Orta boy van, sürücü dahil 4–8 kişi ve yük bölmesi: ikinci sıra koltuklu kapalı kasa.
  if (LARGE_VAN.test(text) && persons != null && persons >= 4 && (CARGO_SIGN.test(text) || /\b(combi|kombi)\b/.test(text))) {
    return ok("CREW_VAN");
  }
  if (LARGE_VAN.test(text) && /\b(combi|kombi)\b/.test(text)) {
    return ok("CREW_VAN", "Koltuk düzeni veride yok; ikinci sıra koltuklu, yük bölmeli van (87.04) kabul edildi.");
  }

  if (PANEL_VAN_WORDS.test(text)) return ok("PANEL_VAN");
  if (CARGO_SIGN.test(text) && (SMALL_VAN.test(text) || LARGE_VAN.test(text))) return ok("PANEL_VAN");
  // Ford'da Transit Courier yük modelidir; kombi gövdesi Tourneo Courier'dır.
  if (/\btransit courier\b/.test(text) && !/\b(combi|kombi)\b/.test(text)) return ok("PANEL_VAN");

  if (NINE_SEAT_FAMILY.test(text)) {
    return nineSeat("Koltuk düzeni veride yok; sürücü dahil 9 kişilik (8+1) kabul edildi.");
  }

  // Doblo Combi, Kangoo Multix, Proace City, Rifter…: kombi gövdeli hafif ticari.
  if (SMALL_VAN.test(text)) {
    if (engineType !== "EV" && engineCc != null && engineCc >= 2800) return ok("PASSENGER");
    return ok(
      "MULTIPURPOSE",
      "Kombi gövdeli hafif ticari kabul edildi (87.03 çok amaçlı taşıt); ruhsatı binek otomobilse binek oranı uygulanır.",
    );
  }

  return ok("PASSENGER");
}

export function detectVehicleClass(fields: OtvVehicleFields, engineCc: number | null): OtvVehicleClass {
  return classifyVehicle(fields, engineCc, detectEngineType(fields)).vehicleClass;
}

export function detectOtvVehicle(fields: OtvVehicleFields): OtvVehicleInput {
  const engineType = detectEngineType(fields);
  const ccInfo: EngineCcInfo = engineType === "EV" ? { cc: null, assumption: null } : detectEngineCcInfo(fields);
  const engineCc = ccInfo.cc;
  const cls = classifyVehicle(fields, engineCc, engineType);
  const power = engineType === "EV" ? detectElectricPower(fields) : { kw: null, assumption: null };
  const inputAssumptions: string[] = [];
  if (fuelContradictsPackage(fields)) {
    inputAssumptions.push("Yakıt türü Elektrik kayıtlı ama paket adı içten yanmalı ya da plug-in motor gösteriyor; tam elektrikli sayılmadı.");
  }
  if (cls.assumption) inputAssumptions.push(cls.assumption);
  // Hacmin önemsiz olduğu sınıflarda (panel van, kamyonet, minibüs) çelişki notu gösterilmez.
  if (ccInfo.assumption && /^(PASSENGER|MULTIPURPOSE|NINE_SEATER|CREW_VAN)$/.test(cls.vehicleClass)) {
    inputAssumptions.push(ccInfo.assumption);
  }
  if (power.assumption) inputAssumptions.push(power.assumption);
  return {
    engineType,
    vehicleClass: cls.vehicleClass,
    engineCc,
    electricPower: power.kw,
    inputAssumptions,
    classUnknownReason: cls.unknownReason,
  };
}
