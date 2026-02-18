"use client";

import { useEffect, useMemo, useState } from "react";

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
  if (!Number.isFinite(num)) return "-";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(num))}₺`;
}

export function ExternalPriceListsPanel() {
  const [sourcesState, setSourcesState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; sources: Source[] }
  >({ status: "loading" });

  const [sourceId, setSourceId] = useState<string>("");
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
    } catch (e) {
      setLoadState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }

  return (
    <section style={{ marginTop: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ margin: 0, fontSize: 16, letterSpacing: "-0.01em" }}>Marka Linklerinden Fiyat Çek</h2>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {sourcesState.status === "success" ? (
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              style={{
                border: "1px solid rgba(0,0,0,0.15)",
                borderRadius: 10,
                padding: "9px 11px",
                fontSize: 13.5,
                background: "#fff",
                minWidth: 320,
              }}
            >
              {sourcesState.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.brand} — {s.label}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => void onFetch()}
            disabled={sourcesState.status !== "success" || loadState.status === "loading" || !sourceId}
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: loadState.status === "loading" ? "#e5e7eb" : "#111827",
              color: loadState.status === "loading" ? "#111827" : "#fff",
              borderRadius: 10,
              padding: "9px 11px",
              cursor: loadState.status === "loading" ? "not-allowed" : "pointer",
              font: "inherit",
              whiteSpace: "nowrap",
            }}
          >
            Çek
          </button>

          {selectedSource ? (
            <a
              href={selectedSource.url}
              target="_blank"
              rel="noreferrer"
              style={{ color: "rgba(17,24,39,0.75)", fontSize: 13.5 }}
              title={selectedSource.url}
            >
              Kaynağı aç
            </a>
          ) : null}
        </div>
      </div>

      {sourcesState.status === "loading" ? <p style={{ marginTop: 10 }}>Kaynaklar yükleniyor…</p> : null}
      {sourcesState.status === "error" ? (
        <p style={{ marginTop: 10, color: "#b91c1c" }}>Kaynaklar hata: {sourcesState.message}</p>
      ) : null}

      {selectedSource?.note ? (
        <p style={{ marginTop: 8, color: "rgba(17,24,39,0.65)", fontSize: 13 }}>{selectedSource.note}</p>
      ) : null}

      {loadState.status === "error" ? <p style={{ marginTop: 10, color: "#b91c1c" }}>Hata: {loadState.message}</p> : null}

      {loadState.status === "success" ? (
        <div style={{ marginTop: 12 }}>
          <div style={{ color: "rgba(17,24,39,0.7)", fontSize: 13 }}>
            <div>Content-Type: {loadState.contentType || "-"}</div>
            <div>Byte: {new Intl.NumberFormat("tr-TR").format(loadState.bytes)}</div>
            <div>Bulunan fiyat: {new Intl.NumberFormat("tr-TR").format(loadState.itemCount)}</div>
            <div>Güncelleme Tarihi: {formatIsoDateTr(loadState.fetchedAt)}</div>
          </div>

          <div
            style={{
              marginTop: 10,
              border: "1px solid rgba(0,0,0,0.12)",
              borderRadius: 12,
              background: "var(--surface)",
              overflow: "auto",
              maxHeight: "60vh",
            }}
          >
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 1340 }}>
              <thead>
                <tr>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Görsel
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Araç
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Motor Hacmi (cc)
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Vites Tipi
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Yakıt Tipi
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "right",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    ÖTV
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "right",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Liste Fiyatı
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 2,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Güncelleme Tarihi
                  </th>
                </tr>
              </thead>
              <tbody>
                {loadState.items.length ? (
                  loadState.items.slice(0, 400).map((x, i) => (
                    <tr key={`${x.label}|${x.priceTry}|${i}`}>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", width: 92 }}>
                        <div
                          style={{
                            width: 44,
                            height: 32,
                            borderRadius: 8,
                            background: "rgba(17,24,39,0.06)",
                            border: "1px solid rgba(0,0,0,0.08)",
                          }}
                          title="Harici kaynaklarda görsel yok"
                        />
                      </td>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", minWidth: 360 }} title={x.label}>
                        {x.label}
                      </td>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", whiteSpace: "nowrap" }}>
                        {guessEngineCc(x.label)}
                      </td>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", whiteSpace: "nowrap" }}>
                        {guessTransmission(x.label)}
                      </td>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", whiteSpace: "nowrap" }}>
                        {guessFuelType(x.label)}
                      </td>
                      <td
                        style={{
                          padding: "10px 12px",
                          borderBottom: "1px solid rgba(0,0,0,0.06)",
                          textAlign: "right",
                          whiteSpace: "nowrap",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {typeof x.otvPct === "number" ? `%${x.otvPct}` : "-"}
                      </td>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right", whiteSpace: "nowrap" }}>
                        {formatTry(x.priceTry)}
                      </td>
                      <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", whiteSpace: "nowrap", color: "rgba(17,24,39,0.7)" }}>
                        {formatIsoDateTr(loadState.fetchedAt)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={8} style={{ padding: "12px", color: "#6b7280" }}>
                      Bu kaynaktan fiyat bulunamadı. (Sayfa dinamik olabilir veya özel parser gerekebilir.)
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {loadState.items.length > 400 ? (
            <p style={{ marginTop: 8, color: "rgba(17,24,39,0.65)", fontSize: 13 }}>
              Not: UI performansı için ilk 400 satır gösteriliyor.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
