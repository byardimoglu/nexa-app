import ui from "@/app/_components/panelUi.module.css";

/**
 * Kiralama taslağı ve teklifi durumlarının ekrandaki adı ve çip rengi.
 * Eşleme bütün panelde aynı: Taslak → çerçeveli, gönderildi/devam → turuncu,
 * onaylandı → koyu, reddedildi → gri, tamamlandı → mavi.
 */
export type RentalStatusTone = "draft" | "sent" | "approved" | "rejected" | "sold";

export type RentalStatusInfo = { key: string; label: string; tone: RentalStatusTone };

const RESEARCH: Record<string, Omit<RentalStatusInfo, "key">> = {
  draft: { label: "Taslak", tone: "draft" },
  in_progress: { label: "Devam ediyor", tone: "sent" },
  completed: { label: "Tamamlandı", tone: "sold" },
  converted: { label: "Teklife çevrildi", tone: "sent" },
};

const OFFER: Record<string, Omit<RentalStatusInfo, "key">> = {
  draft: { label: "Taslak", tone: "draft" },
  sent: { label: "Müşteriye gönderildi", tone: "sent" },
  approved: { label: "Onaylandı", tone: "approved" },
  rejected: { label: "Reddedildi", tone: "rejected" },
};

/** Taslak listesindeki filtre sırası. */
export const RESEARCH_STATUS_KEYS = ["draft", "in_progress", "completed", "converted"] as const;

/** Teklif listesindeki filtre ve durum düğmelerinin sırası. */
export const OFFER_STATUS_KEYS = ["draft", "sent", "approved", "rejected"] as const;

function normalizeStatus(status: unknown): string {
  return typeof status === "string" ? status.trim().toLowerCase() : "";
}

export function rentalResearchStatus(status: unknown): RentalStatusInfo {
  const key = normalizeStatus(status) || "draft";
  const known = RESEARCH[key];
  return { key, label: known?.label ?? key, tone: known?.tone ?? "draft" };
}

export function rentalOfferStatus(status: unknown): RentalStatusInfo {
  const key = normalizeStatus(status) || "draft";
  const known = OFFER[key];
  return { key, label: known?.label ?? key, tone: known?.tone ?? "draft" };
}

const TONE_CLASS: Record<RentalStatusTone, string> = {
  draft: ui.statusDraft,
  sent: ui.statusSent,
  approved: ui.statusApproved,
  rejected: ui.statusRejected,
  sold: ui.statusSold,
};

export function statusChipClass(tone: RentalStatusTone): string {
  return `${ui.status} ${TONE_CLASS[tone]}`;
}

const trNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

/** 45000 → "45.000" */
export function formatTrNumber(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return trNumber.format(Math.round(value));
}

/** Aylık kira aralığı: "37.000–45.000 ₺" ya da tek fiyatta "45.000 ₺". */
export function formatRentRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  if (typeof min !== "number" || !Number.isFinite(min)) return null;
  if (typeof max !== "number" || !Number.isFinite(max) || max === min) {
    return `${formatTrNumber(min)}\u00a0₺`;
  }
  // Bölünmez boşluk: dar sütunda "₺" tek başına alt satıra düşmesin.
  return `${formatTrNumber(min)}–${formatTrNumber(max)}\u00a0₺`;
}

export function formatDateTr(value: unknown): string {
  if (typeof value !== "string" || !value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("tr-TR");
}
