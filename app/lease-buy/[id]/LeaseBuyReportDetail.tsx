"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import type { LeaseBuyInputs, LeaseBuyResult } from "@/lib/leaseBuy/calc";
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

function tryFormatMoney(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "-";
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n) + "₺";
}

function tryFormatPercent(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "-";
  return `%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(n)}`;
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
    const kso = r?.results?.kso?.kso;
    const rec = r?.results?.kso?.recommended;
    const recLabel = rec === "SATIN_ALMA" ? "SATIN ALMA" : rec === "KIRALAMA" ? "KİRALAMA" : "KARARSIZ / NÖTR";

    return {
      reportNo: r.report_no,
      createdAt: formatDateTime(r.created_at),
      vehicle: r.vehicle_label || r.vehicle_id || "-",
      count: r.vehicle_count,
      kso: typeof kso === "number" && Number.isFinite(kso) ? kso.toFixed(2) : "-",
      verdictText: String(r?.results?.kso?.verdictText ?? ""),
      recLabel,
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
  }, [props.autoPrint, props.onePage, state.status]);

  if (state.status === "loading") return <p>Loading…</p>;
  if (state.status === "error") return <p style={{ color: "#b91c1c" }}>{state.message}</p>;

  const inputs = state.report.inputs;
  const results = state.report.results;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className={styles.noPrint} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Link className="nexa-nav-link" href="/lease-buy">
          ← Liste
        </Link>

        <div style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ color: "var(--muted)", fontSize: 12 }}>Rapor</div>
            <div style={{ fontWeight: 900 }}>{header?.reportNo}</div>
          </div>

          <div className={styles.actions}>
            <button type="button" className="nexa-nav-link" onClick={() => void onPrint(false)}>
              PDF İndir
            </button>
            <button type="button" className="nexa-nav-link" onClick={() => void onPrint(true)}>
              Tek Sayfa PDF
            </button>
          </div>
        </div>
      </div>

      <div ref={printRef} className={styles.doc} style={{ display: "grid", gap: 14 }}>
        <section
          className={styles.avoidBreak}
          style={{
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 14,
            background: "var(--surface)",
            boxShadow: "0 10px 30px rgba(15,23,42,0.08)",
          }}
        >
          <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 950 }}>Kiralama / Satın Alma Analizi</h2>
            <div style={{ marginLeft: "auto", color: "var(--muted)", fontSize: 12 }}>{header?.createdAt}</div>
          </div>

          <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", color: "var(--muted)" }}>
              <div>
                <span style={{ fontWeight: 800, color: "var(--foreground)" }}>Araç:</span> {header?.vehicle}
              </div>
              <div>
                <span style={{ fontWeight: 800, color: "var(--foreground)" }}>Adet:</span> {header?.count}
              </div>
            </div>

            <div
              className={styles.avoidBreak}
              style={{
                marginTop: 6,
                border: "1px solid var(--border)",
                borderRadius: 14,
                background:
                  "linear-gradient(180deg, var(--surface) 0%, color-mix(in srgb, var(--accent) 6%, var(--surface)) 100%)",
                padding: 12,
              }}
            >
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ fontWeight: 950, fontSize: 16 }}>KSO: {header?.kso}</div>
                <div
                  style={{
                    padding: "6px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    fontWeight: 900,
                  }}
                >
                  {header?.recLabel}
                </div>
                <div style={{ color: "var(--muted)", fontSize: 12 }}>{header?.verdictText}</div>
              </div>

              <div style={{ marginTop: 10, whiteSpace: "pre-line", color: "var(--muted)", fontSize: 13 }}>
                {results?.executiveSummary}
              </div>
            </div>
          </div>
        </section>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <section
            className={styles.avoidBreak}
            style={{ border: "1px solid var(--border)", borderRadius: 16, padding: 14, background: "var(--surface)" }}
          >
            <div style={{ fontWeight: 950, marginBottom: 10 }}>SATIN ALMA</div>

            <div style={{ display: "grid", gap: 6, color: "var(--muted)" }}>
              <div>
                Birim fiyat:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatMoney(inputs.buy.unitPrice)}</span>
              </div>
              <div>
                Peşinat:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatMoney(inputs.buy.downPayment)}</span>
              </div>
              <div>
                Kredi:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatMoney(inputs.buy.creditAmount)}</span>
              </div>
              <div>
                Vade:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{inputs.buy.termMonths} ay</span> — Faiz:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatPercent(inputs.buy.interestRatePercent)}</span>
              </div>
              <div>
                Değer kaybı:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatPercent(inputs.buy.annualDepreciationPercent)}</span> — Satış:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{inputs.buy.saleAfterMonths} ay</span>
              </div>
            </div>

            <div style={{ marginTop: 12, borderTop: "1px solid rgba(15,23,42,0.08)", paddingTop: 12, display: "grid", gap: 8 }}>
              <div>
                Aylık taksit: <b>{tryFormatMoney(results?.buy?.monthlyPayment)}</b>
              </div>
              <div>
                Toplam kredi geri ödeme: <b>{tryFormatMoney(results?.buy?.totalLoanRepayment)}</b>
              </div>
              <div>
                Tahmini satış bedeli: <b>{tryFormatMoney(results?.buy?.estimatedSalePrice)}</b>
              </div>
              <div>
                Net satın alma maliyeti: <b>{tryFormatMoney(results?.buy?.netBuyCost)}</b>
              </div>
              <div>
                Fırsat getirisi: <b>{tryFormatMoney(results?.buy?.investmentReturn)}</b>
              </div>
              <div>
                Gerçek satın alma maliyeti: <b>{tryFormatMoney(results?.buy?.realBuyCost)}</b>
              </div>
            </div>
          </section>

          <section
            className={styles.avoidBreak}
            style={{ border: "1px solid var(--border)", borderRadius: 16, padding: 14, background: "var(--surface)" }}
          >
            <div style={{ fontWeight: 950, marginBottom: 10 }}>KİRALAMA</div>

            <div style={{ display: "grid", gap: 6, color: "var(--muted)" }}>
              <div>
                Aylık kira:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatMoney(inputs.lease.monthlyLease)}</span>
              </div>
              <div>
                Süre: <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{inputs.lease.termMonths} ay</span>
              </div>
              <div>
                İlk ödeme:{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatMoney(inputs.lease.upfrontPayment)}</span>
              </div>
              <div>
                Vergi avantajı (toplam):{" "}
                <span style={{ color: "var(--foreground)", fontWeight: 800 }}>{tryFormatMoney(inputs.lease.taxAdvantageTotal ?? 0)}</span>
              </div>
              {inputs.lease.includedServices ? (
                <div>
                  Dahil hizmetler:{" "}
                  <span style={{ color: "var(--foreground)", fontWeight: 700 }}>{inputs.lease.includedServices}</span>
                </div>
              ) : null}
            </div>

            <div style={{ marginTop: 12, borderTop: "1px solid rgba(15,23,42,0.08)", paddingTop: 12, display: "grid", gap: 8 }}>
              <div>
                Toplam kira ödemeleri: <b>{tryFormatMoney(results?.lease?.totalLeasePayments)}</b>
              </div>
              <div>
                Net kiralama maliyeti: <b>{tryFormatMoney(results?.lease?.netLeaseCost)}</b>
              </div>
            </div>

            <div style={{ marginTop: 12, borderTop: "1px solid rgba(15,23,42,0.08)", paddingTop: 12, color: "var(--muted)", fontSize: 12 }}>
              Fırsat maliyeti baz: <b>{inputs.altInvestment.capitalBasis}</b> — Getiri:{" "}
              <b>{tryFormatPercent(inputs.altInvestment.ratePercent)}</b> ({inputs.altInvestment.rateMode})
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
