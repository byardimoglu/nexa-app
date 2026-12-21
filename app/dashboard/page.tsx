"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import { ChartLegend, PairedBarChart, type BarPoint, type BarSeries } from "@/app/reports/_charts/PairedBarChart";

import css from "./dashboard.module.css";

type ApiErr = { ok: false; error: string };
type ApiOk = {
  ok: true;
  totals: {
    totalVehiclesPrepared: number;
    totalOffers: number;
    approvedOffers: number;
    approvedVehicles: number;
    sentOffers: number;
    rejectedOffers: number;
  };
  ratios: {
    approvalRate: number;
  };
  series: {
    days: number;
    startDate: string;
    endDate: string;
    points: Array<{ date: string; offers: number; approved: number }>;
  };
  vehiclesByMonth: Array<{
    month: string;
    offers: number;
    approvedOffers: number;
    vehicles: number;
    approvedVehicles: number;
  }>;
  brandDemand?: {
    totalBrands: number;
    items: Array<{
      brandKey: string;
      brandLabel: string;
      vehicleCount: number;
    }>;
  };
  topDealers?: {
    totalDealers: number;
    items: Array<{
      dealerId: string;
      dealerName: string;
      brand: string | null;
      city: string | null;
      approvedOffers: number;
      approvedVehicles: number;
    }>;
  };
  latencyMs?: number;
};

type SummaryApi = ApiOk | ApiErr;

type Measure = "offers" | "vehicles";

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

function formatInt(n: unknown): string {
  const num = typeof n === "number" ? n : typeof n === "string" ? Number(n) : NaN;
  if (!Number.isFinite(num)) return "-";
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(num));
}

function formatPercent(n: unknown): string {
  const num = typeof n === "number" ? n : typeof n === "string" ? Number(n) : NaN;
  if (!Number.isFinite(num)) return "-";
  return `${new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 }).format(num)}`;
}

function formatSignedPercent(n: number | null): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const label = `%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: abs >= 10 ? 0 : 1 }).format(abs)}`;
  return `${n >= 0 ? "+" : "−"}${label}`;
}

function calcDeltaFromAverage(current: number, average: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(average)) return null;
  if (average === 0) return current === 0 ? 0 : null;
  return ((current - average) / average) * 100;
}

/** "2026-02" ya da "2026-02-01" → { year, month } */
function parseMonth(raw: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})/.exec(raw ?? "");
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || month < 1 || month > 12) return null;
  return { year, month };
}

function formatPeriodLabel(raw: string): string {
  const p = parseMonth(raw);
  if (!p) return raw || "-";
  return `${MONTHS_LONG[p.month - 1]} ${p.year}`;
}

export default function Page() {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "success"; data: ApiOk }
  >({ status: "loading" });
  const [measure, setMeasure] = useState<Measure>("offers");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setState({ status: "loading" });
      try {
        const res = await fetch("/api/dashboard/summary", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as SummaryApi | null;
        if (!json) throw new Error(`Geçersiz yanıt (HTTP ${res.status})`);
        if (json.ok === false) throw new Error(json.error);
        if (!cancelled) setState({ status: "success", data: json });
      } catch (e) {
        if (!cancelled) {
          setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const successData = state.status === "success" ? state.data : null;

  const dashboardMeta = useMemo(() => {
    if (!successData) return null;

    const monthlyRows = successData.vehiclesByMonth;
    const latestMonth = monthlyRows[monthlyRows.length - 1] ?? null;
    const totalBrandVehicles = successData.brandDemand?.items.reduce((sum, item) => sum + item.vehicleCount, 0) ?? 0;
    const totalDealerApprovedOffers =
      successData.topDealers?.items.reduce((sum, item) => sum + item.approvedOffers, 0) ?? 0;
    const peakOfferMonth = monthlyRows.reduce<(typeof monthlyRows)[number] | null>(
      (best, row) => (!best || row.offers > best.offers ? row : best),
      null,
    );
    const peakVehicleMonth = monthlyRows.reduce<(typeof monthlyRows)[number] | null>(
      (best, row) => (!best || row.vehicles > best.vehicles ? row : best),
      null,
    );
    const avgMonthlyVehicles = monthlyRows.length
      ? Math.round(monthlyRows.reduce((sum, row) => sum + row.vehicles, 0) / monthlyRows.length)
      : 0;
    const avgMonthlyOffers = monthlyRows.length
      ? Math.round(monthlyRows.reduce((sum, row) => sum + row.offers, 0) / monthlyRows.length)
      : 0;
    const avgMonthlyApprovedOffers = monthlyRows.length
      ? Math.round(monthlyRows.reduce((sum, row) => sum + row.approvedOffers, 0) / monthlyRows.length)
      : 0;
    const avgMonthlyApprovedVehicles = monthlyRows.length
      ? Math.round(monthlyRows.reduce((sum, row) => sum + row.approvedVehicles, 0) / monthlyRows.length)
      : 0;
    const processedOffers =
      successData.totals.sentOffers + successData.totals.approvedOffers + successData.totals.rejectedOffers;
    const draftOffers = Math.max(0, successData.totals.totalOffers - processedOffers);
    const latestMonthLabel = latestMonth ? formatPeriodLabel(latestMonth.month) : null;
    const totalOffers = successData.totals.totalOffers;
    const ratioOf = (n: number) => (totalOffers > 0 ? n / totalOffers : 0);

    const kpiCards: Array<{
      label: string;
      value: string;
      hint: string;
      delta: number | null;
      accent?: boolean;
    }> = [
      {
        label: "Toplam teklif",
        value: formatInt(totalOffers),
        delta: calcDeltaFromAverage(latestMonth?.offers ?? 0, avgMonthlyOffers),
        hint: latestMonth
          ? `${latestMonthLabel}: ${formatInt(latestMonth.offers)} · aylık ort. ${formatInt(avgMonthlyOffers)}`
          : "Toplam teklif hacmi",
      },
      {
        label: "Onaylanan teklif",
        value: formatInt(successData.totals.approvedOffers),
        accent: true,
        delta: calcDeltaFromAverage(latestMonth?.approvedOffers ?? 0, avgMonthlyApprovedOffers),
        hint: latestMonth
          ? `${latestMonthLabel}: ${formatInt(latestMonth.approvedOffers)} · aylık ort. ${formatInt(avgMonthlyApprovedOffers)}`
          : `Onay oranı ${formatPercent(successData.ratios.approvalRate)}`,
      },
      {
        label: "Reddedilen teklif",
        value: formatInt(successData.totals.rejectedOffers),
        delta: null,
        hint: `${formatPercent(ratioOf(successData.totals.rejectedOffers))} · taslakta kalan ${formatInt(draftOffers)} teklif`,
      },
      {
        label: "Müşteride bekleyen",
        value: formatInt(successData.totals.sentOffers),
        delta: null,
        hint: `İşleme oranı ${formatPercent(totalOffers > 0 ? processedOffers / totalOffers : 0)}`,
      },
      {
        label: "Onaylanan araç",
        value: formatInt(successData.totals.approvedVehicles),
        delta: calcDeltaFromAverage(latestMonth?.approvedVehicles ?? 0, avgMonthlyApprovedVehicles),
        hint: latestMonth
          ? `${latestMonthLabel}: ${formatInt(latestMonth.approvedVehicles)} · aylık ort. ${formatInt(avgMonthlyApprovedVehicles)}`
          : "Onaylanan toplam araç adedi",
      },
      {
        label: "Görüşülen araç",
        value: formatInt(successData.totals.totalVehiclesPrepared),
        delta: calcDeltaFromAverage(latestMonth?.vehicles ?? 0, avgMonthlyVehicles),
        hint: latestMonth
          ? `${latestMonthLabel}: ${formatInt(latestMonth.vehicles)} · aylık ort. ${formatInt(avgMonthlyVehicles)}`
          : "Toplam hazırlanan araç hacmi",
      },
      {
        label: "Onay oranı",
        value: formatPercent(successData.ratios.approvalRate),
        delta: null,
        hint: peakOfferMonth ? `En çok teklif: ${formatPeriodLabel(peakOfferMonth.month)}` : "Genel başarı oranı",
      },
    ];

    const insights = [
      {
        title: "Zirve teklif dönemi",
        value: peakOfferMonth ? formatPeriodLabel(peakOfferMonth.month) : "-",
        detail: peakOfferMonth ? `${formatInt(peakOfferMonth.offers)} teklif` : "Veri yok",
      },
      {
        title: "Zirve araç hacmi",
        value: peakVehicleMonth ? formatPeriodLabel(peakVehicleMonth.month) : "-",
        detail: peakVehicleMonth ? `${formatInt(peakVehicleMonth.vehicles)} araç` : "Veri yok",
      },
      {
        title: "Aylık ortalama",
        value: `${formatInt(avgMonthlyOffers)} teklif`,
        detail: `${formatInt(avgMonthlyVehicles)} araç / ay`,
      },
    ];

    const funnel = {
      total: totalOffers,
      sent: successData.totals.sentOffers,
      approved: successData.totals.approvedOffers,
      rejected: successData.totals.rejectedOffers,
      draft: draftOffers,
      approvedRatio: ratioOf(successData.totals.approvedOffers),
      sentRatio: ratioOf(successData.totals.sentOffers),
      rejectedRatio: ratioOf(successData.totals.rejectedOffers),
      draftRatio: ratioOf(draftOffers),
    };

    const firstMonth = monthlyRows[0]?.month ?? successData.series.startDate;
    const lastMonth = latestMonth?.month ?? successData.series.endDate;
    const rangeLabel = `${formatPeriodLabel(firstMonth)} – ${formatPeriodLabel(lastMonth)}`;

    return {
      kpiCards,
      insights,
      funnel,
      totalBrandVehicles,
      totalDealerApprovedOffers,
      rangeLabel,
    };
  }, [successData]);

  const monthPoints: BarPoint[] = useMemo(() => {
    if (!successData) return [];
    return successData.vehiclesByMonth.map((row, i) => {
      const p = parseMonth(row.month);
      const prev = i > 0 ? parseMonth(successData.vehiclesByMonth[i - 1].month) : null;
      const showYear = Boolean(p && (!prev || prev.year !== p.year));
      return {
        key: row.month,
        short: p ? MONTHS_SHORT[p.month - 1] : row.month,
        year: showYear && p ? String(p.year) : undefined,
        long: formatPeriodLabel(row.month),
        values: measure === "offers" ? [row.offers, row.approvedOffers] : [row.vehicles, row.approvedVehicles],
      };
    });
  }, [successData, measure]);

  const chartSeries: BarSeries[] =
    measure === "offers"
      ? [
          { key: "offers", label: "Teklif", tone: "muted" },
          { key: "approved", label: "Onaylanan", tone: "primary" },
        ]
      : [
          { key: "vehicles", label: "Görüşülen araç", tone: "muted" },
          { key: "approved", label: "Onaylanan araç", tone: "primary" },
        ];

  const monthRows = successData?.vehiclesByMonth ?? [];
  const monthTotals = monthRows.reduce(
    (a, r) => ({
      offers: a.offers + r.offers,
      approved: a.approved + r.approvedOffers,
      vehicles: a.vehicles + r.vehicles,
      approvedVehicles: a.approvedVehicles + r.approvedVehicles,
    }),
    { offers: 0, approved: 0, vehicles: 0, approvedVehicles: 0 },
  );

  const brandItems = successData?.brandDemand?.items ?? [];
  const brandMax = brandItems.reduce((m, b) => Math.max(m, b.vehicleCount), 0);
  const dealerItems = successData?.topDealers?.items ?? [];

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Özet</h1>
          <span className={ui.meta}>
            {dashboardMeta
              ? `Rakamlar kendi veritabanınızdan · ${dashboardMeta.rangeLabel} · teklif tarihine göre`
              : "Teklif, araç ve bayi rakamları"}
          </span>
        </div>
        <div className={ui.actions}>
          <Link href="/reports" className={`${ui.btn} ${ui.btnSecondary}`}>
            Gelir raporu
          </Link>
          <Link href="/price-researches" className={`${ui.btn} ${ui.btnPrimary}`}>
            Taslaklar
          </Link>
        </div>
      </div>

      {state.status === "loading" ? <p className={ui.note}>Yükleniyor…</p> : null}
      {state.status === "error" ? <p className={ui.errorText}>{state.message}</p> : null}

      {successData && dashboardMeta ? (
        <>
          <section aria-label="Temel göstergeler" className={`${ui.kpis} ${css.kpiGrid}`}>
            {dashboardMeta.kpiCards.map((c) => (
              <div key={c.label} className={ui.kpi}>
                <span className={ui.kpiLabel}>{c.label}</span>
                <span className={`${ui.kpiValue} ${css.kpiNum} ${c.accent ? css.kpiAccent : ""}`}>{c.value}</span>
                <span className={css.kpiFoot}>
                  <span className={ui.kpiHint}>{c.hint}</span>
                  {c.delta !== null ? (
                    <span
                      className={`${css.delta} ${c.delta >= 0 ? css.deltaUp : css.deltaDown}`}
                      title="Son ay, aylık ortalamaya göre"
                    >
                      {formatSignedPercent(c.delta)}
                    </span>
                  ) : null}
                </span>
              </div>
            ))}
          </section>

          <div className={css.row}>
            <section className={`${ui.section} ${css.main}`} aria-labelledby="ozet-ay">
              <div className={css.chartHead}>
                <div className={css.titleStack}>
                  <h2 id="ozet-ay" className={ui.h2}>
                    {measure === "offers" ? "Aylık teklif ve onay" : "Aylık araç adedi"}
                  </h2>
                  <span className={ui.sectionSub}>
                    {dashboardMeta.rangeLabel} ({formatInt(monthRows.length)} ay) · teklif tarihine göre
                  </span>
                </div>
                <ChartLegend series={chartSeries} />
              </div>

              <div className={ui.chips} role="group" aria-label="Grafikte gösterilen">
                <button
                  type="button"
                  className={ui.chip}
                  aria-pressed={measure === "offers"}
                  onClick={() => setMeasure("offers")}
                >
                  Teklif adedi
                </button>
                <button
                  type="button"
                  className={ui.chip}
                  aria-pressed={measure === "vehicles"}
                  onClick={() => setMeasure("vehicles")}
                >
                  Araç adedi
                </button>
              </div>

              <PairedBarChart
                series={chartSeries}
                points={monthPoints}
                height={160}
                barWidth={9}
                formatTick={(n) => formatInt(n)}
                ariaLabel={measure === "offers" ? "Aylık teklif ve onay sayıları" : "Aylık araç adetleri"}
                describe={(p) => {
                  const row = monthRows.find((r) => r.month === p.key);
                  if (!row) return p.long;
                  return measure === "offers"
                    ? `${p.long}: ${formatInt(row.offers)} teklif, ${formatInt(row.approvedOffers)} onay`
                    : `${p.long}: ${formatInt(row.vehicles)} araç görüşüldü, ${formatInt(row.approvedVehicles)} araç onaylandı`;
                }}
                readout={(p) => {
                  const row = monthRows.find((r) => r.month === p.key);
                  if (!row) return <strong>{p.long}</strong>;
                  return measure === "offers" ? (
                    <>
                      <strong>{p.long}</strong>
                      <span>{formatInt(row.offers)} teklif</span>
                      <span className={css.kpiAccent}>{formatInt(row.approvedOffers)} onay</span>
                      <span className={ui.muted}>{formatInt(row.vehicles)} araç görüşüldü</span>
                    </>
                  ) : (
                    <>
                      <strong>{p.long}</strong>
                      <span>{formatInt(row.vehicles)} araç görüşüldü</span>
                      <span className={css.kpiAccent}>{formatInt(row.approvedVehicles)} araç onaylandı</span>
                      <span className={ui.muted}>{formatInt(row.offers)} teklif</span>
                    </>
                  );
                }}
                tableCaption="Aylık teklif, onay ve araç adetleri"
                table={{
                  head: ["Ay", "Teklif", "Onaylanan", "Araç", "Onaylanan araç"],
                  rows: monthRows.map((r) => ({
                    key: r.month,
                    cells: [
                      formatPeriodLabel(r.month),
                      formatInt(r.offers),
                      formatInt(r.approvedOffers),
                      formatInt(r.vehicles),
                      formatInt(r.approvedVehicles),
                    ],
                  })),
                  foot: [
                    "Toplam",
                    formatInt(monthTotals.offers),
                    formatInt(monthTotals.approved),
                    formatInt(monthTotals.vehicles),
                    formatInt(monthTotals.approvedVehicles),
                  ],
                }}
              />

              <dl className={css.facts}>
                {dashboardMeta.insights.map((item) => (
                  <div key={item.title} className={css.fact}>
                    <dt>{item.title}</dt>
                    <dd>
                      {item.value} <span>· {item.detail}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className={`${ui.section} ${css.side}`} aria-labelledby="ozet-huni">
              <div className={css.titleStack}>
                <h2 id="ozet-huni" className={ui.h2}>
                  Tekliften onaya
                </h2>
                <span className={ui.sectionSub}>Teklifler hangi aşamada</span>
              </div>

              <div className={css.stage}>
                <div className={css.stageHead}>
                  <span>Teklif</span>
                  <span>{formatInt(dashboardMeta.funnel.total)}</span>
                </div>
                <div className={css.stageTrack}>
                  <span
                    className={`${css.stageBar} ${css.stageMuted}`}
                    style={{ width: dashboardMeta.funnel.total > 0 ? "100%" : "0%" }}
                  />
                </div>
              </div>

              <div className={css.stage}>
                <div className={css.stageHead}>
                  <span>Onay</span>
                  <span>
                    {formatInt(dashboardMeta.funnel.approved)} · {formatPercent(dashboardMeta.funnel.approvedRatio)}
                  </span>
                </div>
                <div className={css.stageTrack}>
                  <span
                    className={`${css.stageBar} ${css.stagePrimary}`}
                    style={{ width: `${Math.min(100, dashboardMeta.funnel.approvedRatio * 100)}%` }}
                  />
                </div>
              </div>

              <div className={css.stageStats}>
                <div className={css.stageStat}>
                  <span className={css.stageNum}>{formatInt(dashboardMeta.funnel.rejected)}</span>
                  <span className={css.stageText}>
                    reddedildi ({formatPercent(dashboardMeta.funnel.rejectedRatio)})
                  </span>
                </div>
                <div className={css.stageStat}>
                  <span className={css.stageNum}>{formatInt(dashboardMeta.funnel.sent)}</span>
                  <span className={css.stageText}>
                    müşteride bekliyor ({formatPercent(dashboardMeta.funnel.sentRatio)})
                  </span>
                </div>
                <div className={css.stageStat}>
                  <span className={css.stageNum}>{formatInt(dashboardMeta.funnel.draft)}</span>
                  <span className={css.stageText}>
                    taslakta kaldı ({formatPercent(dashboardMeta.funnel.draftRatio)})
                  </span>
                </div>
              </div>
            </section>
          </div>

          {brandItems.length || dealerItems.length ? (
            <div className={css.row}>
              {brandItems.length ? (
                <section className={`${ui.section} ${css.half}`} aria-labelledby="ozet-marka">
                  <div className={ui.sectionHead}>
                    <h2 id="ozet-marka" className={ui.h2}>
                      Müşterilerin istediği markalar
                    </h2>
                    <span className={`${ui.sectionSub} ${ui.num}`}>
                      {formatInt(dashboardMeta.totalBrandVehicles)} araç ·{" "}
                      {formatInt(successData.brandDemand?.totalBrands ?? 0)} marka
                    </span>
                  </div>
                  <div className={css.barList}>
                    {brandItems.slice(0, 12).map((b) => {
                      const count = typeof b.vehicleCount === "number" ? b.vehicleCount : Number(b.vehicleCount);
                      const pct =
                        Number.isFinite(count) && count > 0 && dashboardMeta.totalBrandVehicles > 0
                          ? Math.round((count / dashboardMeta.totalBrandVehicles) * 100)
                          : 0;
                      return (
                        <div key={b.brandKey} className={css.brandRow}>
                          <span className={css.brandName} title={b.brandLabel}>
                            {b.brandLabel}
                          </span>
                          <span className={css.track} aria-hidden="true">
                            <span
                              className={css.fill}
                              style={{ width: `${brandMax > 0 ? (count / brandMax) * 100 : 0}%` }}
                            />
                          </span>
                          <span className={css.brandValue}>
                            {formatInt(count)} · %{pct}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {dealerItems.length ? (
                <section className={`${ui.section} ${css.half}`} aria-labelledby="ozet-bayi">
                  <div className={ui.sectionHead}>
                    <h2 id="ozet-bayi" className={ui.h2}>
                      En başarılı bayiler
                    </h2>
                    <span className={`${ui.sectionSub} ${ui.num}`}>
                      {formatInt(successData.topDealers?.totalDealers ?? 0)} bayi ·{" "}
                      {formatInt(dashboardMeta.totalDealerApprovedOffers)} onaylı teklif
                    </span>
                  </div>
                  <p className={ui.note}>Onaylanan tekliflerde seçilen bayiler, onaylı teklif sayısına göre.</p>
                  <div className={css.dealerList}>
                    {dealerItems.slice(0, 6).map((dealer) => {
                      const ratio =
                        dashboardMeta.totalDealerApprovedOffers > 0
                          ? dealer.approvedOffers / dashboardMeta.totalDealerApprovedOffers
                          : 0;
                      const subtitle = [dealer.brand, dealer.city].filter(Boolean).join(" · ") || "Yetkili satıcı";
                      return (
                        <div key={dealer.dealerId} className={css.dealer}>
                          <div className={css.dealerTop}>
                            <span className={css.dealerName}>
                              <span>{dealer.dealerName}</span>
                              <span className={ui.sub}>{subtitle}</span>
                            </span>
                            <span className={css.dealerNums}>
                              <strong>{formatInt(dealer.approvedOffers)}</strong> teklif ·{" "}
                              <strong>{formatInt(dealer.approvedVehicles)}</strong> araç
                            </span>
                          </div>
                          <div className={css.dealerBar}>
                            <span className={css.dealerTrack} aria-hidden="true">
                              <span className={css.fill} style={{ width: `${ratio * 100}%` }} />
                            </span>
                            <span title="Onaylı tekliflerdeki payı">{formatPercent(ratio)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
