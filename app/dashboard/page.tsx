"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";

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
  latencyMs?: number;
};

type SummaryApi = ApiOk | ApiErr;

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

function LineChart({
  points,
  width,
  height,
  seriesLabels = { total: "Toplam Teklif", approved: "Onaylanan" },
}: {
  points: Array<{ date: string; offers: number; approved: number }>;
  width: number;
  height: number;
  seriesLabels?: { total: string; approved: string };
}) {
  const padding = { top: 16, right: 14, bottom: 22, left: 34 };
  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);

  const maxY = useMemo(() => {
    const m = points.reduce((acc, p) => Math.max(acc, p.offers, p.approved), 0);
    // Avoid flatline.
    return Math.max(1, m);
  }, [points]);

  const xFor = (i: number) => padding.left + (points.length <= 1 ? 0 : (i / (points.length - 1)) * innerW);
  const yFor = (v: number) => padding.top + innerH - (v / maxY) * innerH;

  const poly = (key: "offers" | "approved") =>
    points
      .map((p, i) => {
        const v = key === "offers" ? p.offers : p.approved;
        return `${xFor(i).toFixed(2)},${yFor(v).toFixed(2)}`;
      })
      .join(" ");

  const yTicks = 4;
  const yLabels = Array.from({ length: yTicks + 1 }, (_, i) => {
    const v = Math.round((maxY * i) / yTicks);
    return { v, y: yFor(v) };
  });

  const xLabels = (() => {
    if (points.length <= 1) return [];
    const wanted = 6;
    const idxs = new Set<number>();
    for (let i = 0; i < wanted; i += 1) {
      idxs.add(Math.round((i * (points.length - 1)) / (wanted - 1)));
    }
    return Array.from(idxs)
      .sort((a, b) => a - b)
      .map((idx) => {
        const p = points[idx];
        const d = p?.date ?? "";
        // Günlük seride YYYY-MM-DD, aylık seride YYYY-MM bekleniyor.
        let label = "";
        if (d.length === 10) label = d.slice(5); // MM-DD
        else if (d.length === 7) label = d; // YYYY-MM
        return { idx, label };
      });
  })();

  return (
    <svg width={width} height={height} style={{ display: "block", width: "100%", height: "auto" }}>
      <rect x={0} y={0} width={width} height={height} rx={12} fill="#fff" stroke="rgba(15,23,42,0.12)" />

      {/* Grid + Y labels */}
      {yLabels.map((t) => (
        <g key={t.v}>
          <line
            x1={padding.left}
            x2={padding.left + innerW}
            y1={t.y}
            y2={t.y}
            stroke="rgba(15,23,42,0.08)"
          />
          <text
            x={padding.left - 8}
            y={t.y + 4}
            textAnchor="end"
            fontSize={11}
            fill="rgba(15,23,42,0.6)"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {t.v}
          </text>
        </g>
      ))}

      {/* X labels */}
      {xLabels.map((x) => (
        <text
          key={x.idx}
          x={xFor(x.idx)}
          y={padding.top + innerH + 18}
          textAnchor="middle"
          fontSize={11}
          fill="rgba(15,23,42,0.6)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {x.label}
        </text>
      ))}

      {/* Lines */}
      <polyline points={poly("offers")} fill="none" stroke="#111827" strokeWidth={2} />
      <polyline points={poly("approved")} fill="none" stroke="#16a34a" strokeWidth={2} />

      {/* Legend */}
      <g>
        <rect x={padding.left} y={10} width={10} height={10} fill="#111827" rx={2} />
        <text x={padding.left + 14} y={19} fontSize={12} fill="rgba(15,23,42,0.8)">
          {seriesLabels.total}
        </text>
        <rect x={padding.left + 120} y={10} width={10} height={10} fill="#16a34a" rx={2} />
        <text x={padding.left + 134} y={19} fontSize={12} fill="rgba(15,23,42,0.8)">
          {seriesLabels.approved}
        </text>
      </g>
    </svg>
  );
}

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: ApiOk }
  >({ status: "loading" });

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

  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 12,
            borderRadius: 18,
            background: "rgba(255,255,255,0.92)",
            border: "1px solid rgba(15,23,42,0.12)",
            boxShadow: "0 14px 34px rgba(15,23,42,0.14)",
          }}
        >
          <Image
            src="/nexa-berk-yardimoglu-logo.svg"
            alt="Nexa"
            width={216}
            height={216}
            priority
          />
        </div>
        <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Dashboard</h1>
      </div>

      {state.status === "loading" ? <p style={{ marginTop: 14 }}>Yükleniyor…</p> : null}
      {state.status === "error" ? <p style={{ marginTop: 14, color: "#b91c1c" }}>{state.message}</p> : null}

      {state.status === "success" ? (
        <>
          <div
            style={{
              marginTop: 14,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 12,
            }}
          >
            {[
              { label: "Bugüne Kadar Görüşülen Toplam Araç Adedi", value: state.data.totals.totalVehiclesPrepared },
              { label: "Toplam Teklif Adedi", value: state.data.totals.totalOffers },
              { label: "Onaylanan Teklif Adedi", value: state.data.totals.approvedOffers },
              { label: "Onaylanan Araç Adedi", value: state.data.totals.approvedVehicles },
              { label: "Bekleyen Teklif Sayısı", value: state.data.totals.sentOffers },
              { label: "Reddedilen Teklif Sayısı", value: state.data.totals.rejectedOffers },
              { label: "Onaylanan Teklif Oranı", value: formatPercent(state.data.ratios.approvalRate) },
            ].map((c) => (
              <div
                key={c.label}
                style={{
                  background: "rgba(255,255,255,0.92)",
                  border: "1px solid rgba(15,23,42,0.12)",
                  borderRadius: 14,
                  padding: 12,
                  boxShadow: "0 14px 34px rgba(15,23,42,0.10)",
                }}
              >
                <div style={{ color: "rgba(15,23,42,0.65)", fontSize: 12.5 }}>{c.label}</div>
                <div style={{ marginTop: 6, fontSize: 22, fontWeight: 750, letterSpacing: "-0.01em" }}>
                  {typeof c.value === "string" ? c.value : formatInt(c.value)}
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0, fontSize: 16, letterSpacing: "-0.01em" }}>
              Tarih Bazlı Teklif Adetleri ({state.data.series.startDate} → {state.data.series.endDate})
            </h2>
          </div>

          <div style={{ marginTop: 10 }}>
            <LineChart points={state.data.series.points} width={980} height={260} />
          </div>

          <div style={{ marginTop: 28 }}>
            <h2 style={{ margin: 0, fontSize: 16, letterSpacing: "-0.01em" }}>
              Aylık Araç Bazlı Teklif Adetleri (Eyl 2025 →)
            </h2>
            <div style={{ marginTop: 10 }}>
              <LineChart
                points={state.data.vehiclesByMonth.map((row) => ({
                  date: row.month,
                  offers: row.vehicles,
                  approved: row.approvedVehicles,
                }))}
                width={980}
                height={260}
                seriesLabels={{ total: "Toplam Araç Adedi", approved: "Onaylanan Araç Adedi" }}
              />
            </div>
          </div>
        </>
      ) : null}
    </main>
  );
}

