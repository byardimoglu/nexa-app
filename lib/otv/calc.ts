// ÖTV hesap motoru: (II) sayılı listenin 87.02, 87.03 ve 87.04 satırları.
//
// Kural seti db/otv_rules.json içindedir. Binek otomobil grupları 10115 sayılı Cumhurbaşkanı
// Kararı'nın (RG 24.07.2025, sayı 32965) yapısını birebir izler; ticari sınıflar (kombi,
// 9 kişilik, minibüs, van, pick-up, kamyonet) listedeki sabit oranlı satırlardır. Önce araç
// sınıfı, motor tipi, silindir hacmi ve elektrik motoru gücü ile bir "kural grubu" seçilir;
// sonra o grubun matrah dilimleri içinde, KDV ve ÖTV dahil toplam fiyattan geriye doğru
// matrah bulunur.
//
// Dilim komşuları (zamla üst dilim, indirimle alt dilim) matrah ekseninde ileri yönlü
// hesapla bulunur; bayi indirimi matrahtan düştüğü için ikisi de matrah yüzdesiyle ölçülür.
//
// Bu dosya bilinçli olarak hiçbir modül içe aktarmaz (yalnızca tipler); böylece
// `node scripts/otv-selftest.mjs` ile Next.js olmadan da test edilebilir.

export type EngineType = "ICE" | "HYBRID" | "PLUG_IN" | "EV";

/**
 * ÖTV (II) sayılı listede aracın girdiği satır. Ruhsat sınıfı veride yok; paket adından
 * çıkarılır (bkz. detect.ts), bu yüzden binek dışındaki sınıflar sonuçta varsayım olarak yazılır.
 */
export type OtvVehicleClass =
  /** 87.03 "Diğerleri": binek otomobil, silindir hacmi ve matraha göre dilimli. */
  | "PASSENGER"
  /** 87.03 çok amaçlı (yük taşımaya göre yapılmış kombi): %15, elektrikli %10. */
  | "MULTIPURPOSE"
  /** 87.03 sürücü dahil 9 kişilik (8+1): 3200 cm³'e kadar %15, elektrikli %10. */
  | "NINE_SEATER"
  /** 87.02 minibüs, sürücü dahil 10–15 kişi: %9. */
  | "MINIBUS"
  /** 87.02 midibüs, sürücü dahil 16–25 kişi: %4. */
  | "MIDIBUS"
  /** 87.02 otobüs, sürücü dahil 26 kişi ve üzeri: %1. */
  | "BUS"
  /** 87.04, 4700 kg'a kadar, ikinci sıra koltuklu ya da yan camlı kapalı kasa: %10 / %52 / %75. */
  | "CREW_VAN"
  /** 87.04 "Diğerleri", camsız kapalı kasa (panel van): %4. */
  | "PANEL_VAN"
  /** 87.04 arazi taşıtı (N1G, 4x4 pick-up), 3500 kg'a kadar: %50. */
  | "OFFROAD_GOODS"
  /** 87.04 "Diğerleri": kamyonet, açık kasa, 4x2 pick-up, kamyon: %4. */
  | "GOODS_OTHER";

export const VEHICLE_CLASSES: readonly OtvVehicleClass[] = [
  "PASSENGER",
  "MULTIPURPOSE",
  "NINE_SEATER",
  "MINIBUS",
  "MIDIBUS",
  "BUS",
  "CREW_VAN",
  "PANEL_VAN",
  "OFFROAD_GOODS",
  "GOODS_OTHER",
];

export type RiskStatus = "UPPER_RISK" | "LOWER_POTENTIAL" | "SAFE";

/** Matrah `upTo` TL'yi aşmayanlar (dahil). `null`: üst sınır yok ("Diğerleri"). */
export interface OtvBracket {
  upTo: number | null;
  rate: number; // 0.70 = %70
}

export interface OtvRuleGroup {
  id: string;
  label: string;
  vehicleClass: OtvVehicleClass;
  engineTypes: EngineType[];
  /** Silindir hacmi bu değeri GEÇENLER (cc > ccOver). */
  ccOver?: number | null;
  /** Silindir hacmi bu değeri GEÇMEYENLER (cc <= ccMax). */
  ccMax?: number | null;
  /** Elektrik motoru gücü bu değeri GEÇENLER (kW > electricKwOver). */
  electricKwOver?: number | null;
  /** Elektrik motoru gücü bu değeri GEÇMEYENLER (kW <= electricKwMax). */
  electricKwMax?: number | null;
  /**
   * Elektrik motoru gücü bilinmiyorsa ne yapılır:
   * - "assume": koşul sağlanıyor kabul edilir ve `assumptionIfUnknown` sonuca yazılır.
   * - "unknown" (varsayılan): sonuç "belirsiz" döner; tahmin yapılmaz.
   */
  ifElectricKwUnknown?: "assume" | "unknown";
  assumptionIfUnknown?: string | null;
  /** Bu grup her eşleştiğinde sonuca eklenen varsayım (ör. plug-in menzil/CO₂ koşulları). */
  assumption?: string | null;
  /** Elektrik gücü bilinmediğinde gösterilecek açıklama. */
  unknownReason?: string | null;
  /**
   * Dilimler artan sırada. Son dilimin `upTo` değeri null değilse grup "kapalıdır":
   * matrah son sınırı aşarsa grup uygulanmaz ve sıradaki gruba geçilir.
   */
  brackets: OtvBracket[];
  note?: string | null;
}

export interface OtvRuleSet {
  schemaVersion: number;
  source: {
    title: string;
    decreeNo: string;
    decreeDate: string;
    gazetteDate: string;
    gazetteNo: string;
    effectiveFrom: string;
    tariff: string;
    pdf: string;
  };
  kdvRate: number;
  /** Değerlendirme sırası önemlidir: ilk uyan grup kazanır. */
  groups: OtvRuleGroup[];
}

export interface VehicleForOtv {
  engineType: EngineType;
  vehicleClass?: OtvVehicleClass | null;
  engineCc: number | null;
  /** Elektrik motoru gücü, kW. */
  electricPower: number | null;
  /** Liste fiyatı: KDV ve ÖTV dahil toplam. */
  totalPrice: number;
  /** Girdi çıkarılırken yapılan varsayımlar (ör. beygirden kW'a çeviri); sonuca eklenir. */
  inputAssumptions?: string[];
  /**
   * Satırı seçmek için gereken bilgi veride yoksa (pick-up'ın çekişi, minibüsün koltuk sayısı)
   * nedeni; doluysa sonuç "belirsiz" döner, tahmin yapılmaz.
   */
  classUnknownReason?: string | null;
}

export interface OtvCalcOptions {
  /**
   * Zam senaryosu (0.05 = %5). Fiyat bu oranda artınca üst dilime geçen araç "zamla üst
   * dilime çıkar" (UPPER_RISK) sayılır. Aynı dilimde liste fiyatı ile matrah aynı oranda
   * artar. Varsayılan DEFAULT_INCREASE_PCT.
   */
  increasePct?: number;
  /**
   * Bayi indirim payı (0.03 = %3), matrah üzerinden. Matrahta bu orana kadar indirimle alt
   * dilime inen araç "indirimle alt dilime iner" (LOWER_POTENTIAL) sayılır.
   * Varsayılan DEFAULT_DISCOUNT_PCT.
   */
  discountPct?: number;
}

export const DEFAULT_INCREASE_PCT = 0.05;
export const DEFAULT_DISCOUNT_PCT = 0.03;

/** Ekrandan ayarlanan senaryo: zam oranı ve bayi indirim payı (0.05 = %5). */
export interface OtvScenario {
  increasePct: number;
  discountPct: number;
}

export const DEFAULT_SCENARIO: OtvScenario = { increasePct: DEFAULT_INCREASE_PCT, discountPct: DEFAULT_DISCOUNT_PCT };

/**
 * Hesaplanmış sonucu yeniden hesaplamadan başka bir senaryoyla değerlendirir (liste ekranında
 * kullanıcı oranları değiştirince). Dilim sınırındaki (inGap) araç her zaman üst dilim riskindedir.
 */
export function scenarioFlags(result: OtvCalcResult | null, scenario: OtvScenario): { upper: boolean; lower: boolean } {
  if (!result || result.status !== "OK") return { upper: false, lower: false };
  const upper =
    result.inGap || (result.increaseToNextPct != null && result.increaseToNextPct <= scenario.increasePct + 1e-9);
  const lower = result.discountToPreviousPct != null && result.discountToPreviousPct <= scenario.discountPct + 1e-9;
  return { upper, lower };
}

export interface OtvCalcResult {
  status: "OK" | "UNKNOWN";
  unknownReason: string | null;
  groupId: string | null;
  groupLabel: string | null;
  detectedOtvRate: number | null;
  calculatedMatrah: number | null;
  otvAmount: number | null;
  kdvAmount: number | null;
  bracketIndex: number | null;
  bracketCount: number | null;
  /**
   * ÖTV oranının yükseldiği ilk matrah sınırı. Bu sınır başka bir kural grubuna geçişe
   * denk gelebilir (ör. 1600–1800 cc plug-in, 1.350.000 TL'yi aşınca genel kurala düşer).
   */
  nextBracketLimit: number | null;
  nextOtvRate: number | null;
  /** Üst dilime kalan, matrah bazında. */
  differenceToNextBracket: number | null;
  /** Üst dilime kalan, toplam (liste) fiyat bazında. */
  differenceToNextTotal: number | null;
  /** Üst dilime geçiren zam oranı (0.012 = %1,2); matrah ve liste fiyatı için aynıdır. */
  increaseToNextPct: number | null;
  /** Bulunulan dilimde ulaşılabilecek en yüksek toplam fiyat. */
  totalAtCap: number | null;
  /** Sınır aşılınca toplam fiyattaki asgari sıçrama. */
  jumpOnCross: number | null;
  /** ÖTV oranının düştüğü en yakın matrah sınırı (aşağı doğru). */
  previousBracketLimit: number | null;
  previousOtvRate: number | null;
  /** Alt dilime inmek için matrahta gereken indirim (bayinin vergisiz fiyattan vereceği). */
  differenceToPreviousBracket: number | null;
  /** Alt dilime indiren matrah indirimi oranı (0.006 = %0,6). */
  discountToPreviousPct: number | null;
  /** Alt dilimin tavanındaki toplam fiyat: indirimden sonra müşterinin ödeyeceği. */
  totalAtPrevious: number | null;
  /**
   * Alt dilime inince toplam fiyattaki düşüş: müşterinin kazancı. ÖTV oranı da düştüğü
   * için matrah indiriminden çok daha büyüktür.
   */
  differenceToPreviousTotal: number | null;
  /** Zam senaryosuyla üst dilime çıkıyor (ya da dilim sınırında). */
  upperRisk: boolean;
  /** Bayi indirim payıyla alt dilime inebiliyor. */
  lowerPotential: boolean;
  /**
   * Fiyat iki dilim arasındaki boşlukta: hiçbir matrah bu toplamı vermez. Fiyat büyük
   * olasılıkla vergisiz ek kalemler içeriyor; araç alt dilimin tavanında kabul edilir.
   */
  inGap: boolean;
  /** inGap ise: fiyatın, dilim tavanındaki toplamı aştığı tutar. */
  extraOverCap: number | null;
  assumptions: string[];
  riskStatus: RiskStatus;
}

const EPS = 0.01;
/** Oran karşılaştırmasında kayan nokta payı. */
const RATE_EPS = 1e-9;

/** Kayan nokta artığını temizler: 3.266.999,9999 → 3.267.000. */
function money(n: number): number {
  return Math.round(n * 100) / 100;
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function emptyResult(status: OtvCalcResult["status"], unknownReason: string | null): OtvCalcResult {
  return {
    status,
    unknownReason,
    groupId: null,
    groupLabel: null,
    detectedOtvRate: null,
    calculatedMatrah: null,
    otvAmount: null,
    kdvAmount: null,
    bracketIndex: null,
    bracketCount: null,
    nextBracketLimit: null,
    nextOtvRate: null,
    differenceToNextBracket: null,
    differenceToNextTotal: null,
    increaseToNextPct: null,
    totalAtCap: null,
    jumpOnCross: null,
    previousBracketLimit: null,
    previousOtvRate: null,
    differenceToPreviousBracket: null,
    discountToPreviousPct: null,
    totalAtPrevious: null,
    differenceToPreviousTotal: null,
    upperRisk: false,
    lowerPotential: false,
    inGap: false,
    extraOverCap: null,
    assumptions: [],
    riskStatus: "SAFE",
  };
}

function hasCcCondition(group: OtvRuleGroup): boolean {
  return group.ccOver != null || group.ccMax != null;
}

function hasKwCondition(group: OtvRuleGroup): boolean {
  return group.electricKwOver != null || group.electricKwMax != null;
}

function ccMatches(group: OtvRuleGroup, cc: number): boolean {
  if (group.ccOver != null && !(cc > group.ccOver)) return false;
  if (group.ccMax != null && !(cc <= group.ccMax)) return false;
  return true;
}

function kwMatches(group: OtvRuleGroup, kw: number): boolean {
  if (group.electricKwOver != null && !(kw > group.electricKwOver)) return false;
  if (group.electricKwMax != null && !(kw <= group.electricKwMax)) return false;
  return true;
}

type GroupMatch =
  | { kind: "skip" }
  | { kind: "unknown"; reason: string }
  | { kind: "match"; assumptions: string[] };

/**
 * Grubun araç koşullarını (sınıf, motor tipi, silindir hacmi, elektrik gücü) sınar. Matraha
 * bakmaz; matrah koşulu (kapalı grubun tavanı) çağıran tarafta değerlendirilir.
 */
function matchGroup(group: OtvRuleGroup, vehicleClass: OtvVehicleClass, engineType: EngineType, cc: number | null, kw: number | null): GroupMatch {
  if (group.vehicleClass !== vehicleClass) return { kind: "skip" };
  if (!group.engineTypes.includes(engineType)) return { kind: "skip" };

  const assumptions: string[] = [];

  if (hasCcCondition(group)) {
    if (cc == null) return { kind: "unknown", reason: "Motor hacmi bilinmiyor; ÖTV dilimi belirlenemedi." };
    if (!ccMatches(group, cc)) return { kind: "skip" };
  }

  if (hasKwCondition(group)) {
    if (kw == null) {
      if (group.ifElectricKwUnknown === "assume") {
        if (group.assumptionIfUnknown) assumptions.push(group.assumptionIfUnknown);
      } else {
        return {
          kind: "unknown",
          reason: group.unknownReason ?? "Elektrik motoru gücü bilinmiyor; ÖTV dilimi belirlenemedi.",
        };
      }
    } else if (!kwMatches(group, kw)) {
      return { kind: "skip" };
    }
  }

  if (group.assumption) assumptions.push(group.assumption);
  return { kind: "match", assumptions };
}

type VehicleKey = { vehicleClass: OtvVehicleClass; engineType: EngineType; cc: number | null; kw: number | null };

/**
 * Verilen matrahta uygulanacak ÖTV oranı (ileri yönlü hesap). Grupları değerlendirme
 * sırasıyla dolaşır; kapalı grubun tavanı aşılırsa sıradaki gruba geçer. Belirlenemezse null.
 */
function rateAtMatrah(ruleSet: OtvRuleSet, v: VehicleKey, matrah: number): number | null {
  for (const group of ruleSet.groups) {
    const m = matchGroup(group, v.vehicleClass, v.engineType, v.cc, v.kw);
    if (m.kind === "skip") continue;
    if (m.kind === "unknown") return null;
    for (const bracket of group.brackets) {
      if (bracket.upTo == null || matrah <= bracket.upTo) return bracket.rate;
    }
    // Kapalı grubun tavanı aşıldı: genel kurala düş.
  }
  return null;
}

/** Araca uyabilecek gruplardaki tüm matrah sınırları, artan sırada. */
function candidateLimits(ruleSet: OtvRuleSet, v: VehicleKey): number[] {
  const limits = new Set<number>();
  for (const group of ruleSet.groups) {
    if (matchGroup(group, v.vehicleClass, v.engineType, v.cc, v.kw).kind !== "match") continue;
    for (const bracket of group.brackets) if (bracket.upTo != null) limits.add(bracket.upTo);
  }
  return [...limits].sort((a, b) => a - b);
}

type RateChange = { limit: number; rate: number };

/**
 * Matrah yükselirken oranın değiştiği ilk sınır. Oran yükseliyorsa döner; düşüyorsa
 * (ör. kapalı plug-in grubundan genel kurala geçiş) üst dilim riski yoktur, null döner.
 */
function findNextChange(ruleSet: OtvRuleSet, v: VehicleKey, matrah: number, rate: number): RateChange | null {
  for (const limit of candidateLimits(ruleSet, v)) {
    if (limit < matrah - EPS) continue;
    const above = rateAtMatrah(ruleSet, v, limit + 1);
    if (above == null || Math.abs(above - rate) < RATE_EPS) continue;
    return above > rate ? { limit, rate: above } : null;
  }
  return null;
}

/** Matrah düşerken oranın değiştiği ilk sınır; oran düşüyorsa döner. */
function findPreviousChange(ruleSet: OtvRuleSet, v: VehicleKey, matrah: number, rate: number): RateChange | null {
  const limits = candidateLimits(ruleSet, v);
  for (let i = limits.length - 1; i >= 0; i -= 1) {
    const limit = limits[i];
    if (limit >= matrah - EPS) continue;
    const at = rateAtMatrah(ruleSet, v, limit);
    if (at == null || Math.abs(at - rate) < RATE_EPS) continue;
    return at < rate ? { limit, rate: at } : null;
  }
  return null;
}

type BracketSolution = { index: number; matrah: number; inGap: boolean };

/**
 * Grup içinde toplam fiyattan matrahı bulur. Dilim oranları artan olduğundan aday matrah
 * her dilimde azalır; ilk tutarlı dilim seçilir. Hiçbir dilim tutarlı değilse ve fiyat iki
 * dilim arasındaki boşluktaysa alt dilim (tavanında) döner. Kapalı grubun tavanı aşılırsa null.
 */
function solveBrackets(total: number, brackets: OtvBracket[], kdvRate: number): BracketSolution | null {
  let lower = 0;
  for (let i = 0; i < brackets.length; i += 1) {
    const { upTo, rate } = brackets[i];
    const matrah = total / ((1 + rate) * (1 + kdvRate));
    const aboveLower = i === 0 ? matrah >= 0 : matrah > lower - EPS;
    if (aboveLower && (upTo == null || matrah <= upTo + EPS)) {
      return { index: i, matrah, inGap: false };
    }
    if (i > 0 && !aboveLower) {
      // Bir önceki dilimin tavanı aşıldı ama bu dilimin tabanına ulaşılmadı: boşluk.
      return { index: i - 1, matrah: lower, inGap: true };
    }
    if (upTo == null) break;
    lower = upTo;
  }
  return null;
}

export function calculateFromTotalPrice(
  vehicle: VehicleForOtv,
  ruleSet: OtvRuleSet,
  options: OtvCalcOptions = {},
): OtvCalcResult {
  const total = vehicle.totalPrice;
  if (!isFiniteNumber(total) || total <= 0) {
    return emptyResult("UNKNOWN", "Liste fiyatı yok.");
  }
  if (vehicle.classUnknownReason) {
    return emptyResult("UNKNOWN", vehicle.classUnknownReason);
  }

  const vehicleClass = vehicle.vehicleClass ?? "PASSENGER";
  const kdvRate = isFiniteNumber(ruleSet.kdvRate) ? ruleSet.kdvRate : 0.2;
  const cc = isFiniteNumber(vehicle.engineCc) && vehicle.engineCc > 0 ? vehicle.engineCc : null;
  const kw = isFiniteNumber(vehicle.electricPower) && vehicle.electricPower > 0 ? vehicle.electricPower : null;
  const increasePct = isFiniteNumber(options.increasePct) && options.increasePct >= 0 ? options.increasePct : DEFAULT_INCREASE_PCT;
  const discountPct = isFiniteNumber(options.discountPct) && options.discountPct >= 0 ? options.discountPct : DEFAULT_DISCOUNT_PCT;
  const key: VehicleKey = { vehicleClass, engineType: vehicle.engineType, cc, kw };

  let classHasRules = false;

  for (const group of ruleSet.groups) {
    if (group.vehicleClass !== vehicleClass) continue;
    classHasRules = true;

    const match = matchGroup(group, vehicleClass, vehicle.engineType, cc, kw);
    if (match.kind === "skip") continue;
    if (match.kind === "unknown") return emptyResult("UNKNOWN", match.reason);

    const assumptions: string[] = [...(vehicle.inputAssumptions ?? []), ...match.assumptions];

    const solution = solveBrackets(total, group.brackets, kdvRate);
    if (!solution) continue; // Kapalı grubun tavanı aşıldı: genel kurala düş.

    const { index, matrah, inGap } = solution;
    const bracket = group.brackets[index];
    const rate = bracket.rate;
    const factor = (1 + rate) * (1 + kdvRate);
    const otvAmount = matrah * rate;
    const kdvAmount = (matrah + otvAmount) * kdvRate;

    // Komşu dilimler grup dışına da taşabilir (kapalı grup → genel kural), bu yüzden
    // matrah ekseninde oranın gerçekten değiştiği sınırlar aranır.
    const next = findNextChange(ruleSet, key, matrah, rate);
    const prev = findPreviousChange(ruleSet, key, matrah, rate);

    let differenceToNextBracket: number | null = null;
    let differenceToNextTotal: number | null = null;
    let increaseToNextPct: number | null = null;
    let totalAtCap: number | null = null;
    let jumpOnCross: number | null = null;
    if (next) {
      totalAtCap = money(next.limit * factor);
      differenceToNextBracket = money(Math.max(0, next.limit - matrah));
      differenceToNextTotal = money(Math.max(0, totalAtCap - total));
      increaseToNextPct = Math.max(0, (next.limit - matrah) / matrah);
      jumpOnCross = money(next.limit * (1 + next.rate) * (1 + kdvRate) - totalAtCap);
    }

    let differenceToPreviousBracket: number | null = null;
    let discountToPreviousPct: number | null = null;
    let totalAtPrevious: number | null = null;
    let differenceToPreviousTotal: number | null = null;
    if (prev) {
      differenceToPreviousBracket = money(Math.max(0, matrah - prev.limit));
      discountToPreviousPct = Math.max(0, (matrah - prev.limit) / matrah);
      totalAtPrevious = money(prev.limit * (1 + prev.rate) * (1 + kdvRate));
      differenceToPreviousTotal = money(Math.max(0, total - totalAtPrevious));
    }

    const upperRisk = increaseToNextPct != null && increaseToNextPct <= increasePct + RATE_EPS;
    const lowerPotential = discountToPreviousPct != null && discountToPreviousPct <= discountPct + RATE_EPS;
    const riskStatus: RiskStatus = upperRisk ? "UPPER_RISK" : lowerPotential ? "LOWER_POTENTIAL" : "SAFE";

    return {
      status: "OK",
      unknownReason: null,
      groupId: group.id,
      groupLabel: group.label,
      detectedOtvRate: rate,
      calculatedMatrah: money(matrah),
      otvAmount: money(otvAmount),
      kdvAmount: money(kdvAmount),
      bracketIndex: index,
      bracketCount: group.brackets.length,
      nextBracketLimit: next ? next.limit : null,
      nextOtvRate: next ? next.rate : null,
      differenceToNextBracket,
      differenceToNextTotal,
      increaseToNextPct,
      totalAtCap,
      jumpOnCross,
      previousBracketLimit: prev ? prev.limit : null,
      previousOtvRate: prev ? prev.rate : null,
      differenceToPreviousBracket,
      discountToPreviousPct,
      totalAtPrevious,
      differenceToPreviousTotal,
      upperRisk,
      lowerPotential,
      inGap,
      // Boşlukta matrah, dilimin tavanına eşitlenir; fazlası vergisiz ek kalemdir.
      extraOverCap: inGap ? money(total - matrah * factor) : null,
      assumptions,
      riskStatus,
    };
  }

  if (!classHasRules) {
    return emptyResult("UNKNOWN", "Bu araç sınıfı için ÖTV kuralı tanımlı değil.");
  }
  return emptyResult("UNKNOWN", "Uygun ÖTV kuralı bulunamadı.");
}
