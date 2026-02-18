"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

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

function monthKeyNow(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatTry(value: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(value))}₺`;
}

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function FleetPricesPanel() {
  const [month, setMonth] = useState(() => monthKeyNow());
  const [brandFilter, setBrandFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [q, setQ] = useState("");

  const [state, setState] = useState<
    | { status: "idle" | "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; rows: FleetPriceRow[] }
  >({ status: "idle" });

  const [importText, setImportText] = useState("");
  const [importSource, setImportSource] = useState("PSA");
  const [importFile, setImportFile] = useState<File | null>(null);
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

  return (
    <section style={{ marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 16, letterSpacing: "-0.01em" }}>Aylık Filo Listeleri</h2>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ color: "#6b7280", fontSize: 13 }}>Ay</span>
            <input
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              placeholder="2026-02"
              style={{
                border: "1px solid rgba(0,0,0,0.15)",
                borderRadius: 10,
                padding: "8px 10px",
                font: "inherit",
                width: 110,
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => void load()}
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: "#fff",
              borderRadius: 10,
              padding: "8px 10px",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            Yenile
          </button>
        </div>
      </div>

      <div style={{ marginTop: 10, display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
        <div style={{ border: "1px solid rgba(0,0,0,0.12)", borderRadius: 12, padding: 12, background: "#fff" }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>Toplu Ekle (Kopyala/Yapıştır)</h3>
          <p style={{ margin: "0 0 8px", color: "#6b7280", fontSize: 12.5 }}>
            Excel’den tabloyu seçip kopyalayabilirsiniz. Başlık satırı varsa otomatik tanır. Sütunlar: Marka | Araç | Model Yılı | Filo Fiyatı | Peşin Fiyatı
          </p>

          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ color: "#6b7280", fontSize: 13 }}>Dosya</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <button
              type="button"
              onClick={() => void onImportFile()}
              disabled={importState.status === "saving" || !importFile}
              style={{
                border: "1px solid rgba(0,0,0,0.15)",
                background: importState.status === "saving" ? "#e5e7eb" : "#111827",
                color: importState.status === "saving" ? "#111827" : "#fff",
                borderRadius: 10,
                padding: "8px 10px",
                cursor: importState.status === "saving" ? "not-allowed" : "pointer",
                font: "inherit",
              }}
              title="Excel/CSV/TSV dosyasını yükleyip içeri aktarır."
            >
              {importState.status === "saving" ? "Yükleniyor…" : "Dosyayı Kaydet"}
            </button>
            <span style={{ color: "#6b7280", fontSize: 12.5 }}>
              (Resim/PDF için OCR daha sonra eklenebilir.)
            </span>
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ color: "#6b7280", fontSize: 13 }}>Kaynak</span>
              <input
                value={importSource}
                onChange={(e) => setImportSource(e.target.value)}
                placeholder="PSA"
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "8px 10px",
                  font: "inherit",
                  width: 160,
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void onImport()}
              disabled={importState.status === "saving" || !importText.trim()}
              style={{
                border: "1px solid rgba(0,0,0,0.15)",
                background: importState.status === "saving" ? "#e5e7eb" : "#111827",
                color: importState.status === "saving" ? "#111827" : "#fff",
                borderRadius: 10,
                padding: "8px 10px",
                cursor: importState.status === "saving" ? "not-allowed" : "pointer",
                font: "inherit",
              }}
            >
              {importState.status === "saving" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={10}
            placeholder={`Örnek:\nMARKA\tELEKTRIKLI ARACLAR\tMODEL YILI\tSUBAT FILO FIYATI\tSUBAT FILO PESIN FIYATI\nCITROEN\tYeni e-C3 max 83 Kw\t2025\t1.450.000\t1.363.000`}
            style={{
              width: "100%",
              border: "1px solid rgba(0,0,0,0.15)",
              borderRadius: 10,
              padding: 10,
              font: "inherit",
              resize: "vertical",
            }}
          />

          {importState.status === "error" ? (
            <p style={{ marginTop: 8, color: "#b91c1c" }}>Hata: {importState.message}</p>
          ) : null}
          {importState.status === "success" ? (
            <p style={{ marginTop: 8, color: "#065f46" }}>
              Kaydedildi. {importState.summary ? `Özet: ${JSON.stringify(importState.summary)}` : ""}
            </p>
          ) : null}
        </div>

        <div style={{ border: "1px solid rgba(0,0,0,0.12)", borderRadius: 12, padding: 12, background: "#fff" }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>Filtreler</h3>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              style={{ border: "1px solid rgba(0,0,0,0.15)", borderRadius: 10, padding: "9px 11px", background: "#fff" }}
            >
              <option value="">Tüm Markalar</option>
              {brandOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{ border: "1px solid rgba(0,0,0,0.15)", borderRadius: 10, padding: "9px 11px", background: "#fff" }}
            >
              <option value="">Tüm Kategoriler</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ara: marka / araç"
              style={{
                flex: "1 1 260px",
                minWidth: 220,
                border: "1px solid rgba(0,0,0,0.15)",
                borderRadius: 10,
                padding: "9px 11px",
                font: "inherit",
              }}
            />
          </div>

          <div style={{ marginTop: 10, color: "#6b7280", fontSize: 12.5 }}>
            {state.status === "ready" ? `${filtered.length} kayıt` : null}
          </div>
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        {state.status === "loading" ? <p>Yükleniyor…</p> : null}
        {state.status === "error" ? <p style={{ color: "#b91c1c" }}>{state.message}</p> : null}

        {state.status === "ready" ? (
          <div style={{ border: "1px solid rgba(0,0,0,0.12)", borderRadius: 12, background: "var(--surface)", overflow: "auto", maxHeight: "72vh" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
              <thead style={{ position: "sticky", top: 0, background: "#fff", zIndex: 2 }}>
                <tr>
                  {[
                    "Marka",
                    "Kategori",
                    "Araç",
                    "Model Yılı",
                    "Filo Fiyatı",
                    "Peşin Fiyatı",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        textAlign: "left",
                        fontWeight: 650,
                        padding: "10px 12px",
                        borderBottom: "1px solid rgba(0,0,0,0.08)",
                        whiteSpace: "nowrap",
                        fontSize: 12.5,
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid rgba(0,0,0,0.08)" }}>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{r.brand}</td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", color: "#374151" }}>{r.category}</td>
                    <td style={{ padding: "10px 12px", minWidth: 360 }}>{r.vehicle_name}</td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{r.model_year ?? "-"}</td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{formatTry(r.fleet_price_try)}</td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{formatTry(r.cash_price_try)}</td>
                  </tr>
                ))}
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}>
                      Sonuç bulunamadı.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  );
}
