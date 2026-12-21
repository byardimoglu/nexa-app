"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import { calcLeaseBuy, type LeaseBuyInputs, type RateMode } from "@/lib/leaseBuy/calc";
import { normalizeForCompare } from "@/lib/text/normalize";
import { isGazelleVehicle } from "@/lib/vehicles/inferBrand";

import {
  capitalBasisLabel,
  formatKso,
  formatMoney,
  recommendationOf,
  ResultHero,
  ResultKpis,
  resultStyles,
  type Recommendation,
} from "./_components/LeaseBuyResult";
import lb from "./leaseBuy.module.css";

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
  // Kayıtlı sonuç JSON'u; yalnızca KSO ve öneri okunur.
  results: { kso?: { kso?: unknown; recommended?: unknown } } | null;
};

type CapitalBasis = LeaseBuyInputs["altInvestment"]["capitalBasis"];

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTry(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)}\u00a0₺`;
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

function shortVerdict(rec: Recommendation): string {
  if (rec === "SATIN_ALMA") return "Satın alma önde";
  if (rec === "KIRALAMA") return "Kiralama önde";
  return "Kararsız";
}

function VerdictBadge({ rec }: { rec: Recommendation }) {
  const tone = rec === "SATIN_ALMA" ? ui.badgeInfo : rec === "KIRALAMA" ? lb.badgeLease : ui.badgeOutline;
  return <span className={`${ui.badge} ${tone}`}>{shortVerdict(rec)}</span>;
}

const CAPITAL_BASES: Array<[CapitalBasis, string]> = [
  ["downPayment", "Peşinat"],
  ["creditAmount", "Kredi tutarı"],
  ["totalCashOut", "Toplam nakit çıkışı"],
];

const RATE_MODES: Array<[RateMode, string]> = [
  ["annual", "Yıllık %"],
  ["monthly", "Aylık %"],
];

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: ReportRow[] }
  >({ status: "loading" });

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehiclesNote, setVehiclesNote] = useState<string | null>(null);

  const [search, setSearch] = useState("");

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
  const [capitalBasis, setCapitalBasis] = useState<CapitalBasis>("creditAmount");

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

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
          setVehiclesNote(`Araç listesi çok büyük; ilk ${maxRows} araç yüklendi. (Toplam: ${total ?? "?"})`);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pencere açıkken Escape kapatır; açılışta odak "Kapat" düğmesine gider.
  useEffect(() => {
    if (!createOpen) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCreateOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createOpen]);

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
      if (!res.ok || json.ok === false) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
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

  const openCreate = () => {
    setCreateError(null);
    setCreateOpen(true);
  };

  const total = state.status === "success" ? state.data.length : null;

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Kirala mı, al mı?</h1>
          <span className={ui.meta}>
            {total != null ? `${total.toLocaleString("tr-TR")} rapor · ` : ""}
            toplam maliyet, fırsat maliyeti ve dönem sonu sonucu birlikte
          </span>
        </div>
        <div className={ui.actions}>
          <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={openCreate}>
            Yeni hesaplama
          </button>
        </div>
      </div>

      {state.status === "error" ? (
        <div className={ui.warnBox} role="alert">
          <strong>Raporlar yüklenemedi.</strong> {state.message}
        </div>
      ) : null}

      <section className={ui.section} aria-labelledby="lb-reports-title">
        <div className={ui.sectionHead}>
          <h2 id="lb-reports-title" className={ui.h2}>
            Raporlar
          </h2>
          <span className={ui.sectionSub}>
            {state.status === "success"
              ? `${filtered.length.toLocaleString("tr-TR")} kayıt${search.trim() ? ` (toplam ${state.data.length.toLocaleString("tr-TR")})` : ""}`
              : state.status === "loading"
                ? "Yükleniyor…"
                : ""}
          </span>
        </div>

        <div className={lb.toolbar}>
          <label className={ui.search}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={ui.muted}>
              <circle cx="8" cy="8" r="5.5" />
              <path d="M12.5 12.5L16 16" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rapor no, araç, sonuç ara"
              aria-label="Raporlarda ara"
            />
          </label>
        </div>

        {state.status === "success" ? (
          <>
            <div className={ui.tableWrap}>
              <table className={ui.tableFluid}>
                <thead>
                  <tr>
                    <th scope="col">Rapor no</th>
                    <th scope="col">Tarih</th>
                    <th scope="col">Araç</th>
                    <th scope="col" className={ui.right}>
                      Adet
                    </th>
                    <th scope="col">Sonuç</th>
                    <th scope="col" className={ui.right}>
                      KSO
                    </th>
                    <th scope="col" className={ui.right}>
                      <span className={lb.srOnly}>Detay</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const rec = recommendationOf(r?.results?.kso?.recommended);
                    return (
                      <tr key={r.id}>
                        <td className={lb.reportNo}>{r.report_no}</td>
                        <td className={`${ui.num} ${lb.nowrap}`}>{formatDate(r.created_at)}</td>
                        <td className={lb.vehicleCell} title={r.vehicle_label || r.vehicle_id || undefined}>
                          {r.vehicle_label || r.vehicle_id || "—"}
                        </td>
                        <td className={`${ui.right} ${ui.num}`}>{r.vehicle_count}</td>
                        <td>
                          <VerdictBadge rec={rec} />
                        </td>
                        <td className={`${ui.right} ${ui.num} ${ui.semibold}`}>{formatKso(r?.results?.kso?.kso)}</td>
                        <td className={ui.right}>
                          <Link className={lb.openLink} href={`/lease-buy/${r.id}`} aria-label={`${r.report_no} raporunu aç`}>
                            Aç
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className={ui.muted}>
                        {state.data.length ? "Aramayla eşleşen rapor yok." : "Kayıt yok."}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className={ui.cardList}>
              {filtered.map((r) => {
                const rec = recommendationOf(r?.results?.kso?.recommended);
                return (
                  <Link key={r.id} href={`/lease-buy/${r.id}`} className={lb.rCard}>
                    <div className={lb.rTop}>
                      <span className={lb.reportNo}>{r.report_no}</span>
                      <span className={`${ui.sub} ${ui.num}`}>{formatDate(r.created_at)}</span>
                    </div>
                    <span className={lb.rVehicle}>
                      {r.vehicle_label || r.vehicle_id || "—"}
                      {r.vehicle_count ? <span className={ui.muted}> · {r.vehicle_count} adet</span> : null}
                    </span>
                    <div className={lb.rBottom}>
                      <VerdictBadge rec={rec} />
                      <span>
                        KSO <strong>{formatKso(r?.results?.kso?.kso)}</strong>
                      </span>
                    </div>
                  </Link>
                );
              })}
              {filtered.length === 0 ? (
                <div className={ui.empty}>{state.data.length ? "Aramayla eşleşen rapor yok." : "Kayıt yok."}</div>
              ) : null}
            </div>
          </>
        ) : null}
      </section>

      <div className={ui.cards}>
        <div className={ui.card}>
          <span className={ui.cardTitle}>Paranın maliyeti</span>
          <span className={ui.cardText}>Kredi faizi, peşinat ve sermaye bağlama etkisi birlikte değerlendirilir.</span>
        </div>
        <div className={ui.card}>
          <span className={ui.cardTitle}>Yatırım ile kira ödeme</span>
          <span className={ui.cardText}>
            Satın almaya ayrılacak bütçenin yatırım getirisiyle kira ödemesini ne ölçüde karşılayabildiği izlenir.
          </span>
        </div>
        <div className={ui.card}>
          <span className={ui.cardTitle}>Süre sonu mantık testi</span>
          <span className={ui.cardText}>
            Kiralama süresi sonunda hangi modelin daha avantajlı kaldığı düzeltilmiş maliyet üzerinden görülür.
          </span>
        </div>
      </div>

      <p className={ui.note}>
        Bu ekran yalnızca maliyet karşılaştırması yapmaz; sermayenin yatırıma yönlendirilmesi halinde kira ödemesinin yatırım
        getirisiyle desteklenip desteklenemeyeceğini de gösterir.
      </p>

      {createOpen ? (
        <div
          className={ui.backdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <section className={`${ui.sheet} ${lb.calcSheet}`} role="dialog" aria-modal="true" aria-labelledby="lb-create-title">
            <span className={`${ui.grabber} ${lb.grab}`} aria-hidden="true" />
            <div className={lb.calcHead}>
              <div className={lb.calcTitleBox}>
                <h2 id="lb-create-title" className={ui.h2}>
                  Yeni hesaplama
                </h2>
                <span className={ui.sectionSub}>
                  Kiralama ile satın almayı; yatırım getirisi, kira karşılama gücü ve süre sonu toplam etkiyle birlikte
                  karşılaştırın.
                </span>
              </div>
              <button ref={closeBtnRef} type="button" className={ui.closeBtn} onClick={() => setCreateOpen(false)}>
                Kapat
              </button>
            </div>

            <div className={lb.calcBody}>
              <div className={lb.calcInputs}>
                {createError ? (
                  <div className={ui.warnBox} role="alert">
                    <strong>Oluşturulamadı.</strong> {createError}
                  </div>
                ) : null}

                <div className={lb.group}>
                  <span className={lb.groupKicker}>ARAÇ</span>
                  {vehiclesNote ? (
                    <p className={ui.note} aria-live="polite">
                      {vehiclesNote}
                    </p>
                  ) : null}
                  <div className={lb.vehicleRow}>
                    <label className={ui.fieldLabel}>
                      Araç
                      <select
                        value={vehicleId}
                        onChange={(e) => setVehicleId(e.target.value)}
                        className={`${ui.select} ${lb.wideSelect}`}
                      >
                        <option value="">Araç seçin…</option>
                        {vehicles.map((v) => (
                          <option key={String(v.id)} value={String(v.id)}>
                            {vehicleLabel(v)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={ui.fieldLabel}>
                      Adet
                      <input
                        value={vehicleCount}
                        onChange={(e) => setVehicleCount(e.target.value)}
                        inputMode="numeric"
                        className={`${ui.input} ${lb.center}`}
                      />
                    </label>
                  </div>
                  <label className={ui.fieldLabel}>
                    Araç adı (elle, isteğe bağlı)
                    <input
                      className={ui.input}
                      value={vehicleLabelManual}
                      onChange={(e) => setVehicleLabelManual(e.target.value)}
                      placeholder="Örn: Renault Clio 1.0 TCe"
                    />
                  </label>
                  <p className={ui.note}>Araç seçemiyorsanız bu alanı doldurup devam edebilirsiniz.</p>
                </div>

                <div className={lb.group}>
                  <span className={`${lb.groupKicker} ${lb.groupKickerBuy}`}>SATIN ALMA</span>
                  <div className={ui.grid2}>
                    <label className={ui.fieldLabel}>
                      Araç birim fiyatı
                      <input className={ui.input} inputMode="numeric" value={buyUnitPrice} onChange={(e) => setBuyUnitPrice(formatTry(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Peşinat
                      <input className={ui.input} inputMode="numeric" value={buyDownPayment} onChange={(e) => setBuyDownPayment(formatTry(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Kredi tutarı
                      <input className={ui.input} inputMode="numeric" value={buyCreditAmount} onChange={(e) => setBuyCreditAmount(formatTry(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Kredi vadesi (ay)
                      <input className={ui.input} value={buyTermMonths} onChange={(e) => setBuyTermMonths(e.target.value)} inputMode="numeric" />
                    </label>
                    <label className={ui.fieldLabel}>
                      Faiz oranı (yıllık %)
                      <input className={ui.input} inputMode="numeric" value={buyInterest} onChange={(e) => setBuyInterest(formatPercent(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Yıllık değer kaybı (%)
                      <input className={ui.input} inputMode="numeric" value={buyDep} onChange={(e) => setBuyDep(formatPercent(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Satış süresi (ay)
                      <input className={ui.input} value={buySaleMonths} onChange={(e) => setBuySaleMonths(e.target.value)} inputMode="numeric" />
                    </label>
                  </div>
                </div>

                <div className={lb.group}>
                  <span className={lb.groupKicker}>KİRALAMA</span>
                  <div className={ui.grid2}>
                    <label className={ui.fieldLabel}>
                      Aylık kira bedeli
                      <input className={ui.input} inputMode="numeric" value={leaseMonthly} onChange={(e) => setLeaseMonthly(formatTry(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Kira süresi (ay)
                      <input className={ui.input} value={leaseTermMonths} onChange={(e) => setLeaseTermMonths(e.target.value)} inputMode="numeric" />
                    </label>
                    <label className={ui.fieldLabel}>
                      İlk ödeme / peşinat
                      <input className={ui.input} inputMode="numeric" value={leaseUpfront} onChange={(e) => setLeaseUpfront(formatTry(e.target.value))} />
                    </label>
                    <label className={ui.fieldLabel}>
                      Vergi avantajı (toplam, isteğe bağlı)
                      <input className={ui.input} inputMode="numeric" value={leaseTaxAdv} onChange={(e) => setLeaseTaxAdv(formatTry(e.target.value))} />
                    </label>
                  </div>
                  <label className={ui.fieldLabel}>
                    Dahil hizmetler (isteğe bağlı)
                    <input className={ui.input} value={leaseServices} onChange={(e) => setLeaseServices(e.target.value)} />
                  </label>
                </div>

                <div className={lb.group}>
                  <span className={lb.groupKicker}>FIRSAT MALİYETİ</span>
                  <div className={ui.grid2}>
                    <label className={ui.fieldLabel}>
                      Alternatif yatırım getirisi
                      <input className={ui.input} inputMode="numeric" value={altRate} onChange={(e) => setAltRate(formatPercent(e.target.value))} />
                    </label>
                    <div className={lb.chipField}>
                      <span id="lb-rate-mode">Getiri tipi</span>
                      <div className={ui.chips} role="group" aria-labelledby="lb-rate-mode">
                        {RATE_MODES.map(([key, label]) => (
                          <button key={key} type="button" className={ui.chip} aria-pressed={altMode === key} onClick={() => setAltMode(key)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className={lb.chipField}>
                    <span id="lb-basis">Yatırıma gidecek para (sermaye baz, zorunlu)</span>
                    <div className={ui.chips} role="group" aria-labelledby="lb-basis">
                      {CAPITAL_BASES.map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={ui.chip}
                          aria-pressed={capitalBasis === key}
                          onClick={() => setCapitalBasis(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className={ui.note}>
                    Satın almaya ayrılacak bütçenin hangi kısmının yatırıma yönlendirileceğini burada seçersiniz. Toplam nakit
                    çıkışı = peşinat + taksitler. Böylece yatırım getirisi ile kira ödeme gücü şeffaf biçimde ölçülür.
                  </p>
                </div>
              </div>

              <div className={lb.calcResult}>
                {preview.ok && !preview.inputs.buy.unitPrice && !preview.inputs.lease.monthlyLease ? (
                  <div className={lb.previewError} role="status">
                    <strong>Sonuç burada görünecek</strong>
                    <span>Araç birim fiyatını ve aylık kira bedelini girince karşılaştırma kendiliğinden hesaplanır.</span>
                  </div>
                ) : preview.ok ? (
                  <>
                    <ResultHero
                      results={preview.res}
                      saleAfterMonths={preview.inputs.buy.saleAfterMonths}
                      leaseTermMonths={preview.inputs.lease.termMonths}
                      titleId="lb-preview-title"
                    />
                    <ResultKpis results={preview.res} capitalBasis={preview.inputs.altInvestment.capitalBasis} />
                    <div className={resultStyles.coverOk}>
                      Sermaye baz: {capitalBasisLabel(preview.inputs.altInvestment.capitalBasis)} · Dönem sonu yatırım değeri:{" "}
                      {formatMoney(preview.res.leaseStrategy.futureValueAtLeaseEnd)}
                    </div>
                    <details className={lb.summaryDetails}>
                      <summary>Yönetici özeti</summary>
                      <p className={resultStyles.summaryText}>{preview.res.executiveSummary}</p>
                    </details>
                  </>
                ) : (
                  <div className={lb.previewError} role="status">
                    <strong>Ön izleme hesaplanamadı</strong>
                    <span>{preview.message}</span>
                  </div>
                )}
              </div>
            </div>

            <div className={lb.calcFoot}>
              <span className={`${ui.note} ${lb.calcFootNote}`}>Oluşturunca rapor kaydedilir ve rapor sayfası açılır.</span>
              <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => setCreateOpen(false)}>
                Vazgeç
              </button>
              <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={() => void onCreate()} disabled={createSaving}>
                {createSaving ? "Oluşturuluyor…" : "Oluştur"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
