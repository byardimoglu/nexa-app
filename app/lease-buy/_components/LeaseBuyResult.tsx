/*
 * "Kirala mı, al mı?" sonuç parçaları. Hesap yapılmaz: calcLeaseBuy'ın (veya kayıtlı raporun)
 * sonucu yalnızca gösterilir.
 */

import ui from "@/app/_components/panelUi.module.css";
import type { LeaseBuyInputs, LeaseBuyResult } from "@/lib/leaseBuy/calc";

import s from "./leaseBuyResult.module.css";

/** Kayıtlı raporlarda alanlar eksik olabilir; hepsi isteğe bağlı okunur. */
export type ResultLike = {
  buy?: Partial<LeaseBuyResult["buy"]> | null;
  lease?: Partial<LeaseBuyResult["lease"]> | null;
  leaseStrategy?: Partial<LeaseBuyResult["leaseStrategy"]> | null;
  kso?: Partial<LeaseBuyResult["kso"]> | null;
  executiveSummary?: string | null;
};

type CapitalBasis = LeaseBuyInputs["altInvestment"]["capitalBasis"];

const NUMBER = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

function toNum(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** 1234567 → "1.234.567 ₺"; değilse "—". */
export function formatMoney(value: unknown): string {
  const n = toNum(value);
  return n == null ? "—" : `${NUMBER.format(n)} ₺`;
}

/** 0.873 → "0,87"; sonsuz (net kira 0) → "∞"; yoksa "—". */
export function formatKso(value: unknown): string {
  if (value === Number.POSITIVE_INFINITY) return "∞";
  const n = toNum(value);
  return n == null ? "—" : new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

/** 0.42 → "%42". */
export function formatRatioPercent(value: unknown): string {
  const n = toNum(value);
  return n == null ? "—" : `%${NUMBER.format(n * 100)}`;
}

/** 45 → "%45". */
export function formatPercent(value: unknown): string {
  const n = toNum(value);
  return n == null ? "—" : `%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(n)}`;
}

export function capitalBasisLabel(value: CapitalBasis | string | null | undefined): string {
  if (value === "downPayment") return "Peşinat";
  if (value === "creditAmount") return "Kredi tutarı";
  return "Toplam nakit çıkışı";
}

export type Recommendation = "SATIN_ALMA" | "KIRALAMA" | "NOTR";

export function recommendationOf(value: unknown): Recommendation {
  return value === "SATIN_ALMA" || value === "KIRALAMA" ? value : "NOTR";
}

export function verdictLabel(rec: Recommendation): string {
  if (rec === "SATIN_ALMA") return "Satın alma önde";
  if (rec === "KIRALAMA") return "Kiralama önde";
  return "Kararsız bölge";
}

/** KSO ölçeğindeki işaretin yeri: 0,5 → %0, 0,9 → %40, 1,1 → %60, 1,5 → %100. */
function ksoPosition(value: unknown): string | null {
  if (value === Number.POSITIVE_INFINITY) return "100%";
  const n = toNum(value);
  if (n == null) return null;
  return `${(Math.min(1, Math.max(0, n - 0.5)) * 100).toFixed(1)}%`;
}

export function ResultHero(props: {
  results: ResultLike;
  saleAfterMonths?: number | null;
  leaseTermMonths?: number | null;
  titleId?: string;
}) {
  const r = props.results;
  const rec = recommendationOf(r.kso?.recommended);
  const netBuy = toNum(r.buy?.netBuyCost);
  const netLease = toNum(r.lease?.netLeaseCost);
  const pos = ksoPosition(r.kso?.kso);

  let summary = "";
  if (netBuy != null && netLease != null) {
    const sale = props.saleAfterMonths ? ` (${props.saleAfterMonths}. ayda satışla)` : "";
    const term = props.leaseTermMonths ? ` (${props.leaseTermMonths} ay)` : "";
    const diff = Math.abs(netBuy - netLease);
    const tail =
      netBuy === netLease
        ? "İki seçenek eşit."
        : rec === "NOTR"
          ? `Fark ${formatMoney(diff)}.`
          : `${netBuy > netLease ? "Kiralama" : "Satın alma"} yaklaşık ${formatMoney(diff)} daha ucuz.`;
    summary = `Satın almanın net maliyeti ${formatMoney(netBuy)}${sale}, kiralamanın ${formatMoney(netLease)}${term}. ${tail}`;
  }

  return (
    <section className={s.hero} aria-labelledby={props.titleId}>
      <div className={s.heroTop}>
        <div className={s.heroTitleBox}>
          <span className={s.kicker}>SONUÇ</span>
          <h2 id={props.titleId} className={s.verdict}>
            {verdictLabel(rec)}
          </h2>
        </div>
        <div className={s.ksoBox}>
          <span className={s.ksoLabel}>Kiralama/satın alma oranı (KSO)</span>
          <span className={s.ksoValue}>{formatKso(r.kso?.kso)}</span>
        </div>
      </div>
      {summary ? <p className={s.summary}>{summary}</p> : null}
      <div className={s.scale}>
        <div className={s.track} aria-hidden="true">
          <span className={s.zone} />
          <span className={s.zoneMid} />
          <span className={`${s.zone} ${s.zoneLast}`} />
          {pos ? <span className={s.marker} style={{ left: pos }} /> : null}
        </div>
        <div className={s.legend}>
          <span>Satın alma önde (&lt; 0,9)</span>
          <span>Kararsız</span>
          <span>Kiralama önde (&gt; 1,1)</span>
        </div>
      </div>
      {r.kso?.verdictText ? <p className={s.verdictText}>{r.kso.verdictText}</p> : null}
    </section>
  );
}

export function ResultKpis(props: { results: ResultLike; capitalBasis?: CapitalBasis | string | null }) {
  const r = props.results;
  const realBuy = toNum(r.buy?.realBuyCost);
  const leaseAfter = toNum(r.leaseStrategy?.netLeaseCostAfterInvestment);
  const covers = r.leaseStrategy?.canInvestmentIncomeCoverLease;
  return (
    <div className={ui.kpis} role="group" aria-label="Göstergeler">
      <div className={ui.kpi}>
        <span className={ui.kpiLabel}>Gerçek satın alma maliyeti</span>
        <span className={ui.kpiValue}>{formatMoney(realBuy)}</span>
        <span className={ui.kpiHint}>
          {realBuy == null
            ? ""
            : realBuy < 0
              ? "Eksi: yatırım getirisi maliyeti aşıyor"
              : "Net maliyetten alternatif yatırım getirisi düşülür"}
        </span>
      </div>
      <div className={ui.kpi}>
        <span className={ui.kpiLabel}>Yatırım sonrası kira maliyeti</span>
        <span className={ui.kpiValue}>{formatMoney(leaseAfter)}</span>
        <span className={ui.kpiHint}>
          {leaseAfter == null
            ? "Bu raporda hesaplanmamış"
            : leaseAfter < 0
              ? "Eksi: yatırım kazancı kira maliyetini aşıyor"
              : "Net kira maliyetinden yatırım kazancı düşülür"}
        </span>
      </div>
      <div className={ui.kpi}>
        <span className={ui.kpiLabel}>Yatırımın kirayı karşılama oranı</span>
        <span className={ui.kpiValue}>{formatRatioPercent(r.leaseStrategy?.leaseCoverageRatio)}</span>
        <span className={ui.kpiHint}>
          {covers == null ? "" : covers ? "Aylık getiri kirayı karşılıyor" : "Aylık getiri kiranın altında"}
        </span>
      </div>
      <div className={ui.kpi}>
        <span className={ui.kpiLabel}>Tahmini aylık yatırım getirisi</span>
        <span className={ui.kpiValue}>{formatMoney(r.leaseStrategy?.estimatedMonthlyInvestmentIncome)}</span>
        <span className={ui.kpiHint}>
          {props.capitalBasis ? `Yatırıma giden: ${capitalBasisLabel(props.capitalBasis).toLocaleLowerCase("tr-TR")}` : ""}
        </span>
      </div>
    </div>
  );
}

export type BreakdownRow = { label: string; value: string; tone?: "sub" | "hl" | "strong" };

export function BreakdownTable(props: { id: string; title: string; rows: BreakdownRow[]; children?: React.ReactNode }) {
  return (
    <section className={s.breakdown} aria-labelledby={props.id}>
      <h2 id={props.id} className={s.breakdownTitle}>
        {props.title}
      </h2>
      <table className={s.dTable}>
        <thead>
          <tr>
            <th scope="col">Kalem</th>
            <th scope="col">Tutar</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr
              key={row.label}
              className={row.tone === "hl" ? s.rowHl : row.tone === "strong" ? s.rowStrong : row.tone === "sub" ? s.rowSub : undefined}
            >
              <th scope="row">{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {props.children ? <div className={s.breakFoot}>{props.children}</div> : null}
    </section>
  );
}

export const resultStyles = s;
