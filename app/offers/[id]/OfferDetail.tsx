"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";

import BrandLogo from "@/app/_components/BrandLogo";
import ui from "@/app/_components/panelUi.module.css";
import { MODEL_YEAR_OPTIONS } from "@/app/_components/DealerQuoteRows";
import { consultancyRateOf, formatConsultancyRate } from "@/lib/offers/calc";
import { buildVehicleGroups, parseApprovedSelection, sumGroupTotals } from "@/lib/offers/groups";
import {
  NO_ADVANTAGE_LONG,
  NO_ADVANTAGE_SHORT,
  formatPercentInput,
  hasAdvantage,
  parsePercentInput,
} from "@/lib/format/try";
import { vehicleDisplayLabel } from "@/lib/vehicles/labels";
import { getVehicleImageUrl, VEHICLE_PHOTO_PLACEHOLDER } from "@/lib/vehicles/images";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import ThemeLogo from "@/app/_components/ThemeLogo";
import styles from "./OfferDocument.module.css";

type OfferRow = Record<string, unknown>;
type DealerPriceRow = Record<string, unknown>;

type OfferDetailApi =
  | {
      ok: true;
      offer: OfferRow;
      customer: OfferRow | null;
      vehicle: OfferRow | null;
      offerDealerPrices: DealerPriceRow[];
      /** Every vehicle the dealer rows point at, not just the header one. */
      vehicles?: OfferRow[];
      dealers: OfferRow[];
    }
  | { ok: false; error: string };

/**
 * One dealer price line. The vehicle lives on the row, so an offer can put an
 * OPEL COMBO and a CITROEN BERLINGO side by side, each quoted by several
 * dealers.
 */
type DealerFormRow = {
  key: string;
  dealer_id: string;
  id?: string;
  vehicle_id: string;
  model_year: string;
  vehicle_count: string;
  reference_price: string;
  cash_price: string;
  credit_price: string;
  credit_amount: string;
  credit_term_months: string;
  credit_interest_rate: string;
  note: string;
  is_selected: boolean;
};

let formRowKeySeq = 0;
function nextFormRowKey(): string {
  formRowKeySeq += 1;
  return `offer-row-${formRowKeySeq}`;
}

function pickRowComparablePrice(row: DealerFormRow): number | null {
  const cashRaw = row.cash_price.trim();
  const creditRaw = row.credit_price.trim();

  if (cashRaw) {
    const cash = parseTryCurrencyInput(cashRaw);
    if (typeof cash === "number" && Number.isFinite(cash)) return cash;
  }

  if (creditRaw) {
    const credit = parseTryCurrencyInput(creditRaw);
    if (typeof credit === "number" && Number.isFinite(credit)) return credit;
  }

  return null;
}

/** Groups the edited rows exactly the way the saved offer is grouped. */
function groupFormRows(rows: DealerFormRow[], consultancyRate?: number) {
  return buildVehicleGroups(
    rows.map((row) => ({
      item: row,
      vehicleId: row.vehicle_id,
      price: pickRowComparablePrice(row),
      vehicleCount: Number(digitsOnly(row.vehicle_count)) || 1,
      referencePrice: parseTryCurrencyInput(row.reference_price),
      modelYear: row.model_year,
    })),
    { consultancyRate },
  );
}

/**
 * Marks the cheapest dealer of EVERY vehicle as the recommended one — an offer
 * covering three cars recommends three dealers, one per car.
 */
function autoSelectBestDealerRow(rows: DealerFormRow[]): DealerFormRow[] {
  const bestKeys = new Set(
    groupFormRows(rows)
      .map((group) => group.best?.item.key)
      .filter((key): key is string => Boolean(key)),
  );

  const alreadyOk = rows.every((r) => r.is_selected === bestKeys.has(r.key));
  if (alreadyOk) return rows;

  return rows.map((r) => ({ ...r, is_selected: bestKeys.has(r.key) }));
}

function toIsoDateInput(value: unknown): string {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw) return "";
  // Accept "YYYY-MM-DD" or timestamps like "YYYY-MM-DDTHH:mm:ss...".
  const head = raw.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : "";
}

function firstEmailFromCustomer(customer: unknown): string {
  if (!customer || typeof customer !== "object") return "";
  const c = customer as Record<string, unknown>;
  const keys = ["email", "e_mail", "mail", "email_address", "contact_email", "customer_email"];
  for (const k of keys) {
    const v = c[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTryCurrencyInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)}\u00a0₺`;
}

function parseTryCurrencyInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function toNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

const trInteger = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

/** 1612000 -> "1.612.000 ₺" (taslaklardaki yazım). */
function formatMoney(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${trInteger.format(Math.round(value))} ₺`;
}

/** 1612000 -> "1.612.000"; belge tablolarında birim başlıkta "(₺)" olarak yazılır. */
function formatNumber(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return trInteger.format(Math.round(value));
}

/** Düzenleme alanındaki "1.612.000₺" metnini belge tablosu için sayıya çevirir. */
function formatInputMoney(value: string): string {
  const n = parseTryCurrencyInput(value);
  return typeof n === "number" ? formatNumber(n) : "—";
}

/** "500.000 ₺ · 12 ay · %0" — kredi tutarı, vade ve faiz tek hücrede. */
function creditTermsText(row: DealerFormRow): string {
  const amount = parseTryCurrencyInput(row.credit_amount);
  const parts = [
    typeof amount === "number" ? formatMoney(amount) : "",
    row.credit_term_months ? `${row.credit_term_months} ay` : "",
    row.credit_interest_rate.trim(),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

/**
 * "Öz Yıldız Nakliyat" -> "Oz_Yildiz_Nakliyat", for use in a file name.
 *
 * ö ü ç ş ğ all decompose under NFD, so stripping the combining marks
 * transliterates them. Dotless ı does not: it is its own letter with nothing to
 * strip, so it fell through to the non-alphanumeric rule and became "_". That split
 * "Yıldız" into "Y_ld_z" and, since only the first two tokens are kept, a customer
 * named Öz Yıldız ended up with "Oz_Y" on the PDF. Map the Turkish-specific
 * letters first, then let NFD handle the rest.
 */
function toSafeAsciiSlug(value: string): string {
  return (value || "")
    .trim()
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatTimestampForFilename(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}${pad2(date.getHours())}${pad2(
    date.getMinutes(),
  )}`;
}

function titleCaseToken(token: string): string {
  if (!token) return "";
  return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
}

function takeUpToTokens(slug: string, maxTokens: number): string {
  const parts = slug.split("_").filter(Boolean);
  const normalized = parts.slice(0, maxTokens).map(titleCaseToken).join("_");
  return normalized;
}

function customerSlugForFilename(input: {
  customer: unknown;
  customerNameFallback: string;
}): string {
  const c = input.customer && typeof input.customer === "object" ? (input.customer as Record<string, unknown>) : null;

  const customerType = c && typeof c.type === "string" ? c.type : "";

  const firstName = c && typeof c.first_name === "string" ? c.first_name : "";
  const lastName = c && typeof c.last_name === "string" ? c.last_name : "";
  const middleName =
    (c && typeof (c as any).middle_name === "string" ? ((c as any).middle_name as string) : "") ||
    (c && typeof (c as any).second_name === "string" ? ((c as any).second_name as string) : "") ||
    (c && typeof (c as any).second_first_name === "string" ? ((c as any).second_first_name as string) : "");
  const hasPersonParts = Boolean(firstName.trim()) && Boolean(lastName.trim());

  const companyName =
    (c && typeof c.company_name === "string" ? c.company_name : "") ||
    (c && typeof c.customer_name === "string" ? c.customer_name : "");
  const hasCompany = Boolean(companyName.trim());

  // Explicit rules by customer type.
  if (customerType === "corporate") {
    const slug = toSafeAsciiSlug(companyName || input.customerNameFallback);
    return takeUpToTokens(slug, 2) || "Musteri";
  }

  if (customerType === "individual") {
    if (hasPersonParts) {
      const slug = toSafeAsciiSlug(`${firstName} ${lastName}`);
      return takeUpToTokens(slug, 2) || "Musteri";
    }

    const fallbackSlug = toSafeAsciiSlug(input.customerNameFallback);
    const parts = fallbackSlug.split("_").filter(Boolean);
    if (parts.length >= 2) {
      return [parts[0], parts[parts.length - 1]].map(titleCaseToken).join("_") || "Musteri";
    }
    return (parts[0] ? titleCaseToken(parts[0]) : "Musteri");
  }

  // No explicit type: best-effort fallbacks.
  if (hasPersonParts) {
    const slug = toSafeAsciiSlug(`${firstName} ${lastName}`);
    return takeUpToTokens(slug, 2) || "Musteri";
  }

  if (hasCompany) {
    const slug = toSafeAsciiSlug(companyName);
    return takeUpToTokens(slug, 2) || "Musteri";
  }

  // Fallback heuristics based on display name: if it looks like multiple words,
  // treat as person by taking first + last; otherwise take the first token.
  const fallbackSlug = toSafeAsciiSlug(input.customerNameFallback);
  const parts = fallbackSlug.split("_").filter(Boolean);
  if (parts.length >= 2) {
    return [parts[0], parts[parts.length - 1]].map(titleCaseToken).join("_") || "Musteri";
  }
  return (parts[0] ? titleCaseToken(parts[0]) : "Musteri");
}

function vehicleSlugForFilename(input: {
  vehicleModel: string;
  vehicleBrand: string;
  vehicleLabel: string;
}): string {
  const base = input.vehicleModel || input.vehicleBrand || input.vehicleLabel;
  const slug = toSafeAsciiSlug(base);
  return takeUpToTokens(slug, 2) || "Arac";
}

function ensurePdfBaseName(value: string | undefined, createdAt?: Date): string {
  const normalized = (value || "").trim();
  if (normalized) return normalized;
  const ts = formatTimestampForFilename(createdAt ?? new Date());
  return `Teklif_${ts}`;
}

function pickFirst(row: unknown, keys: string[]): string {
  for (const k of keys) {
    const v = getString(row, k);
    if (v) return v;
  }
  return "";
}

function getScalarString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return "";
}

function pickFirstScalar(row: unknown, keys: string[]): string {
  for (const k of keys) {
    const v = getScalarString(row, k);
    if (v) return v;
  }
  return "";
}

function customerDisplayName(customer: unknown): string {
  const company = pickFirst(customer, ["company_name", "customer_name", "title", "name"]);
  if (company) return company;

  const first = pickFirst(customer, ["first_name"]);
  const last = pickFirst(customer, ["last_name"]);
  const full = [first, last].filter(Boolean).join(" ").trim();
  return full;
}

/** Durum çipi: bütün panel sayfalarında aynı anlam, aynı görünüm. */
function statusChipClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "draft") return ui.statusDraft;
  if (s === "sent") return ui.statusSent;
  if (s === "approved") return ui.statusApproved;
  if (s === "rejected") return ui.statusRejected;
  if (s === "sold") return ui.statusSold;
  return ui.statusDraft;
}

function statusLabel(status: string): string {
  const s = status.toLowerCase();
  if (s === "draft") return "Taslak";
  if (s === "sent") return "Müşteriye gönderildi";
  if (s === "approved") return "Onaylandı";
  if (s === "rejected") return "Reddedildi";
  if (s === "sold") return "Satıldı";
  return status || "-";
}

/** Durum seçenekleri: eskiden açılır listede olanların aynısı. */
const STATUS_OPTIONS: ReadonlyArray<readonly [value: string, label: string]> = [
  ["draft", "Taslak"],
  ["sent", "Müşteriye gönderildi"],
  ["approved", "Onaylandı"],
  ["rejected", "Reddedildi"],
];

export function OfferDetail(
  {
    id,
    printMode = "page",
    autoPrint = false,
    onePage = false,
    onOfferUpdated,
  }: {
    id: string;
    printMode?: "modal" | "page";
    autoPrint?: boolean;
    onePage?: boolean;
    onOfferUpdated?: (offer: OfferRow) => void;
  }
) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: OfferDetailApi & { ok: true } }
  >({ status: "loading" });

  const [formRows, setFormRows] = useState<DealerFormRow[] | null>(null);
  const userTouchedSelectionRef = useRef(false);
  const [saveState, setSaveState] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved"; at: number }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [offerDateInput, setOfferDateInput] = useState("");
  const [offerDateSave, setOfferDateSave] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved"; at: number }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [statusUpdate, setStatusUpdate] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  // Müşterinin gerçekten aldığı araç adetleri (araç id -> adet metni).
  // hasStoredApproval false iken hiç seçim kaydedilmemiştir: teklifin tamamı
  // alınmış sayılır ve alanlar teklifteki adetlerle dolu gelir.
  const [approvedCounts, setApprovedCounts] = useState<Record<string, string>>({});
  const [hasStoredApproval, setHasStoredApproval] = useState(false);
  const [approvedSave, setApprovedSave] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved"; at: number }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [consultancyOverride, setConsultancyOverride] = useState<string>("");
  const [consultancyOverrideSave, setConsultancyOverrideSave] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved"; at: number }
    | { status: "error"; message: string }
  >({ status: "idle" });

  // "Elle gir" seçilince ücret kutusu, henüz bir tutar yazılmamış olsa da açık kalır.
  const [feeManualOpen, setFeeManualOpen] = useState(false);

  const consultancyInputRef = useRef<HTMLInputElement | null>(null);
  const autoPrintDoneRef = useRef(false);
  const docRef = useRef<HTMLDivElement | null>(null);

  const [emailState, setEmailState] = useState<
    | { status: "idle" }
    | { status: "sending" }
    | { status: "sent" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  /**
   * "Hasan_Kaya_Combo_202609080008" for one car,
   * "Hasan_Kaya_Arac_Arastirmasi_202609080008" for several.
   *
   * A multi-vehicle offer has no single model to name it after: the header vehicle
   * is just whichever group sorted first, so naming the file after it would label a
   * Combo/Berlingo comparison as a Combo. Those documents are a comparison, so the
   * file says so.
   */
  function buildPdfBaseName(input: {
    customerName: string;
    vehicleModel: string;
    multiVehicle: boolean;
    createdAt: Date;
  }): string {
    const prefix = customerSlugForFilename({ customer, customerNameFallback: input.customerName });
    const subject = input.multiVehicle
      ? "Arac_Arastirmasi"
      : vehicleSlugForFilename({
          vehicleModel: input.vehicleModel,
          vehicleBrand,
          vehicleLabel,
        });
    const ts = formatTimestampForFilename(input.createdAt);
    return `${prefix}_${subject}_${ts}`;
  }

  async function preparePrint(pdfBaseName?: string): Promise<() => void> {
    const root = document.documentElement;
    const previousTitle = document.title;
    const resolvedPdfBaseName = ensurePdfBaseName(pdfBaseName);

    document.title = resolvedPdfBaseName;

    if (!onePage) {
      const cleanup = () => {
        document.title = previousTitle;
      };
      window.addEventListener("afterprint", cleanup, { once: true });
      return cleanup;
    }

    root.classList.add("nexa-print-layout");

    const timeoutId = window.setTimeout(() => {
      root.style.removeProperty("--nexa-print-scale");
      root.classList.remove("nexa-print-layout");
      document.title = previousTitle;
    }, 30_000);

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      root.style.removeProperty("--nexa-print-scale");
      root.classList.remove("nexa-print-layout");
      document.title = previousTitle;
    };

    // Let layout settle into the print-like layout.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

    function measureMm(mm: number) {
      const probe = document.createElement("div");
      probe.style.position = "absolute";
      probe.style.left = "-10000px";
      probe.style.top = "0";
      probe.style.width = `${mm}mm`;
      probe.style.height = `${mm}mm`;
      document.body.appendChild(probe);
      const px = probe.getBoundingClientRect().height;
      document.body.removeChild(probe);
      return px;
    }

    // A4 page size in px (based on CSS mm -> px mapping).
    const pageProbe = document.createElement("div");
    pageProbe.style.position = "absolute";
    pageProbe.style.left = "-10000px";
    pageProbe.style.top = "0";
    pageProbe.style.width = "210mm";
    pageProbe.style.height = "297mm";
    document.body.appendChild(pageProbe);
    const pageRect = pageProbe.getBoundingClientRect();
    document.body.removeChild(pageProbe);

    const marginMm = 10;
    const marginPx = measureMm(marginMm);
    const printableWidth = Math.max(1, pageRect.width - marginPx * 2);
    const printableHeight = Math.max(1, pageRect.height - marginPx * 2);

    const docEl = docRef.current;
    if (!docEl) {
      root.style.setProperty("--nexa-print-scale", "1");
      return cleanup;
    }

    const docRect = docEl.getBoundingClientRect();
    const availableHeight = Math.max(1, printableHeight);
    const sx = printableWidth / Math.max(1, docRect.width);
    const sy = availableHeight / Math.max(1, docRect.height);
    const scale = Math.max(0.5, Math.min(1, sx, sy));
    root.style.setProperty("--nexa-print-scale", String(scale));

    // Clean up after print even if the user cancels.
    window.addEventListener("afterprint", cleanup, { once: true });
    return cleanup;
  }

  async function renderOfferPdfBase64(fileBaseName: string): Promise<{ base64: string; fileName: string }> {
    const el = docRef.current;
    if (!el) throw new Error("Teklif dokümanı bulunamadı");
    const safeFileBaseName = ensurePdfBaseName(fileBaseName);

    // html2canvas ekrandaki hâli fotoğraflar; yakalama sırasında düzenleme
    // kutularını gizleyip yerlerine basılı metni koyuyoruz.
    el.classList.add(styles.capturing);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    let canvas: HTMLCanvasElement;
    try {
      canvas = await html2canvas(el, {
        backgroundColor: "#ffffff",
        scale: 1.6,
        useCORS: true,
        logging: false,
        windowWidth: document.documentElement.clientWidth,
        windowHeight: document.documentElement.clientHeight,
      });
    } finally {
      el.classList.remove(styles.capturing);
    }

    const imgData = canvas.toDataURL("image/jpeg", 0.86);
    const pdf = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 10;
    const maxWidth = pageWidth - margin * 2;
    const maxHeight = pageHeight - margin * 2;

    // Fit the captured image into a single page.
    const imgWidthPx = canvas.width;
    const imgHeightPx = canvas.height;
    const ratio = Math.min(maxWidth / imgWidthPx, maxHeight / imgHeightPx);
    const w = imgWidthPx * ratio;
    const h = imgHeightPx * ratio;

    pdf.addImage(imgData, "JPEG", margin, margin, w, h, undefined, "FAST");
    const blob = pdf.output("blob");
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("PDF okunamadı"));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(blob);
    });

    return { base64, fileName: `${safeFileBaseName}.pdf` };
  }

  async function waitForPrintTitlePropagation() {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }

  async function onSendEmail() {
    try {
      if (state.status !== "success") return;
      setEmailState({ status: "sending" });

      const suggestedTo = firstEmailFromCustomer(state.data.customer);
      const to = window.prompt("Gönderilecek e-posta adresi", suggestedTo);
      if (!to) {
        setEmailState({ status: "idle" });
        return;
      }

      const { base64, fileName } = await renderOfferPdfBase64(pdfBaseName);
      const res = await fetch(`/api/offers/${id}/send-email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to, pdfBase64: base64, fileName }),
      });
      const json = (await res.json().catch(() => null)) as any;
      if (!json || json.ok === false) {
        throw new Error(typeof json?.error === "string" ? json.error : "E-posta gönderilemedi");
      }
      setEmailState({ status: "sent" });
      window.setTimeout(() => setEmailState({ status: "idle" }), 4000);
    } catch (error) {
      setEmailState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  const fetchDetail = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetch(`/api/offers/${id}`, {
        cache: "no-store",
        signal,
      });
      const json = (await res.json().catch(() => null)) as OfferDetailApi | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      return json;
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();

    async function run() {
      try {
        const json = await fetchDetail(controller.signal);
        setState({ status: "success", data: json });
      } catch (error) {
        // Bileşen kapanınca/yeniden bağlanınca iptal edilen istek hata sayılmaz.
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    void run();
    return () => controller.abort();
  }, [fetchDetail]);

  useEffect(() => {
    if (!autoPrint) return;
    if (state.status !== "success") return;

    if (autoPrintDoneRef.current) return;
    autoPrintDoneRef.current = true;

    let cancelled = false;
    async function run() {
      try {
        await (document as any).fonts?.ready;
      } catch {
        // ignore
      }
      if (cancelled) return;

      // Wait a couple of frames so the success UI + images layout.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (cancelled) return;

      const cleanup = await preparePrint(pdfBaseName);
      if (cancelled) {
        cleanup();
        return;
      }
      await waitForPrintTitlePropagation();
      if (cancelled) {
        cleanup();
        return;
      }
      window.print();
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [autoPrint, onePage, state.status]);

  useEffect(() => {
    if (state.status !== "success") return;

    const overrideFromOffer = toNumber((state.data.offer as any).consultancy_total_override);
    setConsultancyOverride(
      typeof overrideFromOffer === "number" ? formatTryCurrencyInput(String(overrideFromOffer)) : "",
    );
    setConsultancyOverrideSave({ status: "idle" });

    const headerVehicleId = getString(state.data.offer, "vehicle_id");

    // Başlıktaki adet/referans yalnızca teklifte tek araç varken satırlara
    // devredilebilir. Çok araçlı teklifte tek referansı bütün araçlara yaymak,
    // farklı araçları aynı fiyatla kıyaslayıp negatif avantaj üretir.
    const rowVehicleIds = new Set(
      (state.data.offerDealerPrices ?? [])
        .map((p) => getString(p, "vehicle_id") || headerVehicleId)
        .filter(Boolean),
    );
    const canInheritHeader = rowVehicleIds.size <= 1;

    const headerVehicleCount = canInheritHeader
      ? toNumber((state.data.offer as any).vehicle_count)
      : undefined;
    const headerReference = canInheritHeader
      ? toNumber((state.data.offer as any).customer_price)
      : undefined;

    const nextRows = [...(state.data.offerDealerPrices ?? [])]
      .map((p): DealerFormRow | null => {
        const dealerId = typeof p.dealer_id === "string" ? p.dealer_id : "";
        if (!dealerId) return null;
        const existingId = typeof p.id === "string" ? p.id : undefined;
        const legacyDealerPriceNumber = toNumber((p as any).dealer_price);
        const cashPriceNumber = toNumber((p as any).cash_price) ?? legacyDealerPriceNumber;
        const creditPriceNumber = toNumber((p as any).credit_price);
        const creditAmountNumber = toNumber((p as any).credit_amount);
        const creditTermMonthsNumber = toNumber((p as any).credit_term_months);
        const creditInterestRateNumber = toNumber((p as any).credit_interest_rate);
        const modelYearNumber = toNumber((p as any).model_year);
        // Rows saved before the per-row vehicle existed fall back to the header.
        const vehicleCountNumber = toNumber((p as any).vehicle_count) ?? headerVehicleCount;
        const referenceNumber = toNumber((p as any).reference_price) ?? headerReference;
        const note = getString(p, "note");

        const cashPrice = typeof cashPriceNumber === "number" ? formatTryCurrencyInput(String(cashPriceNumber)) : "";
        const creditPrice = typeof creditPriceNumber === "number" ? formatTryCurrencyInput(String(creditPriceNumber)) : "";
        const creditAmount = typeof creditAmountNumber === "number" ? formatTryCurrencyInput(String(creditAmountNumber)) : "";
        const creditTermMonths = typeof creditTermMonthsNumber === "number" ? String(Math.trunc(creditTermMonthsNumber)) : "";
        const creditInterestRate = typeof creditInterestRateNumber === "number" ? formatPercentInput(String(creditInterestRateNumber)) : "";
        const isSelected = Boolean(p.is_selected);
        return {
          key: nextFormRowKey(),
          dealer_id: dealerId,
          id: existingId,
          vehicle_id: getString(p, "vehicle_id") || headerVehicleId,
          model_year: typeof modelYearNumber === "number" ? String(Math.trunc(modelYearNumber)) : "",
          vehicle_count: typeof vehicleCountNumber === "number" ? String(Math.trunc(vehicleCountNumber)) : "1",
          reference_price: typeof referenceNumber === "number" ? formatTryCurrencyInput(String(referenceNumber)) : "",
          cash_price: cashPrice,
          credit_price: creditPrice,
          credit_amount: creditAmount,
          credit_term_months: creditTermMonths,
          credit_interest_rate: creditInterestRate,
          note,
          is_selected: isSelected,
        };
      })
      .filter((x): x is DealerFormRow => x !== null);

    setFormRows(userTouchedSelectionRef.current ? nextRows : autoSelectBestDealerRow(nextRows));
    setSaveState({ status: "idle" });

    const nextOfferDate = toIsoDateInput((state.data.offer as any).offer_date ?? (state.data.offer as any).created_at);
    setOfferDateInput(nextOfferDate);
    setOfferDateSave({ status: "idle" });

    const storedApproval = parseApprovedSelection((state.data.offer as any).approved_vehicles);
    setHasStoredApproval(storedApproval !== null);
    setApprovedCounts(
      storedApproval === null
        ? {}
        : Object.fromEntries(storedApproval.map((entry) => [entry.vehicle_id, String(entry.count)])),
    );
    setApprovedSave({ status: "idle" });
  }, [state]);

  // Teklif, taslaktan gelen kendi danışmanlık oranıyla hesaplanır (oransız eski teklifler %20).
  const consultancyRate = state.status === "success" ? consultancyRateOf(state.data.offer) : undefined;
  const rateText = formatConsultancyRate(consultancyRateOf(state.status === "success" ? state.data.offer : null));

  // Rows are grouped per vehicle: prices are only comparable inside one car.
  const vehicleGroups = useMemo(
    () => groupFormRows(formRows ?? [], consultancyRate),
    [formRows, consultancyRate],
  );

  const computed = useMemo(() => {
    if (state.status !== "success") return null;

    const typedOverride = parseTryCurrencyInput(consultancyOverride);
    const consultancyTotalOverride =
      typeof typedOverride === "number"
        ? typedOverride
        : (toNumber((state.data.offer as any).consultancy_total_override) ?? null);

    return sumGroupTotals(vehicleGroups, consultancyTotalOverride);
  }, [state, consultancyOverride, vehicleGroups]);

  if (state.status === "loading") {
    return (
      <div className={`${ui.page} ${styles.root}${printMode === "modal" ? ` ${styles.inModal}` : ""}`}>
        <p className={ui.note}>Teklif yükleniyor…</p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className={`${ui.page} ${styles.root}${printMode === "modal" ? ` ${styles.inModal}` : ""}`}>
        <p className={ui.errorText}>{state.message}</p>
      </div>
    );
  }

  const { offer, offerDealerPrices, customer, vehicle } = state.data;
  const offerNo = String(offer.offer_no ?? "");
  const status = String(offer.status ?? "");
  const vehicleCount = toNumber(offer.vehicle_count);
  const createdAt = formatDate(offer.offer_date ?? offer.created_at ?? offer.date);

  const customerName = customerDisplayName(customer) || String(offer.customer_id ?? "-");
  const customerTaxOrId = pickFirst(customer, ["tax_number", "tax_no", "tckn", "identity_no", "vat_no"]);
  const customerTaxOffice = pickFirst(customer, ["tax_office", "tax_district", "vergi_dairesi"]);

  const vehicleBrand = pickFirst(vehicle, ["brand", "make"]);
  const vehicleModel = pickFirst(vehicle, ["model", "vehicle_model"]);
  const vehiclePackage = pickFirst(vehicle, ["package_name", "package", "donanim", "trim", "version"]);
  const vehiclePower = pickFirst(vehicle, ["engine_power", "power"]);
  const vehicleColor = pickFirst(vehicle, ["color", "renk"]);
  const vehicleYear =
    pickFirstScalar(offer, ["model_year"]) ||
    pickFirstScalar(vehicle, ["model_year"]) ||
    pickFirstScalar(vehicle, ["registration_year"]) ||
    pickFirstScalar(vehicle, ["year"]);
  const vehicleNameFallback = pickFirst(vehicle, ["vehicle_name", "name"]);
  const vehicleLabel =
    [vehicleBrand, vehicleModel, vehiclePackage, vehiclePower].filter(Boolean).join(" ") ||
    vehicleNameFallback ||
    String(offer.vehicle_id ?? "-");
  const vehicleImageUrl = vehicle ? getVehicleImageUrl(vehicle) : "";

  // Rows point at their own vehicle; keep every one of them at hand.
  const vehiclesById = new Map<string, OfferRow>();
  for (const v of state.data.vehicles ?? []) {
    const vid = getString(v, "id");
    if (vid) vehiclesById.set(vid, v);
  }
  if (vehicle) {
    const vid = getString(vehicle, "id");
    if (vid && !vehiclesById.has(vid)) vehiclesById.set(vid, vehicle);
  }

  function groupVehicleRow(vehicleId: string): OfferRow | null {
    const found = vehicleId ? vehiclesById.get(vehicleId) ?? null : null;
    if (found) return found;
    // Satırında araç taşımayan eski tek araçlı teklifler başlıktakine düşer.
    return vehicleGroups.length <= 1 ? vehicle : null;
  }

  function groupVehicleLabel(vehicleId: string): string {
    const v = groupVehicleRow(vehicleId);
    return v ? vehicleDisplayLabel(v, vehicleId) : vehicleLabel || "-";
  }

  function groupVehicleBrand(vehicleId: string): string {
    const v = groupVehicleRow(vehicleId);
    return v ? pickFirst(v, ["brand", "make"]) : vehicleBrand;
  }

  /**
   * Model year for a vehicle, preferring the year the user actually picked on the
   * quote rows over the catalog year of the vehicle record. Both the per-vehicle
   * card and the comparison column read this, so the two cannot drift apart.
   */
  function groupVehicleYear(vehicleId: string): string {
    const group = vehicleGroups.find((g) => g.vehicleId === vehicleId);
    if (group?.modelYear !== null && group?.modelYear !== undefined) return String(group.modelYear);
    const v = groupVehicleRow(vehicleId);
    return (
      pickFirstScalar(v, ["model_year"]) ||
      pickFirstScalar(v, ["registration_year"]) ||
      pickFirstScalar(v, ["year"]) ||
      // Eski tekliflerde model yılı kaynak taslaktan gelir.
      vehicleYear
    );
  }

  /** Updates one edited row. */
  function patchRow(key: string, changes: Partial<DealerFormRow>) {
    setFormRows((prev) => {
      if (!prev) return prev;
      const updated = prev.map((p) => (p.key === key ? { ...p, ...changes } : p));
      return userTouchedSelectionRef.current ? updated : autoSelectBestDealerRow(updated);
    });
  }

  /** Count and reference price belong to the vehicle, so every row of it moves together. */
  function patchGroup(vehicleId: string, changes: Partial<DealerFormRow>) {
    setFormRows((prev) => {
      if (!prev) return prev;
      const updated = prev.map((p) => (p.vehicle_id === vehicleId ? { ...p, ...changes } : p));
      return userTouchedSelectionRef.current ? updated : autoSelectBestDealerRow(updated);
    });
  }

  const isMultiVehicle = vehicleGroups.length > 1;

  // Onay panelinin satırları. Adet alanı teklifteki adetle sınırlıdır; müşteri
  // daha fazlasını alıyorsa bu bir teklif değişikliğidir, kısmi onay değil.
  const approvedRows = vehicleGroups.map((group) => {
    const offered = group.vehicleCount;
    const stored = approvedCounts[group.vehicleId];
    const text = stored !== undefined ? stored : hasStoredApproval ? "0" : String(offered);

    const digits = text.replace(/[^0-9]/g, "");
    const parsed = digits ? Number(digits) : 0;
    const count = Number.isFinite(parsed) ? Math.max(0, Math.min(offered, Math.trunc(parsed))) : 0;

    return {
      vehicleId: group.vehicleId,
      label: groupVehicleLabel(group.vehicleId),
      offered,
      text,
      count,
      advantage: (group.calc.vehicleAdvantage ?? 0) * count,
      consultancy: (group.calc.consultancyPerVehicle ?? 0) * count,
      consultancyPerVehicle: group.calc.consultancyPerVehicle ?? 0,
    };
  });

  const approvedVehicleTotal = approvedRows.reduce((sum, r) => sum + r.count, 0);
  const approvedConsultancyTotal = approvedRows.reduce((sum, r) => sum + r.consultancy, 0);
  const approvedAdvantageTotal = approvedRows.reduce((sum, r) => sum + r.advantage, 0);

  // Referans fiyatın altında teklif yoksa avantaj negatif çıkar; belge o zaman
  // eksi rakam değil, avantaj oluşmadığını yazar.
  const offerHasAdvantage = hasAdvantage(computed?.totalAdvantage);

  // Always derived here, never taken from the ?title= URL parameter. That parameter
  // exists only to seed the tab title server-side; letting it decide the file name
  // meant a tab opened before a naming change kept printing the old name forever,
  // even after a reload — which is exactly how a multi-vehicle offer kept saving
  // itself as "Clio".
  const pdfBaseName = ensurePdfBaseName(
    buildPdfBaseName({
    customerName,
    vehicleModel: vehicleModel || vehicleBrand || vehicleLabel,
    multiVehicle: isMultiVehicle,
    createdAt: (() => {
      const raw = offer.created_at ?? offer.offer_date ?? offer.date;
      const d = typeof raw === "string" ? new Date(raw) : new Date();
      return Number.isNaN(d.getTime()) ? new Date() : d;
    })(),
  }));

  void offerDealerPrices;

  async function onSaveOfferDate(nextValue: string) {
    setOfferDateSave({ status: "saving" });
    try {
      const v = (nextValue || "").trim();
      const res = await fetch(`/api/offers/${id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ offer_date: v ? v : null }),
        }
      );

      const json = (await res.json().catch(() => null)) as any;
      if (!json || json.ok === false) {
        throw new Error(typeof json?.error === "string" ? json.error : "Kaydedilemedi");
      }

      const refreshed = await fetchDetail();
      setState({ status: "success", data: refreshed });
      onOfferUpdated?.(refreshed.offer);
      setOfferDateSave({ status: "saved", at: Date.now() });
      window.setTimeout(() => setOfferDateSave({ status: "idle" }), 4000);
    } catch (error) {
      setOfferDateSave({ status: "error", message: error instanceof Error ? error.message : "Unknown error" });
    }
  }

  async function onSaveConsultancyOverride(nextOverride: number | null) {
    setConsultancyOverrideSave({ status: "saving" });
    const res = await fetch(`/api/offers/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ consultancy_total_override: nextOverride }),
    });

    const json = (await res.json().catch(() => null)) as any;
    if (!json || json.ok === false) {
      throw new Error(typeof json?.error === "string" ? json.error : "Kaydedilemedi");
    }

    const refreshed = await fetchDetail();
    setState({ status: "success", data: refreshed });
    setConsultancyOverrideSave({ status: "saved", at: Date.now() });
  }

  async function onUpdateStatus(nextStatus: string) {
    const next = (nextStatus || "").trim();
    if (!next || next === status) return;
    setStatusUpdate({ status: "saving" });
    try {
      const res = await fetch(`/api/offers/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: true }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Invalid response");
      if (!res.ok || (json as any).ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);

      const fresh = await fetchDetail();
      setState({ status: "success", data: fresh });
      setStatusUpdate({ status: "idle" });
    } catch (error) {
      setStatusUpdate({ status: "error", message: error instanceof Error ? error.message : "Unknown error" });
    }
  }

  async function onSaveApprovedVehicles(
    selection: Array<{ vehicle_id: string; count: number }>,
  ) {
    setApprovedSave({ status: "saving" });
    try {
      const res = await fetch(`/api/offers/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approved_vehicles: selection }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: true }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (!res.ok || (json as any).ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);

      const fresh = await fetchDetail();
      setState({ status: "success", data: fresh });
      setApprovedSave({ status: "saved", at: Date.now() });
      window.setTimeout(() => setApprovedSave({ status: "idle" }), 4000);
    } catch (error) {
      setApprovedSave({
        status: "error",
        message: error instanceof Error ? error.message : "Bilinmeyen hata",
      });
    }
  }

  async function onSave() {
    if (!formRows) return;

    // Persist consultancy override together with the main save.
    // This prevents the value from reverting after dealer prices are saved and the page refreshes.
    const desiredOverride = (() => {
      const raw = consultancyOverride.trim();
      if (!raw) return null;
      const n = parseTryCurrencyInput(raw);
      if (typeof n !== "number") throw new Error("Danışmanlık ücreti geçersiz");
      return n;
    })();

    const currentOverride = toNumber((offer as any).consultancy_total_override) ?? null;
    if (desiredOverride !== currentOverride) {
      const res = await fetch(`/api/offers/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consultancy_total_override: desiredOverride }),
      });
      const json = (await res.json().catch(() => null)) as any;
      if (!json || json.ok === false) {
        throw new Error(typeof json?.error === "string" ? json.error : "Danışmanlık ücreti kaydedilemedi");
      }
    }

    const items = formRows.map((r) => {
      const cashRaw = r.cash_price.trim();
      const creditRaw = r.credit_price.trim();

      const cash = cashRaw ? parseTryCurrencyInput(cashRaw) : null;
      const credit = creditRaw ? parseTryCurrencyInput(creditRaw) : null;
      const dealer_price = typeof cash === "number" ? cash : typeof credit === "number" ? credit : null;

      const credit_amount = r.credit_amount.trim() ? parseTryCurrencyInput(r.credit_amount) : null;
      const credit_term_months = r.credit_term_months.trim() ? Number(r.credit_term_months.trim()) : null;
      const credit_interest_rate = r.credit_interest_rate.trim() ? parsePercentInput(r.credit_interest_rate) : null;

      const vehicleFields = {
        vehicle_id: r.vehicle_id || null,
        model_year: r.model_year ? Number(r.model_year) : null,
        vehicle_count: Number(digitsOnly(r.vehicle_count)) || 1,
        reference_price: r.reference_price.trim() ? parseTryCurrencyInput(r.reference_price) : null,
      };

      if (!cashRaw && !creditRaw) {
        return {
          id: r.id,
          dealer_id: r.dealer_id,
          ...vehicleFields,
          dealer_price: null,
          cash_price: null,
          credit_price: null,
          credit_amount: null,
          credit_term_months: null,
          credit_interest_rate: null,
          note: r.note.trim() || null,
          is_selected: r.is_selected,
        };
      }

      if (cashRaw && typeof cash !== "number") throw new Error("Nakit fiyat sayısal olmalı.");
      if (creditRaw && typeof credit !== "number") throw new Error("Kredili fiyat sayısal olmalı.");
      if (r.credit_amount.trim() && typeof credit_amount !== "number") throw new Error("Kredi tutarı sayısal olmalı.");
      if (r.credit_term_months.trim() && (!Number.isFinite(credit_term_months as number) || (credit_term_months as number) < 1 || (credit_term_months as number) > 60)) {
        throw new Error("Vade 1-60 ay arasında olmalı.");
      }
      if (r.credit_interest_rate.trim() && (typeof credit_interest_rate !== "number" || credit_interest_rate < 0 || credit_interest_rate > 100)) {
        throw new Error("Faiz oranı 0-100 arasında olmalı.");
      }

      return {
        id: r.id,
        dealer_id: r.dealer_id,
        ...vehicleFields,
        dealer_price,
        cash_price: cash,
        credit_price: credit,
        credit_amount,
        credit_term_months,
        credit_interest_rate,
        note: r.note.trim() || null,
        is_selected: r.is_selected,
      };
    });

    if (items.some((item) => item.vehicle_count <= 0)) {
      setSaveState({ status: "error", message: "Araç adedi 1+ olmalı" });
      return;
    }

    setSaveState({ status: "saving" });
    try {
      // The offer header (vehicle, total count, reference) is derived from the
      // rows server-side, so saving the rows is the whole save.
      const res = await fetch(`/api/offers/${id}/dealer-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items }),
      });

      const json = (await res.json().catch(() => null)) as
        | { ok: true; warning?: string }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);

      const fresh = await fetchDetail();
      setState({ status: "success", data: fresh });
      // Teklif kaydedildi ama taslağa yazılamadıysa sessiz kalmasın.
      if (json.warning) {
        setSaveState({ status: "error", message: json.warning });
        return;
      }
      setSaveState({ status: "saved", at: Date.now() });
    } catch (error) {
      setSaveState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  const groupCount = vehicleGroups.length;

  // Çok araçlı tekliflerde toplam tutarı karar panelinde göstermiyoruz: müşteri
  // araçlardan yalnızca birini seçebildiği için "tümü seçilirse" toplamı yanıltıcı
  // oluyor. Araç bazındaki avantaj/danışmanlık/net karşılaştırma tablosunda duruyor.
  const hideAggregateFigures = isMultiVehicle && offerHasAdvantage;
  const dealerRowCount = formRows?.length ?? offerDealerPrices.length;
  const totalVehicleCount = computed?.totalVehicleCount ?? vehicleCount ?? 0;

  const scopeLine = [
    isMultiVehicle ? `${groupCount} araç tipi` : "",
    totalVehicleCount > 0 ? `${totalVehicleCount} adet` : "",
    dealerRowCount > 0 ? `${dealerRowCount} bayi fiyatı` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const statusValue = status || "draft";
  const docTitle = isMultiVehicle
    ? "Filo Alım Fiyat Araştırması Sonuç Raporu"
    : "Araç Alım Fiyat Araştırması Sonuç Raporu";
  const sourceResearchId = getString(offer, "source_research_id");

  // Bayi adları yalnızca panelde görünür; müşteri belgesinde "Bayi 1, 2…" yazar.
  const dealersById = new Map<string, OfferRow>();
  for (const d of state.data.dealers ?? []) {
    const did = getString(d, "id");
    if (did) dealersById.set(did, d);
  }

  function dealerRealName(dealerId: string): string {
    const d = dealersById.get(dealerId);
    if (!d) return "";
    const name = getString(d, "dealer_name");
    const city = getString(d, "city");
    if (!name) return city;
    return city ? `${name} (${city})` : name;
  }

  /** "RENAULT Duster" + "Evolution Turbo Tce" — belgedeki iki satırlı araç adı. */
  function groupVehicleParts(vehicleId: string): { name: string; sub: string } {
    const v = groupVehicleRow(vehicleId);
    const name = v ? [getString(v, "brand"), getString(v, "model")].filter(Boolean).join(" ") : "";
    if (!name) return { name: groupVehicleLabel(vehicleId), sub: "" };
    return { name, sub: getString(v, "package_name") };
  }

  // Ücret kutusu: elle girilmiş bir tutar varsa ya da kullanıcı "Elle gir"i seçtiyse açık.
  const consultancyIsManual = consultancyOverride.trim() !== "";
  const showFeeInput = consultancyIsManual || feeManualOpen;
  const autoConsultancyTotal = sumGroupTotals(vehicleGroups, null).consultancyTotal;

  const feeHint = consultancyIsManual
    ? "elle girildi · KDV hariç"
    : isMultiVehicle
      ? "araç başına ayrı · KDV hariç"
      : `${rateText} × avantaj · KDV hariç`;

  function onDownloadPdf() {
    if (printMode === "modal") {
      const url = `/offers/${id}?autoprint=1&onepage=1&title=${encodeURIComponent(pdfBaseName)}`;
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    void preparePrint(pdfBaseName).then(async (cleanup) => {
      await waitForPrintTitlePropagation();
      window.print();
      return cleanup;
    });
  }

  function onSavePrices() {
    setSaveState({ status: "idle" });
    void (async () => {
      try {
        await onSave();
      } catch (error) {
        setSaveState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    })();
  }

  function onSaveManualFee() {
    const n = parseTryCurrencyInput(consultancyOverride);
    if (typeof n !== "number") {
      setConsultancyOverrideSave({ status: "error", message: "Tutar girin" });
      return;
    }
    void (async () => {
      try {
        await onSaveConsultancyOverride(n);
      } catch (error) {
        setConsultancyOverrideSave({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    })();
  }

  function onAutoFee() {
    setFeeManualOpen(false);
    setConsultancyOverride("");
    void (async () => {
      try {
        await onSaveConsultancyOverride(null);
      } catch (error) {
        setConsultancyOverrideSave({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    })();
  }

  function setApprovedCount(vehicleId: string, next: string) {
    setApprovedCounts((prev) => ({ ...prev, [vehicleId]: next }));
    setApprovedSave({ status: "idle" });
  }

  // Durum, tarih ve ücret: onaylı teklifte "Müşteri ne aldı?" yanında, diğerlerinde tek sırada.
  const settingsSections = (
    <>
      <section className={`${ui.section} ${styles.sideSection}`} aria-labelledby="offer-status-title">
        <h2 id="offer-status-title" className={styles.h2s}>
          Durumu değiştir
        </h2>
        <div role="group" aria-label="Teklif durumu" className={styles.opts}>
          {STATUS_OPTIONS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={styles.opt}
              aria-pressed={statusValue === value}
              disabled={statusUpdate.status === "saving"}
              onClick={() => void onUpdateStatus(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className={ui.note}>
          {statusUpdate.status === "saving" ? "Kaydediliyor…" : "Seçtiğiniz durum hemen kaydedilir."}
        </span>
        {statusUpdate.status === "error" ? (
          <span className="nexa-alert is-error">{statusUpdate.message}</span>
        ) : null}
      </section>

      <section className={`${ui.section} ${styles.sideSection}`} aria-labelledby="offer-date-title">
        <h2 id="offer-date-title" className={styles.h2s}>
          Teklif tarihi
        </h2>
        <input
          className={ui.input}
          type="date"
          value={offerDateInput}
          onChange={(e) => {
            setOfferDateInput(e.target.value);
            setOfferDateSave({ status: "idle" });
          }}
          aria-label="Teklif tarihi"
          title="Teklif tarihini güncelle"
        />
        <button
          type="button"
          className={`${ui.btn} ${ui.btnSecondary}`}
          onClick={() => void onSaveOfferDate(offerDateInput)}
          disabled={offerDateSave.status === "saving"}
        >
          {offerDateSave.status === "saving" ? "Kaydediliyor…" : "Tarihi kaydet"}
        </button>
        {offerDateSave.status === "error" ? (
          <span className="nexa-alert is-error">{offerDateSave.message}</span>
        ) : offerDateSave.status === "saved" ? (
          <span className="nexa-alert is-success">Tarih kaydedildi.</span>
        ) : null}
      </section>

      <section className={`${ui.section} ${styles.sideSection}`} aria-labelledby="offer-fee-title">
        <h2 id="offer-fee-title" className={styles.h2s}>
          Danışmanlık ücreti
        </h2>
        {isMultiVehicle ? (
          <p className={ui.note}>
            Birden fazla araç bulunduğu için danışmanlık ücreti her araç için ayrı hesaplanır.
          </p>
        ) : (
          <>
            <div role="group" aria-label="Ücret hesaplama" className={styles.optStack}>
              <button
                type="button"
                className={styles.opt}
                aria-pressed={!showFeeInput}
                disabled={consultancyOverrideSave.status === "saving"}
                onClick={onAutoFee}
                title={`Otomatik hesaba dön (${rateText} × avantaj)`}
              >
                <span className={styles.optTitle}>Otomatik</span>
                <span className={styles.optSub}>
                  {rateText} × avantaj · {formatMoney(autoConsultancyTotal ?? null)}
                </span>
              </button>
              <button
                type="button"
                className={styles.opt}
                aria-pressed={showFeeInput}
                onClick={() => {
                  setFeeManualOpen(true);
                  requestAnimationFrame(() => consultancyInputRef.current?.focus());
                }}
              >
                <span className={styles.optTitle}>Elle gir</span>
                <span className={styles.optSub}>pazarlıkla değişen ücret için</span>
              </button>
            </div>
            {showFeeInput ? (
              <>
                <label className={ui.fieldLabel}>
                  Toplam ücret (₺, KDV hariç)
                  <input
                    ref={consultancyInputRef}
                    className={`${ui.input} ${styles.ctlNum}`}
                    inputMode="numeric"
                    value={consultancyOverride}
                    placeholder={
                      typeof computed?.consultancyTotal === "number"
                        ? formatTryCurrencyInput(String(Math.round(computed.consultancyTotal)))
                        : "Otomatik"
                    }
                    aria-label="Danışmanlık ücreti"
                    onChange={(e) => {
                      setConsultancyOverrideSave({ status: "idle" });
                      setConsultancyOverride(formatTryCurrencyInput(e.target.value));
                    }}
                  />
                </label>
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnSecondary}`}
                  disabled={consultancyOverrideSave.status === "saving"}
                  onClick={onSaveManualFee}
                >
                  {consultancyOverrideSave.status === "saving" ? "Kaydediliyor…" : "Ücreti kaydet"}
                </button>
              </>
            ) : null}
            {consultancyOverrideSave.status === "saved" ? (
              <span className="nexa-alert is-success">Kaydedildi</span>
            ) : null}
            {consultancyOverrideSave.status === "error" ? (
              <span className="nexa-alert is-error">{consultancyOverrideSave.message}</span>
            ) : null}
          </>
        )}
      </section>
    </>
  );

  return (
    <div className={`${ui.page} ${styles.root}${printMode === "modal" ? ` ${styles.inModal}` : ""}`}>
      <div className={`${styles.screen} ${styles.noPrint}`}>
        {printMode === "page" ? (
          <Link href="/offers" className={styles.back}>
            ← Teklifler
          </Link>
        ) : null}

        <div className={ui.head}>
          <div className={ui.titleBox}>
            <div className={styles.titleRow}>
              <h1 className={ui.h1}>
                {offerNo || "Teklif"} · {customerName}
              </h1>
              <span className={`${ui.status} ${statusChipClass(status)}`}>{statusLabel(status)}</span>
            </div>
            <span className={ui.meta}>
              Teklif {createdAt}
              {scopeLine ? ` · ${scopeLine}` : ""}
              {sourceResearchId ? (
                <>
                  {" · "}
                  <Link href={`/price-researches/${sourceResearchId}`} className={styles.metaLink}>
                    Kaynak taslak
                  </Link>
                </>
              ) : null}
            </span>
          </div>
        </div>

        <div role="toolbar" aria-label="Teklif işlemleri" className={ui.toolbar}>
          <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={onDownloadPdf}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 2v8M4.5 6.8L8 10.3l3.5-3.5M2.5 13.5h11" />
            </svg>
            PDF olarak indir
          </button>
          <button
            type="button"
            className={`${ui.btn} ${ui.btnSecondary}`}
            onClick={() => void onSendEmail()}
            disabled={emailState.status === "sending"}
            title="Teklifi e-posta ile gönder"
          >
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
              <rect x="1.5" y="3" width="13" height="10" rx="1.5" />
              <path d="M2 4l6 5 6-5" />
            </svg>
            {emailState.status === "sending" ? "Gönderiliyor…" : "E-posta ile gönder"}
          </button>
        </div>

        {emailState.status === "error" || emailState.status === "sent" ? (
          <div className={styles.alerts} role="status">
            {emailState.status === "error" ? (
              <span className="nexa-alert is-error">{emailState.message}</span>
            ) : (
              <span className="nexa-alert is-success">E-posta gönderildi.</span>
            )}
          </div>
        ) : null}

        <div className={ui.kpis}>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Toplam avantaj</span>
            <span className={`${ui.kpiValue} ${offerHasAdvantage ? "" : styles.kpiSmall}`}>
              {offerHasAdvantage ? formatMoney(computed?.totalAdvantage ?? null) : NO_ADVANTAGE_SHORT}
            </span>
            <span className={ui.kpiHint}>
              {isMultiVehicle ? "tümü alınırsa · referans fiyata göre" : "referans fiyata göre"}
            </span>
          </div>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Danışmanlık ücreti</span>
            <span className={ui.kpiValue}>{formatMoney(computed?.consultancyTotal ?? null)}</span>
            <span className={ui.kpiHint}>{feeHint}</span>
          </div>
          <div className={`${ui.kpi} ${styles.kpiDark}`}>
            <span className={ui.kpiLabel}>Müşterinin net kazancı</span>
            <span className={`${ui.kpiValue} ${offerHasAdvantage ? "" : styles.kpiSmall}`}>
              {offerHasAdvantage ? formatMoney(computed?.netTotalAdvantage ?? null) : NO_ADVANTAGE_SHORT}
            </span>
            <span className={ui.kpiHint}>{isMultiVehicle ? "tümü alınırsa" : "avantaj − ücret"}</span>
          </div>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Kapsam</span>
            <span className={ui.kpiValue}>{totalVehicleCount} araç</span>
            <span className={ui.kpiHint}>
              {[isMultiVehicle ? `${groupCount} araç tipi` : "", `${dealerRowCount} bayi fiyatı`]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>

        <section className={ui.section} aria-labelledby="offer-vehicles-title">
          <div className={ui.sectionHead}>
            <h2 id="offer-vehicles-title" className={ui.h2}>
              Araçlar ve en uygun bayiler
            </h2>
            <span className={ui.sectionSub}>
              Bayi adları yalnızca panelde görünür; müşteri dosyasında &quot;Bayi 1&quot; yazar.
            </span>
          </div>

          {vehicleGroups.length === 0 ? (
            <p className={ui.note}>Bu teklifte bayi fiyatı yok.</p>
          ) : (
            <>
              <div className={`${styles.innerWrap} ${ui.onlyDesktop}`}>
                <table className={`${ui.tableFluid} ${styles.sumTable}`}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "29%" }}>Araç</th>
                      <th scope="col" style={{ width: "21%" }}>En uygun bayi</th>
                      <th scope="col" className={ui.right}>En uygun fiyat</th>
                      <th scope="col" className={ui.right}>Adet</th>
                      <th scope="col" className={ui.right}>Avantaj</th>
                      <th scope="col" className={ui.right}>Danışmanlık</th>
                      <th scope="col" className={ui.right}>Net avantaj</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicleGroups.map((group, index) => {
                      const parts = groupVehicleParts(group.vehicleId);
                      const year = groupVehicleYear(group.vehicleId);
                      const best = group.best;
                      const bestName = best ? dealerRealName(best.item.dealer_id) : "";
                      const priced = group.items.filter((i) => i.price !== null).length;
                      const groupHasAdvantage = hasAdvantage(group.calc.totalAdvantage);
                      return (
                        <tr key={`sum-${group.vehicleId || index}`}>
                          <td>
                            <div className={ui.cellStack}>
                              <span className={ui.strong}>{parts.name}</span>
                              <span className={ui.sub}>
                                {[
                                  parts.sub,
                                  year,
                                  group.referencePrice !== null ? `referans ${formatMoney(group.referencePrice)}` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </div>
                          </td>
                          <td>
                            {best ? (
                              <div className={ui.cellStack}>
                                <span className={ui.semibold}>{bestName || "Bayi 1"}</span>
                                <span className={`${ui.sub} ${styles.clamp2}`} title={best.item.note.trim() || undefined}>
                                  {[priced > 1 ? `${priced} fiyat içinde en uygun` : "", best.item.note.trim()]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </div>
                            ) : (
                              <span className={ui.muted}>Fiyat yok</span>
                            )}
                          </td>
                          <td className={`${ui.right} ${ui.num} ${styles.bestPrice}`}>
                            {formatMoney(group.minPrice ?? null)}
                          </td>
                          <td className={`${ui.right} ${ui.num}`}>{group.vehicleCount}</td>
                          <td className={`${ui.right} ${ui.num}`}>
                            {groupHasAdvantage ? (
                              <div className={ui.cellStackRight}>
                                <span className={ui.semibold}>{formatMoney(group.calc.totalAdvantage ?? null)}</span>
                                <span className={ui.sub}>
                                  {formatNumber(group.calc.vehicleAdvantage)} × {group.vehicleCount}
                                </span>
                              </div>
                            ) : (
                              <span className={ui.muted}>{NO_ADVANTAGE_SHORT}</span>
                            )}
                          </td>
                          <td className={`${ui.right} ${ui.num}`}>
                            {groupHasAdvantage ? formatMoney(group.calc.consultancyTotal ?? null) : "—"}
                          </td>
                          <td className={`${ui.right} ${ui.num} ${ui.strong}`}>
                            {groupHasAdvantage ? (
                              formatMoney(group.calc.netTotalAdvantage ?? null)
                            ) : (
                              <span className={ui.muted}>{NO_ADVANTAGE_SHORT}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {isMultiVehicle ? (
                    <tfoot>
                      <tr>
                        <td>Tümü seçilirse</td>
                        <td />
                        <td />
                        <td className={`${ui.right} ${ui.num}`}>{totalVehicleCount}</td>
                        <td className={`${ui.right} ${ui.num}`}>
                          {offerHasAdvantage ? formatMoney(computed?.totalAdvantage ?? null) : NO_ADVANTAGE_SHORT}
                        </td>
                        <td className={`${ui.right} ${ui.num}`}>
                          {offerHasAdvantage ? formatMoney(computed?.consultancyTotal ?? null) : "—"}
                        </td>
                        <td className={`${ui.right} ${ui.num} ${styles.bestPrice}`}>
                          {offerHasAdvantage ? formatMoney(computed?.netTotalAdvantage ?? null) : NO_ADVANTAGE_SHORT}
                        </td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>

              <div className={`${styles.sumCards} ${ui.onlyMobile}`}>
                {vehicleGroups.map((group, index) => {
                  const parts = groupVehicleParts(group.vehicleId);
                  const best = group.best;
                  const bestName = best ? dealerRealName(best.item.dealer_id) : "";
                  const groupHasAdvantage = hasAdvantage(group.calc.totalAdvantage);
                  return (
                    <div key={`sum-card-${group.vehicleId || index}`} className={styles.sumCard}>
                      <div className={ui.cellStack}>
                        <span className={ui.strong}>{parts.name}</span>
                        <span className={ui.sub}>
                          {[parts.sub, groupVehicleYear(group.vehicleId), `${group.vehicleCount} adet`]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                      <div className={styles.sumCardRow}>
                        <div className={ui.cellStack}>
                          <span className={ui.label}>{best ? bestName || "Bayi 1" : "Fiyat yok"}</span>
                          <span className={`${ui.big} ${styles.bestPrice}`}>{formatMoney(group.minPrice ?? null)}</span>
                        </div>
                        <div className={ui.cellStackRight}>
                          <span className={ui.label}>Net avantaj</span>
                          <span className={ui.strong}>
                            {groupHasAdvantage ? formatMoney(group.calc.netTotalAdvantage ?? null) : NO_ADVANTAGE_SHORT}
                          </span>
                        </div>
                      </div>
                      {groupHasAdvantage ? (
                        <span className={ui.sub}>
                          Avantaj {formatMoney(group.calc.totalAdvantage ?? null)} · danışmanlık{" "}
                          {formatMoney(group.calc.consultancyTotal ?? null)}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
                {isMultiVehicle ? (
                  <div className={styles.sumTotal}>
                    Tümü seçilirse: <strong>{totalVehicleCount} araç</strong> · net{" "}
                    <strong>
                      {offerHasAdvantage ? formatMoney(computed?.netTotalAdvantage ?? null) : NO_ADVANTAGE_SHORT}
                    </strong>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </section>

        {status === "approved" ? (
          <div className={styles.split}>
            <div className={styles.mainCol}>
              <section className={ui.section} aria-labelledby="offer-taken-title">
                <div className={styles.intro}>
                  <h2 id="offer-taken-title" className={ui.h2}>
                    Müşteri ne aldı?
                  </h2>
                  <p className={ui.note}>
                    Müşterinin gerçekten aldığı araç adetlerini girin. Özet ekranına yalnızca bunların
                    getirisi yazılır; alınmayan araç için danışmanlık ücreti doğmaz.
                    {hasStoredApproval ? null : " Henüz seçim kaydedilmedi: teklifin tamamı alınmış sayılıyor."}
                  </p>
                </div>

                <div className={styles.takeList}>
                  {approvedRows.map((row) => (
                    <div key={row.vehicleId || "unknown"} className={styles.takeRow}>
                      <div className={styles.takeName}>
                        <span className={ui.strong}>{row.label}</span>
                        <span className={`${ui.sub} ${ui.num}`}>
                          Teklif: {row.offered} adet · araç başı ücret {formatMoney(row.consultancyPerVehicle)}
                        </span>
                      </div>
                      <div className={styles.stepper}>
                        <button
                          type="button"
                          className={styles.stepBtn}
                          aria-label={`${row.label}: alınan adedi azalt`}
                          disabled={row.count <= 0}
                          onClick={() => setApprovedCount(row.vehicleId, String(Math.max(0, row.count - 1)))}
                        >
                          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <path d="M2 6h8" />
                          </svg>
                        </button>
                        <input
                          className={`${styles.ctl} ${styles.stepInput}`}
                          inputMode="numeric"
                          value={row.text}
                          aria-label={`${row.label} için alınan adet`}
                          onChange={(e) => setApprovedCount(row.vehicleId, e.target.value)}
                        />
                        <span className={styles.stepOf}>/ {row.offered}</span>
                        <button
                          type="button"
                          className={styles.stepBtn}
                          aria-label={`${row.label}: alınan adedi artır`}
                          disabled={row.count >= row.offered}
                          onClick={() => setApprovedCount(row.vehicleId, String(Math.min(row.offered, row.count + 1)))}
                        >
                          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <path d="M6 2v8M2 6h8" />
                          </svg>
                        </button>
                      </div>
                      <div className={styles.takeFee}>
                        <span className={ui.strong}>{formatMoney(row.consultancy)}</span>
                        <span className={ui.sub}>avantaj {formatMoney(row.advantage)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className={styles.takeBand}>
                  <span>
                    <strong>{approvedVehicleTotal}</strong> araç alındı · avantaj {formatMoney(approvedAdvantageTotal)}
                  </span>
                  <span>
                    Özete yazılacak ücret: <strong>{formatMoney(approvedConsultancyTotal)}</strong>
                  </span>
                </div>

                <div className={styles.btnRow}>
                  <button
                    type="button"
                    className={`${ui.btn} ${ui.btnSecondary}`}
                    onClick={() => {
                      setApprovedCounts(
                        Object.fromEntries(vehicleGroups.map((g) => [g.vehicleId, String(g.vehicleCount)])),
                      );
                      setApprovedSave({ status: "idle" });
                    }}
                  >
                    Tümü alındı
                  </button>
                  {/* Tek araç seçmek için diğerlerini tek tek sıfırlamak gerekmesin. */}
                  <button
                    type="button"
                    className={`${ui.btn} ${ui.btnSecondary}`}
                    onClick={() => {
                      setApprovedCounts(Object.fromEntries(vehicleGroups.map((g) => [g.vehicleId, "0"])));
                      setApprovedSave({ status: "idle" });
                    }}
                  >
                    Hiçbiri
                  </button>
                  <button
                    type="button"
                    className={`${ui.btn} ${ui.btnPrimary} ${styles.pushRight}`}
                    disabled={approvedSave.status === "saving"}
                    onClick={() =>
                      void onSaveApprovedVehicles(
                        approvedRows
                          .filter((row) => row.count > 0 && row.vehicleId)
                          .map((row) => ({ vehicle_id: row.vehicleId, count: row.count })),
                      )
                    }
                  >
                    {approvedSave.status === "saving" ? "Kaydediliyor…" : "Onayı kaydet"}
                  </button>
                </div>
                {approvedSave.status === "saved" ? (
                  <span className="nexa-alert is-success">Onaylanan araçlar kaydedildi.</span>
                ) : null}
                {approvedSave.status === "error" ? (
                  <span className="nexa-alert is-error">{approvedSave.message}</span>
                ) : null}
              </section>
            </div>
            <aside className={styles.sideCol} aria-label="Teklif durumu ve ayarlar">
              {settingsSections}
            </aside>
          </div>
        ) : (
          <aside className={styles.settingsRow} aria-label="Teklif durumu ve ayarlar">
            {settingsSections}
          </aside>
        )}

        <section className={ui.section} aria-labelledby="offer-prices-title">
          <div className={ui.sectionHead}>
            <h2 id="offer-prices-title" className={ui.h2}>
              Bayi fiyatları
            </h2>
            <span className={ui.sectionSub}>
              Değişiklikler müşteri dosyasına hemen yansır; kalıcı olması için kaydedin.
            </span>
          </div>

          <div className={styles.editor}>
            {vehicleGroups.map((group, groupIndex) => {
              const groupBrand = groupVehicleBrand(group.vehicleId);
              const groupVehicle = groupVehicleRow(group.vehicleId);
              const groupImage = groupVehicle ? getVehicleImageUrl(groupVehicle) : vehicleImageUrl;
              const groupCountValue = group.items[0]?.item.vehicle_count ?? String(group.vehicleCount);
              const groupReferenceValue = group.items[0]?.item.reference_price ?? "";
              const brandLogo = getBrandLogoSrc(groupBrand);
              const year = groupVehicleYear(group.vehicleId);

              return (
                <div key={group.vehicleId || `group-${groupIndex}`} className={styles.vehBlock}>
                  <div className={styles.vehHead}>
                    {groupImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className={styles.vehThumb}
                        src={groupImage}
                        alt=""
                        onError={(e) => {
                          if (!e.currentTarget.src.endsWith(VEHICLE_PHOTO_PLACEHOLDER)) {
                            e.currentTarget.src = VEHICLE_PHOTO_PLACEHOLDER;
                          }
                        }}
                      />
                    ) : null}
                    <div className={styles.vehTitle}>
                      {isMultiVehicle ? (
                        <span className={styles.vehRank}>
                          Araç {groupIndex + 1} / {groupCount}
                        </span>
                      ) : null}
                      <span className={styles.vehName}>
                        {brandLogo ? <BrandLogo brand={groupBrand} size={20} /> : null}
                        <span>{groupVehicleLabel(group.vehicleId)}</span>
                      </span>
                      <span className={`${ui.sub} ${ui.num}`}>
                        {[year ? `Model yılı ${year}` : "", `En uygun ${formatMoney(group.minPrice ?? null)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <div className={styles.vehFields}>
                      <label className={styles.miniField}>
                        Adet
                        <input
                          className={`${styles.ctl} ${styles.ctlNum} ${styles.miniCount}`}
                          inputMode="numeric"
                          value={groupCountValue}
                          aria-label="Araç adedi"
                          onChange={(e) => patchGroup(group.vehicleId, { vehicle_count: digitsOnly(e.target.value) })}
                        />
                      </label>
                      <label className={styles.miniField}>
                        Referans fiyat
                        <input
                          className={`${styles.ctl} ${styles.ctlNum} ${styles.miniMoney}`}
                          inputMode="numeric"
                          value={groupReferenceValue}
                          placeholder="Liste fiyatı"
                          aria-label="Referans fiyat"
                          onChange={(e) =>
                            patchGroup(group.vehicleId, {
                              reference_price: formatTryCurrencyInput(e.target.value),
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>

                  <div className={styles.qHead} aria-hidden="true">
                    <span>Bayi</span>
                    <span>Model yılı</span>
                    <span className={styles.right}>Nakit fiyat</span>
                    <span className={styles.right}>Kredili fiyat</span>
                    <span className={styles.right}>Kredi tutarı</span>
                    <span>Vade</span>
                    <span className={styles.right}>Faiz</span>
                    <span>Not</span>
                  </div>

                  {group.items.map(({ item: row, isBest }, index) => {
                    const dealerName = dealerRealName(row.dealer_id);
                    const rowLabel = `Bayi ${index + 1}`;
                    return (
                      <div key={row.key} className={`${styles.qRow}${isBest ? ` ${styles.qRowBest}` : ""}`}>
                        <div className={`${styles.qCell} ${styles.qDealer}`}>
                          <span className={styles.qDealerName}>
                            {rowLabel}
                            {isBest ? <span className={`${ui.badge} ${ui.badgeInfo}`}>En uygun</span> : null}
                          </span>
                          {dealerName ? <span className={ui.sub}>{dealerName}</span> : null}
                        </div>
                        <label className={styles.qCell}>
                          <span className={styles.qLabel}>Model yılı</span>
                          <select
                            className={styles.ctl}
                            value={row.model_year}
                            aria-label={`${rowLabel}: model yılı`}
                            onChange={(e) => patchRow(row.key, { model_year: e.target.value })}
                          >
                            <option value="">—</option>
                            {MODEL_YEAR_OPTIONS.map((y) => (
                              <option key={y} value={y}>
                                {y}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className={styles.qCell}>
                          <span className={styles.qLabel}>Nakit fiyat</span>
                          <input
                            className={`${styles.ctl} ${styles.ctlNum}`}
                            inputMode="numeric"
                            value={row.cash_price}
                            placeholder="0"
                            aria-label={`${rowLabel}: nakit fiyat`}
                            onChange={(e) => patchRow(row.key, { cash_price: formatTryCurrencyInput(e.target.value) })}
                          />
                        </label>
                        <label className={styles.qCell}>
                          <span className={styles.qLabel}>Kredili fiyat</span>
                          <input
                            className={`${styles.ctl} ${styles.ctlNum}`}
                            inputMode="numeric"
                            value={row.credit_price}
                            placeholder="0"
                            aria-label={`${rowLabel}: kredili fiyat`}
                            onChange={(e) => patchRow(row.key, { credit_price: formatTryCurrencyInput(e.target.value) })}
                          />
                        </label>
                        <label className={styles.qCell}>
                          <span className={styles.qLabel}>Kredi tutarı</span>
                          <input
                            className={`${styles.ctl} ${styles.ctlNum}`}
                            inputMode="numeric"
                            value={row.credit_amount}
                            placeholder="—"
                            aria-label={`${rowLabel}: kredi tutarı`}
                            onChange={(e) => patchRow(row.key, { credit_amount: formatTryCurrencyInput(e.target.value) })}
                          />
                        </label>
                        <label className={styles.qCell}>
                          <span className={styles.qLabel}>Vade</span>
                          <select
                            className={styles.ctl}
                            value={row.credit_term_months}
                            aria-label={`${rowLabel}: vade`}
                            onChange={(e) => patchRow(row.key, { credit_term_months: e.target.value })}
                          >
                            <option value="">—</option>
                            {Array.from({ length: 60 }, (_, i) => i + 1).map((m) => (
                              <option key={m} value={String(m)}>
                                {m} ay
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className={styles.qCell}>
                          <span className={styles.qLabel}>Faiz</span>
                          <input
                            className={`${styles.ctl} ${styles.ctlNum}`}
                            inputMode="decimal"
                            value={row.credit_interest_rate}
                            placeholder="%0"
                            aria-label={`${rowLabel}: faiz oranı`}
                            onChange={(e) =>
                              patchRow(row.key, { credit_interest_rate: formatPercentInput(e.target.value) })
                            }
                          />
                        </label>
                        <label className={`${styles.qCell} ${styles.qNote}`}>
                          <span className={styles.qLabel}>Not</span>
                          <input
                            className={styles.ctl}
                            value={row.note}
                            placeholder="Opsiyon / açıklama"
                            aria-label={`${rowLabel}: not`}
                            /* Tek satırlık alan uzun notu kırpar; belgede not tam yazılır,
                               ekranda kırpılan kısım üzerine gelince okunabilsin. */
                            title={row.note || undefined}
                            onChange={(e) => patchRow(row.key, { note: e.target.value })}
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {vehicleGroups.length === 0 ? <p className={ui.note}>Bu teklifte bayi fiyatı yok.</p> : null}
          </div>

          <div className={styles.btnRow}>
            <button
              type="button"
              className={`${ui.btn} ${ui.btnPrimary}`}
              onClick={onSavePrices}
              disabled={saveState.status === "saving"}
            >
              {saveState.status === "saving" ? "Kaydediliyor…" : "Fiyatları kaydet"}
            </button>
            {saveState.status === "saved" ? <span className="nexa-alert is-success">Kaydedildi.</span> : null}
            {saveState.status === "error" ? (
              <span className="nexa-alert is-error">{saveState.message}</span>
            ) : null}
          </div>
        </section>

        <div className={ui.sectionHead}>
          <h2 className={ui.h2}>Müşteri dosyası</h2>
          <span className={ui.sectionSub}>PDF ve e-posta bu belgeden üretilir.</span>
        </div>
      </div>

      <div className={styles.paperScroll}>
        <article ref={docRef} className={styles.paper}>
          <header className={styles.letterhead}>
            <div className={styles.brand}>
              <ThemeLogo className={styles.logo} alt="Plakasız" width={150} height={26} tone="onLight" />
              <span className={styles.tagline}>Sıfır araçta bayi fiyat araştırması</span>
            </div>
            <dl className={styles.docMeta}>
              <dt>Teklif no</dt>
              <dd className={styles.docMetaCode}>{offerNo || id}</dd>
              <dt>Tarih</dt>
              <dd>{createdAt}</dd>
            </dl>
          </header>

          <div className={styles.titleBlock}>
            <h2 className={styles.docTitle}>{docTitle}</h2>
            <p className={styles.docSubtitle}>
              Türkiye genelindeki yetkili satıcılar nezdinde yürütülen araştırmanın karşılaştırmalı özeti.
            </p>
          </div>

          <div className={styles.partyStrip}>
            <div className={styles.party}>
              <span className={styles.fieldLabel}>MÜŞTERİ</span>
              <span className={styles.fieldValue}>{customerName || "-"}</span>
            </div>
            <div className={styles.party}>
              <span className={styles.fieldLabel}>VERGİ DAİRESİ / NO</span>
              <span className={styles.fieldValue}>
                {[customerTaxOffice, customerTaxOrId].filter(Boolean).join(" · ") || "-"}
              </span>
            </div>
            <div className={styles.party}>
              <span className={styles.fieldLabel}>KAPSAM</span>
              <span className={styles.fieldValue}>{scopeLine || "-"}</span>
            </div>
          </div>

          <section className={styles.verdict} aria-label="Sonuç">
            {isMultiVehicle ? (
              <>
                <span className={styles.kicker}>KAPSAM</span>
                <p className={styles.brief}>
                  Bu teklif <strong>{groupCount} farklı araç</strong> için hazırlanmıştır. Araçlardan yalnızca
                  birini veya birden fazlasını tercih edebilirsiniz. Her aracın avantajı, danışmanlık ücreti ve
                  net avantajı <strong>ayrı ayrı</strong> hesaplanmış olup karşılaştırma tablosunda verilmiştir.
                </p>
                {hideAggregateFigures ? null : (
                  <div className={`${styles.net} ${styles.netBelow}`}>
                    <span className={styles.kicker}>SONUÇ</span>
                    <span className={styles.netNone}>{NO_ADVANTAGE_LONG}</span>
                  </div>
                )}
              </>
            ) : (
              <div className={styles.chain}>
                {offerHasAdvantage ? (
                  <>
                    <div className={styles.step}>
                      <span className={styles.stepK}>Toplam avantaj</span>
                      <span className={styles.stepV}>{formatMoney(computed?.totalAdvantage ?? null)}</span>
                    </div>
                    <span className={styles.op} aria-hidden="true">
                      −
                    </span>
                    <div className={styles.step}>
                      <span className={styles.stepK}>Danışmanlık ücreti</span>
                      <span className={styles.stepV}>{formatMoney(computed?.consultancyTotal ?? null)}</span>
                    </div>
                    <span className={styles.op} aria-hidden="true">
                      =
                    </span>
                  </>
                ) : (
                  <div className={styles.step}>
                    <span className={styles.stepK}>Değerlendirme</span>
                    <span className={styles.stepV}>
                      En uygun bayi fiyatı {formatMoney(vehicleGroups[0]?.minPrice ?? null)}
                    </span>
                  </div>
                )}
                <div className={styles.net}>
                  <span className={styles.kicker}>{offerHasAdvantage ? "NET AVANTAJ" : "SONUÇ"}</span>
                  {offerHasAdvantage ? (
                    <span className={styles.netV}>{formatMoney(computed?.netTotalAdvantage ?? null)}</span>
                  ) : (
                    <span className={styles.netNone}>{NO_ADVANTAGE_LONG}</span>
                  )}
                </div>
              </div>
            )}
          </section>

          {isMultiVehicle ? (
            <section className={styles.cmpSection}>
              <div className={styles.secHead}>
                <h3 className={styles.secTitle}>Marka / model karşılaştırması</h3>
                <span className={styles.secHint}>Her araç için avantaj, danışmanlık ve net avantaj ayrı ayrı</span>
              </div>
              <table className={styles.cmp}>
                <colgroup>
                  <col style={{ width: "4%" }} />
                  <col style={{ width: "27%" }} />
                  <col style={{ width: "8%" }} />
                  <col style={{ width: "6%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "13%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Araç</th>
                    <th scope="col">Model yılı</th>
                    <th scope="col" className={styles.r}>Adet</th>
                    <th scope="col" className={styles.r}>En uygun fiyat (₺)</th>
                    <th scope="col" className={styles.r}>Toplam avantaj (₺)</th>
                    <th scope="col" className={styles.r}>Danışman&shy;lık (₺)</th>
                    <th scope="col" className={styles.r}>Net avantaj (₺)</th>
                  </tr>
                </thead>
                <tbody>
                  {vehicleGroups.map((group, index) => {
                    const parts = groupVehicleParts(group.vehicleId);
                    const groupHasAdvantage = hasAdvantage(group.calc.totalAdvantage);
                    return (
                      <tr key={`compare-${group.vehicleId || index}`}>
                        <td className={styles.strongCell}>{index + 1}</td>
                        <td>
                          <span className={styles.vName}>{parts.name}</span>
                          {parts.sub ? <span className={styles.vSub}>{parts.sub}</span> : null}
                        </td>
                        <td>{groupVehicleYear(group.vehicleId) || "-"}</td>
                        <td className={styles.r}>{group.vehicleCount}</td>
                        <td className={`${styles.r} ${styles.bestNum}`}>{formatNumber(group.minPrice ?? null)}</td>
                        <td className={styles.r}>
                          {groupHasAdvantage ? (
                            <>
                              <span className={styles.strongCell}>{formatNumber(group.calc.totalAdvantage)}</span>
                              <span className={styles.calcSub}>
                                {formatNumber(group.calc.vehicleAdvantage)} × {group.vehicleCount} adet
                              </span>
                            </>
                          ) : (
                            <span className={styles.mutedCell}>{NO_ADVANTAGE_SHORT}</span>
                          )}
                        </td>
                        <td className={styles.r}>
                          {groupHasAdvantage ? (
                            formatNumber(group.calc.consultancyTotal)
                          ) : (
                            <span className={styles.mutedCell}>—</span>
                          )}
                        </td>
                        <td className={`${styles.r} ${groupHasAdvantage ? styles.strongCell : styles.mutedCell}`}>
                          {groupHasAdvantage ? formatNumber(group.calc.netTotalAdvantage) : NO_ADVANTAGE_SHORT}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td />
                    <td>Tümü seçilirse</td>
                    <td className={styles.mutedCell}>—</td>
                    <td className={styles.r}>{totalVehicleCount}</td>
                    <td className={`${styles.r} ${styles.mutedCell}`}>—</td>
                    <td className={styles.r}>
                      {offerHasAdvantage ? (
                        formatNumber(computed?.totalAdvantage)
                      ) : (
                        <span className={styles.mutedCell}>{NO_ADVANTAGE_SHORT}</span>
                      )}
                    </td>
                    <td className={styles.r}>
                      {offerHasAdvantage ? (
                        formatNumber(computed?.consultancyTotal)
                      ) : (
                        <span className={styles.mutedCell}>—</span>
                      )}
                    </td>
                    <td className={`${styles.r} ${offerHasAdvantage ? "" : styles.mutedCell}`}>
                      {offerHasAdvantage ? formatNumber(computed?.netTotalAdvantage) : NO_ADVANTAGE_SHORT}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </section>
          ) : null}

          <p className={styles.howto}>
            <strong>Nasıl hesaplandı:</strong> Avantaj, her araç için referans fiyat ile en uygun bayi fiyatı
            arasındaki farkın araç adediyle çarpımıdır. Danışmanlık ücreti bu avantaj üzerinden {rateText} oranında
            hesaplanır ve yalnızca araştırma hizmetini kapsar. Referans fiyatın altında teklif bulunamayan araçlarda avantaj oluşmaz ve o
            araç için danışmanlık ücreti alınmaz. Tutarlar KDV hariçtir.
          </p>

          <div className={styles.secHead}>
            <h3 className={styles.secTitle}>{isMultiVehicle ? "Araç bazında bayi teklifleri" : "Bayi teklifleri"}</h3>
            <span className={styles.secHint}>Fiyatlar en düşükten en yükseğe sıralanmıştır</span>
          </div>

          {vehicleGroups.map((group, groupIndex) => {
            const year = groupVehicleYear(group.vehicleId);
            // Satırlar farklı model yılı taşıyorsa yıl satırda da yazılır; aynıysa başlıkta bir kez.
            const rowYears = new Set(group.items.map(({ item }) => item.model_year).filter(Boolean));
            const yearsDiffer = rowYears.size > 1;
            return (
              <section
                key={`doc-${group.vehicleId || groupIndex}`}
                className={styles.qVeh}
                aria-label={`Araç ${groupIndex + 1}`}
              >
                <div className={styles.qVehTitle}>
                  {isMultiVehicle ? (
                    <span className={styles.chipDoc}>
                      Araç {groupIndex + 1} / {groupCount}
                    </span>
                  ) : null}
                  <span className={styles.qVehName}>{groupVehicleLabel(group.vehicleId)}</span>
                </div>
                <div className={styles.qVehMeta}>
                  <span>
                    {[
                      `Model yılı ${year || "-"}`,
                      `${group.vehicleCount} adet`,
                      `Referans fiyat ${formatMoney(group.referencePrice)}`,
                      !isMultiVehicle && vehicleColor ? `Renk ${vehicleColor}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className={styles.qVehBest}>En uygun: {formatMoney(group.minPrice ?? null)}</span>
                </div>
                <table className={styles.qt}>
                  <colgroup>
                    <col style={{ width: "5%" }} />
                    <col style={{ width: "21%" }} />
                    <col style={{ width: "14%" }} />
                    <col style={{ width: "13%" }} />
                    <col style={{ width: "21%" }} />
                    <col style={{ width: "26%" }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Yetkili satıcı</th>
                      <th scope="col" className={styles.r}>Nakit (₺)</th>
                      <th scope="col" className={styles.r}>Kredili (₺)</th>
                      <th scope="col">Kredi koşulu</th>
                      <th scope="col">Not</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map(({ item: row, isBest }, index) => (
                      <tr key={row.key} className={isBest ? styles.qBestRow : undefined}>
                        <td className={styles.qRank}>{index + 1}</td>
                        <td>
                          <div className={styles.dealerCell}>
                            <span className={isBest ? styles.dealerBest : undefined}>Bayi {index + 1}</span>
                            {isBest ? <span className={styles.pill}>En uygun</span> : null}
                          </div>
                          {yearsDiffer && row.model_year ? (
                            <span className={styles.calcSub}>Model yılı {row.model_year}</span>
                          ) : null}
                        </td>
                        <td className={`${styles.r}${isBest ? ` ${styles.qBestPrice}` : ""}`}>
                          {formatInputMoney(row.cash_price)}
                        </td>
                        <td className={styles.r}>{formatInputMoney(row.credit_price)}</td>
                        <td>{creditTermsText(row)}</td>
                        <td>{row.note.trim() || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}

          <section className={styles.info} aria-label="Bilgilendirme">
            <h3 className={styles.infoTitle}>Bilgilendirme</h3>
            <p>
              Müşteri adına araç fiyat araştırması yapılır, Türkiye genelindeki yetkili satıcılar nezdinde en uygun
              fiyat bulunur ve müşteriyle paylaşılır. Bu hizmet yalnızca fiyat araştırması ve bilgilendirme
              amaçlıdır.
            </p>
            <p>
              Aracın tedarik, satış, ödeme, kredi, takas, ruhsat işlemleri veya teslimat süreçleri doğrudan müşteri
              ile ilgili yetkili satıcı arasında gerçekleşir. Alınan araştırma/ön çalışma ücreti yalnızca fiyat
              araştırma sürecini kapsar; müşterinin aracı satın alıp almaması bu ücretin iade edileceği anlamına
              gelmez.
            </p>
            <p>
              Sunulan fiyatlar danışman tarafından değil, ilgili yetkili satıcılar tarafından sağlanır. Araç fiyatı,
              stok durumu, teslim süresi, vergilendirme esasları ve teslim sonrası oluşabilecek durumlar tamamen
              yetkili satıcının sorumluluğundadır. Müşteri hizmeti onayladıktan sonra ilgili bayinin firma adı ve
              iletişim bilgileri paylaşılır.
            </p>
          </section>

          <footer className={styles.docFoot}>
            <dl className={styles.contacts}>
              <div>
                <dt>E-posta</dt>
                <dd>byardimoglu@gmail.com</dd>
              </div>
              <div>
                <dt>Telefon</dt>
                <dd>0506 280 25 35</dd>
              </div>
            </dl>
            <span>{offerNo || id}</span>
          </footer>
        </article>
      </div>
    </div>
  );
}
