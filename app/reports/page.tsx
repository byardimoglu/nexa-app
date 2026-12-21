"use client";

import { useEffect, useMemo, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";

import { ApprovedConsultancyReport } from "./ApprovedConsultancyReport";
import { ChartLegend, PairedBarChart, type BarPoint, type BarSeries } from "./_charts/PairedBarChart";
import css from "./reports.module.css";

type ApiOk = { ok: true; data: Array<Record<string, unknown>>; count?: number };
type ApiErr = { ok: false; error: string };
type RevenueApi = ApiOk | ApiErr;

type ConsultancyRevenueRow = {
  year: number;
  month: number;
  offerCount: number;
  consultancyTotal: number;
  vehicleCount: number;
};

type ConsultancyRevenueApi = { ok: true; data: ConsultancyRevenueRow[]; count?: number } | { ok: false; error: string };

type PotentialRevenueRow = ConsultancyRevenueRow;

type PotentialRevenueApi = { ok: true; data: PotentialRevenueRow[]; count?: number } | { ok: false; error: string };

const MONTHS_LONG = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];
const MONTHS_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/** Gelirin sayıldığı ilk ay (aylık ortalama bu aydan bugüne hesaplanır). */
const REVENUE_SINCE = new Date(2025, 8, 1); // 2025-09-01

const REVENUE_SERIES: BarSeries[] = [
  { key: "realized", label: "Gerçekleşen", tone: "primary" },
  { key: "potential", label: "Potansiyel (gönderilen)", tone: "muted" },
];

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getString(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  return typeof v === "string" ? v : "";
}

function pickColumns(rows: Array<Record<string, unknown>>): string[] {
  const first = rows[0];
  if (!first) return [];

  const keys = Object.keys(first);
  const preferred = ["date", "day", "month", "year", "amount", "total", "revenue", "created_at", "id"];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const k of preferred) {
    if (keys.includes(k) && !seen.has(k)) {
      out.push(k);
      seen.add(k);
    }
  }

  for (const k of keys.sort((a, b) => a.localeCompare(b, "tr"))) {
    if (!seen.has(k)) out.push(k);
  }

  return out;
}

function formatMoneyTry(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value)} ₺`
    : "-";
}

function formatInt(value: number): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value);
}

function formatMonthLong(year: number, month: number): string {
  const name = MONTHS_LONG[month - 1];
  return name ? `${name} ${year}` : `${year}-${month}`;
}

function formatMonthShort(year: number, month: number): string {
  const name = MONTHS_SHORT[month - 1];
  return name ? `${name} ${year}` : `${year}-${month}`;
}

/**
 * Aylık ortalamanın böleni: gelirin sayıldığı ilk aydan (Eylül 2025) bugüne geçen ay sayısı
 * (ör. Eyl 2025 → Şub 2026 = 5 ay). Bir yıl seçiliyse yalnızca o yılın bu aralığa düşen ayları.
 */
function monthsElapsed(year: number | null): number {
  const now = new Date();
  let start = REVENUE_SINCE;
  let end = now;
  if (year != null) {
    const yearStart = new Date(year, 0, 1);
    const nextYearStart = new Date(year + 1, 0, 1);
    if (yearStart > start) start = yearStart;
    if (nextYearStart < end) end = nextYearStart;
  }
  let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  if (!Number.isFinite(months) || months < 1) months = 1;
  return months;
}

type RevenueChartPoint = {
  key: string; // YYYY-MM
  year: number;
  month: number;
  realized: number;
  potential: number;
  offerCount: number;
  vehicleCount: number;
  potentialOffers: number;
};

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: Array<Record<string, unknown>> }
  >({ status: "loading" });

  const [consultancyState, setConsultancyState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "success"; data: ConsultancyRevenueRow[] }
  >({ status: "loading" });

  const [potentialState, setPotentialState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "success"; data: PotentialRevenueRow[] }
  >({ status: "loading" });

  const [search, setSearch] = useState("");
  /** null = tüm dönem. */
  const [period, setPeriod] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function run() {
      try {
        const res = await fetch("/api/revenue?limit=200", { cache: "no-store", signal: controller.signal });
        const json = (await res.json().catch(() => null)) as RevenueApi | null;
        if (!json) throw new Error("Invalid response");
        if (json.ok === false) throw new Error(json.error);
        setState({ status: "success", data: json.data ?? [] });
      } catch (error) {
        setState({ status: "error", message: error instanceof Error ? error.message : "Unknown error" });
      }
    }

    void run();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function run() {
      try {
        const res = await fetch("/api/revenue/offers-potential?limit=5000", {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as PotentialRevenueApi | null;
        if (!json) throw new Error("Invalid response");
        if (json.ok === false) throw new Error(json.error);
        setPotentialState({ status: "success", data: json.data ?? [] });
      } catch (error) {
        setPotentialState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    void run();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function run() {
      try {
        const res = await fetch("/api/revenue/offers?limit=5000", { cache: "no-store", signal: controller.signal });
        const json = (await res.json().catch(() => null)) as ConsultancyRevenueApi | null;
        if (!json) throw new Error("Invalid response");
        if (json.ok === false) throw new Error(json.error);
        setConsultancyState({ status: "success", data: json.data ?? [] });
      } catch (error) {
        setConsultancyState({ status: "error", message: error instanceof Error ? error.message : "Unknown error" });
      }
    }

    void run();
    return () => controller.abort();
  }, []);

  const filtered = useMemo(() => {
    if (state.status !== "success") return [] as Array<Record<string, unknown>>;
    const q = search.trim();
    if (!q) return state.data;
    const nq = normalize(q);
    return state.data.filter((r) => {
      const values = Object.values(r)
        .map((v) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)))
        .join(" ");
      return normalize(values).includes(nq);
    });
  }, [search, state]);

  const columns = useMemo(() => (state.status === "success" ? pickColumns(state.data) : []), [state]);

  /** Dönem çipleri: yüklenen aylık verideki yıllar (yeniden eskiye). */
  const years = useMemo(() => {
    const set = new Set<number>();
    if (consultancyState.status === "success") consultancyState.data.forEach((r) => set.add(r.year));
    if (potentialState.status === "success") potentialState.data.forEach((r) => set.add(r.year));
    return Array.from(set).sort((a, b) => b - a);
  }, [consultancyState, potentialState]);

  const consultancyRows = useMemo(
    () =>
      consultancyState.status === "success"
        ? consultancyState.data.filter((r) => period == null || r.year === period)
        : [],
    [consultancyState, period],
  );

  const potentialRows = useMemo(
    () =>
      potentialState.status === "success" ? potentialState.data.filter((r) => period == null || r.year === period) : [],
    [potentialState, period],
  );

  const approvedSummary = useMemo(() => {
    if (consultancyState.status !== "success") {
      return { totalConsultancy: 0, offerCount: 0, vehicleCount: 0, months: 1, monthlyAverage: 0 };
    }

    const totalConsultancy = consultancyRows.reduce((acc, r) => acc + (r.consultancyTotal || 0), 0);
    const offerCount = consultancyRows.reduce((acc, r) => acc + (r.offerCount || 0), 0);
    const vehicleCount = consultancyRows.reduce((acc, r) => acc + (r.vehicleCount || 0), 0);

    const months = monthsElapsed(period);
    const monthlyAverage = months > 0 ? totalConsultancy / months : 0;

    return { totalConsultancy, offerCount, vehicleCount, months, monthlyAverage };
  }, [consultancyState.status, consultancyRows, period]);

  const potentialSummary = useMemo(() => {
    if (potentialState.status !== "success") return { totalConsultancy: 0, offerCount: 0 };
    const totalConsultancy = potentialRows.reduce((acc, r) => acc + (r.consultancyTotal || 0), 0);
    const offerCount = potentialRows.reduce((acc, r) => acc + (r.offerCount || 0), 0);
    return { totalConsultancy, offerCount };
  }, [potentialState.status, potentialRows]);

  const revenueChartPoints: RevenueChartPoint[] = useMemo(() => {
    if (consultancyState.status !== "success" && potentialState.status !== "success") return [];

    const map = new Map<string, RevenueChartPoint>();
    const slot = (r: ConsultancyRevenueRow) => {
      const key = `${r.year}-${String(r.month).padStart(2, "0")}`;
      const existing = map.get(key) ?? {
        key,
        year: r.year,
        month: r.month,
        realized: 0,
        potential: 0,
        offerCount: 0,
        vehicleCount: 0,
        potentialOffers: 0,
      };
      map.set(key, existing);
      return existing;
    };

    for (const r of consultancyRows) {
      const p = slot(r);
      p.realized += r.consultancyTotal || 0;
      p.offerCount += r.offerCount || 0;
      p.vehicleCount += r.vehicleCount || 0;
    }

    for (const r of potentialRows) {
      const p = slot(r);
      p.potential += r.consultancyTotal || 0;
      p.potentialOffers += r.offerCount || 0;
    }

    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [consultancyState.status, potentialState.status, consultancyRows, potentialRows]);

  const barPoints: BarPoint[] = useMemo(() => {
    const peak = revenueChartPoints.reduce<RevenueChartPoint | null>(
      (best, p) => (p.realized > 0 && (!best || p.realized > best.realized) ? p : best),
      null,
    );
    return revenueChartPoints.map((p, i) => {
      const prev = revenueChartPoints[i - 1];
      return {
        key: p.key,
        short: MONTHS_SHORT[p.month - 1] ?? String(p.month),
        year: !prev || prev.year !== p.year ? String(p.year) : undefined,
        long: formatMonthLong(p.year, p.month),
        values: [p.realized, p.potential],
        topLabel:
          peak && p.key === peak.key
            ? formatInt(p.realized)
            : p.potential > 0
              ? `+${formatInt(p.potential)}`
              : undefined,
      };
    });
  }, [revenueChartPoints]);

  const peakIndex = useMemo(() => {
    let best = -1;
    revenueChartPoints.forEach((p, i) => {
      if (best < 0 || p.realized > revenueChartPoints[best].realized) best = i;
    });
    return best < 0 ? undefined : best;
  }, [revenueChartPoints]);

  const rangeLabel =
    revenueChartPoints.length > 0
      ? `${formatMonthShort(revenueChartPoints[0].year, revenueChartPoints[0].month)} – ${formatMonthShort(
          revenueChartPoints[revenueChartPoints.length - 1].year,
          revenueChartPoints[revenueChartPoints.length - 1].month,
        )}`
      : "Eylül 2025 itibarıyla";

  const periodLabel = period == null ? "Tüm dönem" : String(period);

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Yönetim raporları</h1>
          <span className={ui.meta}>Danışmanlık geliri · onaylı ve gönderilen teklifler · teklif tarihine göre</span>
        </div>
        {years.length > 0 ? (
          <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Dönem">
            <button type="button" className={ui.chip} aria-pressed={period == null} onClick={() => setPeriod(null)}>
              Tüm dönem
            </button>
            {years.map((y) => (
              <button
                key={y}
                type="button"
                className={ui.chip}
                aria-pressed={period === y}
                onClick={() => setPeriod(y)}
              >
                {y}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {consultancyState.status === "success" || potentialState.status === "success" ? (
        <section aria-label="Dönem özeti" className={`${ui.kpis} ${css.kpiGrid}`}>
          {consultancyState.status === "success" ? (
            <>
              <div className={`${ui.kpi} ${css.kpiHero}`}>
                <span className={`${ui.kpiLabel} ${css.heroMuted}`}>Gerçekleşen gelir</span>
                <span className={`${ui.kpiValue} ${css.kpiNum}`}>
                  {formatMoneyTry(approvedSummary.totalConsultancy)}
                </span>
                <span className={`${ui.kpiHint} ${css.heroMuted}`}>{rangeLabel}</span>
              </div>
              <div className={ui.kpi}>
                <span className={ui.kpiLabel}>Aylık ortalama</span>
                <span className={`${ui.kpiValue} ${css.kpiNum}`}>{formatMoneyTry(approvedSummary.monthlyAverage)}</span>
                <span className={ui.kpiHint}>{formatInt(approvedSummary.months)} ay üzerinden</span>
              </div>
            </>
          ) : null}
          {potentialState.status === "success" ? (
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>Potansiyel gelir</span>
              <span className={`${ui.kpiValue} ${css.kpiNum}`}>
                {formatMoneyTry(potentialSummary.totalConsultancy)}
              </span>
              <span className={ui.kpiHint}>Toplam {formatInt(potentialSummary.offerCount)} gönderilen teklif</span>
            </div>
          ) : null}
          {consultancyState.status === "success" ? (
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>Onaylı teklif</span>
              <span className={`${ui.kpiValue} ${css.kpiNum}`}>{formatInt(approvedSummary.offerCount)}</span>
              <span className={ui.kpiHint}>{formatInt(approvedSummary.vehicleCount)} araç alındı</span>
            </div>
          ) : null}
        </section>
      ) : null}

      {revenueChartPoints.length > 0 ? (
        <section className={ui.section} aria-labelledby="rep-chart">
          <div className={css.chartHead}>
            <div className={css.titleStack}>
              <h2 id="rep-chart" className={ui.h2}>
                Aylık danışmanlık geliri
              </h2>
              <span className={ui.sectionSub}>
                {periodLabel} · teklif tarihine göre · gönderilen teklifler potansiyel olarak ayrı gösterilir
              </span>
            </div>
            <ChartLegend series={REVENUE_SERIES} />
          </div>

          <PairedBarChart
            series={REVENUE_SERIES}
            points={barPoints}
            height={180}
            barWidth={14}
            defaultIndex={peakIndex}
            formatTick={(n) => formatInt(n)}
            ariaLabel="Aylık gerçekleşen ve potansiyel danışmanlık geliri"
            describe={(p) => {
              const r = revenueChartPoints.find((x) => x.key === p.key);
              if (!r) return p.long;
              return `${p.long}: ${formatMoneyTry(r.realized)} gerçekleşen${
                r.potential ? `, ${formatMoneyTry(r.potential)} potansiyel` : ""
              }`;
            }}
            readout={(p) => {
              const r = revenueChartPoints.find((x) => x.key === p.key);
              if (!r) return <strong>{p.long}</strong>;
              return (
                <>
                  <strong>{p.long}</strong>
                  <span className={css.realized}>{formatMoneyTry(r.realized)} gerçekleşen</span>
                  <span>{r.potential ? `${formatMoneyTry(r.potential)} potansiyel` : "potansiyel yok"}</span>
                  <span className={ui.muted}>
                    {formatInt(r.offerCount)} onaylı teklif · {formatInt(r.vehicleCount)} araç
                  </span>
                </>
              );
            }}
            tableCaption="Aylık gerçekleşen ve potansiyel danışmanlık geliri"
            table={{
              head: ["Ay", "Gerçekleşen", "Potansiyel"],
              rows: revenueChartPoints.map((r) => ({
                key: r.key,
                cells: [formatMonthLong(r.year, r.month), formatMoneyTry(r.realized), formatMoneyTry(r.potential)],
              })),
              foot: [
                "Toplam",
                formatMoneyTry(revenueChartPoints.reduce((a, r) => a + r.realized, 0)),
                formatMoneyTry(revenueChartPoints.reduce((a, r) => a + r.potential, 0)),
              ],
            }}
          />
        </section>
      ) : null}

      <div className={css.row}>
        <section className={`${ui.section} ${css.flush} ${css.main}`} aria-labelledby="rep-monthly">
          <div className={css.flushHead}>
            <div className={css.titleStack}>
              <h2 id="rep-monthly" className={ui.h2}>
                Aylık özet
              </h2>
              <span className={ui.sectionSub}>
                Danışmanlık geliri, onaylı teklifler · kısmi onaylarda yalnızca alınan araçlar
              </span>
            </div>
          </div>
          {consultancyState.status === "loading" ? <p className={`${ui.note} ${css.emptyPad}`}>Yükleniyor…</p> : null}
          {consultancyState.status === "error" ? (
            <p className={`${ui.errorText} ${css.emptyPad}`}>{consultancyState.message}</p>
          ) : null}
          {consultancyState.status === "success" ? (
            consultancyRows.length === 0 ? (
              <div className={css.emptyPad}>
                <div className={ui.empty}>Henüz onaylı teklif yok.</div>
              </div>
            ) : (
              <div className={css.scroll}>
                <table className={`${ui.tableFluid} ${css.table}`}>
                  <thead>
                    <tr>
                      <th scope="col">Ay</th>
                      <th scope="col" className={ui.right}>
                        Onaylı teklif
                      </th>
                      <th scope="col" className={ui.right}>
                        Araç
                      </th>
                      <th scope="col" className={ui.right}>
                        Danışmanlık
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {consultancyRows.map((r, i) => {
                      const zero = !r.consultancyTotal;
                      return (
                        <tr key={`${r.year}-${r.month}-${i}`}>
                          <th scope="row" className={zero ? css.zero : undefined}>
                            {formatMonthLong(r.year, r.month)}
                          </th>
                          <td className={`${ui.right} ${ui.num} ${zero ? css.zero : ""}`}>{r.offerCount}</td>
                          <td className={`${ui.right} ${ui.num} ${zero ? css.zero : ""}`}>{r.vehicleCount}</td>
                          <td className={`${ui.right} ${ui.num} ${css.fee} ${zero ? css.zero : ""}`}>
                            {zero ? "—" : formatMoneyTry(r.consultancyTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className={css.foot}>
                    <tr>
                      <th scope="row">Toplam</th>
                      <td className={`${ui.right} ${ui.num}`}>{formatInt(approvedSummary.offerCount)}</td>
                      <td className={`${ui.right} ${ui.num}`}>{formatInt(approvedSummary.vehicleCount)}</td>
                      <td className={`${ui.right} ${ui.num}`}>{formatMoneyTry(approvedSummary.totalConsultancy)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )
          ) : null}
        </section>

        <section className={`${ui.section} ${css.flush} ${css.side}`} aria-labelledby="rep-potential">
          <div className={css.flushHead}>
            <div className={css.titleStack}>
              <h2 id="rep-potential" className={ui.h2}>
                Potansiyel gelir
              </h2>
              <span className={ui.sectionSub}>Müşteriye gönderilen teklifler · aylık</span>
            </div>
          </div>
          {potentialState.status === "loading" ? <p className={`${ui.note} ${css.emptyPad}`}>Yükleniyor…</p> : null}
          {potentialState.status === "error" ? (
            <p className={`${ui.errorText} ${css.emptyPad}`}>{potentialState.message}</p>
          ) : null}
          {potentialState.status === "success" ? (
            potentialRows.length === 0 ? (
              <div className={css.emptyPad}>
                <div className={ui.empty}>Henüz gönderilen teklif yok.</div>
              </div>
            ) : (
              <div className={css.scroll}>
                <table className={`${ui.tableFluid} ${css.table}`}>
                  <thead>
                    <tr>
                      <th scope="col">Ay</th>
                      <th scope="col" className={ui.right}>
                        Gönderilen teklif
                      </th>
                      <th scope="col" className={ui.right}>
                        Potansiyel
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {potentialRows.map((r, i) => (
                      <tr key={`${r.year}-${r.month}-${i}`}>
                        <th scope="row">{formatMonthLong(r.year, r.month)}</th>
                        <td className={`${ui.right} ${ui.num}`}>{r.offerCount}</td>
                        <td className={`${ui.right} ${ui.num} ${css.fee}`}>{formatMoneyTry(r.consultancyTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className={css.foot}>
                    <tr>
                      <th scope="row">Toplam</th>
                      <td className={`${ui.right} ${ui.num}`}>{formatInt(potentialSummary.offerCount)}</td>
                      <td className={`${ui.right} ${ui.num}`}>{formatMoneyTry(potentialSummary.totalConsultancy)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )
          ) : null}
        </section>
      </div>

      <ApprovedConsultancyReport year={period} />

      <section className={`${ui.section} ${css.flush}`} aria-labelledby="rep-records">
        <div className={css.flushHead}>
          <div className={css.titleStack}>
            <h2 id="rep-records" className={ui.h2}>
              Gelir kayıtları
            </h2>
            <span className={ui.sectionSub}>Gelir tablosundaki ham kayıtlar (son 200)</span>
          </div>
          {state.status === "success" ? (
            <span className={css.totalLine}>
              {filtered.length} / {state.data.length}
            </span>
          ) : null}
        </div>

        {state.status === "loading" ? <p className={`${ui.note} ${css.emptyPad}`}>Yükleniyor…</p> : null}
        {state.status === "error" ? <p className={`${ui.errorText} ${css.emptyPad}`}>{state.message}</p> : null}

        {state.status === "success" ? (
          <>
            {state.data.length > 0 ? (
              <div className={css.flushBar}>
                <label className={`${ui.search} ${css.searchBox}`}>
                  <SearchIcon />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Gelir kayıtlarında ara"
                    aria-label="Rapor arama"
                  />
                </label>
                {search.trim() ? (
                  <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => setSearch("")}>
                    Temizle
                  </button>
                ) : null}
              </div>
            ) : null}

            {state.data.length === 0 ? (
              <div className={css.emptyPad}>
                <div className={ui.empty}>Gelir tablosunda kayıt yok.</div>
              </div>
            ) : (
              <div className={`${css.scroll} ${css.scrollTall}`}>
                <table className={`${ui.tableFluid} ${css.table} ${css.wideTable}`}>
                  <thead>
                    <tr>
                      {columns.map((key) => (
                        <th key={key} scope="col">
                          {key}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((row, index) => {
                      const id = getString(row, "id") || String(index);
                      return (
                        <tr key={id}>
                          {columns.map((key) => (
                            <td key={key} className={css.recordCell}>
                              {row[key] == null
                                ? "-"
                                : typeof row[key] === "string"
                                  ? row[key]
                                  : JSON.stringify(row[key])}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={Math.max(columns.length, 1)} className={ui.muted}>
                          Sonuç bulunamadı.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </section>
    </main>
  );
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      className={css.searchIcon}
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle cx="8" cy="8" r="5.5" />
      <path d="M12.5 12.5L16 16" />
    </svg>
  );
}
