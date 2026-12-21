"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import type { LeaseBuyInputs, LeaseBuyResult } from "@/lib/leaseBuy/calc";

import {
  BreakdownTable,
  capitalBasisLabel,
  formatMoney,
  formatPercent,
  ResultHero,
  ResultKpis,
  resultStyles,
  type BreakdownRow,
} from "../_components/LeaseBuyResult";
import styles from "./LeaseBuyReportDetail.module.css";

type ReportRow = {
  id: string;
  created_at: string;
  report_no: string;
  vehicle_id: string | null;
  vehicle_count: number;
  vehicle_label: string | null;
  inputs: LeaseBuyInputs;
  results: LeaseBuyResult;
};

type ApiOk = { ok: true; report: ReportRow; latencyMs?: number };

type ApiErr = { ok: false; error: string; latencyMs?: number };

function formatDateTime(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("tr-TR");
}

/** Düşülen kalemler: "− 1.234 ₺". */
function minus(value: unknown): string {
  const text = formatMoney(value);
  return text === "—" || text === "0 ₺" ? text : `− ${text}`;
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

function formatTimestampForFilename(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}${pad2(date.getHours())}${pad2(
    date.getMinutes(),
  )}`;
}

function takeUpToTokens(slug: string, maxTokens: number): string {
  const parts = slug.split("_").filter(Boolean);
  return parts.slice(0, maxTokens).join("_");
}

export function LeaseBuyReportDetail(props: {
  id: string;
  autoPrint?: boolean;
  onePage?: boolean;
  desiredTitle?: string;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; report: ReportRow }
  >({ status: "loading" });

  const printRef = useRef<HTMLDivElement | null>(null);
  const autoPrintDoneRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      setState({ status: "loading" });
      try {
        const res = await fetch(`/api/lease-buy-reports/${props.id}`, { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as ApiOk | ApiErr | null;
        if (!json) throw new Error("Invalid response");
        if (!res.ok || json.ok === false) throw new Error((json as ApiErr).error ?? `HTTP ${res.status}`);
        if (!cancelled) setState({ status: "success", report: (json as ApiOk).report });
      } catch (e) {
        if (!cancelled) setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [props.id]);

  const header = useMemo(() => {
    if (state.status !== "success") return null;
    const r = state.report;
    return {
      reportNo: r.report_no,
      createdAt: formatDateTime(r.created_at),
      vehicle: r.vehicle_label || r.vehicle_id || "-",
      count: r.vehicle_count,
    };
  }, [state]);

  function buildPdfBaseName(report: ReportRow): string {
    const when = formatTimestampForFilename(new Date(report.created_at || Date.now()));
    const reportNo = toSafeAsciiSlug(report.report_no || "Rapor");
    const vehicle = toSafeAsciiSlug(report.vehicle_label || report.vehicle_id || "Arac");
    const base = [takeUpToTokens(reportNo, 2) || "Rapor", takeUpToTokens(vehicle, 3) || "Arac", when].join("_");
    return base.slice(0, 90) || "Rapor";
  }

  async function preparePrint(input: { onePage: boolean; pdfBaseName?: string }): Promise<() => void> {
    const root = document.documentElement;
    const previousTitle = document.title;

    if (input.pdfBaseName) {
      document.title = input.pdfBaseName;
    }

    if (!input.onePage) {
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

    const el = printRef.current;
    if (!el) {
      root.style.setProperty("--nexa-print-scale", "1");
      return cleanup;
    }

    const rect = el.getBoundingClientRect();
    const sx = printableWidth / Math.max(1, rect.width);
    const sy = printableHeight / Math.max(1, rect.height);
    const scale = Math.max(0.5, Math.min(1, sx, sy));
    root.style.setProperty("--nexa-print-scale", String(scale));

    window.addEventListener("afterprint", cleanup, { once: true });
    return cleanup;
  }

  async function onPrint(onePageOverride?: boolean) {
    if (state.status !== "success") return;

    const pdfBaseName = props.desiredTitle?.trim() || buildPdfBaseName(state.report);
    const cleanup = await preparePrint({ onePage: onePageOverride ?? Boolean(props.onePage), pdfBaseName });

    try {
      window.print();
    } finally {
      window.setTimeout(() => cleanup(), 30_000);
    }
  }

  useEffect(() => {
    if (!props.autoPrint) return;
    if (state.status !== "success") return;
    if (autoPrintDoneRef.current) return;

    autoPrintDoneRef.current = true;
    const t = window.setTimeout(() => {
      void onPrint(Boolean(props.onePage));
    }, 350);

    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.autoPrint, props.onePage, state.status]);

  const backLink = (
    <Link className={`${styles.back} ${styles.noPrint}`} href="/lease-buy">
      <span aria-hidden="true">←</span> Tüm raporlar
    </Link>
  );

  if (state.status === "loading") {
    return (
      <main className={`${ui.page} ${styles.page}`}>
        {backLink}
        <p className={ui.note}>Rapor yükleniyor…</p>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className={`${ui.page} ${styles.page}`}>
        {backLink}
        <div className={ui.warnBox} role="alert">
          <strong>Rapor yüklenemedi.</strong> {state.message}
        </div>
      </main>
    );
  }

  const inputs = state.report.inputs;
  const results = state.report.results;
  const buy = inputs?.buy;
  const lease = inputs?.lease;
  const alt = inputs?.altInvestment;
  const covers = results?.leaseStrategy?.canInvestmentIncomeCoverLease;

  const buyRows: BreakdownRow[] = [
    { label: "Araç birim fiyatı", value: formatMoney(buy?.unitPrice) },
    { label: "Adet", value: String(buy?.vehicleCount ?? header?.count ?? "—") },
    { label: "Peşinat", value: formatMoney(buy?.downPayment) },
    { label: "Kredi tutarı", value: formatMoney(buy?.creditAmount) },
    {
      label: "Kredi vadesi · faiz (yıllık)",
      value: `${buy?.termMonths ?? "—"} ay · ${formatPercent(buy?.interestRatePercent)}`,
      tone: "sub",
    },
    { label: "Aylık taksit", value: formatMoney(results?.buy?.monthlyPayment) },
    { label: "Toplam kredi geri ödemesi", value: formatMoney(results?.buy?.totalLoanRepayment) },
    {
      label: "Yıllık değer kaybı · satış",
      value: `${formatPercent(buy?.annualDepreciationPercent)} · ${buy?.saleAfterMonths ?? "—"}. ay`,
      tone: "sub",
    },
    { label: "Tahmini satış bedeli (dönem sonu)", value: minus(results?.buy?.estimatedSalePrice) },
    { label: "Net satın alma maliyeti", value: formatMoney(results?.buy?.netBuyCost), tone: "hl" },
    { label: "Alternatif yatırım getirisi", value: minus(results?.buy?.investmentReturn) },
    { label: "Gerçek satın alma maliyeti", value: formatMoney(results?.buy?.realBuyCost), tone: "strong" },
  ];

  const leaseRows: BreakdownRow[] = [
    { label: "Aylık kira", value: formatMoney(lease?.monthlyLease) },
    { label: "Kira süresi", value: `${lease?.termMonths ?? "—"} ay` },
    { label: "İlk ödeme", value: formatMoney(lease?.upfrontPayment) },
    { label: "Toplam kira ödemeleri", value: formatMoney(results?.lease?.totalLeasePayments) },
    { label: "Vergi avantajı (toplam)", value: minus(lease?.taxAdvantageTotal ?? 0) },
    { label: "Net kiralama maliyeti", value: formatMoney(results?.lease?.netLeaseCost), tone: "hl" },
    {
      label: `Yatırıma giden para (${capitalBasisLabel(alt?.capitalBasis).toLocaleLowerCase("tr-TR")})`,
      value: formatMoney(results?.leaseStrategy?.capitalBase),
    },
    {
      label: "Getiri oranı",
      value: `${formatPercent(alt?.ratePercent)} ${alt?.rateMode === "monthly" ? "aylık" : "yıllık"}`,
      tone: "sub",
    },
    { label: "Dönem sonu yatırım değeri", value: formatMoney(results?.leaseStrategy?.futureValueAtLeaseEnd) },
    { label: "Dönem sonu yatırım kazancı", value: minus(results?.leaseStrategy?.investmentGainAtLeaseEnd) },
    {
      label: "Yatırım sonrası kira maliyeti",
      value: formatMoney(results?.leaseStrategy?.netLeaseCostAfterInvestment),
      tone: "strong",
    },
  ];

  return (
    <main className={`${ui.page} ${styles.page}`}>
      {backLink}

      <div ref={printRef} className={styles.doc}>
        <div className={ui.head}>
          <div className={ui.titleBox}>
            <h1 className={ui.h1}>Kirala mı, al mı?</h1>
            <div className={styles.metaLine}>
              <span>
                Rapor <strong>{header?.reportNo}</strong>
              </span>
              <span>{header?.createdAt}</span>
              <span>
                <strong>{header?.vehicle}</strong> · {header?.count} adet
              </span>
            </div>
          </div>
          <div className={`${styles.actions} ${styles.noPrint}`}>
            <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => void onPrint(false)}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 13.5h11" />
              </svg>
              PDF indir
            </button>
            <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={() => void onPrint(true)}>
              Tek sayfa PDF
            </button>
          </div>
        </div>

        <div className={styles.avoidBreak}>
          <ResultHero
            results={results ?? {}}
            saleAfterMonths={buy?.saleAfterMonths}
            leaseTermMonths={lease?.termMonths}
            titleId="lb-report-verdict"
          />
        </div>

        <div className={styles.avoidBreak}>
          <ResultKpis results={results ?? {}} capitalBasis={alt?.capitalBasis} />
        </div>

        <div className={resultStyles.breakdowns}>
          <BreakdownTable id="lb-buy-title" title="Satın alma dökümü" rows={buyRows} />
          <BreakdownTable id="lb-lease-title" title="Kiralama dökümü" rows={leaseRows}>
            {lease?.includedServices ? (
              <span className={ui.cardText}>
                <strong>Dahil hizmetler:</strong> {lease.includedServices}
              </span>
            ) : null}
            {covers == null ? null : (
              <div className={covers ? resultStyles.coverOk : resultStyles.coverWarn}>
                {covers
                  ? "Tahmini yatırım getirisi aylık kira ödemesini karşılayabilecek seviyededir."
                  : "Tahmini yatırım getirisi aylık kira ödemesini tek başına tam karşılamamaktadır; ek nakit desteği gerekir."}
              </div>
            )}
          </BreakdownTable>
        </div>

        {results?.executiveSummary ? (
          <section className={`${ui.section} ${styles.avoidBreak}`} aria-labelledby="lb-summary-title">
            <h2 id="lb-summary-title" className={ui.h2}>
              Yönetici özeti
            </h2>
            <p className={resultStyles.summaryText}>{results.executiveSummary}</p>
          </section>
        ) : null}
      </div>
    </main>
  );
}
