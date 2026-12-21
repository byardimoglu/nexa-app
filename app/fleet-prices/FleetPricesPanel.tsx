"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { ApiJsonPreview } from "@/app/_components/ApiJsonPreview";
import ui from "@/app/_components/panelUi.module.css";

import f from "./fleet.module.css";

type ApiOk<T> = { ok: true; data: T; latencyMs?: number };
type ApiErr = { ok: false; error: string; latencyMs?: number };

type FleetPriceRow = {
  id: string;
  month: string;
  brand: string;
  category: string;
  vehicle_name: string;
  model_year: number | null;
  fleet_price_try: number | null;
  cash_price_try: number | null;
  source: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

/** İçe aktarma uç noktalarının döndürdüğü özet (import-text / import-file). */
type ImportSummary = {
  month?: string;
  parsed?: number;
  upserted?: number;
  skipped?: number;
  parseErrors?: Array<{ line?: string; error?: string }>;
};

/** Bir seferde çizilen satır/kart sayısı; "daha fazla göster" ile artar. */
const STEP = 200;

const MONTHS_TR = [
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

function monthKeyNow(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** "2026-12" → "Aralık 2026"; biçim dışıysa olduğu gibi. */
function monthLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key.trim());
  if (!m) return key.trim();
  const idx = Number(m[2]) - 1;
  return idx >= 0 && idx < 12 ? `${MONTHS_TR[idx]} ${m[1]}` : key.trim();
}

function formatTry(value: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(value))} ₺`;
}

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asSummary(value: unknown): ImportSummary | null {
  if (!isRecord(value)) return null;
  const num = (k: string) => (typeof value[k] === "number" ? (value[k] as number) : undefined);
  const errs = Array.isArray(value.parseErrors) ? (value.parseErrors as ImportSummary["parseErrors"]) : undefined;
  return {
    month: typeof value.month === "string" ? value.month : undefined,
    parsed: num("parsed"),
    upserted: num("upserted"),
    skipped: num("skipped"),
    parseErrors: errs,
  };
}

function isMissingTable(message: string): boolean {
  const ml = message.toLowerCase();
  return ml.includes("fleet_prices") && (ml.includes("schema cache") || ml.includes("does not exist") || ml.includes("could not find"));
}

function ImportResult({ summary }: { summary: unknown }) {
  const s = asSummary(summary);
  if (!s || (s.upserted == null && s.skipped == null && !s.parseErrors)) {
    return (
      <div className={f.result} role="status">
        <strong>Kaydedildi.</strong>
        {summary ? <span>Özet: {JSON.stringify(summary)}</span> : null}
      </div>
    );
  }
  const errs = s.parseErrors ?? [];
  const parts = [
    `${(s.upserted ?? 0).toLocaleString("tr-TR")} fiyat kaydedildi`,
    s.skipped ? `${s.skipped.toLocaleString("tr-TR")} satır atlandı` : null,
    errs.length ? `${errs.length.toLocaleString("tr-TR")} satır okunamadı` : null,
  ].filter(Boolean);
  return (
    <div className={f.result} role="status">
      <strong>
        Kaydedildi{s.month ? ` (${monthLabel(s.month)})` : ""}: {parts.join(" · ")}.
      </strong>
      {errs.length ? (
        <ul className={f.resultList}>
          {errs.slice(0, 8).map((e, i) => (
            <li key={i}>
              <code>{e.line ?? ""}</code> {e.error ? `— ${e.error}` : ""}
            </li>
          ))}
          {errs.length > 8 ? <li>… ve {errs.length - 8} satır daha</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

export function FleetPricesPanel() {
  const [month, setMonth] = useState(() => monthKeyNow());
  const [brandFilter, setBrandFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(STEP);

  const [state, setState] = useState<
    | { status: "idle" | "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; rows: FleetPriceRow[] }
  >({ status: "idle" });

  const [importText, setImportText] = useState("");
  const [importSource, setImportSource] = useState("PSA");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [importState, setImportState] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "error"; message: string }
    | { status: "success"; summary: unknown }
  >({ status: "idle" });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const url = new URL("/api/fleet-prices", window.location.origin);
      if (month) url.searchParams.set("month", month);
      url.searchParams.set("limit", "2000");

      const res = await fetch(url.toString(), { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as ApiOk<FleetPriceRow[]> | ApiErr | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);

      setState({ status: "ready", rows: json.data ?? [] });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const brandOptions = useMemo(() => {
    if (state.status !== "ready") return [] as string[];
    const set = new Set<string>();
    for (const r of state.rows) set.add(r.brand);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [state]);

  const categoryOptions = useMemo(() => {
    if (state.status !== "ready") return [] as string[];
    const set = new Set<string>();
    for (const r of state.rows) set.add(r.category);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [state]);

  const filtered = useMemo(() => {
    if (state.status !== "ready") return [] as FleetPriceRow[];
    let rows = state.rows;
    if (brandFilter) rows = rows.filter((r) => r.brand === brandFilter);
    if (categoryFilter) rows = rows.filter((r) => r.category === categoryFilter);

    const nq = normalizeText(q);
    if (!nq) return rows;

    return rows.filter((r) => {
      const hay = normalizeText([r.brand, r.category, r.vehicle_name, String(r.model_year ?? "")].join(" "));
      return hay.includes(nq);
    });
  }, [state, brandFilter, categoryFilter, q]);

  useEffect(() => {
    setLimit(STEP);
  }, [month, brandFilter, categoryFilter, q]);

  const onImport = useCallback(async () => {
    setImportState({ status: "saving" });
    try {
      const res = await fetch("/api/fleet-prices/import-text", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ month, source: importSource.trim() || null, text: importText }),
      });
      const json = (await res.json().catch(() => null)) as ApiOk<{ summary: unknown }> | ApiErr | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);

      setImportState({ status: "success", summary: (json as ApiOk<{ summary: unknown }>).data?.summary ?? null });
      setImportText("");
      await load();
    } catch (e) {
      setImportState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, [month, importSource, importText, load]);

  const onImportFile = useCallback(async () => {
    if (!importFile) return;
    setImportState({ status: "saving" });
    try {
      const fd = new FormData();
      fd.set("month", month);
      fd.set("source", importSource.trim() || "");
      fd.set("file", importFile);

      const res = await fetch("/api/fleet-prices/import-file", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json().catch(() => null)) as ApiOk<{ summary: unknown }> | ApiErr | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);

      setImportState({ status: "success", summary: (json as ApiOk<{ summary: unknown }>).data?.summary ?? null });
      setImportFile(null);
      await load();
    } catch (e) {
      setImportState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, [importFile, month, importSource, load]);

  const saving = importState.status === "saving";
  const ready = state.status === "ready" ? state : null;
  const visible = filtered.slice(0, limit);
  const anyFilter = Boolean(brandFilter || categoryFilter || q.trim());
  const monthText = month ? monthLabel(month) : "tüm aylar";

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Filo fiyatları</h1>
          <span className={ui.meta}>
            Markaların aylık kurumsal fiyat listeleri · {monthText}
            {ready ? ` · ${ready.rows.length.toLocaleString("tr-TR")} kayıt` : ""}
          </span>
        </div>
        <div className={ui.actions}>
          <label className={f.monthField}>
            Ay
            <input
              type="month"
              className={`${ui.input} ${f.monthInput}`}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              placeholder="2026-02"
            />
          </label>
          <button
            type="button"
            className={`${ui.btn} ${ui.btnSecondary} ${ui.iconBtn}`}
            onClick={() => void load()}
            disabled={state.status === "loading"}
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
          <strong>Filo fiyatları yüklenemedi.</strong> {state.message}
          {isMissingTable(state.message) ? (
            <span className={f.hintLine}>
              Veritabanında fleet_prices tablosu yok: Supabase SQL Editor&apos;da scripts/sql/fleet_prices.sql çalıştırılmalı,
              30-60 sn sonra sayfa yenilenmeli.
            </span>
          ) : null}
        </div>
      ) : null}

      <section className={ui.section} aria-labelledby="fleet-import-title">
        <div className={ui.sectionHead}>
          <h2 id="fleet-import-title" className={ui.h2}>
            İçe aktar
          </h2>
          <span className={ui.sectionSub}>
            {month ? (
              <>
                Liste <strong>{monthLabel(month)}</strong> ayına kaydedilir
              </>
            ) : (
              "Önce yukarıdan ay seçin"
            )}
          </span>
        </div>

        <label className={f.sourceField}>
          Kaynak
          <input
            className={`${ui.input} ${f.sourceInput}`}
            value={importSource}
            onChange={(e) => setImportSource(e.target.value)}
            placeholder="PSA"
          />
        </label>

        <div className={f.importGrid}>
          <div className={f.importCol}>
            <span className={f.colTitle}>Dosyadan</span>
            <div
              className={`${f.drop} ${dragOver ? f.dropActive : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) setImportFile(file);
              }}
            >
              <svg className={f.dropIcon} aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 15V4M7 9l5-5 5 5" />
                <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
              </svg>
              <div className={f.dropText}>
                <span className={f.fileName}>{importFile ? importFile.name : "Dosya seçilmedi"}</span>
                <span className={ui.sub}>
                  {importFile
                    ? `${Math.max(1, Math.round(importFile.size / 1024)).toLocaleString("tr-TR")} KB`
                    : ".xlsx, .xls, .csv, .tsv veya .txt; resim ve PDF henüz okunmuyor"}
                </span>
              </div>
              <div className={f.dropActions}>
                <label className={`${ui.btn} ${ui.btnSecondary} ${f.fileLabel}`}>
                  {importFile ? "Başka dosya seç" : "Dosya seç"}
                  <input
                    type="file"
                    className={f.srOnly}
                    accept=".xlsx,.xls,.csv,.tsv,.txt"
                    onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button
                  className={`${ui.btn} ${ui.btnPrimary}`}
                  type="button"
                  onClick={() => void onImportFile()}
                  disabled={saving || !importFile}
                  title="Excel/CSV/TSV dosyasını yükleyip içeri aktarır."
                >
                  {saving ? "Yükleniyor…" : "Dosyayı kaydet"}
                </button>
              </div>
            </div>
          </div>

          <div className={f.importCol}>
            <label className={ui.fieldLabel}>
              <span className={f.colTitle}>Kopyala-yapıştır</span>
              <textarea
                className={`${ui.textarea} ${f.paste}`}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={6}
                placeholder={`Örnek:\nMARKA\tELEKTRIKLI ARACLAR\tMODEL YILI\tSUBAT FILO FIYATI\tSUBAT FILO PESIN FIYATI\nCITROEN\tYeni e-C3 max 83 Kw\t2025\t1.450.000\t1.363.000`}
              />
            </label>
            <div className={f.pasteFoot}>
              <span className={ui.sub}>Sütunlar: Marka | Araç | Model yılı | Filo fiyatı | Peşin fiyatı</span>
              <button
                className={`${ui.btn} ${ui.btnPrimary}`}
                type="button"
                onClick={() => void onImport()}
                disabled={saving || !importText.trim()}
              >
                {saving ? "Kaydediliyor…" : "Yapıştırılanı kaydet"}
              </button>
            </div>
          </div>
        </div>

        <p className={ui.note}>
          Excel&apos;den tabloyu seçip kopyalayabilirsiniz; başlık satırı varsa kendiliğinden tanınır. Aynı ay, marka, kategori,
          araç ve model yılı için tekrar yüklenen fiyat eskisinin yerine geçer.
        </p>

        {importState.status === "error" ? (
          <p className={ui.errorText} role="alert">
            Hata: {importState.message}
          </p>
        ) : null}
        {importState.status === "success" ? <ImportResult summary={importState.summary} /> : null}
      </section>

      {state.status === "loading" || state.status === "idle" ? <p className={ui.note}>Yükleniyor…</p> : null}

      {ready ? (
        <>
          <div className={f.filters}>
            <label className={f.inlineField}>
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
            <label className={ui.search}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={ui.muted}>
                <circle cx="8" cy="8" r="5.5" />
                <path d="M12.5 12.5L16 16" />
              </svg>
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Marka, araç, model yılı ara"
                aria-label="Filo fiyatlarında ara"
              />
            </label>
          </div>

          {categoryOptions.length > 1 || categoryFilter ? (
            <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Kategori">
              {["", ...categoryOptions].map((c) => (
                <button
                  key={c || "all"}
                  type="button"
                  className={ui.chip}
                  aria-pressed={categoryFilter === c}
                  onClick={() => setCategoryFilter(c)}
                >
                  {c || "Tümü"}
                </button>
              ))}
            </div>
          ) : null}

          <div className={ui.countLine}>
            <span>
              {filtered.length.toLocaleString("tr-TR")} kayıt
              {anyFilter ? ` (toplam ${ready.rows.length.toLocaleString("tr-TR")})` : ""}
            </span>
            {anyFilter ? (
              <button
                type="button"
                className={ui.linkBtn}
                onClick={() => {
                  setBrandFilter("");
                  setCategoryFilter("");
                  setQ("");
                }}
              >
                Filtreleri temizle
              </button>
            ) : null}
          </div>

          <div className={ui.tableWrap}>
            <table className={ui.tableFluid}>
              <thead>
                <tr>
                  <th scope="col">Marka</th>
                  <th scope="col">Kategori</th>
                  <th scope="col">Araç</th>
                  <th scope="col">Model yılı</th>
                  <th scope="col" className={ui.right}>
                    Filo fiyatı
                  </th>
                  <th scope="col" className={ui.right}>
                    Peşin fiyatı
                  </th>
                  <th scope="col">Kaynak</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id}>
                    <td className={`${ui.strong} ${f.nowrap}`}>{r.brand}</td>
                    <td className={`${ui.text2} ${f.nowrap}`}>{r.category}</td>
                    <td className={f.vehicleCell}>{r.vehicle_name}</td>
                    <td className={ui.num}>{r.model_year ?? "—"}</td>
                    <td className={`${ui.right} ${f.price}`}>{formatTry(r.fleet_price_try)}</td>
                    <td className={`${ui.right} ${ui.num} ${f.nowrap}`}>{formatTry(r.cash_price_try)}</td>
                    <td className={ui.text2}>{r.source || "—"}</td>
                  </tr>
                ))}
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={ui.muted}>
                      {ready.rows.length
                        ? "Sonuç bulunamadı."
                        : `${monthText[0].toLocaleUpperCase("tr-TR")}${monthText.slice(1)} için kayıt yok. Yukarıdan liste yükleyebilirsiniz.`}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {visible.map((r) => (
              <div key={r.id} className={f.fCard}>
                <div className={ui.cellStack}>
                  <span className={ui.sub}>
                    {[r.brand, r.category].filter(Boolean).join(" · ")}
                  </span>
                  <span className={f.fName}>{r.vehicle_name}</span>
                </div>
                <div className={ui.vPriceRow}>
                  <div className={ui.cellStack}>
                    <span className={ui.label}>Filo fiyatı</span>
                    <span className={ui.big}>{formatTry(r.fleet_price_try)}</span>
                  </div>
                  <div className={ui.cellStackRight}>
                    <span className={ui.label}>Peşin fiyatı</span>
                    <span className={`${ui.num} ${ui.semibold}`}>{formatTry(r.cash_price_try)}</span>
                  </div>
                </div>
                <div className={ui.vMeta}>
                  <span>Model yılı {r.model_year ?? "—"}</span>
                  <span>{r.source || ""}</span>
                </div>
              </div>
            ))}
            {filtered.length === 0 ? (
              <div className={ui.empty}>{ready.rows.length ? "Sonuç bulunamadı." : "Bu ay için kayıt yok."}</div>
            ) : null}
          </div>

          {filtered.length > visible.length ? (
            <div className={ui.more}>
              <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => setLimit((n) => n + STEP)}>
                {Math.min(STEP, filtered.length - visible.length)} kayıt daha göster (kalan{" "}
                {(filtered.length - visible.length).toLocaleString("tr-TR")})
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      <details className={`${ui.debug} ${ui.onlyDesktop}`}>
        <summary>Hata ayıklama: ham JSON</summary>
        <div className={f.debugBody}>
          <h3 className={ui.h3}>Filo fiyatları (ham)</h3>
          <ApiJsonPreview endpoint="/api/fleet-prices?limit=50" />
        </div>
      </details>
    </main>
  );
}
