"use client";

/*
 * Aylık eşli sütun grafiği (Özet, Yönetim raporları, Türkiye satışları).
 * Taslaklar: "Aylık teklif ve onay", "Aylık danışmanlık geliri", "Aylık pazar".
 *
 * İnce sütunlar (veri ucunda 4 px yuvarlak, tabanda düz), tek y ekseni, silik ızgara,
 * her ay bir düğme: üzerine gelince ya da odaklanınca üstteki okuma satırı o ayı gösterir.
 * Aynı veriler "Tablo olarak göster" altında tablo olarak da okunur.
 */

import { useState, type CSSProperties, type ReactNode } from "react";

import ui from "@/app/_components/panelUi.module.css";
import css from "./pairedBarChart.module.css";

export type BarTone = "muted" | "primary";

export type BarSeries = {
  key: string;
  label: string;
  tone: BarTone;
};

export type BarPoint = {
  key: string;
  /** Sütunun altındaki kısa ad (ör. "Eyl"). */
  short: string;
  /** Kısa adın altında, yalnızca yıl değişince yazılan yıl. */
  year?: string;
  /** Ekran okuyucu ve okuma satırı için uzun ad (ör. "Eylül 2025"). */
  long: string;
  /** Seri sırasıyla değerler; null = veri yok (kesik çerçeve çizilir). */
  values: Array<number | null>;
  /** Seçili dönemdeki aylar kalın yazılır. */
  strong?: boolean;
  /** Seçici doğrudan etiket (ör. en yüksek ay), sütunun üstünde. */
  topLabel?: string;
};

export type ChartTable = {
  head: string[];
  rows: Array<{ key: string; cells: ReactNode[] }>;
  foot?: ReactNode[];
};

const TONE_CLASS: Record<BarTone, string> = {
  muted: css.toneMuted,
  primary: css.tonePrimary,
};

/** 0'dan başlayan, en çok 4 aralıklı yuvarlak eksen değerleri. */
function niceTicks(max: number, integer: boolean): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 2.5, 5, 10]
    .map((s) => s * mag)
    .filter((s) => !integer || Number.isInteger(s))
    .filter((s) => !integer || s >= 1);
  const step = steps.find((s) => Math.ceil(max / s) <= 4) ?? steps[steps.length - 1] ?? 1;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(v);
  return out;
}

export function ChartLegend({ series, missingLabel }: { series: BarSeries[]; missingLabel?: string }) {
  return (
    <div className={css.legend}>
      {series.map((s) => (
        <span key={s.key} className={css.legendItem}>
          <span aria-hidden="true" className={`${css.swatch} ${TONE_CLASS[s.tone]}`} />
          {s.label}
        </span>
      ))}
      {missingLabel ? (
        <span className={css.legendItem}>
          <span aria-hidden="true" className={`${css.swatch} ${css.swatchMissing}`} />
          {missingLabel}
        </span>
      ) : null}
    </div>
  );
}

export function PairedBarChart({
  series,
  points,
  height = 160,
  barWidth = 10,
  integer = true,
  formatTick,
  describe,
  readout,
  defaultIndex,
  ariaLabel,
  table,
  tableCaption,
}: {
  series: BarSeries[];
  points: BarPoint[];
  height?: number;
  barWidth?: number;
  integer?: boolean;
  formatTick: (n: number) => string;
  /** Sütun düğmesinin erişilebilir adı. */
  describe: (p: BarPoint) => string;
  /** Okuma satırının içeriği (seçili ay). */
  readout: (p: BarPoint, index: number) => ReactNode;
  defaultIndex?: number;
  ariaLabel: string;
  table: ChartTable;
  tableCaption: string;
}) {
  const fallback = defaultIndex ?? Math.max(0, points.length - 1);
  const [picked, setPicked] = useState<string | null>(null);
  const selIndex = (() => {
    const i = picked ? points.findIndex((p) => p.key === picked) : -1;
    return i >= 0 ? i : Math.min(fallback, points.length - 1);
  })();
  const sel = points[selIndex] ?? null;

  const max = points.reduce((m, p) => p.values.reduce<number>((a, v) => (v != null && v > a ? v : a), m), 0);
  const ticks = niceTicks(max, integer);
  const top = ticks[ticks.length - 1] || 1;
  const hasTop = points.some((p) => p.topLabel);
  const longestTick = ticks.reduce((a, t) => Math.max(a, formatTick(t).length), 1);

  const style = {
    "--plot-h": `${height}px`,
    "--bar-w": `${barWidth}px`,
    "--axis-w": `${Math.max(22, longestTick * 7 + 8)}px`,
    "--top-h": hasTop ? "18px" : "0px",
  } as CSSProperties;

  if (!points.length) return <div className={ui.empty}>Gösterilecek veri yok.</div>;

  return (
    <div className={css.chart} style={style}>
      {sel ? (
        <div className={css.readout} aria-live="polite">
          {readout(sel, selIndex)}
        </div>
      ) : null}

      <div className={css.plot}>
        <div className={css.grid} aria-hidden="true">
          {ticks.map((t) => (
            <div
              key={t}
              className={`${css.gridLine} ${t === 0 ? css.gridBase : ""}`}
              style={{ bottom: `${(t / top) * 100}%` }}
            >
              <span className={css.tick}>{formatTick(t)}</span>
            </div>
          ))}
        </div>

        <div className={css.cols} role="group" aria-label={ariaLabel}>
          {points.map((p, i) => (
            <button
              key={p.key}
              type="button"
              className={css.col}
              aria-pressed={i === selIndex}
              aria-label={describe(p)}
              onClick={() => setPicked(p.key)}
              onMouseEnter={() => setPicked(p.key)}
              onFocus={() => setPicked(p.key)}
            >
              {hasTop ? <span className={css.topLabel}>{p.topLabel ?? ""}</span> : null}
              <span className={css.bars}>
                {series.map((s, j) => {
                  const v = p.values[j];
                  if (v == null) return <span key={s.key} className={css.missing} />;
                  const pct = v > 0 ? Math.max((v / top) * 100, 1.5) : 0;
                  return (
                    <span key={s.key} className={`${css.bar} ${TONE_CLASS[s.tone]}`} style={{ height: `${pct}%` }} />
                  );
                })}
              </span>
              <span
                className={`${css.xLabel} ${p.strong ? css.xStrong : ""} ${
                  points.length > 12 && i % 2 === 1 && !p.year ? css.xMinor : ""
                }`}
              >
                {p.short}
              </span>
              <span className={css.xYear}>{p.year ?? ""}</span>
            </button>
          ))}
        </div>
      </div>

      <details className={css.details}>
        <summary className={css.summary}>Tablo olarak göster</summary>
        <div className={css.tableBox}>
          <table className={`${ui.tableFluid} ${css.table}`}>
            <caption className={css.caption}>{tableCaption}</caption>
            <thead>
              <tr>
                {table.head.map((h, i) => (
                  <th key={h} scope="col" className={i > 0 ? ui.right : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r) => (
                <tr key={r.key}>
                  {r.cells.map((c, i) =>
                    i === 0 ? (
                      <th key={i} scope="row" className={css.rowHead}>
                        {c}
                      </th>
                    ) : (
                      <td key={i} className={`${ui.right} ${ui.num}`}>
                        {c}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
            {table.foot ? (
              <tfoot>
                <tr>
                  {table.foot.map((c, i) =>
                    i === 0 ? (
                      <th key={i} scope="row" className={css.footCell}>
                        {c}
                      </th>
                    ) : (
                      <td key={i} className={`${ui.right} ${ui.num} ${css.footCell}`}>
                        {c}
                      </td>
                    ),
                  )}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </details>
    </div>
  );
}
