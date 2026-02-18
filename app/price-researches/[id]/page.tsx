"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import { brandKey, normalizeForCompare } from "@/lib/text/normalize";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";

type ApiErr = { ok: false; error: string };

type DetailOk = {
  ok: true;
  research: Record<string, unknown>;
  customer: Record<string, unknown> | null;
  vehicle: Record<string, unknown> | null;
  quotes: Array<Record<string, unknown>>;
  dealers: Array<Record<string, unknown>>;
  locked: boolean;
};

type DetailApi = DetailOk | ApiErr;

type DealersApi = { ok: true; data: Array<Record<string, unknown>> } | ApiErr;

type ConvertApi =
  | { ok: true; offerId: string; offerNo: string; warning?: string }
  | ApiErr;

type QuoteRow = {
  dealer_id: string;
  cash_price: string;
  credit_price: string;
  credit_amount: string;
  credit_term_months: string;
  credit_interest_rate: string;
  note: string;
  is_selected: boolean;
};

type SearchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success" }
  | { status: "error"; message: string };

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTryCurrencyInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)}₺`;
}

function parseTryCurrencyInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function formatPercentInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  const clamped = Math.max(0, Math.min(100, Math.trunc(n)));
  return `%${clamped}`;
}

function parsePercentInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function customerLabel(customer: unknown, fallbackId: string): string {
  const company = getString(customer, "company_name") || getString(customer, "customer_name") || getString(customer, "title");
  if (company) return company;
  const first = getString(customer, "first_name");
  const last = getString(customer, "last_name");
  const full = [first, last].filter(Boolean).join(" ").trim();
  return full || fallbackId || "-";
}

function vehicleLabel(vehicle: unknown, fallbackId: string): string {
  const parts = [getString(vehicle, "brand"), getString(vehicle, "model"), getString(vehicle, "package_name")].filter(Boolean);
  return parts.join(" ") || fallbackId || "-";
}

function normalizeBrand(value: string): string {
  return brandKey(value);
}

function vehicleOptionLabel(v: unknown): string {
  const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name")].filter(Boolean);
  const base = parts.join(" ").trim();
  const year = getString(v, "year");
  return [base, year].filter(Boolean).join(" · ") || getString(v, "id") || "Araç";
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export default function Page() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: DetailOk }
  >({ status: "loading" });

  const [dealersAll, setDealersAll] = useState<Array<Record<string, unknown>>>([]);

  const [vehiclesAll, setVehiclesAll] = useState<Array<Record<string, unknown>>>([]);
  const [vehicleBrand, setVehicleBrand] = useState<string>("");

  const [headerCustomerId, setHeaderCustomerId] = useState<string>("");
  const [headerVehicleId, setHeaderVehicleId] = useState<string>("");
  const [headerSelectedCustomer, setHeaderSelectedCustomer] = useState<Record<string, unknown> | null>(null);
  const [headerSelectedVehicle, setHeaderSelectedVehicle] = useState<Record<string, unknown> | null>(null);

  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerQueryDebounced, setCustomerQueryDebounced] = useState("");
  const [customerSearchState, setCustomerSearchState] = useState<SearchState>({ status: "idle" });
  const [customerResults, setCustomerResults] = useState<Array<Record<string, unknown>>>([]);

  const [headerNote, setHeaderNote] = useState("");
  const [headerReference, setHeaderReference] = useState("");
  const [headerVehicleCount, setHeaderVehicleCount] = useState("1");
  const [headerStatus, setHeaderStatus] = useState("draft");

  const [rows, setRows] = useState<QuoteRow[]>([]);

  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<string | null>(null);
  const [saveAllBusy, setSaveAllBusy] = useState(false);

  const [convertState, setConvertState] = useState<
    | { status: "idle" }
    | { status: "converting" }
    | { status: "done"; offerId: string; offerNo: string; warning?: string }
    | { status: "error"; message: string }
  >({ status: "idle" });

  async function fetchDetail() {
    setState({ status: "loading" });
    const res = await fetch(`/api/price-researches/${id}`, { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as DetailApi | null;
    if (!json) throw new Error("Invalid response");
    if (json.ok === false) throw new Error(json.error);
    setState({ status: "success", data: json });

    setHeaderCustomerId(getString(json.research, "customer_id"));
    setHeaderVehicleId(getString(json.research, "vehicle_id"));
    setHeaderSelectedCustomer(json.customer ?? null);
    setHeaderSelectedVehicle(json.vehicle ?? null);

    const vehicleBrandFromDetail = normalizeBrand(getString(json.vehicle, "brand"));
    setVehicleBrand(vehicleBrandFromDetail);

    setHeaderNote(getString(json.research, "note"));
    const ref = (json.research as any).reference_price;
    setHeaderReference(typeof ref === "number" ? formatTryCurrencyInput(String(ref)) : "");
    const vc = (json.research as any).vehicle_count;
    setHeaderVehicleCount(typeof vc === "number" ? String(vc) : "1");
    setHeaderStatus(getString(json.research, "status") || "draft");

    const nextRows = (json.quotes ?? []).map((q) => {
      const cash = (q as any).cash_price;
      const credit = (q as any).credit_price;
      const ca = (q as any).credit_amount;
      const term = (q as any).credit_term_months;
      const rate = (q as any).credit_interest_rate;
      return {
        dealer_id: getString(q, "dealer_id"),
        cash_price: typeof cash === "number" ? formatTryCurrencyInput(String(cash)) : "",
        credit_price: typeof credit === "number" ? formatTryCurrencyInput(String(credit)) : "",
        credit_amount: typeof ca === "number" ? formatTryCurrencyInput(String(ca)) : "",
        credit_term_months: typeof term === "number" ? String(term) : "",
        credit_interest_rate: typeof rate === "number" ? formatPercentInput(String(rate)) : "",
        note: getString(q, "note"),
        is_selected: Boolean((q as any).is_selected),
      } satisfies QuoteRow;
    });

    setRows(nextRows.length ? nextRows : [{
      dealer_id: "",
      cash_price: "",
      credit_price: "",
      credit_amount: "600.000₺",
      credit_term_months: "60",
      credit_interest_rate: "%15",
      note: "",
      is_selected: false,
    }]);
  }

  async function fetchDealers() {
    const res = await fetch("/api/dealers?limit=500", { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as DealersApi | null;
    if (json?.ok === true) setDealersAll(json.data ?? []);
  }

  async function fetchVehicles() {
    // Vehicles are paged; fetch all pages.
    const all: Array<Record<string, unknown>> = [];
    let nextOffset: number | null = 0;
    let guard = 0;

    while (nextOffset !== null) {
      guard += 1;
      if (guard > 200) break;
      const r = await fetch(`/api/vehicles?limit=500&offset=${nextOffset}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as
        | { ok: true; data: Array<Record<string, unknown>>; nextOffset: number | null }
        | { ok: false; error: string }
        | null;
      if (!j) throw new Error("Araç listesi: geçersiz yanıt");
      if (j.ok === false) throw new Error(j.error);
      all.push(...(j.data ?? []));
      nextOffset = j.nextOffset ?? null;
    }

    const sorted = [...all].sort((a, b) =>
      normalizeForCompare(vehicleOptionLabel(a)).localeCompare(normalizeForCompare(vehicleOptionLabel(b)), "tr-TR"),
    );
    setVehiclesAll(sorted);
  }

  useEffect(() => {
    if (!id) return;
    void (async () => {
      try {
        await Promise.all([fetchDetail(), fetchDealers(), fetchVehicles()]);
      } catch (e) {
        setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
      }
    })();
  }, [id]);

  const locked = state.status === "success" ? state.data.locked : false;

  async function saveHeaderCore(): Promise<void> {
    const vc = Number(headerVehicleCount);
    if (!Number.isFinite(vc) || vc <= 0) throw new Error("Araç adedi 1+ olmalı");

    if (!headerCustomerId.trim()) throw new Error("Müşteri seçin");
    if (!headerVehicleId.trim()) throw new Error("Araç seçin");

    const ref = parseTryCurrencyInput(headerReference);

    const res = await fetch(`/api/price-researches/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customer_id: headerCustomerId,
        vehicle_id: headerVehicleId,
        vehicle_count: Math.trunc(vc),
        reference_price: ref,
        note: headerNote || null,
        status: headerStatus,
      }),
    });

    const json = (await res.json().catch(() => null)) as DetailApi | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);
  }

  async function saveQuotesCore(): Promise<void> {
    const items = rows
      .filter((r) => r.dealer_id)
      .map((r) => ({
        dealer_id: r.dealer_id,
        cash_price: parseTryCurrencyInput(r.cash_price),
        credit_price: parseTryCurrencyInput(r.credit_price),
        credit_amount: parseTryCurrencyInput(r.credit_amount),
        credit_term_months: r.credit_term_months ? Number(r.credit_term_months) : null,
        credit_interest_rate: parsePercentInput(r.credit_interest_rate),
        note: r.note || null,
        is_selected: Boolean(r.is_selected),
      }));

    // If user didn't enter any dealer rows yet, treat as no-op success.
    if (items.length === 0) return;

    const res = await fetch(`/api/price-researches/${id}/quotes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items }),
    });

    const json = (await res.json().catch(() => null)) as ({ ok: true } | ApiErr) | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);
  }

  // Debounce customer search query.
  useEffect(() => {
    const t = setTimeout(() => setCustomerQueryDebounced(customerQuery), 250);
    return () => clearTimeout(t);
  }, [customerQuery]);

  useEffect(() => {
    if (!customerPickerOpen) return;
    const q = customerQueryDebounced.trim();
    if (q.length < 2) {
      setCustomerResults([]);
      setCustomerSearchState({ status: "idle" });
      return;
    }

    const ac = new AbortController();
    void (async () => {
      setCustomerSearchState({ status: "loading" });
      try {
        const res = await fetch(`/api/customers?limit=15&q=${encodeURIComponent(q)}`, {
          cache: "no-store",
          signal: ac.signal,
        });
        const json = (await res.json().catch(() => null)) as
          | { ok: true; data: Array<Record<string, unknown>> }
          | { ok: false; error: string }
          | null;
        if (!json) throw new Error("Müşteri arama: geçersiz yanıt");
        if (!res.ok || json.ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);
        setCustomerResults(json.data ?? []);
        setCustomerSearchState({ status: "success" });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setCustomerSearchState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
      }
    })();

    return () => ac.abort();
  }, [customerPickerOpen, customerQueryDebounced]);

  const selectedBrand = useMemo(() => {
    // Prefer draft vehicle selection if user changed vehicle but not saved yet.
    const selected = vehiclesAll.find((v) => getString(v, "id") === headerVehicleId);
    const b = selected ? getString(selected, "brand") : state.status === "success" ? getString(state.data.vehicle, "brand") : "";
    return normalizeBrand(b);
  }, [headerVehicleId, state, vehiclesAll]);

  const vehicleBrandOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehiclesAll) {
      if (isGazelleVehicle(v as Record<string, unknown>)) continue;
      const b = inferVehicleBrandKey(v as Record<string, unknown>) || normalizeBrand(getString(v, "brand"));
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [vehiclesAll]);

  const vehiclesFiltered = useMemo(() => {
    const b = normalizeBrand(vehicleBrand);
    if (!b) return vehiclesAll.filter((v) => !isGazelleVehicle(v as Record<string, unknown>));
    return vehiclesAll.filter(
      (v) =>
        !isGazelleVehicle(v as Record<string, unknown>) &&
        (inferVehicleBrandKey(v as Record<string, unknown>) || normalizeBrand(getString(v, "brand"))) === b,
    );
  }, [vehicleBrand, vehiclesAll]);

  const dealersFiltered = useMemo(() => {
    if (!selectedBrand) return dealersAll;
    return dealersAll.filter((d) => normalizeBrand(getString(d, "brand")) === selectedBrand);
  }, [dealersAll, selectedBrand]);

  const dealersFilteredById = useMemo(() => {
    const set = new Set<string>();
    for (const d of dealersFiltered) {
      const did = getString(d, "id");
      if (did) set.add(did);
    }
    return set;
  }, [dealersFiltered]);

  const dealerNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of dealersAll) {
      const id = getString(d, "id");
      const name = getString(d, "dealer_name") || getString(d, "name") || "Bayi";
      if (id) m.set(id, name);
    }
    return m;
  }, [dealersAll]);

  async function onSaveAll() {
    if (locked) return;
    if (saveAllBusy) return;
    setSaveError(null);
    setSaveOk(null);
    setSaveAllBusy(true);
    try {
      await saveHeaderCore();
      await saveQuotesCore();
      setSaveOk("Kaydedildi.");
      await fetchDetail();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setSaveAllBusy(false);
    }
  }

  async function onConvert() {
    setConvertState({ status: "converting" });
    try {
      const res = await fetch(`/api/price-researches/${id}/convert-to-offer`, { method: "POST" });
      const json = (await res.json().catch(() => null)) as ConvertApi | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);

      // Be defensive: never navigate to /offers/undefined.
      const offerId =
        (json as any).offerId ||
        (json as any).offer_id ||
        getString((json as any).offer, "id");
      const offerNo = (json as any).offerNo || (json as any).offer_no || getString((json as any).offer, "offer_no");

      if (!offerId) throw new Error("Teklif oluşturuldu ama offerId dönmedi");
      if (!offerNo) throw new Error("Teklif oluşturuldu ama teklif numarası dönmedi");

      setConvertState({ status: "done", offerId, offerNo, warning: (json as any).warning });
      await fetchDetail();
    } catch (e) {
      setConvertState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  if (state.status === "loading") return <div style={{ padding: 16 }}>Loading…</div>;
  if (state.status === "error") return <div style={{ padding: 16, color: "#b91c1c" }}>{state.message}</div>;

  const data = state.data;
  const research = data.research;

  return (
    <div style={{ padding: 16, display: "grid", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>Taslak</h1>
          <div style={{ marginTop: 6, color: "rgba(0,0,0,0.65)" }}>
            Durum: <strong>{getString(research, "status") || "-"}</strong>
            {locked ? <span style={{ marginLeft: 8, color: "#b91c1c" }}>(kilitli)</span> : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => router.push("/price-researches")}
          style={{
            border: "1px solid rgba(0,0,0,0.15)",
            background: "white",
            borderRadius: 10,
            padding: "9px 11px",
            cursor: "pointer",
            font: "inherit",
          }}
        >
          Listeye Dön
        </button>
      </div>

      <div style={{ border: "1px solid rgba(0,0,0,0.1)", borderRadius: 12, padding: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ fontSize: 12, opacity: 0.7 }}>Müşteri</div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ fontWeight: 600 }}>
                {customerLabel(headerSelectedCustomer, headerCustomerId || getString(research, "customer_id"))}
              </div>
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  setCustomerPickerOpen(true);
                  setCustomerQuery("");
                  setCustomerQueryDebounced("");
                  setCustomerResults([]);
                  setCustomerSearchState({ status: "idle" });
                }}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "white",
                  borderRadius: 10,
                  padding: "7px 11px",
                  cursor: locked ? "not-allowed" : "pointer",
                  font: "inherit",
                }}
              >
                Değiştir
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ fontSize: 12, opacity: 0.7 }}>Araç</div>
            {locked ? (
              <div style={{ fontWeight: 600 }}>
                {vehicleLabel(headerSelectedVehicle ?? data.vehicle, headerVehicleId || getString(research, "vehicle_id"))}
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 8, alignItems: "center" }}>
                <select
                  value={vehicleBrand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setVehicleBrand(nextBrand);
                    const first = vehiclesAll.find((v) => normalizeBrand(getString(v, "brand")) === normalizeBrand(nextBrand));
                    const nextVehicleId = first ? getString(first, "id") : "";
                    setHeaderVehicleId(nextVehicleId);
                    setHeaderSelectedVehicle(first ?? null);
                  }}
                  style={{ padding: "7px 10px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  {vehicleBrandOptions.length === 0 ? <option value="">Araç yok</option> : null}
                  {vehicleBrandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>

                <select
                  value={headerVehicleId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setHeaderVehicleId(next);
                    const v = vehiclesAll.find((x) => getString(x, "id") === next) ?? null;
                    setHeaderSelectedVehicle(v);
                    if (v) setVehicleBrand(normalizeBrand(getString(v, "brand")));
                  }}
                  style={{ padding: "7px 10px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  <option value="">Seçin</option>
                  {vehiclesFiltered.map((v) => {
                    const vid = getString(v, "id");
                    return (
                      <option key={vid} value={vid}>
                        {vehicleOptionLabel(v)}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>
        </div>

        <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span>Araç Adedi</span>
            <input
              disabled={locked}
              inputMode="numeric"
              value={headerVehicleCount}
              onChange={(e) => setHeaderVehicleCount(String(clampInt(e.target.value, 1, 1, 1000)))}
            />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span>Referans Fiyat</span>
            <input disabled={locked} inputMode="numeric" value={headerReference} onChange={(e) => setHeaderReference(formatTryCurrencyInput(e.target.value))} />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span>Durum</span>
            <select disabled={locked} value={headerStatus} onChange={(e) => setHeaderStatus(e.target.value)}>
              <option value="draft">draft</option>
              <option value="in_progress">in_progress</option>
              <option value="completed">completed</option>
            </select>
          </label>
        </div>

        <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
          <span>Not</span>
          <textarea disabled={locked} value={headerNote} onChange={(e) => setHeaderNote(e.target.value)} rows={3} />
        </label>

        <div style={{ marginTop: 12, fontSize: 12.5, color: "rgba(17,24,39,0.7)" }}>
          Değişiklikleri kaydetmek için sayfanın altındaki <strong>Tümünü Kaydet</strong> butonunu kullanın.
        </div>
      </div>

      {customerPickerOpen ? (
        <div
          onClick={() => setCustomerPickerOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setCustomerPickerOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 80,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(720px, 100%)",
              maxHeight: "min(80vh, 720px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <strong>Müşteri Seç</strong>
              <button
                type="button"
                onClick={() => setCustomerPickerOpen(false)}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "white",
                  borderRadius: 10,
                  padding: "6px 10px",
                  cursor: "pointer",
                }}
              >
                Kapat
              </button>
            </div>

            <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
              <input
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                placeholder="Ad Soyad / Firma / TCKN / Vergi No"
                style={{
                  padding: "9px 11px",
                  borderRadius: 10,
                  border: "1px solid rgba(0,0,0,0.15)",
                  font: "inherit",
                }}
              />
              <div style={{ fontSize: 12, color: "rgba(17,24,39,0.65)" }}>En az 2 karakter yazın.</div>

              {customerSearchState.status === "loading" ? <div style={{ fontSize: 13 }}>Aranıyor…</div> : null}
              {customerSearchState.status === "error" ? (
                <div style={{ fontSize: 13, color: "#b91c1c" }}>{customerSearchState.message}</div>
              ) : null}

              <div style={{ display: "grid", gap: 8, marginTop: 4 }}>
                {customerResults.length === 0 && customerSearchState.status === "success" ? (
                  <div style={{ fontSize: 13, color: "rgba(17,24,39,0.7)" }}>Sonuç bulunamadı.</div>
                ) : null}

                {customerResults.map((c) => {
                  const title = customerLabel(c, getString(c, "id"));
                  const tckn = getString(c, "tckn");
                  const tax = getString(c, "tax_number");
                  const sub = [tckn ? `TCKN: ${tckn}` : "", tax ? `Vergi: ${tax}` : ""].filter(Boolean).join(" • ");
                  return (
                    <button
                      key={getString(c, "id") || title}
                      type="button"
                      onClick={() => {
                        const cid = getString(c, "id");
                        if (!cid) return;
                        setHeaderCustomerId(cid);
                        setHeaderSelectedCustomer(c);
                        setCustomerPickerOpen(false);
                      }}
                      style={{
                        textAlign: "left",
                        border: "1px solid rgba(0,0,0,0.12)",
                        background: "white",
                        borderRadius: 12,
                        padding: 10,
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</div>
                      {sub ? <div style={{ marginTop: 2, fontSize: 12, color: "rgba(17,24,39,0.65)" }}>{sub}</div> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div style={{ border: "1px solid rgba(0,0,0,0.1)", borderRadius: 12, padding: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h2 style={{ margin: 0 }}>Bayi Teklifleri</h2>
          <button
            type="button"
            disabled={locked}
            onClick={() =>
              setRows((prev) => [
                ...prev,
                {
                  dealer_id: getString(dealersFiltered[0], "id"),
                  cash_price: "",
                  credit_price: "",
                  credit_amount: "600.000₺",
                  credit_term_months: "60",
                  credit_interest_rate: "%15",
                  note: "",
                  is_selected: false,
                },
              ])
            }
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: "white",
              borderRadius: 10,
              padding: "7px 11px",
              cursor: locked ? "not-allowed" : "pointer",
              font: "inherit",
            }}
          >
            Bayi Ekle
          </button>
        </div>

        <div style={{ marginTop: 12, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Bayi</th>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Nakit</th>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Kredili</th>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Kredi</th>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Vade</th>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Faiz</th>
                <th style={{ textAlign: "left", padding: 8, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>Not</th>
                <th style={{ width: 60 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={`${idx}-${r.dealer_id}`}>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    {locked ? (
                      <span>{dealerNameById.get(r.dealer_id) || r.dealer_id || "-"}</span>
                    ) : (
                      <select
                        value={r.dealer_id}
                        onChange={(e) => {
                          const next = e.target.value;
                          setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, dealer_id: next } : x)));
                        }}
                      >
                        <option value="">Seçin</option>

                        {r.dealer_id && !dealersFilteredById.has(r.dealer_id) ? (
                          <option value={r.dealer_id}>
                            {(dealerNameById.get(r.dealer_id) || r.dealer_id) + " (diğer marka)"}
                          </option>
                        ) : null}

                        {dealersFiltered.length === 0 ? (
                          <option value="">Bu araç markası için bayi yok</option>
                        ) : null}

                        {dealersFiltered.map((d) => {
                          const did = getString(d, "id");
                          const name = getString(d, "dealer_name") || getString(d, "name") || "Bayi";
                          const city = getString(d, "city");
                          const brand = getString(d, "brand");
                          const suffix = [brand, city].filter(Boolean).join(" / ");
                          return (
                            <option key={did} value={did}>
                              {suffix ? `${name} — ${suffix}` : name}
                            </option>
                          );
                        })}
                      </select>
                    )}
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <input
                      disabled={locked}
                      inputMode="numeric"
                      value={r.cash_price}
                      onChange={(e) => {
                        const next = formatTryCurrencyInput(e.target.value);
                        setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, cash_price: next } : x)));
                      }}
                    />
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <input
                      disabled={locked}
                      inputMode="numeric"
                      value={r.credit_price}
                      onChange={(e) => {
                        const next = formatTryCurrencyInput(e.target.value);
                        setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, credit_price: next } : x)));
                      }}
                    />
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <input
                      disabled={locked}
                      inputMode="numeric"
                      value={r.credit_amount}
                      onChange={(e) => {
                        const next = formatTryCurrencyInput(e.target.value);
                        setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, credit_amount: next } : x)));
                      }}
                    />
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <input
                      disabled={locked}
                      inputMode="numeric"
                      value={r.credit_term_months}
                      onChange={(e) => {
                        const digits = digitsOnly(e.target.value);
                        setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, credit_term_months: digits } : x)));
                      }}
                      style={{ width: 70 }}
                    />
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <input
                      disabled={locked}
                      inputMode="numeric"
                      value={r.credit_interest_rate}
                      onChange={(e) => {
                        const next = formatPercentInput(e.target.value);
                        setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, credit_interest_rate: next } : x)));
                      }}
                      style={{ width: 70 }}
                    />
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <input
                      disabled={locked}
                      value={r.note}
                      onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)))}
                    />
                  </td>
                  <td style={{ padding: 8, borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
                    <button
                      type="button"
                      disabled={locked || rows.length <= 1}
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      title={
                        locked
                          ? "Teklife çevrildiği için kilitli: satır silinemez"
                          : rows.length <= 1
                            ? "En az 1 bayi satırı kalmalı"
                            : "Satırı sil"
                      }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        background: "white",
                        borderRadius: 10,
                        padding: "7px 11px",
                        cursor: locked || rows.length <= 1 ? "not-allowed" : "pointer",
                        font: "inherit",
                      }}
                    >
                      Sil
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 12, fontSize: 12.5, color: "rgba(17,24,39,0.7)" }}>
          Değişiklikleri kaydetmek için sayfanın altındaki <strong>Tümünü Kaydet</strong> butonunu kullanın.
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          {saveOk ? <div style={{ color: "#166534", marginBottom: 8 }}>{saveOk}</div> : null}
          {saveError ? <div style={{ color: "#b91c1c", marginBottom: 8 }}>{saveError}</div> : null}
          {convertState.status === "done" ? (
            <div style={{ display: "grid", gap: 6 }}>
              <div style={{ color: "#166534" }}>
                Teklif oluşturuldu: <strong>{convertState.offerNo}</strong>
              </div>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <Link
                  href={`/offers/${convertState.offerId}`}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "#111827",
                    color: "#fff",
                    borderRadius: 10,
                    padding: "7px 11px",
                    cursor: "pointer",
                    font: "inherit",
                    textDecoration: "none",
                    display: "inline-flex",
                    alignItems: "center",
                  }}
                >
                  Teklife Git
                </Link>
                <Link
                  href="/offers"
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "white",
                    borderRadius: 10,
                    padding: "7px 11px",
                    cursor: "pointer",
                    font: "inherit",
                    textDecoration: "none",
                    color: "inherit",
                    display: "inline-flex",
                    alignItems: "center",
                  }}
                >
                  Teklifler
                </Link>
              </div>
              {convertState.warning ? <div style={{ color: "#b45309" }}>{convertState.warning}</div> : null}
            </div>
          ) : convertState.status === "error" ? (
            <div style={{ color: "#b91c1c" }}>{convertState.message}</div>
          ) : null}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button
            type="button"
            disabled={locked || saveAllBusy || convertState.status === "converting"}
            onClick={() => void onSaveAll()}
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: locked || saveAllBusy || convertState.status === "converting" ? "#e5e7eb" : "white",
              color: "inherit",
              borderRadius: 10,
              padding: "9px 11px",
              cursor: locked || saveAllBusy || convertState.status === "converting" ? "not-allowed" : "pointer",
              font: "inherit",
            }}
            title={locked ? "Teklife çevrildiği için kilitli" : "Başlık + bayi teklifleri birlikte kaydedilir"}
          >
            {saveAllBusy ? "Kaydediliyor…" : "Tümünü Kaydet"}
          </button>

          <button
            type="button"
            disabled={locked || convertState.status === "converting"}
            onClick={() => void onConvert()}
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: locked || convertState.status === "converting" ? "#e5e7eb" : "#111827",
              color: locked || convertState.status === "converting" ? "#111827" : "#fff",
              borderRadius: 10,
              padding: "9px 11px",
              cursor: locked || convertState.status === "converting" ? "not-allowed" : "pointer",
              font: "inherit",
            }}
          >
            {convertState.status === "converting" ? "Çevriliyor…" : "Teklife Çevir"}
          </button>
        </div>
      </div>
    </div>
  );
}
