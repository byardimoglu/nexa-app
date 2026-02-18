"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { ApprovedConsultancyReport } from "./ApprovedConsultancyReport";

type ApiOk = { ok: true; data: Array<Record<string, unknown>>; count?: number };
type ApiErr = { ok: false; error: string };
type RevenueApi = ApiOk | ApiErr;

type ConsultancyRevenueRow = {
  year: number;
  month: number;
  offerCount: number;
  consultancyTotal: number;
};

type ConsultancyRevenueApi =
  | { ok: true; data: ConsultancyRevenueRow[]; count?: number }
  | { ok: false; error: string };

type PotentialRevenueRow = ConsultancyRevenueRow;

type PotentialRevenueApi =
  | { ok: true; data: PotentialRevenueRow[]; count?: number }
  | { ok: false; error: string };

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
    ? new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(value)
    : "-";
}

function formatMonthLabel(year: number, month: number): string {
  const d = new Date(year, month - 1, 1);
  if (Number.isNaN(d.getTime())) return `${year}-${month}`;
  return d.toLocaleDateString("tr-TR", { month: "short", year: "numeric" });
}

type RevenueChartPoint = {
  key: string; // YYYY-MM
  label: string;
  realized: number;
  potential: number;
};

function RevenueLineChart({ points }: { points: RevenueChartPoint[] }) {
  const width = 980;
  const height = 260;
  const padding = { top: 22, right: 18, bottom: 30, left: 52 };
  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);

  const maxY = useMemo(() => {
    const m = points.reduce((acc, p) => Math.max(acc, p.realized, p.potential), 0);
    return Math.max(1, m);
  }, [points]);

  const xFor = (i: number) => padding.left + (points.length <= 1 ? 0 : (i / (points.length - 1)) * innerW);
  const yFor = (v: number) => padding.top + innerH - (v / maxY) * innerH;

  const poly = (key: "realized" | "potential") =>
    points
      .map((p, i) => {
        const v = key === "realized" ? p.realized : p.potential;
        return `${xFor(i).toFixed(2)},${yFor(v).toFixed(2)}`;
      })
      .join(" ");

  const yTicks = 4;
  const yLabels = Array.from({ length: yTicks + 1 }, (_, i) => {
    const v = Math.round((maxY * i) / yTicks);
    return { v, y: yFor(v) };
  });

  const xLabels = (() => {
    if (points.length <= 1) return [] as { idx: number; label: string }[];
    const wanted = 6;
    const idxs = new Set<number>();
    for (let i = 0; i < wanted; i += 1) {
      idxs.add(Math.round((i * (points.length - 1)) / (wanted - 1)));
    }
    return Array.from(idxs)
      .sort((a, b) => a - b)
      .map((idx) => ({ idx, label: points[idx]?.label ?? "" }));
  })();

  return (
    <svg
      width={width}
      height={height}
      style={{ display: "block", width: "100%", height: "auto" }}
      aria-label="Aylık gerçekleşen vs potansiyel danışmanlık grafiği"
    >
      <rect x={0} y={0} width={width} height={height} rx={12} fill="#fff" stroke="rgba(15,23,42,0.12)" />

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
            {new Intl.NumberFormat("tr-TR", {
              maximumFractionDigits: 0,
            }).format(t.v)}
          </text>
        </g>
      ))}

      {xLabels.map((x) => (
        <text
          key={x.idx}
          x={xFor(x.idx)}
          y={padding.top + innerH + 18}
          textAnchor="middle"
          fontSize={11}
          fill="rgba(15,23,42,0.6)"
        >
          {x.label}
        </text>
      ))}

      <polyline points={poly("realized")} fill="none" stroke="#047857" strokeWidth={2} />
      <polyline points={poly("potential")} fill="none" stroke="#1d4ed8" strokeWidth={2} strokeDasharray="4 3" />

      <g>
        <rect x={padding.left} y={10} width={10} height={10} fill="#047857" rx={2} />
        <text x={padding.left + 14} y={19} fontSize={12} fill="rgba(15,23,42,0.8)">
          Gerçekleşen Danışmanlık
        </text>
        <rect x={padding.left + 190} y={10} width={10} height={10} fill="#1d4ed8" rx={2} />
        <text x={padding.left + 204} y={19} fontSize={12} fill="rgba(15,23,42,0.8)">
          Potansiyel Danışmanlık
        </text>
      </g>
    </svg>
  );
}

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: Array<Record<string, unknown>> }
  >({ status: "loading" });

  const [consultancyState, setConsultancyState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: ConsultancyRevenueRow[] }
  >({ status: "loading" });

  const [potentialState, setPotentialState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: PotentialRevenueRow[] }
  >({ status: "loading" });

  const [search, setSearch] = useState("");
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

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

  const approvedSummary = useMemo(() => {
    if (consultancyState.status !== "success") return { totalConsultancy: 0, offerCount: 0 };
    const totalConsultancy = consultancyState.data.reduce((acc, r) => acc + (r.consultancyTotal || 0), 0);
    const offerCount = consultancyState.data.reduce((acc, r) => acc + (r.offerCount || 0), 0);
    return { totalConsultancy, offerCount };
  }, [consultancyState]);

  const potentialSummary = useMemo(() => {
    if (potentialState.status !== "success") return { totalConsultancy: 0, offerCount: 0 };
    const totalConsultancy = potentialState.data.reduce((acc, r) => acc + (r.consultancyTotal || 0), 0);
    const offerCount = potentialState.data.reduce((acc, r) => acc + (r.offerCount || 0), 0);
    return { totalConsultancy, offerCount };
  }, [potentialState]);

  const revenueChartPoints: RevenueChartPoint[] = useMemo(() => {
    if (consultancyState.status !== "success" && potentialState.status !== "success") return [];

    const map = new Map<string, RevenueChartPoint>();

    if (consultancyState.status === "success") {
      for (const r of consultancyState.data) {
        const key = `${r.year}-${String(r.month).padStart(2, "0")}`;
        const existing = map.get(key) ?? {
          key,
          label: formatMonthLabel(r.year, r.month),
          realized: 0,
          potential: 0,
        };
        existing.realized += r.consultancyTotal || 0;
        map.set(key, existing);
      }
    }

    if (potentialState.status === "success") {
      for (const r of potentialState.data) {
        const key = `${r.year}-${String(r.month).padStart(2, "0")}`;
        const existing = map.get(key) ?? {
          key,
          label: formatMonthLabel(r.year, r.month),
          realized: 0,
          potential: 0,
        };
        existing.potential += r.consultancyTotal || 0;
        map.set(key, existing);
      }
    }

    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [consultancyState, potentialState]);

  useEffect(() => {
    if (state.status !== "success") {
      setToolbarHeight(0);
      return;
    }
    const el = toolbarRef.current;
    if (!el) return;

    const update = () => setToolbarHeight(el.getBoundingClientRect().height);
    const raf = requestAnimationFrame(() => update());
    if (typeof ResizeObserver === "undefined") return () => cancelAnimationFrame(raf);

    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [state.status]);

  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35, background: "#f9fafb", minHeight: "100vh" }}>
      <h1 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.01em" }}>Raporlar</h1>
      <p style={{ marginTop: 6, marginBottom: 0, color: "rgba(17,24,39,0.7)", fontSize: 13.5 }}>
        Gerçekleşen ve potansiyel danışmanlık gelirlerini ay bazında takip edin.
      </p>

      {(consultancyState.status === "success" || potentialState.status === "success") && (
        <section
          style={{
            marginTop: 16,
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          {consultancyState.status === "success" && (
            <div
              style={{
                flex: "1 1 220px",
                minWidth: 220,
                padding: 14,
                borderRadius: 12,
                border: "1px solid rgba(15,118,110,0.16)",
                background: "linear-gradient(135deg, #ecfdf5, #ffffff)",
              }}
            >
              <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em", color: "#047857" }}>
                Gerçekleşen Danışmanlık
              </div>
              <div style={{ marginTop: 6, fontSize: 20, fontWeight: 600 }}>
                {formatMoneyTry(approvedSummary.totalConsultancy)}
              </div>
              <div style={{ marginTop: 4, fontSize: 12.5, color: "rgba(17,24,39,0.7)" }}>
                Toplam {approvedSummary.offerCount} onaylı teklif
              </div>
            </div>
          )}

          {potentialState.status === "success" && (
            <div
              style={{
                flex: "1 1 220px",
                minWidth: 220,
                padding: 14,
                borderRadius: 12,
                border: "1px solid rgba(59,130,246,0.16)",
                background: "linear-gradient(135deg, #eff6ff, #ffffff)",
              }}
            >
              <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em", color: "#1d4ed8" }}>
                Potansiyel Danışmanlık
              </div>
              <div style={{ marginTop: 6, fontSize: 20, fontWeight: 600 }}>
                {formatMoneyTry(potentialSummary.totalConsultancy)}
              </div>
              <div style={{ marginTop: 4, fontSize: 12.5, color: "rgba(17,24,39,0.7)" }}>
                Toplam {potentialSummary.offerCount} gönderilen teklif
              </div>
            </div>
          )}
        </section>
      )}

      <section style={{ marginTop: 18 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Danışmanlık Geliri (Onaylı Teklifler) — Aylık Özet</h2>
        {consultancyState.status === "loading" ? <p style={{ marginTop: 8 }}>Loading…</p> : null}
        {consultancyState.status === "error" ? (
          <p style={{ marginTop: 8, color: "#b91c1c" }}>{consultancyState.message}</p>
        ) : null}

        {consultancyState.status === "success" ? (
          <div
            style={{
              marginTop: 8,
              border: "1px solid rgba(0,0,0,0.12)",
              borderRadius: 12,
              background: "var(--surface)",
              overflow: "auto",
              maxHeight: 260,
            }}
          >
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
              <thead>
                <tr>
                  {[
                    "Yıl",
                    "Ay",
                    "Onaylı Teklif",
                    "Danışmanlık Toplamı",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        background: "#f3f4f6",
                        textAlign: "left",
                        padding: "10px 12px",
                        whiteSpace: "nowrap",
                        fontSize: 12.5,
                        boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {consultancyState.data.map((r, i) => (
                  <tr key={`${r.year}-${r.month}-${i}`}>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{r.year}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>
                      {formatMonthLabel(r.year, r.month)}
                    </td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{r.offerCount}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{formatMoneyTry(r.consultancyTotal)}</td>
                  </tr>
                ))}
                {consultancyState.data.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}>
                      Henüz onaylı teklif yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {revenueChartPoints.length > 0 && (
        <section style={{ marginTop: 18 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Aylık Danışmanlık Geliri — Gerçekleşen vs Potansiyel</h2>
          <p style={{ marginTop: 4, marginBottom: 0, fontSize: 12.5, color: "rgba(17,24,39,0.7)" }}>
            Onaylı ve gönderilen tekliflerin danışmanlık tutarlarını tek grafikte karşılaştırın.
          </p>
          <div style={{ marginTop: 10 }}>
            <RevenueLineChart points={revenueChartPoints} />
          </div>
        </section>
      )}

      <section style={{ marginTop: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Potansiyel Danışmanlık Geliri (Gönderilen Teklifler) — Aylık Özet</h2>
        {potentialState.status === "loading" ? <p style={{ marginTop: 8 }}>Loading…</p> : null}
        {potentialState.status === "error" ? (
          <p style={{ marginTop: 8, color: "#b91c1c" }}>{potentialState.message}</p>
        ) : null}

        {potentialState.status === "success" ? (
          <div
            style={{
              marginTop: 8,
              border: "1px solid rgba(0,0,0,0.12)",
              borderRadius: 12,
              background: "var(--surface)",
              overflow: "auto",
              maxHeight: 260,
            }}
          >
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
              <thead>
                <tr>
                  {[
                    "Yıl",
                    "Ay",
                    "Gönderilen Teklif",
                    "Potansiyel Danışmanlık Toplamı",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        background: "#f3f4f6",
                        textAlign: "left",
                        padding: "10px 12px",
                        whiteSpace: "nowrap",
                        fontSize: 12.5,
                        boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {potentialState.data.map((r, i) => (
                  <tr key={`${r.year}-${r.month}-${i}`}>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{r.year}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>
                      {formatMonthLabel(r.year, r.month)}
                    </td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{r.offerCount}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{formatMoneyTry(r.consultancyTotal)}</td>
                  </tr>
                ))}
                {potentialState.data.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}>
                      Henüz gönderilen teklif yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <ApprovedConsultancyReport />

      {state.status === "loading" && <p style={{ marginTop: 12 }}>Loading…</p>}
      {state.status === "error" && <p style={{ marginTop: 12, color: "#b91c1c" }}>{state.message}</p>}

      {state.status === "success" && (
        <div
          style={{
            marginTop: 12,
            border: "1px solid rgba(0,0,0,0.12)",
            borderRadius: 12,
            background: "var(--surface)",
            overflow: "auto",
            maxHeight: "72vh",
          }}
        >
          <div
            ref={toolbarRef}
            style={{
              position: "sticky",
              top: 0,
              zIndex: 5,
              background: "#fff",
              padding: 10,
              borderBottom: "1px solid rgba(0,0,0,0.08)",
            }}
          >
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ara: gelir kayıtları"
                aria-label="Rapor arama"
                style={{
                  width: "min(680px, 100%)",
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                }}
              />
              {search.trim() ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "white",
                    borderRadius: 10,
                    padding: "7px 11px",
                    cursor: "pointer",
                    fontSize: 13.5,
                  }}
                >
                  Temizle
                </button>
              ) : null}
              <span style={{ color: "rgba(17,24,39,0.7)" }}>{filtered.length} / {state.data.length}</span>
            </div>
          </div>

          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 900 }}>
            <thead>
              <tr>
                {columns.map((key) => (
                  <th
                    key={key}
                    style={{
                      position: "sticky",
                      top: toolbarHeight,
                      zIndex: 4,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    {key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, index) => {
                const id = getString(row, "id") || String(index);
                return (
                  <tr
                    key={id}
                    style={{ borderTop: index === 0 ? "none" : "1px solid rgba(0,0,0,0.08)" }}
                  >
                    {columns.map((key) => (
                      <td key={key} style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>
                        {row[key] == null ? "-" : typeof row[key] === "string" ? row[key] : JSON.stringify(row[key])}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(columns.length, 1)} style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}>
                    Sonuç bulunamadı.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      <ul>
        <li>/api/customers</li>
        <li>/api/vehicles</li>
        <li>/api/vehicle-prices</li>
        <li>/api/dealers</li>
        <li>/api/offers</li>
        <li>/api/offer-dealer-prices</li>
        <li>/api/revenue</li>
        <li>/api/reports/consultancy-approved</li>
      </ul>
    </main>
  );
}
