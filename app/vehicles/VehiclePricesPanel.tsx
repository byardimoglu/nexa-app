"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ApiJsonPreview } from "@/app/_components/ApiJsonPreview";
import BrandLogo from "@/app/_components/BrandLogo";
import ui from "@/app/_components/panelUi.module.css";
import { DEFAULT_SCENARIO, scenarioFlags, type OtvScenario } from "@/lib/otv/calc";
import {
  bandSummary,
  discountLeverage,
  formatDateTr,
  formatPct,
  formatRate,
  formatTry,
  otvRateLabel,
  shortUnknownReason,
} from "@/lib/otv/format";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import {
  computeStats,
  loadVehicleData,
  searchNormalize,
  type VehicleData,
  type VehicleRow,
} from "@/lib/vehicles/vehicleRows";

import { VehicleDetailSheet } from "./VehicleDetailSheet";

type StatusFilter = "all" | "up" | "down" | "otvq" | "stale" | "novol" | "nopow";

const STATUS_KEYS: StatusFilter[] = ["all", "up", "down", "otvq", "stale", "novol", "nopow"];

/** Zam ve indirim oranları bu tarayıcıda hatırlanır. */
const SCENARIO_STORAGE_KEY = "nexa.otvScenario";

/** "5" ya da "2,5" → 0.05 / 0.025. Geçersiz ya da %50'nin üstü null. */
function parsePercentInput(value: string): number | null {
  const n = Number(value.replace(",", ".").trim());
  if (!value.trim() || !Number.isFinite(n) || n < 0 || n > 50) return null;
  return n / 100;
}

/** 0.05 → "5", 0.025 → "2,5" */
function percentInputValue(pct: number): string {
  return String(Math.round(pct * 1000) / 10).replace(".", ",");
}

/** Bir seferde çizilen satır/kart sayısı; "daha fazla göster" ile artar. */
const STEP = 150;

type SyncState =
  | { status: "idle" }
  | { status: "syncing" }
  | { status: "error"; message: string }
  | { status: "success"; summary: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pickInt(summary: Record<string, unknown>, key: string): number | null {
  const v = summary[key];
  return typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null;
}

function formatSyncSummary(summary: unknown): string {
  if (!isRecord(summary)) return "";
  const writes = pickInt(summary, "writes");
  const carried = pickInt(summary, "carryForwarded");
  const missing = pickInt(summary, "missingAfterCarryForward") ?? pickInt(summary, "missingAfterSync");
  const touched = pickInt(summary, "brandsTouched");
  const brandsTotal = pickInt(summary, "brandsTotal");
  const parts: string[] = [];
  if (writes != null) parts.push(`${writes} fiyat yazıldı`);
  if (carried) parts.push(`${carried} taşındı`);
  if (missing) parts.push(`${missing} eksik`);
  if (touched != null && brandsTotal) parts.push(`marka ${touched}/${brandsTotal}`);
  return parts.join(" · ");
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function matchesStatus(r: VehicleRow, s: StatusFilter, scenario: OtvScenario): boolean {
  switch (s) {
    case "up":
      return scenarioFlags(r.otv, scenario).upper;
    case "down":
      return scenarioFlags(r.otv, scenario).lower;
    case "otvq":
      return r.flags.otvUnknown;
    case "stale":
      return r.flags.stale;
    case "novol":
      return r.flags.noVolume;
    case "nopow":
      return r.flags.noPower;
    default:
      return true;
  }
}

function rowTags(r: VehicleRow): string[] {
  const tags: string[] = [];
  if (r.flags.noPrice) tags.push("Fiyat yok");
  if (r.flags.otvUnknown) tags.push("ÖTV belirsiz");
  if (r.flags.stale) tags.push("Eski fiyat");
  if (r.flags.noVolume) tags.push("Motor hacmi eksik");
  if (r.flags.noPower) tags.push("Motor gücü eksik");
  return tags;
}

function rateTitle(r: VehicleRow): string | undefined {
  const o = r.otv;
  if (!o) return undefined;
  if (o.status !== "OK") return shortUnknownReason(o.unknownReason);
  return [o.groupLabel, ...o.assumptions].filter(Boolean).join("\n") || undefined;
}

function BrandMark({ row, size }: { row: VehicleRow; size: number }) {
  if (getBrandLogoSrc(row.brandRaw)) return <BrandLogo brand={row.brandRaw} size={size} borderRadius={99} />;
  const initials = row.brand
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toLocaleUpperCase("tr-TR");
  return (
    <span
      aria-hidden="true"
      style={{
        flex: "none",
        width: size,
        height: size,
        borderRadius: 99,
        border: "1px solid var(--p-border)",
        background: "var(--p-bg)",
        color: "var(--p-text-2)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: Math.round(size * 0.32),
        fontWeight: 700,
      }}
    >
      {initials}
    </span>
  );
}

/** Dilim sınırı hücresi: üst dilime kalan (zam oranıyla) ve senaryodaysa alt dilim fırsatı. */
function BandCell({ row, scenario }: { row: VehicleRow; scenario: OtvScenario }) {
  const o = row.otv;
  if (!o || o.status !== "OK") return <span className={ui.muted}>—</span>;
  const flags = scenarioFlags(o, scenario);
  const lower =
    flags.lower && o.differenceToPreviousBracket != null ? (
      <>
        <span className={ui.infoStrong}>
          Matrahta {formatPct(o.discountToPreviousPct)} indirimle {formatRate(o.previousOtvRate)}
        </span>
        <span className={ui.sub}>müşteri {formatTry(o.differenceToPreviousTotal)} az öder</span>
      </>
    ) : null;
  if (o.inGap) {
    return (
      <div className={ui.cellStackRight}>
        <span className={ui.warnStrong}>Dilim sınırında</span>
        <span className={ui.sub}>tavanı {formatTry(o.extraOverCap)} aşıyor</span>
        {lower}
      </div>
    );
  }
  if (o.differenceToNextTotal != null && o.nextOtvRate != null) {
    return (
      <div className={ui.cellStackRight}>
        <span className={flags.upper ? ui.warnStrong : ui.text2}>{formatTry(o.differenceToNextTotal)}</span>
        <span className={ui.sub}>
          {formatPct(o.increaseToNextPct)} zamla {formatRate(o.nextOtvRate)}
        </span>
        {lower}
      </div>
    );
  }
  return (
    <div className={ui.cellStackRight}>
      <span className={ui.muted}>En üst dilimde</span>
      {lower}
    </div>
  );
}

function bandClass(tone: "warn" | "info" | "plain"): string {
  if (tone === "warn") return `${ui.band} ${ui.bandWarn}`;
  if (tone === "info") return `${ui.band} ${ui.bandInfo}`;
  return `${ui.band} ${ui.bandPlain}`;
}

function activate(e: React.KeyboardEvent, fn: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
}

export function VehiclePricesPanel() {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: VehicleData }
  >({ status: "loading" });
  const [sync, setSync] = useState<SyncState>({ status: "idle" });

  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [fuelFilter, setFuelFilter] = useState("");
  const [transmissionFilter, setTransmissionFilter] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState(STEP);
  const [selected, setSelected] = useState<VehicleRow | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const closeSheet = useCallback(() => setSelected(null), []);

  // Zam senaryosu ve bayi indirim payı, yüzde olarak ("5", "2,5"). Geçersiz girişte son geçerli
  // değer kullanılır.
  const [increaseInput, setIncreaseInput] = useState(percentInputValue(DEFAULT_SCENARIO.increasePct));
  const [discountInput, setDiscountInput] = useState(percentInputValue(DEFAULT_SCENARIO.discountPct));
  const [scenario, setScenario] = useState<OtvScenario>(DEFAULT_SCENARIO);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SCENARIO_STORAGE_KEY) ?? "null") as Partial<OtvScenario> | null;
      if (!saved) return;
      const inc = typeof saved.increasePct === "number" ? saved.increasePct : DEFAULT_SCENARIO.increasePct;
      const disc = typeof saved.discountPct === "number" ? saved.discountPct : DEFAULT_SCENARIO.discountPct;
      setScenario({ increasePct: inc, discountPct: disc });
      setIncreaseInput(percentInputValue(inc));
      setDiscountInput(percentInputValue(disc));
    } catch {
      // Bozuk kayıt: varsayılanla devam.
    }
  }, []);

  const updateScenario = useCallback((key: keyof OtvScenario, raw: string) => {
    if (key === "increasePct") setIncreaseInput(raw);
    else setDiscountInput(raw);
    const pct = parsePercentInput(raw);
    if (pct == null) return;
    setScenario((prev) => {
      const next = { ...prev, [key]: pct };
      try {
        window.localStorage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Depolama kapalıysa yalnızca bu oturumda geçerli.
      }
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    setState((s) => (s.status === "ready" ? s : { status: "loading" }));
    try {
      const data = await loadVehicleData();
      setState({ status: "ready", data });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, []);

  useEffect(() => {
    void load();
    // ÖTV sayfasındaki "Listede gör" bağlantısı: /vehicles?durum=otvq
    const durum = new URLSearchParams(window.location.search).get("durum");
    if (durum && (STATUS_KEYS as string[]).includes(durum)) setStatus(durum as StatusFilter);
  }, [load]);

  const onSync = useCallback(async () => {
    setSync({ status: "syncing" });
    try {
      const res = await fetch("/api/vehicle-prices/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; summary?: unknown }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);
      setSync({ status: "success", summary: json.summary ?? null });
      await load();
    } catch (e) {
      setSync({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, [load]);

  const rows = useMemo(() => (state.status === "ready" ? state.data.rows : []), [state]);

  useEffect(() => {
    setModelFilter("");
  }, [brandFilter]);

  const brandOptions = useMemo(
    () => [...new Set(rows.map((r) => r.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")),
    [rows],
  );

  const inBrandModel = useCallback(
    (r: VehicleRow) => (!brandFilter || r.brand === brandFilter) && (!modelFilter || r.model === modelFilter),
    [brandFilter, modelFilter],
  );

  const modelOptions = useMemo(
    () =>
      [...new Set(rows.filter((r) => !brandFilter || r.brand === brandFilter).map((r) => r.model).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, "tr"),
      ),
    [rows, brandFilter],
  );

  const fuelOptions = useMemo(
    () => [...new Set(rows.filter(inBrandModel).map((r) => r.fuel).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")),
    [rows, inBrandModel],
  );

  const transmissionOptions = useMemo(
    () =>
      [...new Set(rows.filter(inBrandModel).map((r) => r.transmission).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "tr"),
      ),
    [rows, inBrandModel],
  );

  /** Durum çipi dışındaki tüm filtreler; çip sayıları bu küme üzerinden. */
  const baseRows = useMemo(() => {
    const q = searchNormalize(search);
    return rows.filter(
      (r) =>
        inBrandModel(r) &&
        (!fuelFilter || r.fuel === fuelFilter) &&
        (!transmissionFilter || r.transmission === transmissionFilter) &&
        (!q || r.searchText.includes(q)),
    );
  }, [rows, search, inBrandModel, fuelFilter, transmissionFilter]);

  const baseStats = useMemo(() => computeStats(baseRows, scenario), [baseRows, scenario]);
  const allStats = useMemo(() => computeStats(rows, scenario), [rows, scenario]);

  const filtered = useMemo(() => {
    const out = baseRows.filter((r) => matchesStatus(r, status, scenario));
    // Alt dilim listesinde en iyi fırsat üstte: bayinin her 1 TL indirimine düşen müşteri
    // kazancı. Üst dilim listesinde en az zamla geçecek olan üstte.
    if (status === "down") out.sort((a, b) => (discountLeverage(b.otv) ?? 0) - (discountLeverage(a.otv) ?? 0));
    if (status === "up") out.sort((a, b) => (a.otv?.increaseToNextPct ?? 1) - (b.otv?.increaseToNextPct ?? 1));
    return out;
  }, [baseRows, status, scenario]);

  useEffect(() => {
    setLimit(STEP);
  }, [search, brandFilter, modelFilter, fuelFilter, transmissionFilter, status, scenario]);

  const visible = filtered.slice(0, limit);
  const filterCount = [brandFilter, modelFilter, fuelFilter, transmissionFilter].filter(Boolean).length;
  const anyFilter = Boolean(search.trim() || filterCount || status !== "all");

  const clearAll = () => {
    setSearch("");
    setBrandFilter("");
    setModelFilter("");
    setFuelFilter("");
    setTransmissionFilter("");
    setStatus("all");
  };

  const chips: Array<[StatusFilter, string, number]> = [
    ["all", "Tümü", baseStats.total],
    ["up", "Zamla üst dilime", baseStats.upper],
    ["down", "İndirimle alt dilime", baseStats.lower],
    ["otvq", "ÖTV belirsiz", baseStats.otvUnknown],
    ["stale", "Eski fiyat", baseStats.stale],
    ["novol", "Motor hacmi eksik", baseStats.noVolume],
    ["nopow", "Motor gücü eksik", baseStats.noPower],
  ];

  const data = state.status === "ready" ? state.data : null;
  const ranToday = data ? data.latestDate === todayIso() : false;
  const staleWhen = ranToday ? "bugün" : "son eşitlemede";

  const selects = (
    <>
      <select
        className={ui.select}
        value={brandFilter}
        onChange={(e) => setBrandFilter(e.target.value)}
        aria-label="Marka"
      >
        <option value="">Tüm markalar</option>
        {brandOptions.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
      </select>
      <select
        className={ui.select}
        value={modelFilter}
        onChange={(e) => setModelFilter(e.target.value)}
        aria-label="Model"
        disabled={!modelOptions.length}
      >
        <option value="">Tüm modeller</option>
        {modelOptions.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </>
  );

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Liste fiyatları</h1>
          <span className={ui.meta}>
            {data
              ? `${allStats.total.toLocaleString("tr-TR")} araç · ${data.brandCount} marka · son fiyat ${formatDateTr(data.latestDate)}`
              : "Yükleniyor…"}
          </span>
        </div>
        <div className={ui.actions}>
          <button
            type="button"
            className={`${ui.btn} ${ui.btnPrimary}`}
            onClick={() => void onSync()}
            disabled={sync.status === "syncing"}
            title="Fiyatları sifiraracal.com'dan şimdi çeker. Uç nokta anahtarla kilitliyse (VEHICLE_PRICE_SYNC_KEY) çalışmayabilir."
          >
            {sync.status === "syncing" ? "Güncelleniyor…" : "Fiyatları güncelle"}
          </button>
          <button
            type="button"
            className={`${ui.btn} ${ui.btnSecondary} ${ui.iconBtn}`}
            onClick={() => void load()}
            aria-label="Listeyi yenile"
            title="Listeyi yenile"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 11a8 8 0 1 0-2.3 5.7" />
              <path d="M20 4v7h-7" />
            </svg>
          </button>
        </div>
      </div>

      {state.status === "error" ? (
        <div className={ui.warnBox} role="alert">
          <strong>Liste yüklenemedi.</strong> {state.message}
        </div>
      ) : null}

      {data ? (
        <div className={ui.cards}>
          <div className={ui.card}>
            <div className={ui.cardHead}>
              <span className={ui.cardTitle}>sifiraracal.com</span>
              {sync.status === "syncing" ? (
                <span className={`${ui.badge} ${ui.badgeInfo}`}>Güncelleniyor</span>
              ) : ranToday ? (
                <span className={`${ui.badge} ${ui.badgeInfo}`}>Çalıştı</span>
              ) : (
                <span className={`${ui.badge} ${ui.badgeWarn}`}>Bugün çalışmadı</span>
              )}
            </div>
            <span className={ui.cardText}>
              Her gün 10:00 · son fiyat {formatDateTr(data.latestDate)} · {data.latestCount.toLocaleString("tr-TR")} aracın
              fiyatı geldi
            </span>
            {sync.status === "success" ? (
              <span className={ui.cardText}>
                Az önce güncellendi{formatSyncSummary(sync.summary) ? `: ${formatSyncSummary(sync.summary)}` : "."}
              </span>
            ) : null}
            {sync.status === "error" ? <p className={ui.errorText}>Güncelleme başarısız: {sync.message}</p> : null}
          </div>

          <div className={`${ui.card} ${ui.onlyDesktop}`}>
            <div className={ui.cardHead}>
              <span className={ui.cardTitle}>Resmî marka listeleri</span>
              <span className={`${ui.badge} ${ui.badgeOutline}`}>Deneme</span>
            </div>
            <span className={ui.cardText}>
              Marka sitelerindeki fiyat listeleri ikinci kaynak olarak; şimdilik yalnızca test sayfasında.
            </span>
            <Link href="/vehicles-copy" className={ui.linkBtn}>
              Test sayfasını aç
            </Link>
          </div>

          {allStats.stale > 0 ? (
            <div className={`${ui.card} ${ui.cardWarn}`}>
              <span className={ui.warnTitle}>
                {allStats.stale.toLocaleString("tr-TR")} aracın fiyatı {staleWhen} gelmedi
              </span>
              <span className={ui.warnText}>
                {data.staleMode
                  ? `${data.staleMode.count.toLocaleString("tr-TR")} tanesi ${formatDateTr(data.staleMode.date)} tarihinden beri aynı; kaynakta artık olmayabilir.`
                  : "Kaynakta artık olmayabilir."}
              </span>
              <button type="button" className={`${ui.linkBtn} ${ui.linkWarn}`} onClick={() => setStatus("stale")}>
                Bu araçları listele
              </button>
            </div>
          ) : (
            <div className={ui.card}>
              <span className={ui.cardTitle}>Tüm fiyatlar güncel</span>
              <span className={ui.cardText}>Son eşitlemede bütün araçların fiyatı geldi.</span>
            </div>
          )}
        </div>
      ) : null}

      {data && allStats.noPrice > 0 ? (
        <div className={ui.warnBox}>
          <strong>{allStats.noPrice} araçta fiyat kaydı yok.</strong> Bu araçlarda liste fiyatı ve ÖTV “—” görünür.
        </div>
      ) : null}

      <div className={ui.toolbar}>
        <label className={ui.search}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ color: "var(--p-muted)", flex: "none" }}>
            <circle cx="8" cy="8" r="5.5" />
            <path d="M12.5 12.5L16 16" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Marka, model, paket ara"
            aria-label="Araç ara"
          />
        </label>
        <span className={ui.onlyDesktop} style={{ display: "contents" }}>
          {selects}
          <select
            className={ui.select}
            value={fuelFilter}
            onChange={(e) => setFuelFilter(e.target.value)}
            aria-label="Yakıt"
            disabled={!fuelOptions.length}
          >
            <option value="">Tüm yakıtlar</option>
            {fuelOptions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <select
            className={ui.select}
            value={transmissionFilter}
            onChange={(e) => setTransmissionFilter(e.target.value)}
            aria-label="Vites"
            disabled={!transmissionOptions.length}
          >
            <option value="">Tüm vitesler</option>
            {transmissionOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </span>
        <button
          type="button"
          className={`${ui.btn} ${ui.btnSecondary} ${ui.onlyMobile}`}
          onClick={() => setFiltersOpen(true)}
          aria-haspopup="dialog"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
          Filtre{filterCount ? ` (${filterCount})` : ""}
        </button>
      </div>

      <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Veri durumu">
        {chips.map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            className={ui.chip}
            aria-pressed={status === key}
            onClick={() => setStatus(key)}
          >
            {label} {data ? count.toLocaleString("tr-TR") : ""}
          </button>
        ))}
      </div>

      <div className={ui.scenario} role="group" aria-label="ÖTV dilim senaryosu">
        <label className={ui.scenarioField}>
          Zam senaryosu
          <span className={ui.pctBox}>
            %
            <input
              type="text"
              inputMode="decimal"
              value={increaseInput}
              onChange={(e) => updateScenario("increasePct", e.target.value)}
              aria-invalid={parsePercentInput(increaseInput) == null}
              aria-label="Zam senaryosu, yüzde"
            />
          </span>
        </label>
        <label className={ui.scenarioField}>
          Bayi indirimi (matrahta)
          <span className={ui.pctBox}>
            %
            <input
              type="text"
              inputMode="decimal"
              value={discountInput}
              onChange={(e) => updateScenario("discountPct", e.target.value)}
              aria-invalid={parsePercentInput(discountInput) == null}
              aria-label="Bayi indirimi, matrah üzerinden yüzde"
            />
          </span>
        </label>
        <span className={ui.sub}>
          Bu zamla üst dilime çıkan ve matrahta bu indirimle alt dilime inen araçlar işaretlenir.
        </span>
      </div>

      <div className={ui.countLine}>
        <span>
          {state.status === "loading"
            ? "Araçlar yükleniyor…"
            : `${filtered.length.toLocaleString("tr-TR")} araç${anyFilter ? ` (toplam ${rows.length.toLocaleString("tr-TR")})` : ""}`}
        </span>
        {anyFilter ? (
          <button type="button" className={ui.linkBtn} onClick={clearAll}>
            Filtreleri temizle
          </button>
        ) : null}
      </div>

      {data ? (
        <>
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "25%" }}>Araç</th>
                  <th scope="col" style={{ width: "10%" }}>Yakıt · vites</th>
                  <th scope="col" style={{ width: "10%" }}>Hacim · güç</th>
                  <th scope="col" className={ui.right} style={{ width: "11%" }}>Liste fiyatı</th>
                  <th scope="col" style={{ width: "9%" }}>Fiyat tarihi</th>
                  <th scope="col" className={ui.right} style={{ width: "7%" }}>ÖTV</th>
                  <th scope="col" className={ui.right} style={{ width: "15%" }}>Dilim sınırı</th>
                  <th scope="col" style={{ width: "13%" }}>Veri durumu</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const tags = rowTags(r);
                  return (
                    <tr
                      key={r.key}
                      className={ui.row}
                      tabIndex={0}
                      onClick={() => setSelected(r)}
                      onKeyDown={(e) => activate(e, () => setSelected(r))}
                      aria-label={`${r.label}: fiyat geçmişini aç`}
                    >
                      <td>
                        <div className={ui.vehCell}>
                          <BrandMark row={r} size={26} />
                          <div className={ui.cellStack}>
                            <span className={ui.vehName}>{r.name}</span>
                            <span className={ui.vehPkg}>{r.pkg}</span>
                          </div>
                        </div>
                      </td>
                      <td className={ui.text2}>{[r.fuel, r.transmission].filter(Boolean).join(" · ") || "—"}</td>
                      <td className={`${ui.text2} ${ui.num}`}>{r.spec || "—"}</td>
                      <td className={`${ui.right} ${ui.num} ${ui.semibold}`}>{formatTry(r.price)}</td>
                      <td className={ui.num}>{formatDateTr(r.priceDate)}</td>
                      <td className={`${ui.right} ${ui.num}`}>
                        {r.otv ? (
                          <span className={r.flags.otvUnknown ? ui.warnStrong : ui.strong} title={rateTitle(r)}>
                            {otvRateLabel(r.otv)}
                          </span>
                        ) : (
                          <span className={ui.muted}>—</span>
                        )}
                      </td>
                      <td className={`${ui.right} ${ui.num}`}>
                        <BandCell row={r} scenario={scenario} />
                      </td>
                      <td>
                        <div className={ui.tags}>
                          {tags.length ? (
                            tags.map((t) => (
                              <span key={t} className={ui.tag}>
                                {t}
                              </span>
                            ))
                          ) : (
                            <span className={`${ui.tag} ${ui.tagOk}`}>Tam</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!filtered.length ? (
                  <tr>
                    <td colSpan={8} className={ui.muted}>
                      {rows.length ? "Bu filtrelerle araç bulunamadı." : "Kayıt yok. Önce araçlar eklenmeli, sonra fiyat eşitlemesi çalışmalı."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {visible.map((r) => {
              const band = bandSummary(r.otv, scenario);
              const tags = rowTags(r);
              return (
                <div
                  key={r.key}
                  className={ui.vCard}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelected(r)}
                  onKeyDown={(e) => activate(e, () => setSelected(r))}
                  aria-label={`${r.label}: fiyat geçmişini aç`}
                >
                  <div className={ui.vTop}>
                    <BrandMark row={r} size={34} />
                    <div className={ui.cellStack}>
                      <span className={ui.vehName} style={{ fontSize: 15 }}>
                        {r.name}
                      </span>
                      <span className={ui.vehPkg}>{r.pkg}</span>
                    </div>
                  </div>
                  <div className={ui.vPriceRow}>
                    <div className={ui.cellStack}>
                      <span className={ui.label}>Liste fiyatı</span>
                      <span className={ui.big}>{formatTry(r.price)}</span>
                    </div>
                    <div className={ui.cellStackRight}>
                      <span className={ui.label}>ÖTV</span>
                      <span className={`${ui.big} ${r.flags.otvUnknown ? ui.warnStrong : ""}`}>
                        {r.otv ? otvRateLabel(r.otv) : "—"}
                      </span>
                    </div>
                  </div>
                  <div className={bandClass(band.tone)}>{band.text}</div>
                  <div className={ui.vMeta}>
                    <span>{[r.fuel, r.transmission, r.spec].filter(Boolean).join(" · ") || "—"}</span>
                    <span>{formatDateTr(r.priceDate)}</span>
                  </div>
                  {tags.length ? (
                    <div className={ui.tags}>
                      {tags.map((t) => (
                        <span key={t} className={ui.tag}>
                          {t}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {!filtered.length ? (
              <p className={ui.note}>{rows.length ? "Bu filtrelerle araç bulunamadı." : "Kayıt yok."}</p>
            ) : null}
          </div>

          {filtered.length > visible.length ? (
            <div className={ui.more}>
              <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => setLimit((n) => n + STEP)}>
                {Math.min(STEP, filtered.length - visible.length)} araç daha göster (kalan{" "}
                {(filtered.length - visible.length).toLocaleString("tr-TR")})
              </button>
            </div>
          ) : null}

          <p className={ui.note}>
            ÖTV, 10115 sayılı Karar&apos;a göre liste fiyatından geriye hesaplanır. Zam ve indirim matrah (vergisiz
            fiyat) üzerinden ölçülür: bayi indirimi matrahtan düşer, alt dilime inince ÖTV oranı da düştüğü için
            müşterinin kazancı indirimden çok daha büyüktür. İndirim faturada satış fiyatından düşülmelidir; satış
            sonrası iade matrahı düşürmez. Motor bilgisi eksik araçta oran tahmin edilmez, &quot;Belirsiz&quot; yazar.
            Satıra dokununca fiyat geçmişi ve ÖTV açıklaması açılır.{" "}
            <Link href="/otv-matrahlari" className={ui.link} style={{ fontSize: 13 }}>
              ÖTV dilimleri
            </Link>
          </p>
        </>
      ) : null}

      <details className={`${ui.debug} ${ui.onlyDesktop}`}>
        <summary>Hata ayıklama: ham JSON</summary>
        <div style={{ marginTop: 10 }}>
          <h3 className={ui.h3}>Araçlar</h3>
          <ApiJsonPreview endpoint="/api/vehicles?limit=50" />
          <h3 className={ui.h3} style={{ marginTop: 16 }}>
            Fiyatlar
          </h3>
          <ApiJsonPreview endpoint="/api/vehicle-prices?limit=50" />
        </div>
      </details>

      {filtersOpen ? (
        <div className={ui.backdrop} onClick={() => setFiltersOpen(false)}>
          <section
            className={ui.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="filter-sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <h2 id="filter-sheet-title" className={ui.h2}>
                Filtreler
              </h2>
              <button type="button" className={ui.closeBtn} onClick={() => setFiltersOpen(false)}>
                Kapat
              </button>
            </div>
            <label className={ui.field}>
              Marka
              <select className={ui.select} value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
                <option value="">Tüm markalar</option>
                {brandOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.field}>
              Model
              <select
                className={ui.select}
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                disabled={!modelOptions.length}
              >
                <option value="">Tüm modeller</option>
                {modelOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <div className={ui.field}>
              Yakıt
              <div className={ui.chips} role="group" aria-label="Yakıt">
                {["", ...fuelOptions].map((f) => (
                  <button key={f || "all"} type="button" className={ui.chip} aria-pressed={fuelFilter === f} onClick={() => setFuelFilter(f)}>
                    {f || "Tümü"}
                  </button>
                ))}
              </div>
            </div>
            <div className={ui.field}>
              Vites
              <div className={ui.chips} role="group" aria-label="Vites">
                {["", ...transmissionOptions].map((t) => (
                  <button
                    key={t || "all"}
                    type="button"
                    className={ui.chip}
                    aria-pressed={transmissionFilter === t}
                    onClick={() => setTransmissionFilter(t)}
                  >
                    {t || "Tümü"}
                  </button>
                ))}
              </div>
            </div>
            <div className={ui.actions} style={{ paddingTop: 4 }}>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnSecondary}`}
                onClick={() => {
                  setBrandFilter("");
                  setModelFilter("");
                  setFuelFilter("");
                  setTransmissionFilter("");
                }}
              >
                Temizle
              </button>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnPrimary}`}
                style={{ flex: 1 }}
                onClick={() => setFiltersOpen(false)}
              >
                {filtered.length.toLocaleString("tr-TR")} aracı göster
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {selected ? <VehicleDetailSheet row={selected} scenario={scenario} onClose={closeSheet} /> : null}
    </main>
  );
}
