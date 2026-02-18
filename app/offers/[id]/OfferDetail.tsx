"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";

import { calcOffer } from "../../../lib/offers/calc";
import styles from "./OfferDetail.module.css";

type OfferRow = Record<string, unknown>;
type DealerPriceRow = Record<string, unknown>;

type OfferDetailApi =
  | {
      ok: true;
      offer: OfferRow;
      customer: OfferRow | null;
      vehicle: OfferRow | null;
      offerDealerPrices: DealerPriceRow[];
      dealers: OfferRow[];
    }
  | { ok: false; error: string };

type DealerFormRow = {
  dealer_id: string;
  id?: string;
  cash_price: string;
  credit_price: string;
  credit_amount: string;
  credit_term_months: string;
  credit_interest_rate: string;
  is_selected: boolean;
};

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
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)}₺`;
}

function parseTryCurrencyInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function formatPercentInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  const clamped = Math.max(0, Math.min(100, Math.trunc(n)));
  return `%${clamped}`;
}

function parsePercentInput(value: string): number | null {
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

function formatMoney(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(value);
}

function toSafeAsciiSlug(value: string): string {
  return (value || "")
    .trim()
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

function pickFirst(row: unknown, keys: string[]): string {
  for (const k of keys) {
    const v = getString(row, k);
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

function statusBadgeClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "draft") return `${styles.badge} ${styles.badgeDraft}`;
  if (s === "sent") return `${styles.badge} ${styles.badgeSent}`;
  if (s === "approved") return `${styles.badge} ${styles.badgeApproved}`;
  if (s === "rejected") return `${styles.badge} ${styles.badgeRejected}`;
  if (s === "sold") return `${styles.badge} ${styles.badgeSold}`;
  return styles.badge;
}

export function OfferDetail(
  {
    id,
    printMode = "page",
    autoPrint = false,
    onePage = false,
    desiredTitle,
    onOfferUpdated,
  }: {
    id: string;
    printMode?: "modal" | "page";
    autoPrint?: boolean;
    onePage?: boolean;
    desiredTitle?: string;
    onOfferUpdated?: (offer: OfferRow) => void;
  }
) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: OfferDetailApi & { ok: true } }
  >({ status: "loading" });

  const [formRows, setFormRows] = useState<DealerFormRow[] | null>(null);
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

  const [vehicleCountInput, setVehicleCountInput] = useState("");
  const [vehicleCountSave, setVehicleCountSave] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved"; at: number }
    | { status: "error"; message: string }
  >({ status: "idle" });
  const [isVehicleCountEditing, setIsVehicleCountEditing] = useState(false);

  const [statusUpdate, setStatusUpdate] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [consultancyOverride, setConsultancyOverride] = useState<string>("");
  const [consultancyOverrideSave, setConsultancyOverrideSave] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved"; at: number }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [isConsultancyEditing, setIsConsultancyEditing] = useState(false);
  const consultancyInputRef = useRef<HTMLInputElement | null>(null);
  const vehicleCountInputRef = useRef<HTMLInputElement | null>(null);
  const autoPrintDoneRef = useRef(false);
  const docRef = useRef<HTMLDivElement | null>(null);

  const [emailState, setEmailState] = useState<
    | { status: "idle" }
    | { status: "sending" }
    | { status: "sent" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  function buildPdfBaseName(input: { customerName: string; vehicleModel: string; createdAt: Date }): string {
    const prefix = customerSlugForFilename({ customer, customerNameFallback: input.customerName });
    const model = toSafeAsciiSlug(input.vehicleModel) || "Arac";
    const ts = formatTimestampForFilename(input.createdAt);
    return `${prefix}_${model}_${ts}`;
  }

  async function preparePrint(pdfBaseName?: string): Promise<() => void> {
    const root = document.documentElement;
    const previousTitle = document.title;

    if (pdfBaseName) {
      document.title = pdfBaseName;
    }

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

    // Ensure print-only hiding doesn't remove content; we snapshot as-screen.
    const canvas = await html2canvas(el, {
      backgroundColor: "#ffffff",
      scale: 1.6,
      useCORS: true,
      logging: false,
      windowWidth: document.documentElement.clientWidth,
      windowHeight: document.documentElement.clientHeight,
    });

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

    return { base64, fileName: `${fileBaseName}.pdf` };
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

    const vehicleCountNumber = toNumber((state.data.offer as any).vehicle_count);
    setVehicleCountInput(typeof vehicleCountNumber === "number" ? String(Math.trunc(vehicleCountNumber)) : "");
    setVehicleCountSave({ status: "idle" });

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

        const cashPrice = typeof cashPriceNumber === "number" ? formatTryCurrencyInput(String(cashPriceNumber)) : "";
        const creditPrice = typeof creditPriceNumber === "number" ? formatTryCurrencyInput(String(creditPriceNumber)) : "";
        const creditAmount = typeof creditAmountNumber === "number" ? formatTryCurrencyInput(String(creditAmountNumber)) : "";
        const creditTermMonths = typeof creditTermMonthsNumber === "number" ? String(Math.trunc(creditTermMonthsNumber)) : "";
        const creditInterestRate = typeof creditInterestRateNumber === "number" ? formatPercentInput(String(creditInterestRateNumber)) : "";
        const isSelected = Boolean(p.is_selected);
        return {
          dealer_id: dealerId,
          id: existingId,
          cash_price: cashPrice,
          credit_price: creditPrice,
          credit_amount: creditAmount,
          credit_term_months: creditTermMonths,
          credit_interest_rate: creditInterestRate,
          is_selected: isSelected,
        };
      })
      .filter((x): x is DealerFormRow => x !== null);

    setFormRows(nextRows);
    setSaveState({ status: "idle" });

    const nextOfferDate = toIsoDateInput((state.data.offer as any).offer_date ?? (state.data.offer as any).created_at);
    setOfferDateInput(nextOfferDate);
    setOfferDateSave({ status: "idle" });
  }, [state]);

  const computed = useMemo(() => {
    if (state.status !== "success") return null;

    const offer = state.data.offer;
    const vehicleCount = toNumber(offer.vehicle_count) ?? null;
    const customerPrice = toNumber(offer.customer_price) ?? null;
    const typedOverride = parseTryCurrencyInput(consultancyOverride);
    const consultancyTotalOverride =
      typeof typedOverride === "number"
        ? typedOverride
        : (toNumber((offer as any).consultancy_total_override) ?? null);

    const dealerPrices = state.data.offerDealerPrices
      .map((p) => toNumber(p.dealer_price) ?? null)
      .filter((p): p is number => typeof p === "number");

    return calcOffer({ vehicleCount, customerPrice, dealerPrices, consultancyTotalOverride });
  }, [state, consultancyOverride]);

  if (state.status === "loading") {
    return <p style={{ marginTop: 12 }}>Loading…</p>;
  }

  if (state.status === "error") {
    return <p style={{ marginTop: 12, color: "#b91c1c" }}>{state.message}</p>;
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
  const vehicleNameFallback = pickFirst(vehicle, ["vehicle_name", "name"]);
  const vehicleLabel =
    [vehicleBrand, vehicleModel, vehiclePackage, vehiclePower].filter(Boolean).join(" ") ||
    vehicleNameFallback ||
    String(offer.vehicle_id ?? "-");

  const pdfBaseName = desiredTitle ||
    buildPdfBaseName({
    customerName,
    vehicleModel: vehicleModel || vehicleBrand || vehicleLabel,
    createdAt: (() => {
      const raw = offer.created_at ?? offer.offer_date ?? offer.date;
      const d = typeof raw === "string" ? new Date(raw) : new Date();
      return Number.isNaN(d.getTime()) ? new Date() : d;
    })(),
  });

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

  function toggleConsultancyEditor() {
    setConsultancyOverrideSave({ status: "idle" });
    setIsConsultancyEditing((v) => {
      const next = !v;
      if (next) {
        if (!consultancyOverride && typeof computed?.consultancyTotal === "number") {
          setConsultancyOverride(
            formatTryCurrencyInput(String(Math.max(0, Math.round(computed.consultancyTotal)))),
          );
        }
        // Focus after render.
        setTimeout(() => consultancyInputRef.current?.focus(), 0);
      }
      return next;
    });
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

      if (!cashRaw && !creditRaw) {
        return {
          id: r.id,
          dealer_id: r.dealer_id,
          dealer_price: null,
          cash_price: null,
          credit_price: null,
          credit_amount: null,
          credit_term_months: null,
          credit_interest_rate: null,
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
        dealer_price,
        cash_price: cash,
        credit_price: credit,
        credit_amount,
        credit_term_months,
        credit_interest_rate,
        is_selected: r.is_selected,
      };
    });

    // Validate vehicle count before saving dealer prices.
    const vcRaw = (vehicleCountInput || "").trim();
    const vcDigits = digitsOnly(vcRaw);
    const vcNumber = Number(vcDigits);
    if (!Number.isFinite(vcNumber) || vcNumber <= 0) {
      setSaveState({ status: "error", message: "Araç adedi 1+ olmalı" });
      return;
    }

    setSaveState({ status: "saving" });
    try {
      // Persist vehicle_count together with dealer prices.
      const vc = Math.trunc(vcNumber);
      {
        const resVc = await fetch(`/api/offers/${id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ vehicle_count: vc }),
        });
        const jsonVc = (await resVc.json().catch(() => null)) as any;
        if (!jsonVc || jsonVc.ok === false) {
          throw new Error(typeof jsonVc?.error === "string" ? jsonVc.error : "Araç adedi kaydedilemedi");
        }
      }

      const res = await fetch(`/api/offers/${id}/dealer-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items }),
      });

      const json = (await res.json().catch(() => null)) as
        | { ok: true }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);

      const fresh = await fetchDetail();
      setState({ status: "success", data: fresh });
      const vehicleCountNumber = toNumber((fresh.offer as any).vehicle_count);
      setVehicleCountInput(typeof vehicleCountNumber === "number" ? String(Math.trunc(vehicleCountNumber)) : "");
      setSaveState({ status: "saved", at: Date.now() });
    } catch (error) {
      setSaveState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  return (
    <div ref={docRef} className={styles.doc}>
      <div
        className={styles.noPrint}
        style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}
      >
        <Link className="nexa-nav-link" href="/offers">
          ← Liste
        </Link>
      </div>

      <header className={styles.header}>
        <div style={{ display: "grid", gap: 6 }}>
          <div className={styles.brand}>
            <div className={styles.logoWrap}>
              <Image
                className={styles.logo}
                src="/nexa-berk-yardimoglu-logo.svg"
                alt="Nexa"
                width={360}
                height={120}
                priority
              />
            </div>
          </div>
        </div>

        <div className={styles.meta}>
          <div className={styles.metaLabel}>Teklif No</div>
          <div className={styles.metaValue}>{offerNo || id}</div>
          <div className={styles.metaLabel}>Tarih: {createdAt}</div>
          <div className={styles.noPrint} style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <input
              className={styles.input}
              type="date"
              value={offerDateInput}
              onChange={(e) => {
                setOfferDateInput(e.target.value);
                setOfferDateSave({ status: "idle" });
              }}
              aria-label="Teklif tarihi"
              title="Teklif tarihini manuel güncelle"
              style={{ width: 170 }}
            />
            <button
              type="button"
              className={styles.inlineButtonSecondary}
              onClick={() => void onSaveOfferDate(offerDateInput)}
              disabled={offerDateSave.status === "saving"}
              style={{ padding: "8px 10px" }}
            >
              {offerDateSave.status === "saving" ? "Kaydediliyor…" : "Tarihi Kaydet"}
            </button>
          </div>
          {offerDateSave.status === "error" ? (
            <div style={{ color: "#b91c1c", fontSize: 12 }}>{offerDateSave.message}</div>
          ) : offerDateSave.status === "saved" ? (
            <div style={{ color: "#166534", fontSize: 12 }}>Tarih kaydedildi.</div>
          ) : null}
          <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => {
                  if (printMode === "modal") {
                    const url = `/offers/${id}?autoprint=1&onepage=1&title=${encodeURIComponent(pdfBaseName)}`;
                    window.open(url, "_blank", "noopener,noreferrer");
                    return;
                  }
                  void preparePrint(pdfBaseName).then(() => window.print());
                }}
                className={`${styles.primaryButton} ${styles.noPrint}`}
                style={{ padding: "8px 10px" }}
              >
                PDF İndir
              </button>
              <button
                type="button"
                onClick={() => void onSendEmail()}
                className={`${styles.inlineButtonSecondary} ${styles.noPrint}`}
                style={{ padding: "8px 10px" }}
                disabled={emailState.status === "sending"}
                title={emailState.status === "sending" ? "Gönderiliyor…" : "Teklifi e-posta ile gönder"}
              >
                {emailState.status === "sending" ? "E-Posta…" : "E-Posta Gönder"}
              </button>
              <select
                className={styles.noPrint}
                value={status || "draft"}
                onChange={(e) => void onUpdateStatus(e.target.value)}
                disabled={statusUpdate.status === "saving"}
                style={{
                  padding: "8px 10px",
                  borderRadius: 12,
                  border: "1px solid rgba(15, 23, 42, 0.18)",
                  font: "inherit",
                  background: "white",
                }}
                aria-label="Teklif durumu"
              >
                <option value="draft">Taslak</option>
                <option value="sent">Müşteriye Gönderildi</option>
                <option value="approved">Onaylandı</option>
                <option value="rejected">Reddedildi</option>
              </select>
            </div>
            <div className={statusBadgeClass(status)}>{status || "-"}</div>
            {statusUpdate.status === "error" ? (
              <div style={{ color: "#b91c1c", fontSize: 12 }}>{statusUpdate.message}</div>
            ) : null}
            {emailState.status === "error" ? (
              <div style={{ color: "#b91c1c", fontSize: 12 }}>{emailState.message}</div>
            ) : emailState.status === "sent" ? (
              <div style={{ color: "#166534", fontSize: 12 }}>E-posta gönderildi.</div>
            ) : null}
          </div>
        </div>
      </header>

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Müşteri Bilgileri</h3>
        <div className={styles.card}>
          <div className={styles.kv}>
            <div className={styles.k}>Müşteri</div>
            <div className={styles.vStrong}>{customerName || "-"}</div>
          </div>
          <div className={styles.kv}>
            <div className={styles.k}>Vergi / TCKN</div>
            <div>{customerTaxOrId || "-"}</div>
          </div>
          <div className={styles.kv}>
            <div className={styles.k}>Vergi Dairesi</div>
            <div>{customerTaxOffice || "-"}</div>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Araç Bilgileri</h3>
        <div className={styles.card}>
          <div className={styles.kv}>
            <div className={styles.k}>Araç</div>
            <div className={styles.vStrong}>{vehicleLabel || "-"}</div>
          </div>
          <div className={styles.kv}>
            <div className={styles.k}>Adet</div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div>
                {isVehicleCountEditing ? (
                  <input
                    ref={vehicleCountInputRef}
                    className={`${styles.input} ${styles.noPrint}`}
                    inputMode="numeric"
                    value={vehicleCountInput}
                    onChange={(e) => {
                      setVehicleCountInput(e.target.value);
                      setVehicleCountSave({ status: "idle" });
                    }}
                    aria-label="Araç adedi"
                    style={{ width: 80 }}
                    placeholder="Adet"
                  />
                ) : (
                  <span>{vehicleCount ?? "-"}</span>
                )}
              </div>
              <button
                type="button"
                className={`${styles.iconButtonSubtle} ${styles.noPrint}`}
                onClick={() => {
                  const current = toNumber(vehicleCount);
                  const nextValue =
                    typeof current === "number" ? String(Math.trunc(current)) : vehicleCountInput || "1";
                  setVehicleCountInput(nextValue);
                  setVehicleCountSave({ status: "idle" });
                  setIsVehicleCountEditing(true);
                  queueMicrotask(() => {
                    if (vehicleCountInputRef.current) {
                      vehicleCountInputRef.current.focus();
                      vehicleCountInputRef.current.select();
                    }
                  });
                }}
                title="Araç adedini düzenle"
                aria-label="Araç adedini düzenle"
              >
                <svg
                  className={styles.icon}
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M12 20h9"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5Z"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
          <div className={styles.kv}>
            <div className={styles.k}>Renk</div>
            <div>{vehicleColor || "-"}</div>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <h3 className={styles.sectionTitle} style={{ marginBottom: 0 }}>
            Teklif Bilgileri
          </h3>
          <div className={styles.metaLabel}>
            Referans: {computed?.hasCustomerPrice ? "Müşteri fiyatı" : "En yüksek bayi"}
          </div>
        </div>

        <div className={styles.tableWrap} style={{ marginTop: 8 }}>
          <table className={styles.table}>
            <thead>
              <tr className={styles.tableHeaderRow}>
                <th className={styles.th}>Sıra</th>
                <th className={styles.th}>Yetkili Satıcılar</th>
                <th className={styles.th}>Nakit Fiyat</th>
                <th className={styles.th}>Kredili Fiyat</th>
                <th className={styles.th}>Kredi Tutarı</th>
                <th className={styles.th}>Vade</th>
                <th className={styles.th}>Faiz</th>
                <th className={styles.th}>Seç</th>
              </tr>
            </thead>
            <tbody>
              {(formRows ?? []).map((row, index) => {
                const cashValue = row.cash_price;
                const creditValue = row.credit_price;
                const selected = row.is_selected;
                const dealerName = `Bayi ${index + 1}`;
                return (
                  <tr
                    key={row.dealer_id}
                    className={`${styles.tr} ${selected ? styles.trSelected : ""}`}
                  >
                    <td className={styles.td}>{index + 1}</td>
                    <td className={styles.td}>{dealerName}</td>
                    <td className={styles.td}>
                      <span className={styles.printOnly}>{cashValue || "-"}</span>
                      <input
                        className={`${styles.input} ${styles.noPrint}`}
                        inputMode="numeric"
                        value={cashValue}
                        placeholder="0"
                        onChange={(e) => {
                          const next = formatTryCurrencyInput(e.target.value);
                          setFormRows((prev) => {
                            if (!prev) return prev;
                            return prev.map((p) =>
                              p.dealer_id === row.dealer_id ? { ...p, cash_price: next } : p,
                            );
                          });
                        }}
                      />
                    </td>
                    <td className={styles.td}>
                      <span className={styles.printOnly}>{creditValue || "-"}</span>
                      <input
                        className={`${styles.input} ${styles.noPrint}`}
                        inputMode="numeric"
                        value={creditValue}
                        placeholder="0"
                        onChange={(e) => {
                          const next = formatTryCurrencyInput(e.target.value);
                          setFormRows((prev) => {
                            if (!prev) return prev;
                            return prev.map((p) =>
                              p.dealer_id === row.dealer_id ? { ...p, credit_price: next } : p,
                            );
                          });
                        }}
                      />
                    </td>
                    <td className={styles.td}>
                      <span className={styles.printOnly}>{row.credit_amount || "-"}</span>
                      <input
                        className={`${styles.input} ${styles.noPrint}`}
                        inputMode="numeric"
                        value={row.credit_amount}
                        placeholder="-"
                        onChange={(e) => {
                          const next = formatTryCurrencyInput(e.target.value);
                          setFormRows((prev) => {
                            if (!prev) return prev;
                            return prev.map((p) =>
                              p.dealer_id === row.dealer_id ? { ...p, credit_amount: next } : p,
                            );
                          });
                        }}
                      />
                    </td>
                    <td className={styles.td}>
                      <span className={styles.printOnly}>
                        {row.credit_term_months ? `${row.credit_term_months} ay` : "-"}
                      </span>
                      <select
                        className={`${styles.input} ${styles.noPrint}`}
                        value={row.credit_term_months}
                        onChange={(e) => {
                          const next = e.target.value;
                          setFormRows((prev) => {
                            if (!prev) return prev;
                            return prev.map((p) =>
                              p.dealer_id === row.dealer_id ? { ...p, credit_term_months: next } : p,
                            );
                          });
                        }}
                      >
                        <option value="">-</option>
                        {Array.from({ length: 60 }, (_, i) => i + 1).map((m) => (
                          <option key={m} value={String(m)}>
                            {m} ay
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={styles.td}>
                      <span className={styles.printOnly}>{row.credit_interest_rate || "-"}</span>
                      <input
                        className={`${styles.input} ${styles.noPrint}`}
                        inputMode="numeric"
                        value={row.credit_interest_rate}
                        placeholder="%0"
                        onChange={(e) => {
                          const next = formatPercentInput(e.target.value);
                          setFormRows((prev) => {
                            if (!prev) return prev;
                            return prev.map((p) =>
                              p.dealer_id === row.dealer_id ? { ...p, credit_interest_rate: next } : p,
                            );
                          });
                        }}
                      />
                    </td>
                    <td className={styles.td}>
                      <span className={styles.printOnly}>{selected ? "Evet" : "Hayır"}</span>
                      <input
                        className={styles.noPrint}
                        type="checkbox"
                        checked={selected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFormRows((prev) => {
                            if (!prev) return prev;
                            return prev.map((p) =>
                              p.dealer_id === row.dealer_id
                                ? { ...p, is_selected: checked }
                                : { ...p, is_selected: checked ? false : p.is_selected },
                            );
                          });
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => {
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
            }}
            disabled={saveState.status === "saving"}
          >
            {saveState.status === "saving" ? "Kaydediliyor…" : "Kaydet"}
          </button>

          <button
            type="button"
            className={`${styles.iconButtonSubtle} ${styles.noPrint}`}
            aria-label={
              isConsultancyEditing
                ? "Danışmanlık ücreti düzenlemeyi kapat"
                : "Danışmanlık ücretini düzenle"
            }
            onClick={toggleConsultancyEditor}
          >
            {isConsultancyEditing ? (
              <svg
                className={styles.icon}
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M6 6L18 18M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg
                className={styles.icon}
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M12 20h9"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5Z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>

          {saveState.status === "saved" ? (
            <span className={styles.successText}>Kaydedildi.</span>
          ) : null}
          {saveState.status === "error" ? (
            <span className={styles.errorText}>{saveState.message}</span>
          ) : null}
        </div>
      </section>

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Değerlendirme Özeti</h3>
        <div className={styles.summary}>
          <div style={{ marginBottom: 10, color: "rgba(17,24,39,0.85)", lineHeight: 1.45 }}>
            Yetkili satıcı teklifleri arasında yapılan karşılaştırma sonucunda araç başına {formatMoney(computed?.vehicleAdvantage ?? null)} düzeyinde bir avantaj sağlanmıştır. Danışmanlık hizmet bedeli düşüldükten sonra müşteriye kalan net avantaj {formatMoney(computed?.netTotalAdvantage ?? null)} olup, bu çalışma en uygun koşullarla satın alma yapabilmeniz için optimize edilmiştir.
          </div>
          <div className={styles.summaryRow}>
            <span>Araç Başı Avantaj</span>
            <span>{formatMoney(computed?.vehicleAdvantage ?? null)}</span>
          </div>
          <div className={styles.summaryRow}>
            <span>Toplam Avantaj</span>
            <span>{formatMoney(computed?.totalAdvantage ?? null)}</span>
          </div>
          <div className={styles.summaryRow}>
            <span>Danışmanlık Ücreti</span>
            <span className={styles.summaryRight}>
              <span>{formatMoney(computed?.consultancyTotal ?? null)}</span>
            </span>
          </div>

          {isConsultancyEditing ? (
            <div className={`${styles.summaryEditRow} ${styles.noPrint}`}>
              <input
                className={styles.inlineInput}
                ref={consultancyInputRef}
                value={consultancyOverride}
                inputMode="numeric"
                onChange={(e) => {
                  setConsultancyOverrideSave({ status: "idle" });
                  setConsultancyOverride(formatTryCurrencyInput(e.target.value));
                }}
                placeholder="15.000₺"
                aria-label="Danışmanlık ücreti manuel"
              />
              <button
                type="button"
                className={styles.inlineButton}
                disabled={consultancyOverrideSave.status === "saving"}
                onClick={() => {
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
                }}
              >
                {consultancyOverrideSave.status === "saving" ? "Kaydediliyor…" : "Kaydet"}
              </button>
              <button
                type="button"
                className={styles.inlineButtonSecondary}
                disabled={consultancyOverrideSave.status === "saving"}
                onClick={() => {
                  setConsultancyOverride("");
                  void (async () => {
                    try {
                      await onSaveConsultancyOverride(null);
                      setIsConsultancyEditing(false);
                    } catch (error) {
                      setConsultancyOverrideSave({
                        status: "error",
                        message: error instanceof Error ? error.message : "Unknown error",
                      });
                    }
                  })();
                }}
              >
                Otomatik
              </button>
              <span className={styles.inlineStatus}>
                {consultancyOverrideSave.status === "saved" ? "Kaydedildi" : ""}
                {consultancyOverrideSave.status === "error" ? consultancyOverrideSave.message : ""}
              </span>
            </div>
          ) : null}
          <div className={styles.summaryHighlight}>
            <span>Danışmanlık Ücreti Sonrası Net Avantaj</span>
            <span>{formatMoney(computed?.netTotalAdvantage ?? null)}</span>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.hrTop}>
          <div style={{ display: "grid", gap: 10 }}>
            <div className={styles.kv}>
              <div className={styles.k}>E-posta</div>
              <div className={styles.vStrong}>byardimoglu@gmail.com</div>
            </div>
            <div className={styles.kv}>
              <div className={styles.k}>Telefon</div>
              <div className={styles.vStrong}>0506 280 25 35</div>
            </div>
          </div>

          <h3 className={styles.sectionTitle} style={{ marginTop: 12 }}>
            Bilgilendirme Notu
          </h3>
          <div className={styles.paragraphs}>
            <p style={{ margin: 0 }}>
              Müşteri adına araç fiyat araştırması yapılır, Türkiye genelindeki yetkili satıcılar
              nezdinde en uygun fiyat bulunur ve müşteriyle paylaşılır.
            </p>
            <p style={{ margin: 0 }}>
              Bu hizmet, yalnızca fiyat araştırması ve bilgilendirme amaçlıdır. Aracın tedarik,
              satış, ödeme, kredi, takas, ruhsat işlemleri veya teslimat süreçleri doğrudan müşteri
              ile ilgili yetkili satıcı arasında gerçekleşir.
            </p>
            <p style={{ margin: 0 }}>
              Hizmet karşılığında alınan araştırma/ön çalışma ücreti, yalnızca fiyat araştırma
              sürecini kapsar. Müşterinin aracı satın alıp almaması, bu ücretin iade edileceği
              anlamına gelmez.
            </p>
            <p style={{ margin: 0 }}>
              Sunulan fiyatlar danışman tarafından değil, ilgili yetkili satıcılar tarafından
              sağlanır. Araç fiyatı, stok durumu, teslim süresi, vergilendirme esasları ve teslim
              sonrası oluşabilecek durumlar tamamen yetkili satıcının sorumluluğundadır.
            </p>
            <p style={{ margin: 0 }}>
              Müşteri, hizmeti onayladıktan sonra ilgili bayinin firma adı ve iletişim bilgileri
              paylaşılır. Bu aşamadan itibaren danışman, satış sürecine taraf değildir.
            </p>
          </div>
        </div>
      </section>

      <div className={styles.note}>
        Not: Müşteri ekranında gerçek bayi isimleri gösterilmez; “Bayi 1, Bayi 2 …” kullanılır.
      </div>
    </div>
  );
}
