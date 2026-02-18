"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { calcLeaseBuy, type LeaseBuyInputs, type RateMode } from "@/lib/leaseBuy/calc";
import { normalizeForCompare } from "@/lib/text/normalize";
import { isGazelleVehicle } from "@/lib/vehicles/inferBrand";

type ListApi<T> =
  | { ok: true; data: T[]; latencyMs?: number }
  | { ok: false; error: string; latencyMs?: number };

type CreateApi =
  | { ok: true; id: string; latencyMs?: number }
  | { ok: false; error: string; latencyMs?: number };

type VehicleRow = { id: string } & Record<string, unknown>;

type VehiclesApi =
  | {
      ok: true;
      data: VehicleRow[];
      total?: number | null;
      offset?: number;
      limit?: number;
      nextOffset?: number | null;
      latencyMs?: number;
    }
  | { ok: false; error: string; latencyMs?: number };

type ReportRow = {
  id: string;
  created_at: string;
  report_no: string;
  vehicle_id: string | null;
  vehicle_count: number;
  vehicle_label: string | null;
  results: any;
};

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("tr-TR");
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTry(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)}₺`;
}

function parseTry(value: string): number {
  const digits = digitsOnly(value);
  return digits ? Number(digits) : 0;
}

function formatPercent(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Math.max(0, Math.min(300, Math.trunc(Number(digits))));
  return `%${n}`;
}

function parsePercent(value: string): number {
  const digits = digitsOnly(value);
  return digits ? Number(digits) : 0;
}

function vehicleLabel(v: unknown): string {
  if (!v || typeof v !== "object") return "";
  const r = v as Record<string, unknown>;
  const parts = [
    typeof r.brand === "string" ? r.brand : null,
    typeof r.model === "string" ? r.model : null,
    typeof r.package_name === "string" ? r.package_name : null,
    typeof r.engine_power === "string" ? r.engine_power : null,
  ].filter((x): x is string => Boolean(x));
  return parts.join(" ") || String(r.name ?? r.vehicle_name ?? "") || String(r.id ?? "");
}

export default function Page() {
  const controlStyle: CSSProperties = {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--foreground)",
  };

  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: ReportRow[] }
  >({ status: "loading" });

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehiclesNote, setVehiclesNote] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSaving, setCreateSaving] = useState(false);

  // Inputs (strings for controlled fields)
  const [vehicleId, setVehicleId] = useState("");
  const [vehicleLabelManual, setVehicleLabelManual] = useState("");
  const [vehicleCount, setVehicleCount] = useState("1");

  const [buyUnitPrice, setBuyUnitPrice] = useState("");
  const [buyDownPayment, setBuyDownPayment] = useState("");
  const [buyCreditAmount, setBuyCreditAmount] = useState("");
  const [buyTermMonths, setBuyTermMonths] = useState("60");
  const [buyInterest, setBuyInterest] = useState("%45");
  const [buyDep, setBuyDep] = useState("%20");
  const [buySaleMonths, setBuySaleMonths] = useState("36");

  const [leaseMonthly, setLeaseMonthly] = useState("");
  const [leaseTermMonths, setLeaseTermMonths] = useState("36");
  const [leaseUpfront, setLeaseUpfront] = useState("");
  const [leaseServices, setLeaseServices] = useState("");
  const [leaseTaxAdv, setLeaseTaxAdv] = useState("");

  const [altRate, setAltRate] = useState("%45");
  const [altMode, setAltMode] = useState<RateMode>("annual");
  const [capitalBasis, setCapitalBasis] = useState<LeaseBuyInputs["altInvestment"]["capitalBasis"]>(
    "creditAmount",
  );

  const filtered = useMemo(() => {
    if (state.status !== "success") return [] as ReportRow[];
    const q = search.trim().toLowerCase();
    if (!q) return state.data;
    return state.data.filter((r) => {
      const hay = [r.report_no, r.vehicle_label, String(r.vehicle_count ?? ""), JSON.stringify(r.results ?? {})]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [search, state]);

  useEffect(() => {
    if (state.status !== "success") {
      setToolbarHeight(0);
      return;
    }
    const el = toolbarRef.current;
    if (!el) return;
    const update = () => setToolbarHeight(el.getBoundingClientRect().height);
    const raf = requestAnimationFrame(() => update());
    if (typeof ResizeObserver === "undefined") {
      return () => cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [state]);

  async function loadAll() {
    setState({ status: "loading" });
    try {
      const reportsRes = await fetch("/api/lease-buy-reports", { cache: "no-store" });

      const reportsJson = (await reportsRes.json().catch(() => null)) as ListApi<ReportRow> | null;
      if (!reportsJson) throw new Error("Invalid response");
      if (reportsJson.ok === false) {
        const msg = reportsJson.error || "Bilinmeyen hata";
        const ml = msg.toLowerCase();
        if (ml.includes("schema cache") || ml.includes("could not find the table") || msg.includes("lease_buy_reports")) {
          throw new Error(
            "Veritabanı güncellemesi gerekli: lease_buy_reports tablosu yok. Supabase SQL Editor'da scripts/sql/lease_buy_reports.sql çalıştırın ve 30-60sn sonra tekrar deneyin.",
          );
        }
        throw new Error(msg);
      }

      setState({ status: "success", data: reportsJson.data });

      // Load vehicles in the background so reports are not blocked.
      void loadAllVehicles();
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function loadAllVehicles() {
    if (vehiclesLoading) return;

    setVehiclesLoading(true);
    setVehiclesNote("Araçlar yükleniyor…");
    try {
      const limit = 500;
      let offset = 0;
      let total: number | null = null;
      const all: VehicleRow[] = [];

      // Safety cap to avoid accidental infinite loops.
      const maxRows = 20_000;

      while (true) {
        const res = await fetch(`/api/vehicles?limit=${limit}&offset=${offset}`, { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as VehiclesApi | null;
        if (!json) throw new Error("Araç listesi alınamadı.");
        if (json.ok === false) throw new Error(json.error || "Araç listesi alınamadı.");

        if (typeof json.total === "number") total = json.total;
        all.push(...(json.data ?? []));

        if (all.length >= maxRows) {
          setVehiclesNote(
            `Araç listesi çok büyük; ilk ${maxRows} araç yüklendi. (Toplam: ${total ?? "?"})`,
          );
          break;
        }

        if (json.nextOffset == null) {
          setVehiclesNote(total ? `Toplam ${all.length}/${total} araç yüklendi.` : `Toplam ${all.length} araç yüklendi.`);
          break;
        }

        offset = json.nextOffset;
        setVehiclesNote(total ? `Araçlar yükleniyor… ${all.length}/${total}` : `Araçlar yükleniyor… ${all.length}`);
      }

      const sorted = [...all]
        .filter((v) => !isGazelleVehicle(v as unknown as Record<string, unknown>))
        .sort((a, b) => normalizeForCompare(vehicleLabel(a)).localeCompare(normalizeForCompare(vehicleLabel(b)), "tr-TR"));
      setVehicles(sorted);
    } catch (e) {
      setVehicles([]);
      setVehiclesNote(e instanceof Error ? e.message : "Araç listesi alınamadı.");
    } finally {
      setVehiclesLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  // no vehicle search; full list is loaded via paging from /api/vehicles

  const preview = useMemo(() => {
    try {
      const v = vehicles.find((x) => String(x.id) === vehicleId);
      const label = v ? vehicleLabel(v) : vehicleLabelManual.trim();

      const inputs: LeaseBuyInputs = {
        vehicleId: vehicleId,
        vehicleLabel: label,
        buy: {
          unitPrice: parseTry(buyUnitPrice),
          vehicleCount: Math.max(1, Math.trunc(Number(vehicleCount) || 1)),
          downPayment: parseTry(buyDownPayment),
          creditAmount: parseTry(buyCreditAmount),
          termMonths: Math.max(1, Math.trunc(Number(buyTermMonths) || 1)),
          interestRatePercent: parsePercent(buyInterest),
          annualDepreciationPercent: parsePercent(buyDep),
          saleAfterMonths: Math.max(1, Math.trunc(Number(buySaleMonths) || 1)),
        },
        lease: {
          monthlyLease: parseTry(leaseMonthly),
          termMonths: Math.max(1, Math.trunc(Number(leaseTermMonths) || 1)),
          upfrontPayment: parseTry(leaseUpfront),
          includedServices: leaseServices.trim() || undefined,
          taxAdvantageTotal: leaseTaxAdv.trim() ? parseTry(leaseTaxAdv) : undefined,
        },
        altInvestment: {
          ratePercent: parsePercent(altRate),
          rateMode: altMode,
          capitalBasis,
        },
      };

      const res = calcLeaseBuy(inputs);
      return { ok: true as const, inputs, res };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : "Invalid" };
    }
  }, [
    vehicles,
    vehicleId,
    vehicleLabelManual,
    vehicleCount,
    buyUnitPrice,
    buyDownPayment,
    buyCreditAmount,
    buyTermMonths,
    buyInterest,
    buyDep,
    buySaleMonths,
    leaseMonthly,
    leaseTermMonths,
    leaseUpfront,
    leaseServices,
    leaseTaxAdv,
    altRate,
    altMode,
    capitalBasis,
  ]);

  async function onCreate() {
    if (!preview.ok) {
      setCreateError(preview.message);
      return;
    }
    setCreateError(null);
    setCreateSaving(true);
    try {
      const res = await fetch("/api/lease-buy-reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputs: preview.inputs }),
      });
      const json = (await res.json().catch(() => null)) as CreateApi | null;
      if (!json) throw new Error("Invalid response");
      if (!res.ok || json.ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);
      setCreateOpen(false);
      if (json.id) {
        window.location.assign(`/lease-buy/${json.id}`);
        return;
      }
      await loadAll();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setCreateSaving(false);
    }
  }

  return (
    <main style={{ padding: 16 }}>
      <div
        ref={toolbarRef}
        style={{
          position: "sticky",
          top: 0,
          zIndex: 10,
          background: "var(--background)",
          paddingBottom: 10,
          marginBottom: 10,
          borderBottom: "1px solid var(--border)",
        }}
      >
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Kiralama / Satın Alma</h2>
          <div style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center" }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ara… (rapor no, araç, sonuç)"
              style={{
                padding: "9px 12px",
                borderRadius: 12,
                border: "1px solid var(--border)",
                width: 320,
                maxWidth: "80vw",
              }}
            />
            <button
              type="button"
              className="nexa-nav-link"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              Yeni Hesaplama Yap
            </button>
          </div>
        </div>
        <div style={{ marginTop: 8, color: "var(--muted)", fontSize: 13 }}>
          {state.status === "success" ? `${filtered.length} kayıt` : ""}
        </div>
      </div>

      {state.status === "loading" ? <p>Loading…</p> : null}
      {state.status === "error" ? <p style={{ color: "#b91c1c" }}>{state.message}</p> : null}

      {state.status === "success" ? (
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 14,
            overflow: "hidden",
            background: "var(--surface)",
          }}
        >
          <div style={{ overflow: "auto", maxHeight: `calc(100vh - ${toolbarHeight + 80}px)` }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 920 }}>
              <thead style={{ position: "sticky", top: 0, zIndex: 5 }}>
                <tr style={{ background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}>
                  <th style={{ textAlign: "left", padding: 10 }}>Rapor No</th>
                  <th style={{ textAlign: "left", padding: 10 }}>Tarih</th>
                  <th style={{ textAlign: "left", padding: 10 }}>Araç</th>
                  <th style={{ textAlign: "right", padding: 10 }}>Adet</th>
                  <th style={{ textAlign: "left", padding: 10 }}>Sonuç</th>
                  <th style={{ textAlign: "right", padding: 10 }}>KSO</th>
                  <th style={{ textAlign: "right", padding: 10 }}>Detay</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const kso = Number(r?.results?.kso?.kso);
                  const rec = String(r?.results?.kso?.recommended ?? "");
                  const recLabel = rec === "SATIN_ALMA" ? "SATIN ALMA" : rec === "KIRALAMA" ? "KİRALAMA" : "NÖTR";
                  return (
                    <tr key={r.id} style={{ borderTop: "1px solid rgba(15,23,42,0.08)" }}>
                      <td style={{ padding: 10, fontWeight: 800 }}>{r.report_no}</td>
                      <td style={{ padding: 10 }}>{formatDate(r.created_at)}</td>
                      <td style={{ padding: 10, maxWidth: 420, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {r.vehicle_label || r.vehicle_id || "-"}
                      </td>
                      <td style={{ padding: 10, textAlign: "right" }}>{r.vehicle_count}</td>
                      <td style={{ padding: 10 }}>{recLabel}</td>
                      <td style={{ padding: 10, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                        {Number.isFinite(kso) ? kso.toFixed(2) : "-"}
                      </td>
                      <td style={{ padding: 10, textAlign: "right" }}>
                        <Link className="nexa-nav-link" href={`/lease-buy/${r.id}`}>
                          Aç
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 14, color: "var(--muted)" }}>
                      Kayıt yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {createOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.35)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 50,
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div
            style={{
              width: "min(980px, 100%)",
              maxHeight: "min(92vh, 980px)",
              overflow: "auto",
              background: "var(--surface)",
              borderRadius: 16,
              border: "1px solid var(--border)",
              boxShadow: "0 40px 90px rgba(15,23,42,0.25)",
              padding: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>Yeni Hesaplama</h3>
              <div style={{ marginLeft: "auto" }}>
                <button type="button" className="nexa-nav-link" onClick={() => setCreateOpen(false)}>
                  Kapat
                </button>
              </div>
            </div>

            {createError ? <p style={{ color: "#b91c1c", marginTop: 10 }}>{createError}</p> : null}

            <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
              <section style={{ border: "1px solid var(--border)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontWeight: 900, marginBottom: 10 }}>Araç Bilgileri</div>
                {vehiclesNote ? (
                  <div style={{ color: "var(--muted)", fontSize: 12, marginBottom: 8 }}>
                    {vehiclesLoading ? "Araçlar yükleniyor… " : ""}
                    {vehiclesNote}
                  </div>
                ) : null}

                <div style={{ display: "grid", gridTemplateColumns: "1fr 96px", gap: 10 }}>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Araç</span>
                    <select
                      value={vehicleId}
                      onChange={(e) => setVehicleId(e.target.value)}
                      style={controlStyle}
                    >
                      <option value="">Araç seçin…</option>
                      {vehicles.map((v) => (
                        <option key={String(v.id)} value={String(v.id)}>
                          {vehicleLabel(v)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Adet</span>
                    <input
                      value={vehicleCount}
                      onChange={(e) => setVehicleCount(e.target.value)}
                      inputMode="numeric"
                      style={{ ...controlStyle, padding: "10px 10px", textAlign: "center" }}
                    />
                  </label>
                </div>

                <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
                  <span style={{ color: "var(--muted)", fontSize: 12 }}>Araç adı (manuel / opsiyonel)</span>
                  <input
                    style={controlStyle}
                    value={vehicleLabelManual}
                    onChange={(e) => setVehicleLabelManual(e.target.value)}
                    placeholder="Örn: Renault Clio 1.0 TCe"
                  />
                  <div style={{ color: "var(--muted)", fontSize: 12 }}>
                    Not: Araç seçemiyorsanız bu alanı doldurup devam edebilirsiniz.
                  </div>
                </div>
              </section>

              <section style={{ border: "1px solid var(--border)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontWeight: 900, marginBottom: 10 }}>SATIN ALMA (BUY)</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Araç birim fiyatı</span>
                    <input style={controlStyle} value={buyUnitPrice} onChange={(e) => setBuyUnitPrice(formatTry(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Peşinat</span>
                    <input style={controlStyle} value={buyDownPayment} onChange={(e) => setBuyDownPayment(formatTry(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Kredi tutarı</span>
                    <input style={controlStyle} value={buyCreditAmount} onChange={(e) => setBuyCreditAmount(formatTry(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Vade (ay)</span>
                    <input style={controlStyle} value={buyTermMonths} onChange={(e) => setBuyTermMonths(e.target.value)} inputMode="numeric" />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Faiz oranı (yıllık %)</span>
                    <input style={controlStyle} value={buyInterest} onChange={(e) => setBuyInterest(formatPercent(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Yıllık değer kaybı (%)</span>
                    <input style={controlStyle} value={buyDep} onChange={(e) => setBuyDep(formatPercent(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Satış süresi (ay)</span>
                    <input style={controlStyle} value={buySaleMonths} onChange={(e) => setBuySaleMonths(e.target.value)} inputMode="numeric" />
                  </label>
                </div>
              </section>

              <section style={{ border: "1px solid var(--border)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontWeight: 900, marginBottom: 10 }}>KİRALAMA (LEASE)</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Aylık kira bedeli</span>
                    <input style={controlStyle} value={leaseMonthly} onChange={(e) => setLeaseMonthly(formatTry(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Kira süresi (ay)</span>
                    <input style={controlStyle} value={leaseTermMonths} onChange={(e) => setLeaseTermMonths(e.target.value)} inputMode="numeric" />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>İlk ödeme / peşinat</span>
                    <input style={controlStyle} value={leaseUpfront} onChange={(e) => setLeaseUpfront(formatTry(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6, gridColumn: "span 2" }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Dahil hizmetler (opsiyonel)</span>
                    <input style={controlStyle} value={leaseServices} onChange={(e) => setLeaseServices(e.target.value)} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Vergi avantajı (toplam, opsiyonel)</span>
                    <input style={controlStyle} value={leaseTaxAdv} onChange={(e) => setLeaseTaxAdv(formatTry(e.target.value))} />
                  </label>
                </div>
              </section>

              <section style={{ border: "1px solid var(--border)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontWeight: 900, marginBottom: 10 }}>FIRSAT MALİYETİ / YATIRIM</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Alternatif yatırım getirisi</span>
                    <input style={controlStyle} value={altRate} onChange={(e) => setAltRate(formatPercent(e.target.value))} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Getiri tipi</span>
                    <select style={controlStyle} value={altMode} onChange={(e) => setAltMode(e.target.value as RateMode)}>
                      <option value="annual">Yıllık %</option>
                      <option value="monthly">Aylık %</option>
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>Sermaye baz (zorunlu)</span>
                    <select style={controlStyle} value={capitalBasis} onChange={(e) => setCapitalBasis(e.target.value as any)}>
                      <option value="downPayment">Peşinat</option>
                      <option value="creditAmount">Kredi tutarı</option>
                      <option value="totalCashOut">Toplam nakit çıkışı (peşinat+taksitler)</option>
                    </select>
                  </label>
                </div>

                <div style={{ marginTop: 10, color: "var(--muted)", fontSize: 12 }}>
                  Not: Bu alan sermaye bazını seçtirerek gizli varsayım yapmamak için zorunludur.
                </div>
              </section>

              <section style={{ border: "1px solid var(--border)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontWeight: 900, marginBottom: 10 }}>ÖN İZLEME (KSO)</div>
                {preview.ok ? (
                  <div style={{ display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                      <div style={{ fontWeight: 900 }}>KSO: {preview.res.kso.kso.toFixed(2)}</div>
                      <div style={{ color: "var(--muted)" }}>{preview.res.kso.verdictText}</div>
                    </div>
                    <div style={{ color: "var(--muted)", fontSize: 12, whiteSpace: "pre-line" }}>{preview.res.executiveSummary}</div>
                  </div>
                ) : (
                  <div style={{ color: "#b91c1c" }}>{preview.message}</div>
                )}
              </section>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button type="button" className="nexa-nav-link" onClick={() => setCreateOpen(false)}>
                  Vazgeç
                </button>
                <button
                  type="button"
                  className="nexa-nav-link"
                  onClick={() => void onCreate()}
                  disabled={createSaving}
                >
                  {createSaving ? "Oluşturuluyor…" : "Oluştur"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
