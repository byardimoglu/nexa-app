"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";

import ui from "@/app/_components/panelUi.module.css";
import ThemeLogo from "@/app/_components/ThemeLogo";
import { customerDisplayLabel } from "@/app/_components/CustomerPicker";
import RentalQuoteRows, {
  RentalOptionsTable,
  isBlankRentalRowDraft,
  makeRentalRowDraft,
  rentalRowDraftFromApi,
  rentalRowDraftToApi,
  rentalRowView,
  rentalVehicleParts,
  type RentalRowDraft,
} from "@/app/_components/RentalQuoteRows";
import {
  OFFER_STATUS_KEYS,
  formatRentRange,
  formatTrNumber,
  rentalOfferStatus,
  statusChipClass,
} from "@/app/rental-researches/rentalStatus";

import { normalizeForCompare } from "@/lib/text/normalize";
import { fetchAllVehicles, type VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleDisplayLabel, vehicleOptionLabel } from "@/lib/vehicles/labels";
import { calcRental } from "@/lib/rental/calc";
import { parseTryCurrencyInput } from "@/lib/rental/format";

import styles from "../../offers/[id]/OfferDetail.module.css";

type Row = Record<string, unknown>;

type RentalOfferDetailApi =
  | {
      ok: true;
      offer: Row;
      customer: Row | null;
      companyPrices: Row[];
      companies: Row[];
      vehicles: Row[];
    }
  | { ok: false; error: string };

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function pickFirst(row: unknown, keys: string[]): string {
  for (const k of keys) {
    const v = getString(row, k);
    if (v) return v;
  }
  return "";
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

function toIsoDateInput(value: unknown): string {
  if (typeof value !== "string") return "";
  const head = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : "";
}

function firstEmailFromCustomer(customer: unknown): string {
  const keys = ["email", "e_mail", "mail", "email_address", "contact_email", "customer_email"];
  for (const k of keys) {
    const v = getString(customer, k);
    if (v.trim()) return v.trim();
  }
  return "";
}

function toSafeAsciiSlug(value: string): string {
  return (value || "")
    .trim()
    // Dotless ı has no combining mark for NFD to strip, so without this it fell
    // through to the non-alphanumeric rule and turned "Yıldız" into "Y_ld_z".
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

function timestampForFilename(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}${pad2(
    date.getHours(),
  )}${pad2(date.getMinutes())}`;
}

function takeTokens(slug: string, maxTokens: number): string {
  return slug
    .split("_")
    .filter(Boolean)
    .slice(0, maxTokens)
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
    .join("_");
}

function buildPdfBaseName(input: {
  desiredTitle?: string;
  offer: Row;
  customerName: string;
}): string {
  if (input.desiredTitle && input.desiredTitle.trim()) return input.desiredTitle.trim();

  const createdRaw = input.offer.created_at ?? input.offer.offer_date;
  const created = typeof createdRaw === "string" ? new Date(createdRaw) : new Date();
  const customerSlug = takeTokens(toSafeAsciiSlug(input.customerName), 2) || "Musteri";
  const ts = timestampForFilename(Number.isNaN(created.getTime()) ? new Date() : created);

  return `Kiralama_${customerSlug}_${ts}`;
}

/**
 * Customer-facing documents never name the leasing companies — the customer
 * should not contact them directly, same rule the purchase offer follows with
 * "Bayi 1". Numbering is per company, so a firm quoting three cars stays one
 * "Firma N" across all of its rows.
 */
function buildCompanyAliases(rows: RentalRowDraft[]): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const row of rows) {
    const id = row.company_id.trim();
    if (!id || aliases.has(id)) continue;
    aliases.set(id, `Firma ${aliases.size + 1}`);
  }
  return aliases;
}

export function RentalOfferDetail({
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
  onOfferUpdated?: (offer: Row) => void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: RentalOfferDetailApi & { ok: true } }
  >({ status: "loading" });

  const [rows, setRows] = useState<RentalRowDraft[]>([]);
  const [vehiclesAll, setVehiclesAll] = useState<VehicleCatalogRow[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [offerDateInput, setOfferDateInput] = useState("");

  const [saveState, setSaveState] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved" }
    | { status: "error"; message: string }
  >({ status: "idle" });
  const [statusUpdate, setStatusUpdate] = useState<
    { status: "idle" } | { status: "saving" } | { status: "error"; message: string }
  >({ status: "idle" });
  const [emailState, setEmailState] = useState<
    | { status: "idle" }
    | { status: "sending" }
    | { status: "sent" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const autoPrintDoneRef = useRef(false);
  const docRef = useRef<HTMLDivElement | null>(null);

  const fetchDetail = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetch(`/api/rental-offers/${id}`, { cache: "no-store", signal });
      const json = (await res.json().catch(() => null)) as RentalOfferDetailApi | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);
      return json;
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const json = await fetchDetail(controller.signal);
        setState({ status: "success", data: json });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    })();
    return () => controller.abort();
  }, [fetchDetail]);

  // The catalogue is only needed once the user opens the row editor.
  useEffect(() => {
    if (!editorOpen || vehiclesAll.length > 0) return;
    void (async () => {
      try {
        const all = await fetchAllVehicles();
        setVehiclesAll(
          [...all].sort((a, b) =>
            normalizeForCompare(vehicleOptionLabel(a)).localeCompare(
              normalizeForCompare(vehicleOptionLabel(b)),
              "tr-TR",
            ),
          ),
        );
      } catch {
        // the editor still works, just without the vehicle catalogue
      }
    })();
  }, [editorOpen, vehiclesAll.length]);

  useEffect(() => {
    if (state.status !== "success") return;

    setOfferDateInput(toIsoDateInput(state.data.offer.offer_date ?? state.data.offer.created_at));

    const companiesById = new Map<string, Row>();
    for (const c of state.data.companies ?? []) {
      const cid = getString(c, "id");
      if (cid) companiesById.set(cid, c);
    }

    const vehiclesById = new Map<string, Row>();
    for (const v of state.data.vehicles ?? []) {
      const vid = getString(v, "id");
      if (vid) vehiclesById.set(vid, v);
    }

    const next = (state.data.companyPrices ?? []).map((p) =>
      rentalRowDraftFromApi(p, companiesById, vehiclesById),
    );
    setRows(next.length ? next : [makeRentalRowDraft()]);
    setSaveState({ status: "idle" });
  }, [state]);

  const computed = useMemo(
    () =>
      calcRental(
        rows.map((r) => ({
          monthlyPrice: parseTryCurrencyInput(r.monthly_price),
          vehicleCount: Number(r.vehicle_count.replace(/\D+/g, "")) || 1,
          termMonths: Number(r.term_months) || null,
          isSelected: r.is_selected,
        })),
      ),
    [rows],
  );

  async function preparePrint(pdfBaseName: string): Promise<() => void> {
    const root = document.documentElement;
    const previousTitle = document.title;
    document.title = pdfBaseName;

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

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    function measure(width: string, height: string) {
      const probe = document.createElement("div");
      probe.style.position = "absolute";
      probe.style.left = "-10000px";
      probe.style.top = "0";
      probe.style.width = width;
      probe.style.height = height;
      document.body.appendChild(probe);
      const rect = probe.getBoundingClientRect();
      document.body.removeChild(probe);
      return rect;
    }

    const pageRect = measure("210mm", "297mm");
    const marginPx = measure("10mm", "10mm").height;

    const docEl = docRef.current;
    if (!docEl) {
      root.style.setProperty("--nexa-print-scale", "1");
      return cleanup;
    }

    const docRect = docEl.getBoundingClientRect();
    const printableWidth = Math.max(1, pageRect.width - marginPx * 2);
    const printableHeight = Math.max(1, pageRect.height - marginPx * 2);
    const sx = printableWidth / Math.max(1, docRect.width);
    const sy = printableHeight / Math.max(1, docRect.height);
    root.style.setProperty("--nexa-print-scale", String(Math.max(0.5, Math.min(1, sx, sy))));

    window.addEventListener("afterprint", cleanup, { once: true });
    return cleanup;
  }

  async function renderPdfBase64(fileBaseName: string): Promise<{ base64: string; fileName: string }> {
    const el = docRef.current;
    if (!el) throw new Error("Teklif dokümanı bulunamadı");

    const canvas = await html2canvas(el, {
      backgroundColor: "#ffffff",
      scale: 1.6,
      useCORS: true,
      logging: false,
      windowWidth: document.documentElement.clientWidth,
      windowHeight: document.documentElement.clientHeight,
    });

    const pdf = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
    const margin = 10;
    const maxWidth = pdf.internal.pageSize.getWidth() - margin * 2;
    const maxHeight = pdf.internal.pageSize.getHeight() - margin * 2;

    // Fit the capture to the page width, then slice it down the page height.
    // Squeezing a many-row offer onto a single sheet would make it unreadable.
    const mmPerPx = maxWidth / canvas.width;
    const pageSlicePx = Math.max(1, Math.floor(maxHeight / mmPerPx));

    for (let y = 0, page = 0; y < canvas.height; y += pageSlicePx, page += 1) {
      const sliceHeight = Math.min(pageSlicePx, canvas.height - y);

      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = sliceHeight;

      const ctx = slice.getContext("2d");
      if (!ctx) throw new Error("PDF için canvas oluşturulamadı");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, y, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);

      if (page > 0) pdf.addPage();
      pdf.addImage(
        slice.toDataURL("image/jpeg", 0.86),
        "JPEG",
        margin,
        margin,
        maxWidth,
        sliceHeight * mmPerPx,
        undefined,
        "FAST",
      );
    }

    const blob = pdf.output("blob");
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("PDF okunamadı"));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(blob);
    });

    return { base64, fileName: `${fileBaseName}.pdf` };
  }

  useEffect(() => {
    if (!autoPrint) return;
    if (state.status !== "success") return;
    if (autoPrintDoneRef.current) return;
    autoPrintDoneRef.current = true;

    let cancelled = false;

    void (async () => {
      try {
        await (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
      } catch {
        // ignore
      }
      if (cancelled) return;

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (cancelled) return;

      const name = buildPdfBaseName({
        desiredTitle,
        offer: state.data.offer,
        customerName: customerDisplayLabel(state.data.customer, ""),
      });

      const cleanup = await preparePrint(name);
      if (cancelled) {
        cleanup();
        return;
      }

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      window.print();
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrint, state.status]);

  if (state.status === "loading") {
    return (
      <div className={`${ui.page} ${styles.root}`}>
        <p className={ui.note} role="status">
          Kiralama teklifi yükleniyor…
        </p>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className={`${ui.page} ${styles.root}`}>
        <p className={ui.errorText} role="alert">
          {state.message}
        </p>
      </div>
    );
  }

  const { offer, customer } = state.data;
  const offerNo = getString(offer, "offer_no") || id;
  const status = getString(offer, "status");
  const createdAt = formatDate(offer.offer_date ?? offer.created_at);

  const customerName = customerDisplayLabel(customer, getString(offer, "customer_id"));
  const customerTaxOrId = pickFirst(customer, ["tax_number", "tax_no", "tckn", "identity_no", "vat_no"]);
  const customerTaxOffice = pickFirst(customer, ["tax_office", "tax_district", "vergi_dairesi"]);

  const pdfBaseName = buildPdfBaseName({ desiredTitle, offer, customerName });

  const vehiclesById = new Map<string, Row>();
  for (const v of state.data.vehicles ?? []) {
    const vid = getString(v, "id");
    if (vid) vehiclesById.set(vid, v);
  }

  // Belgede ve tabloda araç adları: kayıtlı araçlar, düzenlerken seçilenler için katalog.
  const allVehiclesById = new Map<string, Row>();
  for (const v of vehiclesAll) allVehiclesById.set(String(v.id), v as unknown as Row);
  for (const [vid, v] of vehiclesById) allVehiclesById.set(vid, v);

  const selectedRow = computed.selectedIndex >= 0 ? rows[computed.selectedIndex] : null;
  const companyAliases = buildCompanyAliases(rows);

  const statusInfo = rentalOfferStatus(status || "draft");
  const approvedDate =
    typeof offer.approved_date === "string" && offer.approved_date ? formatDate(offer.approved_date) : "";
  const sourceResearchId = getString(offer, "source_research_id");
  const companyCount = new Set(rows.map((r) => r.company_id).filter(Boolean)).size;
  const priceRange = formatRentRange(computed.minMonthlyPrice, computed.maxMonthlyPrice);
  const selectedView = selectedRow ? rentalRowView(selectedRow) : null;
  const selectedAlias = selectedRow ? (companyAliases.get(selectedRow.company_id.trim()) ?? "Firma") : "";
  const selectedVehicleLabel = selectedRow
    ? vehicleDisplayLabel(allVehiclesById.get(selectedRow.vehicle_id) ?? null, selectedRow.vehicle_id)
    : "";

  async function patchOffer(payload: Record<string, unknown>) {
    const res = await fetch(`/api/rental-offers/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
    if (!json || json.ok === false) throw new Error(json?.error ?? "Kaydedilemedi");
  }

  async function onSave() {
    const filled = rows.filter((r) => !isBlankRentalRowDraft(r));
    if (filled.some((r) => !r.company_id.trim())) {
      setSaveState({ status: "error", message: "Her satırda kiralama firması seçilmeli" });
      return;
    }
    if (filled.some((r) => !r.vehicle_id.trim())) {
      setSaveState({ status: "error", message: "Her satırda araç seçilmeli" });
      return;
    }

    setSaveState({ status: "saving" });
    try {
      await patchOffer({ offer_date: offerDateInput || null });

      const res = await fetch(`/api/rental-offers/${id}/company-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: filled.map(rentalRowDraftToApi) }),
      });
      const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!json || json.ok === false) throw new Error(json?.error ?? "Kaydedilemedi");

      const fresh = await fetchDetail();
      setState({ status: "success", data: fresh });
      onOfferUpdated?.(fresh.offer);
      setSaveState({ status: "saved" });
      window.setTimeout(() => setSaveState({ status: "idle" }), 4000);
    } catch (error) {
      setSaveState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  async function onUpdateStatus(nextStatus: string) {
    const next = nextStatus.trim();
    if (!next || next === status) return;
    setStatusUpdate({ status: "saving" });
    try {
      await patchOffer({ status: next });
      const fresh = await fetchDetail();
      setState({ status: "success", data: fresh });
      onOfferUpdated?.(fresh.offer);
      setStatusUpdate({ status: "idle" });
    } catch (error) {
      setStatusUpdate({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  async function onSendEmail() {
    try {
      setEmailState({ status: "sending" });
      const to = window.prompt("Gönderilecek e-posta adresi", firstEmailFromCustomer(customer));
      if (!to) {
        setEmailState({ status: "idle" });
        return;
      }

      const { base64, fileName } = await renderPdfBase64(pdfBaseName);
      const res = await fetch(`/api/rental-offers/${id}/send-email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to, pdfBase64: base64, fileName }),
      });
      const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!json || json.ok === false) throw new Error(json?.error ?? "E-posta gönderilemedi");

      setEmailState({ status: "sent" });
      window.setTimeout(() => setEmailState({ status: "idle" }), 4000);
    } catch (error) {
      setEmailState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  function onDownloadPdf() {
    if (printMode === "modal") {
      // No onepage: a rental offer can hold many rows, and squeezing
      // them onto one sheet overflows into blank pages.
      const url = `/rental-offers/${id}?autoprint=1&title=${encodeURIComponent(pdfBaseName)}`;
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    void preparePrint(pdfBaseName).then(async (cleanup) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      window.print();
      return cleanup;
    });
  }

  const currentStatus = status || "draft";
  const statusSaving = statusUpdate.status === "saving";

  return (
    <div className={`${ui.page} ${styles.root}`}>
      <div className={`${styles.screen} ${styles.noPrint}`}>
        {printMode === "page" ? (
          <Link className={styles.back} href="/rental-offers">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3L5 8l5 5" />
            </svg>
            Kiralama teklifleri
          </Link>
        ) : null}

        <div className={styles.titleBlock}>
          <div className={styles.titleRow}>
            <h1 className={`${ui.h1} ${styles.title}`}>
              {offerNo} · {customerName}
            </h1>
            <span className={statusChipClass(statusInfo.tone)}>{statusInfo.label}</span>
          </div>
          <span className={styles.metaLine}>
            Teklif {createdAt}
            {approvedDate ? ` · Onay ${approvedDate}` : ""}
            {sourceResearchId ? (
              <>
                {" · "}
                <Link href={`/rental-researches/${sourceResearchId}`}>Kaynak taslak</Link>
              </>
            ) : null}
            {" · Kiralama, müşteriden ücret alınmaz"}
          </span>
        </div>

        <div className={styles.toolbar} role="toolbar" aria-label="Teklif işlemleri">
          <button type="button" onClick={onDownloadPdf} className={`${ui.btn} ${ui.btnPrimary}`}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 2v8M4.5 6.8L8 10.3l3.5-3.5M2.5 13.5h11" />
            </svg>
            PDF olarak indir
          </button>
          <button
            type="button"
            onClick={() => void onSendEmail()}
            className={`${ui.btn} ${ui.btnSecondary}`}
            disabled={emailState.status === "sending"}
          >
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
              <rect x="1.5" y="3" width="13" height="10" rx="1.5" />
              <path d="M2 4l6 5 6-5" />
            </svg>
            {emailState.status === "sending" ? "Gönderiliyor…" : "E-posta ile gönder"}
          </button>
          <button
            type="button"
            className={`${ui.btn} ${ui.btnSecondary}`}
            onClick={() => setEditorOpen((v) => !v)}
            aria-expanded={editorOpen}
            aria-controls="rental-offer-options"
          >
            {editorOpen ? "Düzenlemeyi kapat" : "Düzenle"}
          </button>
        </div>

        {emailState.status === "error" ? (
          <p className={styles.alertError} role="alert">
            {emailState.message}
          </p>
        ) : emailState.status === "sent" ? (
          <p className={styles.alertOk} role="status">
            E-posta gönderildi.
          </p>
        ) : null}

        <div className={`${ui.kpis} ${styles.kpis2}`}>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Önerilen aylık kira</span>
            <span className={`${ui.kpiValue} ${styles.kpiNum}`}>
              {computed.selectedMonthlyPrice !== undefined
                ? `${formatTrNumber(computed.selectedMonthlyPrice)} ₺`
                : "—"}
            </span>
            <span className={ui.kpiHint}>
              {selectedRow ? `+ KDV, araç başına · ${selectedAlias}` : "Önerilen seçenek işaretlenmedi"}
            </span>
          </div>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Aylık toplam</span>
            <span className={`${ui.kpiValue} ${styles.kpiNum}`}>
              {computed.selectedTotals.monthlyTotal !== undefined
                ? `${formatTrNumber(computed.selectedTotals.monthlyTotal)} ₺`
                : "—"}
            </span>
            <span className={ui.kpiHint}>
              {selectedView ? `+ KDV · ${selectedView.count} araç` : "önerilen seçenek için"}
            </span>
          </div>
          <div className={`${ui.kpi} ${styles.kpiDark}`}>
            <span className={`${ui.kpiLabel} ${styles.kpiDarkSub}`}>Sözleşme toplamı</span>
            <span className={`${ui.kpiValue} ${styles.kpiNum}`}>
              {computed.selectedTotals.contractTotal !== undefined
                ? `${formatTrNumber(computed.selectedTotals.contractTotal)} ₺`
                : "—"}
            </span>
            <span className={`${ui.kpiHint} ${styles.kpiDarkSub}`}>
              {selectedView?.term ? `+ KDV · ${selectedView.term} ay` : "süre ve kira girilince"}
            </span>
          </div>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Kapsam</span>
            <span className={`${ui.kpiValue} ${styles.kpiNum}`}>{computed.rowCount} seçenek</span>
            <span className={ui.kpiHint}>
              {companyCount} firma{priceRange ? ` · ${priceRange} aralığı` : ""}
            </span>
          </div>
        </div>

        <section
          className={ui.section}
          id="rental-offer-options"
          aria-labelledby="rental-offer-options-title"
        >
          <div className={styles.sectionTop}>
            <h2 id="rental-offer-options-title" className={ui.h2}>
              {editorOpen ? "Seçenekleri düzenle" : "Kiralama seçenekleri"}
            </h2>
            <span className={ui.sectionSub}>
              {editorOpen
                ? "Teklif tarihi ve seçenekler birlikte kaydedilir."
                : "Firma adları yalnızca panelde görünür; müşteri dosyasında “Firma 1” gibi yazar."}
            </span>
          </div>

          {editorOpen ? (
            <>
              <div className={styles.editorBar}>
                <label className={`${ui.fieldLabel} ${styles.dateField}`}>
                  Teklif tarihi
                  <input
                    className={ui.input}
                    type="date"
                    value={offerDateInput}
                    onChange={(e) => setOfferDateInput(e.target.value)}
                  />
                </label>
              </div>

              <RentalQuoteRows rows={rows} vehicles={vehiclesAll} onChange={setRows} />

              <div className={styles.saveRow}>
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnPrimary}`}
                  onClick={() => void onSave()}
                  disabled={saveState.status === "saving"}
                >
                  {saveState.status === "saving" ? "Kaydediliyor…" : "Kaydet"}
                </button>
                {saveState.status === "saved" ? (
                  <span className={styles.alertOk} role="status">
                    Kaydedildi.
                  </span>
                ) : null}
                {saveState.status === "error" ? (
                  <span className={styles.alertError} role="alert">
                    {saveState.message}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <RentalOptionsTable
              rows={rows}
              vehiclesById={allVehiclesById}
              aliasFor={(r) => companyAliases.get(r.company_id.trim())}
              emptyText="Henüz kiralama teklifi eklenmemiş."
            />
          )}
        </section>
        <div className={styles.cardsRow}>
          <section className={ui.section} aria-labelledby="rental-offer-status-title">
            <h2 id="rental-offer-status-title" className={styles.h2Small}>
              Durumu değiştir
            </h2>
            <div className={styles.statusGrid} role="group" aria-label="Teklif durumu">
              {OFFER_STATUS_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={styles.opt}
                  aria-pressed={currentStatus === key}
                  disabled={statusSaving}
                  onClick={() => void onUpdateStatus(key)}
                >
                  {rentalOfferStatus(key).label}
                </button>
              ))}
            </div>
            <p className={styles.smallNote} role="status">
              {statusSaving ? "Kaydediliyor…" : "Seçtiğiniz durum hemen kaydedilir."}
              {approvedDate ? ` Onay tarihi: ${approvedDate}.` : ""}
            </p>
            {statusUpdate.status === "error" ? (
              <p className={styles.alertError} role="alert">
                {statusUpdate.message}
              </p>
            ) : null}
          </section>

          <section className={ui.section} aria-labelledby="rental-offer-customer-title">
            <h2 id="rental-offer-customer-title" className={styles.h2Small}>
              Müşteri
            </h2>
            <div className={ui.kv}>
              <div className={ui.kvRow}>
                <span>Müşteri</span>
                <span>{customerName || "—"}</span>
              </div>
              <div className={ui.kvRow}>
                <span>Vergi dairesi</span>
                <span>{customerTaxOffice || "—"}</span>
              </div>
              <div className={ui.kvRow}>
                <span>Vergi no / TCKN</span>
                <span>{customerTaxOrId || "—"}</span>
              </div>
            </div>
          </section>
        </div>

        <div className={styles.docIntro}>
          <h2 className={ui.h2}>Müşteri dosyası</h2>
          <span className={ui.sectionSub}>
            Yazdırılan ve e-postayla gönderilen belge. Değişiklikler kaydedilmeden de burada görünür.
          </span>
        </div>
      </div>

      <div className={styles.docStage}>
        <article ref={docRef} className={`${styles.doc} nexa-rental-doc`} aria-label="Müşteri dosyası">
          <header className={styles.docHeader}>
            <div className={styles.brandBox}>
              <ThemeLogo className={styles.docLogo} alt="Plakasız" width={180} height={60} />
              <span className={styles.tagline}>Sıfır araçta fiyat ve kiralama araştırması</span>
            </div>
            <dl className={styles.docMeta}>
              <dt>Kiralama teklif no</dt>
              <dd className={styles.docNo}>{offerNo}</dd>
              <dt>Tarih</dt>
              <dd>{createdAt}</dd>
            </dl>
          </header>

          <div className={styles.docTitle}>
            <h1 className={styles.docH1}>Operasyonel Kiralama Teklif Karşılaştırması</h1>
            <p className={styles.docLead}>
              Operasyonel kiralama firmalarından alınan tekliflerin karşılaştırmalı özeti.
            </p>
          </div>

          <div className={styles.customerStrip}>
            <span className={styles.stripLabel}>MÜŞTERİ BİLGİLERİ</span>
            <span className={styles.stripName}>{customerName || "-"}</span>
            {customerTaxOffice ? (
              <span className={styles.stripItem}>
                Vergi dairesi: <strong>{customerTaxOffice}</strong>
              </span>
            ) : null}
            {customerTaxOrId ? (
              <span className={styles.stripItem}>
                Vergi no / TCKN: <strong>{customerTaxOrId}</strong>
              </span>
            ) : null}
          </div>

          <div className={styles.docH2Row}>
            <h2 className={styles.docH2}>Kiralama teklifleri</h2>
            <span className={styles.docNote}>Tüm bedeller aylık ve KDV hariçtir.</span>
          </div>

          <table className={styles.docTable}>
            <thead>
              <tr>
                <th scope="col" className={`${styles.cSira} ${styles.first}`}>
                  Sıra
                </th>
                <th scope="col" className={styles.cFirma}>
                  Kiralama firması
                </th>
                <th scope="col" className={styles.cArac}>
                  Araç
                </th>
                <th scope="col" className={styles.cDurum}>
                  Durum
                </th>
                <th scope="col" className={`${styles.cSure} ${styles.r}`}>
                  Süre
                </th>
                <th scope="col" className={`${styles.cKm} ${styles.r}`}>
                  Yıllık km
                </th>
                <th scope="col" className={`${styles.cAdet} ${styles.r}`}>
                  Adet
                </th>
                <th scope="col" className={`${styles.cKira} ${styles.r}`}>
                  Aylık kira (₺ + KDV)
                </th>
                <th scope="col" className={styles.scope}>
                  Kapsam
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const vehicle = allVehiclesById.get(row.vehicle_id) ?? null;
                const parts = vehicle
                  ? rentalVehicleParts(vehicle, row.vehicle_id)
                  : { name: row.vehicle_id || "-", pkg: "" };
                const pkgLine = [parts.pkg, row.model_year].filter(Boolean).join(" · ");
                const view = rentalRowView(row);
                const selected = row.is_selected;

                return (
                  <tr key={row.key} className={selected ? styles.rowSelected : undefined}>
                    <td className={`${styles.first} ${selected ? styles.accent : styles.bold}`}>
                      {index + 1}
                    </td>
                    <td
                      /* Tooltips never reach print or PDF, so the real name stays internal. */
                      title={customerDisplayLabel(row.company, row.company_id)}
                    >
                      <span className={styles.cell}>
                        <span className={selected ? styles.bold : styles.semi}>
                          {companyAliases.get(row.company_id.trim()) ?? "Firma"}
                        </span>
                        {selected ? <span className={styles.recBadge}>Önerilen</span> : null}
                      </span>
                    </td>
                    <td>
                      <span className={styles.cell}>
                        <span className={styles.bold}>{parts.name}</span>
                        {pkgLine ? <span className={styles.sub}>{pkgLine}</span> : null}
                      </span>
                    </td>
                    <td>
                      <span className={styles.cell}>
                        <span>{view.conditionText}</span>
                        {view.usedKm !== null ? (
                          <span className={styles.sub}>{formatTrNumber(view.usedKm)} km</span>
                        ) : null}
                      </span>
                    </td>
                    <td className={styles.r}>{view.term ? `${view.term} ay` : "-"}</td>
                    <td className={styles.r}>
                      {view.annualKm !== null ? formatTrNumber(view.annualKm) : "-"}
                    </td>
                    <td className={styles.r}>{row.vehicle_count || "1"}</td>
                    <td className={`${styles.r} ${selected ? styles.accent : styles.semi}`}>
                      {view.monthly !== null ? formatTrNumber(view.monthly) : "-"}
                    </td>
                    <td className={styles.scope}>{row.note || "-"}</td>
                  </tr>
                );
              })}
              {rows.length === 0 ? (
                <tr>
                  <td className={styles.emptyRow} colSpan={9}>
                    Henüz kiralama teklifi eklenmemiş.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>

          <section className={styles.summary} aria-label="Kiralama özeti">
            <h2 className={styles.docH2}>Kiralama özeti</h2>
            <div className={`${styles.sumGrid} ${selectedRow ? "" : styles.sumGridPlain}`}>
              {selectedRow ? (
                <div className={styles.sumHighlight}>
                  <span className={styles.sumHiLabel}>Önerilen aylık kira bedeli</span>
                  <span className={styles.sumHiValue}>
                    {computed.selectedMonthlyPrice !== undefined
                      ? `${formatTrNumber(computed.selectedMonthlyPrice)} ₺`
                      : "-"}
                  </span>
                  <span className={styles.sumHiSub}>+ KDV, araç başına · {selectedAlias}</span>
                </div>
              ) : null}
              <div className={styles.sumItem}>
                <span className={styles.sumLabel}>Seçenek sayısı</span>
                <span className={styles.sumValue}>
                  {computed.rowCount} teklif · {companyCount} firma
                </span>
              </div>
              <div className={styles.sumItem}>
                <span className={styles.sumLabel}>Aylık kira aralığı (+ KDV)</span>
                <span className={styles.sumValue}>{priceRange ?? "-"}</span>
              </div>
              {selectedRow ? (
                <>
                  <div className={styles.sumItem}>
                    <span className={styles.sumLabel}>
                      Önerilen aylık toplam ({selectedRow.vehicle_count || "1"} araç)
                    </span>
                    <span className={styles.sumValue}>
                      {computed.selectedTotals.monthlyTotal !== undefined
                        ? `${formatTrNumber(computed.selectedTotals.monthlyTotal)} ₺ + KDV`
                        : "-"}
                    </span>
                  </div>
                  <div className={styles.sumItem}>
                    <span className={styles.sumLabel}>
                      Sözleşme toplamı{selectedView?.term ? ` (${selectedView.term} ay)` : ""}
                    </span>
                    <span className={styles.sumValue}>
                      {computed.selectedTotals.contractTotal !== undefined
                        ? `${formatTrNumber(computed.selectedTotals.contractTotal)} ₺ + KDV`
                        : "-"}
                    </span>
                  </div>
                </>
              ) : null}
            </div>

            <p className={styles.sumText}>
              {selectedRow ? (
                <>
                  {computed.rowCount} farklı kiralama seçeneği değerlendirilmiş ve size en avantajlı
                  seçenek olarak <strong>{selectedAlias}</strong> tarafından sunulan{" "}
                  <strong>{selectedVehicleLabel}</strong> aracı önerilmiştir. Bu çalışma için
                  tarafınızdan herhangi bir danışmanlık veya hizmet bedeli tahsil edilmemektedir.
                </>
              ) : (
                <>
                  {computed.rowCount} farklı kiralama seçeneği yukarıda karşılaştırmalı olarak
                  sunulmuştur. Bu çalışma için tarafınızdan herhangi bir danışmanlık veya hizmet bedeli
                  tahsil edilmemektedir.
                </>
              )}
            </p>
          </section>

          <section className={styles.infoNote} aria-label="Bilgilendirme notu">
            <h2 className={styles.infoTitle}>Bilgilendirme notu</h2>
            <p>
              Müşteri adına operasyonel kiralama firmaları nezdinde fiyat araştırması yapılır, farklı
              firmaların farklı araçlar için verdiği koşullar karşılaştırmalı olarak paylaşılır.
            </p>
            <p>
              Bu hizmet için müşteriden herhangi bir danışmanlık, araştırma veya aracılık bedeli talep
              edilmez.
            </p>
            <p>
              Belirtilen kira bedelleri aylık olup <strong>KDV hariçtir</strong>. Fiyatlar ilgili
              kiralama firmasının teklif geçerlilik süresi, araç stok durumu ve kredi/limit
              değerlendirmesine bağlıdır.
            </p>
            <p>
              Sözleşme kapsamı (bakım, sigorta, kasko, lastik, muayene, HGS, ikame araç vb.) firmadan
              firmaya ve araçtan araca değişebilir; kapsam detayları ilgili satırın notunda
              belirtilmiştir. Yıllık kilometre aşımı, hasar ve erken fesih bedelleri kiralama
              firmasının sözleşme hükümlerine tabidir.
            </p>
            <p>
              Teklifler karşılaştırmayı kolaylaştırmak için firma adı belirtilmeden sunulur. Müşteri
              tercih ettiği seçeneği onayladıktan sonra ilgili kiralama firmasının ünvanı ve iletişim
              bilgileri paylaşılır.
            </p>
            <p>
              Kiralama sözleşmesi, ödeme planı, teslimat ve teslim sonrası süreçler doğrudan müşteri ile
              ilgili kiralama firması arasında gerçekleşir. Danışman bu süreçte taraf değildir.
            </p>
          </section>

          <div className={styles.grow} aria-hidden="true" />

          <footer className={styles.docFooter}>
            <span>{offerNo}</span>
            <span>E-posta: byardimoglu@gmail.com · Telefon: 0506 280 25 35</span>
          </footer>
        </article>
      </div>
    </div>
  );
}
