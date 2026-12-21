"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import { ChartLegend, PairedBarChart, type BarPoint, type BarSeries } from "@/app/reports/_charts/PairedBarChart";

import css from "./trSales.module.css";

type TrSalesBrand = {
  brand: string;
  units: number;
};

type TrSalesOk = {
  ok: true;
  year: number;
  month: number;
  monthName: string;
  monthlyRanking: TrSalesBrand[];
  yearlyRanking: TrSalesBrand[];
  latencyMs: number;
};

type TrSalesApi = TrSalesOk | { ok: false; error: string };

/** month: seçilen ayın satışları; ytd: yıl başından seçilen aya kadar (kümülatif). */
type View = "month" | "ytd";
/** Aylık görünümde karşılaştırma: geçen yılın aynı ayı ya da bir önceki ay. */
type Compare = "year" | "month";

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

const TOP_ROWS = 15;

const nf = new Intl.NumberFormat("tr-TR");

function formatUnits(n: number): string {
  return nf.format(n);
}

/** 12.3 → "%12,3" */
function formatPct(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "-";
  return `%${value.toFixed(1).replace(".", ",")}`;
}

/** 12.3 → "+%12,3", −4 → "−%4,0" */
function formatChange(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "-";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}%${Math.abs(value).toFixed(1).replace(".", ",")}`;
}

function sumUnits(rows: TrSalesBrand[] | null | undefined): number {
  return (rows ?? []).reduce((sum, row) => sum + row.units, 0);
}

function formatTick(n: number): string {
  if (n === 0) return "0";
  if (n >= 1000) return `${nf.format(Math.round(n / 1000))} bin`;
  return nf.format(n);
}

type RankRow = {
  brand: string;
  rank: number;
  units: number;
  share: number | null;
  base: number | null;
  change: number | null;
  prevRank: number | null;
  cumUnits: number | null;
  cumShare: number | null;
};

function RankMove({ row, hasCompare }: { row: RankRow; hasCompare: boolean }) {
  if (!hasCompare) return <span className={css.moveSame}>-</span>;
  if (row.prevRank == null) return <span className={`${css.move} ${css.up}`}>yeni</span>;
  const move = row.prevRank - row.rank;
  const prev = <span className={css.prevRank}>({row.prevRank}.)</span>;
  if (move > 0) {
    return (
      <span className={`${css.move} ${css.up}`}>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10">
          <path d="M5 1.5L9 8H1z" fill="currentColor" />
        </svg>
        {move} sıra{prev}
      </span>
    );
  }
  if (move < 0) {
    return (
      <span className={`${css.move} ${css.down}`}>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10">
          <path d="M5 8.5L9 2H1z" fill="currentColor" />
        </svg>
        {Math.abs(move)} sıra{prev}
      </span>
    );
  }
  return <span className={css.moveSame}>aynı</span>;
}

export default function TrSalesReportsPage() {
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(1);
  const [view, setView] = useState<View>("month");
  const [compare, setCompare] = useState<Compare>("year");
  const [showAll, setShowAll] = useState(false);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
        status: "success";
        current: TrSalesOk;
        prevMonthly: TrSalesOk | null;
        prevYearly: TrSalesOk | null;
      }
  >({ status: "loading" });

  const [top5State, setTop5State] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "success"; data: TrSalesOk }
  >({ status: "loading" });

  /** Aylık pazar grafiği: "yıl-ay" → o ayın toplam satışı (null = dosya yok). */
  const trendCache = useRef(new Map<string, number | null>());
  const [trendVersion, setTrendVersion] = useState(0);

  const monthlyTotalUnits = state.status === "success" ? sumUnits(state.current.monthlyRanking) : 0;
  const yearlyTotalUnits = state.status === "success" ? sumUnits(state.current.yearlyRanking) : 0;

  useEffect(() => {
    const controller = new AbortController();

    async function run() {
      try {
        setState({ status: "loading" });

        const paramsCurrent = new URLSearchParams({
          year: String(selectedYear),
          month: String(selectedMonth),
        });

        const fetchJson = async (searchParams: URLSearchParams) => {
          const res = await fetch(`/api/tr-sales?${searchParams.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const json = (await res.json().catch(() => null)) as TrSalesApi | null;
          if (!json) throw new Error("Invalid response");
          if (json.ok === false) throw new Error(json.error);
          return json;
        };

        const current = await fetchJson(paramsCurrent);

        // Önceki ay
        let prevMonthly: TrSalesOk | null = null;
        {
          const prevMonth = selectedMonth === 1 ? 12 : selectedMonth - 1;
          const prevYearForMonth = selectedMonth === 1 ? selectedYear - 1 : selectedYear;
          if (prevYearForMonth >= 2000) {
            const paramsPrev = new URLSearchParams({
              year: String(prevYearForMonth),
              month: String(prevMonth),
            });
            try {
              prevMonthly = await fetchJson(paramsPrev);
            } catch {
              prevMonthly = null;
            }
          }
        }

        // Önceki yıl (kümülatif)
        let prevYearly: TrSalesOk | null = null;
        if (selectedYear > 2000) {
          const paramsPrevYear = new URLSearchParams({
            year: String(selectedYear - 1),
            month: String(selectedMonth),
          });
          try {
            prevYearly = await fetchJson(paramsPrevYear);
          } catch {
            prevYearly = null;
          }
        }

        // Bu ayların toplamları aylık pazar grafiğinde de kullanılır; aynı dosyalar yeniden istenmez.
        for (const r of [current, prevMonthly, prevYearly]) {
          if (r) trendCache.current.set(`${r.year}-${r.month}`, sumUnits(r.monthlyRanking));
        }

        setState({ status: "success", current, prevMonthly, prevYearly });
      } catch (error) {
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    void run();
    return () => controller.abort();
  }, [selectedYear, selectedMonth]);

  useEffect(() => {
    let cancelled = false;

    async function runTop5() {
      try {
        setTop5State({ status: "loading" });
        const res = await fetch("/api/tr-sales", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as TrSalesApi | null;
        if (!json) throw new Error("Invalid response");
        if (json.ok === false) throw new Error(json.error);
        if (!cancelled) setTop5State({ status: "success", data: json });
      } catch (error) {
        if (!cancelled) {
          setTop5State({
            status: "error",
            message: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }
    }

    void runTop5();
    return () => {
      cancelled = true;
    };
  }, []);

  // Aylık pazar grafiği için seçilen yılın ve bir önceki yılın her ayının toplamı.
  // Ana tablo yüklendikten sonra, en çok 3 istek aynı anda; sonuçlar sayfa açıkken saklanır.
  const mainSettled = state.status !== "loading";
  // Bu yılın son yüklenen ayı (API'nin ay verilmeden döndürdüğü ay); sonraki aylar için istek atılmaz.
  const top5Settled = top5State.status !== "loading";
  const latestKey = top5State.status === "success" ? `${top5State.data.year}-${top5State.data.month}` : "";
  useEffect(() => {
    if (!mainSettled || !top5Settled) return;
    const [latestYear, latestMonth] = latestKey ? latestKey.split("-").map(Number) : [0, 0];
    const controller = new AbortController();
    const cache = trendCache.current;
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth() + 1;

    const queue: Array<{ year: number; month: number }> = [];
    for (const year of [selectedYear, selectedYear - 1]) {
      for (let month = 1; month <= 12; month += 1) {
        const key = `${year}-${month}`;
        if (cache.has(key)) continue;
        if (year > nowYear || (year === nowYear && month > nowMonth) || (year === latestYear && month > latestMonth)) {
          cache.set(key, null);
          continue;
        }
        queue.push({ year, month });
      }
    }
    setTrendVersion((v) => v + 1);

    async function worker() {
      while (queue.length && !controller.signal.aborted) {
        const job = queue.shift();
        if (!job) break;
        const key = `${job.year}-${job.month}`;
        try {
          const params = new URLSearchParams({ year: String(job.year), month: String(job.month) });
          const res = await fetch(`/api/tr-sales?${params.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const json = (await res.json().catch(() => null)) as TrSalesApi | null;
          cache.set(key, json && json.ok ? sumUnits(json.monthlyRanking) : null);
        } catch {
          if (controller.signal.aborted) return;
          cache.set(key, null);
        }
        if (!controller.signal.aborted) setTrendVersion((v) => v + 1);
      }
    }

    void Promise.all([worker(), worker(), worker()]);
    return () => controller.abort();
  }, [selectedYear, mainSettled, top5Settled, latestKey]);

  const trend = useMemo(() => {
    void trendVersion;
    const cache = trendCache.current;
    const cur: Array<number | null | undefined> = [];
    const prev: Array<number | null | undefined> = [];
    for (let month = 1; month <= 12; month += 1) {
      cur.push(cache.has(`${selectedYear}-${month}`) ? cache.get(`${selectedYear}-${month}`) : undefined);
      prev.push(cache.has(`${selectedYear - 1}-${month}`) ? cache.get(`${selectedYear - 1}-${month}`) : undefined);
    }
    const loaded = [...cur, ...prev].filter((v) => v !== undefined).length;
    return { cur, prev, loaded, ready: loaded === 24 };
  }, [trendVersion, selectedYear]);

  const success = state.status === "success" ? state : null;
  const monthName = success?.current.monthName ?? MONTHS_LONG[selectedMonth - 1];
  const year = success?.current.year ?? selectedYear;
  const effectiveCompare: Compare = view === "ytd" ? "year" : compare;

  const periodLabel =
    view === "month" ? `${monthName} ${year}` : selectedMonth === 1 ? `Ocak ${year}` : `Ocak–${monthName} ${year}`;

  const compareData = success ? (effectiveCompare === "month" ? success.prevMonthly : success.prevYearly) : null;

  const compareLabel = (() => {
    if (view === "ytd") return selectedMonth === 1 ? `Ocak ${year - 1}` : `Ocak–${monthName} ${year - 1}`;
    if (effectiveCompare === "month") {
      if (success?.prevMonthly) return `${success.prevMonthly.monthName} ${success.prevMonthly.year}`;
      const pm = selectedMonth === 1 ? 12 : selectedMonth - 1;
      return `${MONTHS_LONG[pm - 1]} ${selectedMonth === 1 ? year - 1 : year}`;
    }
    return `${monthName} ${year - 1}`;
  })();

  const compareKpiLabel =
    view === "ytd"
      ? "Geçen yılın aynı dönemine göre"
      : effectiveCompare === "month"
        ? "Önceki aya göre"
        : "Geçen yılın aynı ayına göre";
  const baseHeader = effectiveCompare === "month" ? "Önceki ay" : "Geçen yıl";

  const rows: RankRow[] = useMemo(() => {
    if (!success) return [];
    const list = view === "month" ? success.current.monthlyRanking : success.current.yearlyRanking;
    const total = view === "month" ? monthlyTotalUnits : yearlyTotalUnits;
    const cmpList = compareData ? (view === "month" ? compareData.monthlyRanking : compareData.yearlyRanking) : null;

    return list.map((row, index) => {
      const prevIndex = cmpList ? cmpList.findIndex((p) => p.brand === row.brand) : -1;
      const prev = cmpList && prevIndex >= 0 ? cmpList[prevIndex] : null;
      const prevUnits = prev?.units ?? 0;
      const cumulative = view === "month" ? success.current.yearlyRanking.find((y) => y.brand === row.brand) : null;
      const cumUnits = cumulative?.units ?? null;
      return {
        brand: row.brand,
        rank: index + 1,
        units: row.units,
        share: total > 0 ? (row.units / total) * 100 : null,
        base: prev ? prev.units : null,
        change: prevUnits > 0 ? ((row.units - prevUnits) / prevUnits) * 100 : null,
        prevRank: prevIndex >= 0 ? prevIndex + 1 : null,
        cumUnits,
        cumShare: yearlyTotalUnits > 0 && cumUnits != null ? (cumUnits / yearlyTotalUnits) * 100 : null,
      };
    });
  }, [success, view, compareData, monthlyTotalUnits, yearlyTotalUnits]);

  const hasCompare = Boolean(compareData);
  const periodTotal = view === "month" ? monthlyTotalUnits : yearlyTotalUnits;
  const compareTotal = compareData
    ? sumUnits(view === "month" ? compareData.monthlyRanking : compareData.yearlyRanking)
    : 0;
  const totalChange = compareTotal > 0 ? ((periodTotal - compareTotal) / compareTotal) * 100 : null;
  const leader = rows[0] ?? null;
  const visibleRows = showAll ? rows : rows.slice(0, TOP_ROWS);

  const minBase = view === "month" ? 1000 : 5000;
  const movers = rows.filter((r) => r.base != null && r.base >= minBase && r.units > 0 && r.change != null);
  const ups = movers
    .filter((r) => (r.change ?? 0) > 0)
    .sort((a, b) => (b.change ?? 0) - (a.change ?? 0))
    .slice(0, 3);
  const downs = movers
    .filter((r) => (r.change ?? 0) < 0)
    .sort((a, b) => (a.change ?? 0) - (b.change ?? 0))
    .slice(0, 3);

  const trendSeries: BarSeries[] = [
    { key: "prev", label: String(selectedYear - 1), tone: "muted" },
    { key: "cur", label: String(selectedYear), tone: "primary" },
  ];
  const trendPoints: BarPoint[] = MONTHS_SHORT.map((short, i) => ({
    key: `m${i + 1}`,
    short,
    long: MONTHS_LONG[i],
    values: [trend.prev[i] ?? null, trend.cur[i] ?? null],
    strong: view === "month" ? i + 1 === selectedMonth : i + 1 <= selectedMonth,
  }));
  const trendChange = (i: number): number | null => {
    const a = trend.cur[i];
    const b = trend.prev[i];
    return a != null && b != null && b > 0 ? ((a - b) / b) * 100 : null;
  };

  const top5 = top5State.status === "success" ? top5State.data : null;
  const top5Total = top5 ? sumUnits(top5.yearlyRanking) : 0;
  const top5Max = top5?.yearlyRanking[0]?.units ?? 0;

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Türkiye satışları</h1>
          <span className={ui.meta}>
            ODMD perakende satışlar, yerli ve ithal
            {top5 ? ` · son yüklenen ay: ${top5.monthName} ${top5.year}` : ""}
          </span>
        </div>
        <div className={css.pickers}>
          <label className={css.picker}>
            Ay
            <select
              className={ui.select}
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value) || 1)}
            >
              {MONTHS_LONG.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className={css.picker}>
            Yıl
            <select
              className={ui.select}
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value) || 2026)}
            >
              {(() => {
                const years: number[] = [];
                for (let y = 2020; y <= 2030; y += 1) years.push(y);
                return years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ));
              })()}
            </select>
          </label>
        </div>
      </div>

      <div className={css.filters}>
        <div className={ui.labelRow}>
          <span className={ui.labelText}>Dönem</span>
          <div className={ui.chips} role="group" aria-label="Dönem">
            <button type="button" className={ui.chip} aria-pressed={view === "month"} onClick={() => setView("month")}>
              {monthName} {year}
            </button>
            <button type="button" className={ui.chip} aria-pressed={view === "ytd"} onClick={() => setView("ytd")}>
              {selectedMonth === 1 ? "Yıl başından" : `Ocak–${monthName}`}
            </button>
          </div>
        </div>
        {view === "month" ? (
          <div className={ui.labelRow}>
            <span className={ui.labelText}>Karşılaştır</span>
            <div className={ui.chips} role="group" aria-label="Karşılaştırma">
              <button
                type="button"
                className={ui.chip}
                aria-pressed={compare === "year"}
                onClick={() => setCompare("year")}
              >
                Geçen yıl
              </button>
              <button
                type="button"
                className={ui.chip}
                aria-pressed={compare === "month"}
                onClick={() => setCompare("month")}
              >
                Önceki ay
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {state.status === "loading" ? <p className={ui.note}>Yükleniyor…</p> : null}
      {state.status === "error" ? (
        <div className={ui.warnBox}>
          <strong>
            {MONTHS_LONG[selectedMonth - 1]} {selectedYear} verisi okunamadı.
          </strong>{" "}
          {state.message}
        </div>
      ) : null}

      {success ? (
        <section aria-label="Pazar özeti" className={`${ui.kpis} ${css.kpiGrid}`}>
          <div className={`${ui.kpi} ${css.kpiHero}`}>
            <span className={`${ui.kpiLabel} ${css.heroMuted}`}>Toplam satış</span>
            <span className={`${ui.kpiValue} ${css.kpiNum}`}>{formatUnits(periodTotal)} adet</span>
            <span className={`${ui.kpiHint} ${css.heroMuted}`}>{periodLabel}</span>
          </div>
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>{compareKpiLabel}</span>
            <span
              className={`${ui.kpiValue} ${css.kpiNum} ${
                totalChange == null ? "" : totalChange >= 0 ? css.up : css.down
              }`}
            >
              {formatChange(totalChange)}
            </span>
            <span className={ui.kpiHint}>
              {hasCompare ? `${compareLabel}: ${formatUnits(compareTotal)} adet` : "Karşılaştırma verisi yok"}
            </span>
          </div>
          {view === "month" ? (
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>Yıl başından toplam</span>
              <span className={`${ui.kpiValue} ${css.kpiNum}`}>{formatUnits(yearlyTotalUnits)}</span>
              <span className={ui.kpiHint}>
                {selectedMonth === 1 ? `Ocak ${year}` : `Ocak–${monthName} ${year}`}, kümülatif
              </span>
            </div>
          ) : (
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>{monthName} ayı satışı</span>
              <span className={`${ui.kpiValue} ${css.kpiNum}`}>{formatUnits(monthlyTotalUnits)}</span>
              <span className={ui.kpiHint}>
                {monthName} {year}, yalnız bu ay
              </span>
            </div>
          )}
          <div className={ui.kpi}>
            <span className={ui.kpiLabel}>Lider marka</span>
            <span className={css.kpiWord}>{leader ? leader.brand : "-"}</span>
            <span className={ui.kpiHint}>
              {leader ? `${formatUnits(leader.units)} adet · pazar payı ${formatPct(leader.share)}` : "Veri yok"}
            </span>
          </div>
        </section>
      ) : null}

      <section className={ui.section} aria-labelledby="tr-trend">
        <div className={css.chartHead}>
          <div className={css.titleStack}>
            <h2 id="tr-trend" className={ui.h2}>
              Aylık pazar: {selectedYear} ve {selectedYear - 1}
            </h2>
            <span className={ui.sectionSub}>Toplam perakende satış · aynı ay karşılaştırması</span>
          </div>
          <ChartLegend series={trendSeries} missingLabel="Veri yok" />
        </div>
        {trend.ready ? (
          <PairedBarChart
            key={`${selectedYear}-${selectedMonth}`}
            series={trendSeries}
            points={trendPoints}
            height={200}
            barWidth={14}
            defaultIndex={selectedMonth - 1}
            formatTick={formatTick}
            ariaLabel={`Aylık toplam satış, ${selectedYear} ve ${selectedYear - 1}`}
            describe={(p) => {
              const i = trendPoints.indexOf(p);
              const a = trend.cur[i];
              const b = trend.prev[i];
              return `${p.long}: ${selectedYear} ${a != null ? `${formatUnits(a)} adet` : "veri yok"}, ${selectedYear - 1} ${
                b != null ? `${formatUnits(b)} adet` : "veri yok"
              }`;
            }}
            readout={(p, i) => {
              const a = trend.cur[i];
              const b = trend.prev[i];
              const chg = trendChange(i);
              return (
                <>
                  <strong>{p.long}</strong>
                  <span className={`${css.up} ${ui.semibold}`}>
                    {selectedYear}: {a != null ? formatUnits(a) : "veri yok"}
                  </span>
                  <span>
                    {selectedYear - 1}: {b != null ? formatUnits(b) : "veri yok"}
                  </span>
                  {chg != null ? (
                    <span className={`${ui.semibold} ${chg >= 0 ? css.up : css.down}`}>{formatChange(chg)}</span>
                  ) : null}
                </>
              );
            }}
            tableCaption={`Aylık toplam satış, ${selectedYear} ve ${selectedYear - 1}`}
            table={{
              head: ["Ay", String(selectedYear), String(selectedYear - 1), "Değişim"],
              rows: MONTHS_LONG.map((m, i) => ({
                key: m,
                cells: [
                  m,
                  trend.cur[i] != null ? formatUnits(trend.cur[i] as number) : "yok",
                  trend.prev[i] != null ? formatUnits(trend.prev[i] as number) : "yok",
                  formatChange(trendChange(i)),
                ],
              })),
            }}
          />
        ) : (
          <div className={css.chartWait}>
            <p className={ui.note}>Aylık veriler okunuyor… ({trend.loaded}/24)</p>
          </div>
        )}
      </section>

      {success ? (
        <section className={`${ui.section} ${css.flush}`} aria-labelledby="tr-rank">
          <div className={css.flushHead}>
            <div className={css.titleStack}>
              <h2 id="tr-rank" className={ui.h2}>
                Marka sıralaması
              </h2>
              <span className={ui.sectionSub}>
                {periodLabel} · karşılaştırma: {compareLabel} · {formatUnits(rows.length)} marka
              </span>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className={css.moreRow}>
              <div className={ui.empty}>Veri bulunamadı.</div>
            </div>
          ) : (
            <>
              <div className={css.scroll}>
                <table className={`${ui.tableFluid} ${css.table}`}>
                  <thead>
                    <tr>
                      <th scope="col" className={css.rank}>
                        Sıra
                      </th>
                      <th scope="col">Marka</th>
                      <th scope="col" className={ui.right}>
                        Adet
                      </th>
                      <th scope="col" className={ui.right}>
                        Pay
                      </th>
                      <th scope="col" className={ui.right}>
                        {baseHeader}
                      </th>
                      <th scope="col" className={ui.right}>
                        Değişim
                      </th>
                      <th scope="col">Sıra değişimi</th>
                      {view === "month" ? (
                        <>
                          <th scope="col" className={ui.right}>
                            Yıl başından
                          </th>
                          <th scope="col" className={ui.right}>
                            Kümülatif pay
                          </th>
                        </>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((r) => (
                      <tr key={r.brand}>
                        <td className={`${css.rank} ${ui.num}`}>{r.rank}</td>
                        <td className={css.brand}>{r.brand}</td>
                        <td className={`${ui.right} ${ui.num} ${css.units}`}>{formatUnits(r.units)}</td>
                        <td className={`${ui.right} ${ui.num} ${ui.text2}`}>{formatPct(r.share)}</td>
                        <td className={`${ui.right} ${ui.num} ${ui.text2}`}>
                          {r.base != null ? formatUnits(r.base) : "-"}
                        </td>
                        <td
                          className={`${ui.right} ${ui.num} ${css.change} ${
                            r.change == null ? "" : r.change >= 0 ? css.up : css.down
                          }`}
                        >
                          {formatChange(r.change)}
                        </td>
                        <td className={ui.num}>
                          <RankMove row={r} hasCompare={hasCompare} />
                        </td>
                        {view === "month" ? (
                          <>
                            <td className={`${ui.right} ${ui.num} ${ui.text2}`}>
                              {r.cumUnits == null ? "-" : formatUnits(r.cumUnits)}
                            </td>
                            <td className={`${ui.right} ${ui.num} ${ui.text2}`}>{formatPct(r.cumShare)}</td>
                          </>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={css.cards}>
                {visibleRows.map((r) => (
                  <article key={r.brand} className={css.card}>
                    <div className={css.cardTop}>
                      <span className={css.cardName}>
                        <span className={css.cardRank}>{r.rank}</span>
                        <span>{r.brand}</span>
                      </span>
                      <span className={css.units}>{formatUnits(r.units)}</span>
                    </div>
                    <div className={css.cardMeta}>
                      <span>Pay {formatPct(r.share)}</span>
                      <span className={r.change == null ? "" : r.change >= 0 ? css.up : css.down}>
                        {baseHeader}: {r.base != null ? formatUnits(r.base) : "-"} · {formatChange(r.change)}
                      </span>
                    </div>
                    <div className={css.cardMeta}>
                      <RankMove row={r} hasCompare={hasCompare} />
                      {view === "month" ? (
                        <span>
                          Yıl başından {r.cumUnits == null ? "-" : formatUnits(r.cumUnits)} · {formatPct(r.cumShare)}
                        </span>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>

              {rows.length > TOP_ROWS ? (
                <div className={css.moreRow}>
                  <button
                    type="button"
                    className={`${ui.btn} ${ui.btnSecondary}`}
                    onClick={() => setShowAll((v) => !v)}
                  >
                    {showAll ? `İlk ${TOP_ROWS} markayı göster` : `Diğer ${rows.length - TOP_ROWS} markayı göster`}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {success || top5 ? (
        <div className={css.row}>
          {success && hasCompare ? (
            <>
              <section className={`${ui.section} ${css.third}`} aria-labelledby="tr-up">
                <div className={css.titleStack}>
                  <h2 id="tr-up" className={ui.h3}>
                    En hızlı büyüyenler
                  </h2>
                  <span className={`${ui.sectionSub} ${ui.num}`}>
                    {compareLabel} döneminde en az {formatUnits(minBase)} adet satanlar
                  </span>
                </div>
                {ups.length ? (
                  ups.map((r) => (
                    <div key={r.brand} className={css.mover}>
                      <span className={css.moverName}>
                        <span>{r.brand}</span>
                        <span className={ui.sub}>
                          {formatUnits(r.base ?? 0)} → {formatUnits(r.units)}
                        </span>
                      </span>
                      <span className={`${css.moverChg} ${css.up}`}>{formatChange(r.change)}</span>
                    </div>
                  ))
                ) : (
                  <p className={ui.note}>Büyüyen marka yok.</p>
                )}
              </section>
              <section className={`${ui.section} ${css.third}`} aria-labelledby="tr-down">
                <div className={css.titleStack}>
                  <h2 id="tr-down" className={ui.h3}>
                    En çok gerileyenler
                  </h2>
                  <span className={`${ui.sectionSub} ${ui.num}`}>
                    {compareLabel} döneminde en az {formatUnits(minBase)} adet satanlar
                  </span>
                </div>
                {downs.length ? (
                  downs.map((r) => (
                    <div key={r.brand} className={css.mover}>
                      <span className={css.moverName}>
                        <span>{r.brand}</span>
                        <span className={ui.sub}>
                          {formatUnits(r.base ?? 0)} → {formatUnits(r.units)}
                        </span>
                      </span>
                      <span className={`${css.moverChg} ${css.down}`}>{formatChange(r.change)}</span>
                    </div>
                  ))
                ) : (
                  <p className={ui.note}>Gerileyen marka yok.</p>
                )}
              </section>
            </>
          ) : null}

          {top5 && top5.yearlyRanking.length > 0 ? (
            <section className={`${ui.section} ${css.third}`} aria-labelledby="tr-top5">
              <div className={css.titleStack}>
                <h2 id="tr-top5" className={ui.h3}>
                  En çok satan 5 marka
                </h2>
                <span className={`${ui.sectionSub} ${ui.num}`}>
                  Ocak–{top5.monthName} {top5.year}, kümülatif · toplam {formatUnits(top5Total)} adet
                </span>
              </div>
              <div className={css.topList}>
                {top5.yearlyRanking.slice(0, 5).map((row, index) => {
                  const share = top5Total > 0 ? (row.units / top5Total) * 100 : null;
                  return (
                    <div key={row.brand} className={css.topRow}>
                      <div className={css.topLine}>
                        <span>
                          {index + 1}. {row.brand}
                        </span>
                        <span>
                          {formatUnits(row.units)} · {formatPct(share)}
                        </span>
                      </div>
                      <span className={css.track} aria-hidden="true">
                        <span
                          className={css.fill}
                          style={{ width: `${top5Max > 0 ? (row.units / top5Max) * 100 : 0}%` }}
                        />
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      <p className={css.source}>
        Kaynak: ODMD perakende satışlar (yerli ve ithal), aylık Excel dosyaları. Karşılaştırmalar geçen yılın aynı ayı
        ya da aynı dönemiyle (Ocak–seçilen ay) ya da bir önceki ayla yapılır. Bir ayın dosyası yüklenmemişse o ay
        grafikte &quot;veri yok&quot; görünür.
      </p>
    </main>
  );
}
