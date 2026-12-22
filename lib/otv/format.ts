// ÖTV sonuçlarını ekranda göstermek için ortak biçimleyiciler (Liste fiyatları ve
// ÖTV dilimleri sayfaları). Hesap yapmaz; lib/otv/calc.ts sonucunu metne çevirir.
// Türkçe ek uyumu sayıya göre değiştiği için oranlar ekle değil "%55 yerine %25" gibi yazılır.

import { scenarioFlags, type OtvCalcResult, type OtvRuleGroup, type OtvScenario } from "./calc";

const NUMBER = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

/** 2390100 → "2.390.100 ₺" */
export function formatTry(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${NUMBER.format(Math.round(value))} ₺`;
}

/** 0.8 → "%80" */
export function formatRate(rate: number | null | undefined): string {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "—";
  return `%${Math.round(rate * 100)}`;
}

/** "2026-12-18" ya da ISO zaman → "18.12.2026" */
export function formatDateTr(value: string | null | undefined): string {
  if (!value) return "—";
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("tr-TR");
}

/** "%80", varsayımla bulunduysa "%80*", belirlenemediyse "Belirsiz". */
export function otvRateLabel(result: OtvCalcResult): string {
  if (result.status !== "OK" || result.detectedOtvRate == null) return "Belirsiz";
  return `${formatRate(result.detectedOtvRate)}${result.assumptions.length ? "*" : ""}`;
}

/** Hesap motorunun belirsizlik nedenini kısa, kullanıcıya dönük cümleye çevirir. */
export function shortUnknownReason(reason: string | null | undefined): string {
  const r = reason ?? "";
  if (/Motor hacmi bilinmiyor/i.test(r)) return "Motor hacmi kayıtlı değil; dilim belirlenemedi.";
  if (/araç sınıfı için ÖTV kuralı tanımlı değil/i.test(r)) return "Bu araç sınıfı için ÖTV kuralı tanımlı değil.";
  if (/çekişi veride yok/i.test(r)) return "Pick-up'ın çekişi kayıtlı değil; 4x4 ise %50, 4x2 ise %4.";
  if (/Koltuk sayısı veride yok/i.test(r)) return "Koltuk sayısı kayıtlı değil; minibüs %9, midibüs %4.";
  if (/160 kW/.test(r)) return "Elektrik motoru gücü (kW) kayıtlı değil; %25 mi %65 mi belirlenemedi.";
  if (/85 kW/.test(r)) return "Elektrik motoru gücü (kW) kayıtlı değil; %10, %52 ya da %75 olabilir.";
  if (/100 kW/.test(r)) return "Hibrit elektrik motoru gücü kayıtlı değil; %150 mi %220 mi belirlenemedi.";
  if (/Liste fiyatı yok/i.test(r)) return "Liste fiyatı yok.";
  return r || "ÖTV dilimi belirlenemedi.";
}

/** Belirsizlik nedenini sayım için gruplar. */
export function unknownReasonKey(reason: string | null | undefined): "cc" | "class" | "evKw" | "hybridKw" | "other" {
  const r = reason ?? "";
  if (/Motor hacmi bilinmiyor/i.test(r)) return "cc";
  if (/araç sınıfı için ÖTV kuralı tanımlı değil|çekişi veride yok|Koltuk sayısı veride yok/i.test(r)) return "class";
  if (/160 kW|85 kW/.test(r)) return "evKw";
  if (/100 kW/.test(r)) return "hybridKw";
  return "other";
}

/** Bir sonraki dilimin başladığı liste fiyatı (KDV ve ÖTV dahil). */
export function nextBracketStartTotal(result: OtvCalcResult): number | null {
  if (result.totalAtCap == null || result.jumpOnCross == null) return null;
  return result.totalAtCap + result.jumpOnCross;
}

const PERCENT = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });

/** 0.0064 → "%0,6" */
export function formatPct(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return PERCENT.format(value);
}

/** Alt dilime inince müşterinin kazancının liste fiyatına oranı (0.199 = %19,9). */
export function savingPct(result: OtvCalcResult): number | null {
  if (result.totalAtPrevious == null || result.differenceToPreviousTotal == null) return null;
  const total = result.totalAtPrevious + result.differenceToPreviousTotal;
  return total > 0 ? result.differenceToPreviousTotal / total : null;
}

/**
 * Müşteri kazancının bayinin matrah indirimine oranı: 10.645 TL indirim 613.800 TL kazanç
 * sağlıyorsa 57,7. Sıralama için; büyük olan daha iyi fırsattır.
 */
export function discountLeverage(result: OtvCalcResult | null): number | null {
  if (!result || result.differenceToPreviousTotal == null || result.differenceToPreviousBracket == null) return null;
  return result.differenceToPreviousTotal / Math.max(1, result.differenceToPreviousBracket);
}

/**
 * "Bayi matrahta 10.645 ₺ (%0,6) indirim yaparsa ÖTV %55 yerine %25 olur; fiyat 2.475.000 ₺
 * olur, müşteri 613.800 ₺ (%19,9) az öder." Alt dilim yoksa null.
 */
export function lowerOpportunityText(result: OtvCalcResult): string | null {
  if (
    result.status !== "OK" ||
    result.differenceToPreviousBracket == null ||
    result.previousOtvRate == null ||
    result.totalAtPrevious == null ||
    result.differenceToPreviousTotal == null
  ) {
    return null;
  }
  return (
    `Bayi matrahta ${formatTry(result.differenceToPreviousBracket)} (${formatPct(result.discountToPreviousPct)}) indirim yaparsa ` +
    `ÖTV ${formatRate(result.detectedOtvRate)} yerine ${formatRate(result.previousOtvRate)} olur; fiyat ${formatTry(result.totalAtPrevious)} olur, ` +
    `müşteri ${formatTry(result.differenceToPreviousTotal)} (${formatPct(savingPct(result))}) az öder.`
  );
}

/** "Üst dilime 27.000 ₺ kaldı; %1,1 zamla geçer. Geçerse ÖTV %90 olur ve fiyat en az 132.000 ₺ artar." */
export function upperRiskText(result: OtvCalcResult): string | null {
  if (result.status !== "OK" || result.differenceToNextTotal == null || result.nextOtvRate == null) return null;
  return (
    `Üst dilime ${formatTry(result.differenceToNextTotal)} kaldı; ${formatPct(result.increaseToNextPct)} zamla geçer. ` +
    `Geçerse ÖTV ${formatRate(result.nextOtvRate)} olur ve fiyat en az ${formatTry(result.jumpOnCross)} artar.`
  );
}

export type BandTone = "warn" | "info" | "plain";

/**
 * Aracın dilim durumu için tek satırlık açıklama (mobil kart). Zam senaryosuyla üst dilime
 * çıkanlar ve dilim boşluğundakiler uyarı, bayi indirim payıyla alt dilime inenler bilgi tonunda.
 */
export function bandSummary(result: OtvCalcResult | null, scenario: OtvScenario): { text: string; tone: BandTone } {
  if (!result) return { text: "Liste fiyatı yok; ÖTV hesaplanamadı.", tone: "plain" };
  if (result.status !== "OK") return { text: shortUnknownReason(result.unknownReason), tone: "plain" };
  const rate = formatRate(result.detectedOtvRate);
  if (result.inGap) {
    return {
      text: `Dilim sınırında: fiyat ${rate} diliminin tavanını ${formatTry(result.extraOverCap)} aşıyor`,
      tone: "warn",
    };
  }

  const flags = scenarioFlags(result, scenario);
  const parts: string[] = [];
  if (flags.upper && result.differenceToNextTotal != null) {
    parts.push(
      `Üst dilime ${formatTry(result.differenceToNextTotal)} kaldı (${formatPct(result.increaseToNextPct)} zam) · sonra ${formatRate(result.nextOtvRate)}`,
    );
  }
  if (flags.lower && result.differenceToPreviousTotal != null) {
    parts.push(
      `Matrahta ${formatPct(result.discountToPreviousPct)} indirimle ÖTV ${formatRate(result.previousOtvRate)}; müşteri ${formatTry(result.differenceToPreviousTotal)} az öder`,
    );
  }
  if (parts.length) return { text: parts.join(" · "), tone: flags.upper ? "warn" : "info" };

  if (result.differenceToNextTotal != null && result.nextOtvRate != null) {
    return {
      text: `Üst dilime ${formatTry(result.differenceToNextTotal)} · sonraki dilim ${formatRate(result.nextOtvRate)}`,
      tone: "plain",
    };
  }
  return { text: "En üst dilimde", tone: "plain" };
}

export type BracketRow = {
  rate: number;
  /** "0 – 650.000 ₺", "650.000 – 900.000 ₺", "1.100.000 ₺ üstü" */
  matrah: string;
  /** Liste fiyatı karşılığı, KDV ve ÖTV dahil. */
  total: string;
};

export function bracketRows(group: OtvRuleGroup, kdvRate: number): BracketRow[] {
  const kdv = 1 + kdvRate;
  const plain = (n: number) => NUMBER.format(Math.round(n));
  let lower: number | null = null;

  return group.brackets.map((bracket) => {
    const upper = bracket.upTo;
    const factor = (1 + bracket.rate) * kdv;
    let matrah: string;
    let total: string;
    if (lower == null && upper == null) {
      matrah = "Tüm matrahlar";
      total = "Tüm fiyatlar";
    } else if (lower == null && upper != null) {
      matrah = `0 – ${formatTry(upper)}`;
      total = `0 – ${formatTry(upper * factor)}`;
    } else if (upper == null && lower != null) {
      matrah = `${formatTry(lower)} üstü`;
      total = `${formatTry(lower * factor)} ve üstü`;
    } else {
      matrah = `${plain(lower!)} – ${formatTry(upper!)}`;
      total = `${plain(lower! * factor)} – ${formatTry(upper! * factor)}`;
    }
    lower = upper;
    return { rate: bracket.rate, matrah, total };
  });
}
