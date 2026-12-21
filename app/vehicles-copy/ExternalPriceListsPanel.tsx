"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ApiJsonPreview } from "@/app/_components/ApiJsonPreview";
import ui from "@/app/_components/panelUi.module.css";

import x from "./externalLists.module.css";

type Source = {
  id: string;
  brand: string;
  label: string;
  url: string;
  type: "html" | "pdf";
  note?: string;
};

type Item = {
  label: string;
  priceText: string;
  priceTry: number;
  currency: "TRY";
  otvPct: number | null;
};

/** Tabloda bir seferde gösterilen en fazla satır (önceki sınır). */
const MAX_ROWS = 400;

function formatIsoDateTr(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const s = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "-";
  return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
}

function normalizeUpperTr(value: string): string {
  return value
    .toLocaleUpperCase("tr-TR")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function guessFuelType(label: string): string {
  const t = normalizeUpperTr(label);
  if (/(ELEKTRIK|EV)\b/.test(t)) return "Elektrik";
  if (/HYBRID|HIBRIT/.test(t)) return "Hibrit";
  if (/DIZEL|DIESEL/.test(t)) return "Dizel";
  if (/BENZIN|BENZINLI|PETROL/.test(t)) return "Benzin";
  return "-";
}

function guessTransmission(label: string): string {
  const t = normalizeUpperTr(label);
  if (/MANUEL/.test(t)) return "Manuel";
  if (/(E-?CVT|CVT)\b/.test(t)) return "CVT";
  if (/DCT/.test(t)) return "DCT";
  if (/(OTOMATIK|AUTO|AT)\b/.test(t)) return "Otomatik";
  return "-";
}

function guessEngineCc(label: string): string {
  const t = normalizeUpperTr(label);

  // Patterns: "1598 cc" / "1600CC"
  const ccMatch = /(\d{3,4})\s*CC\b/.exec(t);
  if (ccMatch) return ccMatch[1];

  // Pattern: "1.6" or "1,6" liters -> 1600 cc (heuristic)
  const lMatch = /\b(\d)\s*[\.,]\s*(\d)\b/.exec(t);
  if (lMatch) {
    const liters = Number(`${lMatch[1]}.${lMatch[2]}`);
    if (Number.isFinite(liters) && liters >= 0.8 && liters <= 8) {
      return String(Math.round(liters * 1000));
    }
  }

  return "-";
}

function formatTry(n: unknown): string {
  const num = typeof n === "number" ? n : typeof n === "string" ? Number(n) : NaN;
  if (!Number.isFinite(num)) return "—";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(num))} ₺`;
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 bayt";
  if (n < 1024) return `${n.toLocaleString("tr-TR")} bayt`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024).toLocaleString("tr-TR")} KB`;
  return `${(n / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function dashToEm(value: string): string {
  return value === "-" ? "—" : value;
}

export function ExternalPriceListsPanel() {
  const [sourcesState, setSourcesState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; sources: Source[] }
  >({ status: "loading" });

  const [sourceId, setSourceId] = useState<string>("");
  const [query, setQuery] = useState("");
  const [loadState, setLoadState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
        status: "success";
        source: Source;
        items: Item[];
        bytes: number;
        itemCount: number;
        contentType: string;
        fetchedAt: string;
      }
  >({ status: "idle" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/external-price-lists", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as
          | { ok: true; sources: Source[] }
          | { ok: false; error: string }
          | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (json.ok === false) throw new Error(json.error);
        if (cancelled) return;
        const sources = json.sources ?? [];
        setSourcesState({ status: "success", sources });
        if (!sourceId && sources.length) setSourceId(sources[0].id);
      } catch (e) {
        if (cancelled) return;
        setSourcesState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sourceId]);

  const selectedSource = useMemo(() => {
    if (sourcesState.status !== "success") return null;
    return sourcesState.sources.find((s) => s.id === sourceId) ?? null;
  }, [sourcesState, sourceId]);

  async function onFetch() {
    if (!sourceId) return;
    setLoadState({ status: "loading" });
    try {
      const res = await fetch(`/api/external-price-lists/${encodeURIComponent(sourceId)}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as
        | {
            ok: true;
            source: Source;
            items: Item[];
            bytes: number;
            itemCount: number;
            contentType: string;
            fetchedAt?: string;
          }
        | { ok: false; error: string; source?: Source }
        | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);
      setLoadState({
        status: "success",
        source: json.source,
        items: json.items ?? [],
        bytes: json.bytes ?? 0,
        itemCount: json.itemCount ?? (json.items?.length ?? 0),
        contentType: json.contentType ?? "",
        fetchedAt: typeof json.fetchedAt === "string" && json.fetchedAt ? json.fetchedAt : new Date().toISOString(),
      });
      setQuery("");
    } catch (e) {
      setLoadState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }

  const result = loadState.status === "success" ? loadState : null;

  /** Arama yalnızca çekilmiş satırları süzer. */
  const filtered = useMemo(() => {
    if (!result) return [] as Item[];
    const q = normalizeUpperTr(query);
    if (!q) return result.items;
    return result.items.filter((it) => normalizeUpperTr(it.label).includes(q));
  }, [result, query]);

  const visible = filtered.slice(0, MAX_ROWS);
  const sourceCount = sourcesState.status === "success" ? sourcesState.sources.length : null;

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <div className={x.titleRow}>
            <h1 className={ui.h1}>Resmî marka listeleri</h1>
            <span className={`${ui.badge} ${ui.badgeOutline}`}>Deneme</span>
          </div>
          <span className={ui.meta}>
            Marka sitelerindeki fiyat listeleri, ikinci kaynak olarak
            {sourceCount != null ? ` · ${sourceCount} kaynak` : ""} · yalnızca test, veritabanına yazılmaz
          </span>
        </div>
        <div className={ui.actions}>
          <Link href="/vehicles" className={`${ui.btn} ${ui.btnSecondary}`}>
            Liste fiyatları
          </Link>
        </div>
      </div>

      <section className={ui.section} aria-labelledby="ext-source-title">
        <div className={ui.sectionHead}>
          <h2 id="ext-source-title" className={ui.h2}>
            Marka bağlantısından fiyat çek
          </h2>
          {selectedSource ? (
            <span className={`${ui.badge} ${selectedSource.type === "pdf" ? ui.badgeWarn : ui.badgeInfo}`}>
              {selectedSource.type === "pdf" ? "PDF" : "HTML"}
            </span>
          ) : null}
        </div>

        {sourcesState.status === "loading" ? <p className={ui.note}>Kaynaklar yükleniyor…</p> : null}
        {sourcesState.status === "error" ? (
          <div className={ui.warnBox} role="alert">
            <strong>Kaynaklar yüklenemedi.</strong> {sourcesState.message}
          </div>
        ) : null}

        {sourcesState.status === "success" ? (
          <div className={x.picker}>
            <label className={`${ui.field} ${x.sourceField}`}>
              Kaynak
              <select
                className={`${ui.select} ${x.sourceSelect}`}
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
              >
                {sourcesState.sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.brand} — {s.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`${ui.btn} ${ui.btnPrimary}`}
              onClick={() => void onFetch()}
              disabled={loadState.status === "loading" || !sourceId}
            >
              {loadState.status === "loading" ? "Çekiliyor…" : "Fiyatları çek"}
            </button>
          </div>
        ) : null}

        {selectedSource ? (
          <div className={x.sourceMeta}>
            <a href={selectedSource.url} target="_blank" rel="noreferrer" className={x.extLink} title={selectedSource.url}>
              Kaynağı aç
              <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 3h4v4M13 3L7 9M11 9.5V13H3V5h3.5" />
              </svg>
            </a>
            <span className={x.url}>{hostOf(selectedSource.url)}</span>
          </div>
        ) : null}

        {selectedSource?.note ? <p className={ui.note}>{selectedSource.note}</p> : null}

        {loadState.status === "error" ? (
          <p className={ui.errorText} role="alert">
            Hata: {loadState.message}
          </p>
        ) : null}
      </section>

      {result ? (
        <>
          <div className={ui.kpis}>
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>Bulunan fiyat</span>
              <span className={ui.kpiValue}>{result.itemCount.toLocaleString("tr-TR")}</span>
              <span className={ui.kpiHint}>
                {result.source?.brand} — {result.source?.label}
              </span>
            </div>
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>Güncelleme tarihi</span>
              <span className={ui.kpiValue}>{formatIsoDateTr(result.fetchedAt)}</span>
              <span className={ui.kpiHint}>Kaynaktan çekildiği gün</span>
            </div>
            <div className={ui.kpi}>
              <span className={ui.kpiLabel}>Okunan dosya</span>
              <span className={ui.kpiValue}>{formatBytes(result.bytes)}</span>
              <span className={ui.kpiHint}>
                Content-Type: {result.contentType || "-"} · {new Intl.NumberFormat("tr-TR").format(result.bytes)} bayt
              </span>
            </div>
          </div>

          {result.items.length ? (
            <div className={ui.toolbar}>
              <label className={ui.search}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={ui.muted}>
                  <circle cx="8" cy="8" r="5.5" />
                  <path d="M12.5 12.5L16 16" />
                </svg>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Model, paket, motor ara"
                  aria-label="Çekilen fiyatlarda ara"
                />
              </label>
            </div>
          ) : null}

          <div className={ui.countLine}>
            <span>
              {filtered.length.toLocaleString("tr-TR")} fiyat
              {query.trim() ? ` (toplam ${result.items.length.toLocaleString("tr-TR")})` : ""}
            </span>
            {query.trim() ? (
              <button type="button" className={ui.linkBtn} onClick={() => setQuery("")}>
                Aramayı temizle
              </button>
            ) : null}
          </div>

          <div className={ui.tableWrap}>
            <table className={ui.tableFluid}>
              <thead>
                <tr>
                  <th scope="col">Araç</th>
                  <th scope="col">Motor hacmi (cc)</th>
                  <th scope="col">Vites</th>
                  <th scope="col">Yakıt</th>
                  <th scope="col" className={ui.right}>
                    ÖTV
                  </th>
                  <th scope="col" className={ui.right}>
                    Liste fiyatı
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((it, i) => (
                  <tr key={`${it.label}|${it.priceTry}|${i}`}>
                    <td className={x.vehicleCell} title={it.label}>
                      {it.label}
                    </td>
                    <td className={`${ui.num} ${ui.text2}`}>{dashToEm(guessEngineCc(it.label))}</td>
                    <td className={`${ui.text2} ${x.nowrap}`}>{dashToEm(guessTransmission(it.label))}</td>
                    <td className={`${ui.text2} ${x.nowrap}`}>{dashToEm(guessFuelType(it.label))}</td>
                    <td className={`${ui.right} ${ui.num} ${ui.strong}`}>
                      {typeof it.otvPct === "number" ? `%${it.otvPct}` : "—"}
                    </td>
                    <td className={`${ui.right} ${x.price}`}>{formatTry(it.priceTry)}</td>
                  </tr>
                ))}
                {!filtered.length ? (
                  <tr>
                    <td colSpan={6} className={ui.muted}>
                      {result.items.length
                        ? "Aramayla eşleşen fiyat yok."
                        : "Bu kaynaktan fiyat bulunamadı. (Sayfa dinamik olabilir veya özel parser gerekebilir.)"}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {visible.map((it, i) => (
              <div key={`${it.label}|${it.priceTry}|${i}`} className={x.eCard}>
                <span className={x.eName}>{it.label}</span>
                <div className={ui.vPriceRow}>
                  <div className={ui.cellStack}>
                    <span className={ui.label}>Liste fiyatı</span>
                    <span className={ui.big}>{formatTry(it.priceTry)}</span>
                  </div>
                  <div className={ui.cellStackRight}>
                    <span className={ui.label}>ÖTV</span>
                    <span className={ui.big}>{typeof it.otvPct === "number" ? `%${it.otvPct}` : "—"}</span>
                  </div>
                </div>
                <div className={ui.vMeta}>
                  <span>
                    {[guessEngineCc(it.label) !== "-" ? `${guessEngineCc(it.label)} cc` : "", guessTransmission(it.label), guessFuelType(it.label)]
                      .filter((v) => v && v !== "-")
                      .join(" · ") || "—"}
                  </span>
                </div>
              </div>
            ))}
            {!filtered.length ? (
              <div className={ui.empty}>
                {result.items.length
                  ? "Aramayla eşleşen fiyat yok."
                  : "Bu kaynaktan fiyat bulunamadı. (Sayfa dinamik olabilir veya özel parser gerekebilir.)"}
              </div>
            ) : null}
          </div>

          {filtered.length > MAX_ROWS ? (
            <p className={ui.note}>Not: Sayfa hızı için ilk {MAX_ROWS} satır gösteriliyor.</p>
          ) : null}

          <p className={ui.note}>
            Motor hacmi, vites ve yakıt, araç adından tahmin edilir; kesin bilgi için kaynağa bakın.
          </p>
        </>
      ) : loadState.status === "idle" && sourcesState.status === "success" ? (
        <div className={ui.empty}>Bir kaynak seçip &quot;Fiyatları çek&quot; ile listeyi getirin.</div>
      ) : null}

      <details className={`${ui.debug} ${ui.onlyDesktop}`}>
        <summary>Hata ayıklama: ham JSON</summary>
        <div className={x.debugBody}>
          <h3 className={ui.h3}>Kaynaklar</h3>
          <ApiJsonPreview endpoint="/api/external-price-lists" />
        </div>
      </details>
    </main>
  );
}
