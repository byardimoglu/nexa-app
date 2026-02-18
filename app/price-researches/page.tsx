"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { brandKey, normalizeForCompare } from "@/lib/text/normalize";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";

type ApiOk<T> = { ok: true } & T;

type ApiErr = { ok: false; error: string };

type ListApi<T> = ApiOk<{ data: T[] }> | ApiErr;

type CreateApi = ApiOk<{ research: Record<string, unknown> }> | ApiErr;

type SaveQuotesApi = { ok: true } | ApiErr;

type DeleteApi = { ok: true } | ApiErr;

type ResearchRow = Record<string, unknown>;

type CustomerRow = { id: string } & Record<string, unknown>;

type VehicleRow = { id: string; brand?: string | null } & Record<string, unknown>;

type DealerRow = { id: string; brand?: string | null; dealer_name?: string | null; city?: string | null } & Record<string, unknown>;

type DealerPriceDraft = {
  dealer_id: string;
  cash_price: string;
  credit_price: string;
  credit_amount: string;
  credit_term_months: string;
  credit_interest_rate: string;
};

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function clampInt(value: string, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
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

function formatPercentInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  const clamped = Math.max(0, Math.min(100, Math.trunc(n)));
  return `%${clamped}`;
}

function customerOptionLabel(c: CustomerRow): string {
  const id = String(c.id ?? "");
  const name =
    getString(c, "customer_name") ||
    getString(c, "company_name") ||
    `${getString(c, "first_name")} ${getString(c, "last_name")}`.trim() ||
    getString(c, "name") ||
    getString(c, "title");
  return name ? name : id;
}

function vehicleOptionLabel(v: VehicleRow): string {
  const id = String(v.id ?? "");
  const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name"), getString(v, "engine_power")].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return id;
}

function dealerOptionLabel(d: DealerRow): string {
  const name = getString(d, "dealer_name") || "Bayi";
  const city = getString(d, "city");
  const brand = getString(d, "brand");
  const suffix = [brand, city].filter(Boolean).join(" / ");
  return suffix ? `${name} — ${suffix}` : name;
}

function customerLabel(customer: unknown, fallbackId: string): string {
  if (customer && typeof customer === "object") {
    const c = customer as Record<string, unknown>;
    const company = getString(c, "company_name") || getString(c, "customer_name") || getString(c, "title");
    if (company) return company;
    const first = getString(c, "first_name");
    const last = getString(c, "last_name");
    const full = [first, last].filter(Boolean).join(" ").trim();
    if (full) return full;
  }
  return fallbackId || "-";
}

function vehicleLabel(vehicle: unknown, fallbackId: string): string {
  if (vehicle && typeof vehicle === "object") {
    const v = vehicle as Record<string, unknown>;
    const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name")].filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  return fallbackId || "-";
}

function statusLabel(status: unknown): string {
  const s = typeof status === "string" ? status : "";
  if (s === "draft") return "Taslak";
  if (s === "in_progress") return "Devam";
  if (s === "completed") return "Tamamlandı";
  if (s === "converted") return "Teklife Çevrildi";
  return s || "-";
}

const CUSTOMER_RETURN_QUERY_KEY = "nexa_customer_return_q";

export default function Page() {
  const router = useRouter();

  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: ResearchRow[] }
  >({ status: "loading" });

  const [createOpen, setCreateOpen] = useState(false);
  const [createState, setCreateState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "saving" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [search, setSearch] = useState("");
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [dealers, setDealers] = useState<DealerRow[]>([]);

  const [customerId, setCustomerId] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRow | null>(null);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerQueryDebounced, setCustomerQueryDebounced] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerRow[]>([]);
  const [customerSearchState, setCustomerSearchState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success" }
  >({ status: "idle" });
  const customerQueryRef = useRef<HTMLInputElement | null>(null);
  const [vehicleBrand, setVehicleBrand] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [vehicleCount, setVehicleCount] = useState("1");
  const [referencePrice, setReferencePrice] = useState("");
  const [dealerDrafts, setDealerDrafts] = useState<DealerPriceDraft[]>([
    {
      dealer_id: "",
      cash_price: "",
      credit_price: "",
      credit_amount: "600.000₺",
      credit_term_months: "60",
      credit_interest_rate: "%15",
    },
  ]);

  async function loadList() {
    setState({ status: "loading" });
    try {
      const res = await fetch("/api/price-researches?limit=100", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (ApiOk<{ data: ResearchRow[] }> | ApiErr) | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      setState({ status: "success", data: json.data ?? [] });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  useEffect(() => {
    void loadList();
  }, []);

  useEffect(() => {
    function maybeReopenCustomerPickerFromReturn() {
      try {
        const q = sessionStorage.getItem(CUSTOMER_RETURN_QUERY_KEY);
        if (!q) return;
        sessionStorage.removeItem(CUSTOMER_RETURN_QUERY_KEY);

        setCustomerPickerOpen(true);
        setCustomerQuery(q);
      } catch {
        // ignore
      }
    }

    // When user comes back from "Yeni Müşteri Ekle" tab.
    window.addEventListener("focus", maybeReopenCustomerPickerFromReturn);
    document.addEventListener("visibilitychange", maybeReopenCustomerPickerFromReturn);

    // Also check once on mount.
    maybeReopenCustomerPickerFromReturn();

    return () => {
      window.removeEventListener("focus", maybeReopenCustomerPickerFromReturn);
      document.removeEventListener("visibilitychange", maybeReopenCustomerPickerFromReturn);
    };
  }, []);

  useEffect(() => {
    if (!customerPickerOpen) return;
    const t = setTimeout(() => setCustomerQueryDebounced(customerQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [customerQuery, customerPickerOpen]);

  useEffect(() => {
    if (!customerPickerOpen) return;
    const q = customerQueryDebounced.trim();
    const digits = digitsOnly(q);

    if (q.length < 2 && digits.length < 3) {
      setCustomerResults([]);
      setCustomerSearchState({ status: "idle" });
      return;
    }

    const ac = new AbortController();
    setCustomerSearchState({ status: "loading" });
    void (async () => {
      try {
        const res = await fetch(`/api/customers?q=${encodeURIComponent(q)}&limit=50`, {
          cache: "no-store",
          signal: ac.signal,
        });
        const json = (await res.json().catch(() => null)) as ListApi<CustomerRow> | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (!res.ok || json.ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);
        setCustomerResults(json.data ?? []);
        setCustomerSearchState({ status: "success" });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setCustomerSearchState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
      }
    })();

    return () => ac.abort();
  }, [customerQueryDebounced, customerPickerOpen]);

  useEffect(() => {
    if (!customerPickerOpen) return;
    const raf = requestAnimationFrame(() => customerQueryRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [customerPickerOpen]);

  async function onDeleteResearch(id: string, status: unknown) {
    if (!id) return;
    if (String(status || "").trim().toLowerCase() === "converted") {
      window.alert("Teklife çevrilen araştırma silinemez.");
      return;
    }

    const ok = window.confirm("Bu taslağı silmek istediğinize emin misiniz?");
    if (!ok) return;

    const res = await fetch(`/api/price-researches/${id}`, { method: "DELETE" });
    const json = (await res.json().catch(() => null)) as DeleteApi | null;
    if (!json) return window.alert("Geçersiz yanıt");
    if (!res.ok || json.ok === false) return window.alert((json as any).error ?? `HTTP ${res.status}`);
    await loadList();
  }

  const rows = useMemo(() => (state.status === "success" ? state.data : []), [state]);

  const filteredRows = useMemo(() => {
    if (state.status !== "success") return [] as ResearchRow[];

    const q = search.trim();
    if (!q) return state.data;

    function normalize(value: string) {
      return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    const nq = normalize(q);
    return state.data.filter((r) => {
      const id = getString(r, "id");
      const customerIdValue = getString(r, "customer_id");
      const vehicleIdValue = getString(r, "vehicle_id");
      const customer = customerLabel((r as any).customer, customerIdValue);
      const vehicle = vehicleLabel((r as any).vehicle, vehicleIdValue);
      const status = statusLabel((r as any).status);
      const date = formatDate((r as any).created_at);
      const haystack = normalize([id, customer, vehicle, status, date].filter(Boolean).join(" "));
      return haystack.includes(nq);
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
  }, [state.status]);

  const vehicleBrandOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehicles) {
      if (isGazelleVehicle(v as unknown as Record<string, unknown>)) continue;
      const b = inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand);
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [vehicles]);

  const vehiclesFiltered = useMemo(() => {
    const brand = brandKey(vehicleBrand);
    if (!brand) return vehicles.filter((v) => !isGazelleVehicle(v as unknown as Record<string, unknown>));
    return vehicles.filter(
      (v) =>
        !isGazelleVehicle(v as unknown as Record<string, unknown>) &&
        (inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand)) === brand,
    );
  }, [vehicleBrand, vehicles]);

  const selectedVehicleBrand = useMemo(() => {
    const selected = vehicles.find((x) => String(x.id ?? "") === String(vehicleId ?? ""));
    const fromVehicle = selected ? inferVehicleBrandKey(selected as unknown as Record<string, unknown>) || brandKey(selected.brand) : "";
    const fromBrand = brandKey(vehicleBrand);
    return fromVehicle || fromBrand;
  }, [vehicleBrand, vehicleId, vehicles]);

  const dealersFiltered = useMemo(() => {
    const brand = selectedVehicleBrand;
    if (!brand) return [] as DealerRow[];
    return dealers.filter((d) => brandKey(d.brand) === brand);
  }, [dealers, selectedVehicleBrand]);

  useEffect(() => {
    if (!createOpen) return;

    const allowed = new Set(dealersFiltered.map((d) => String(d.id)));
    const fallbackId = dealersFiltered[0]?.id ? String(dealersFiltered[0].id) : "";

    setDealerDrafts((prev) => {
      if (!prev.length) return prev;
      return prev.map((row) => {
        const currentId = String(row.dealer_id ?? "");
        if (currentId && allowed.has(currentId)) return row;
        return { ...row, dealer_id: fallbackId };
      });
    });
  }, [createOpen, dealersFiltered]);

  async function openCreate() {
    setCreateOpen(true);
    setCreateState({ status: "loading" });

    try {
      const [dealersRes] = await Promise.all([fetch("/api/dealers?limit=1000", { cache: "no-store" })]);

      const dealersJson = (await dealersRes.json().catch(() => null)) as ListApi<DealerRow> | null;
      if (!dealersJson) throw new Error("Bayi listesi: geçersiz yanıt");
      if (dealersJson.ok === false) throw new Error(dealersJson.error);

      // Vehicles are paged; fetch all pages.
      const allVehicles: VehicleRow[] = [];
      let nextOffset: number | null = 0;
      let guard = 0;
      while (nextOffset !== null) {
        guard += 1;
        if (guard > 200) break;
        const r = await fetch(`/api/vehicles?limit=500&offset=${nextOffset}`, { cache: "no-store" });
        const j = (await r.json().catch(() => null)) as
          | { ok: true; data: VehicleRow[]; nextOffset: number | null }
          | { ok: false; error: string }
          | null;
        if (!j) throw new Error("Araç listesi: geçersiz yanıt");
        if (j.ok === false) throw new Error(j.error);
        allVehicles.push(...(j.data ?? []));
        nextOffset = j.nextOffset ?? null;
      }

      const vehiclesSorted = [...allVehicles].sort((a, b) =>
        normalizeForCompare(vehicleOptionLabel(a)).localeCompare(normalizeForCompare(vehicleOptionLabel(b)), "tr-TR"),
      );

      const dealersSorted = [...(dealersJson.data ?? [])].sort((a, b) =>
        dealerOptionLabel(a).localeCompare(dealerOptionLabel(b), "tr"),
      );

      setDealers(dealersSorted);
      setVehicles(vehiclesSorted);

      setCustomerId("");
      setSelectedCustomer(null);
      setCustomerPickerOpen(false);
      setCustomerQuery("");
      setCustomerQueryDebounced("");
      setCustomerResults([]);
      setCustomerSearchState({ status: "idle" });
      setVehicleBrand("");
      setVehicleId("");

      setVehicleCount("1");
      setReferencePrice("");
      setDealerDrafts([
        {
          dealer_id: "",
          cash_price: "",
          credit_price: "",
          credit_amount: "600.000₺",
          credit_term_months: "60",
          credit_interest_rate: "%15",
        },
      ]);

      setCreateState({ status: "idle" });
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  async function onCreateResearch() {
    const vc = clampInt(vehicleCount, 1, 1, 1_000);
    if (!customerId) {
      setCreateState({ status: "error", message: "Müşteri seçin" });
      return;
    }
    if (!vehicleId) {
      setCreateState({ status: "error", message: "Araç seçin" });
      return;
    }

    const refDigits = digitsOnly(referencePrice);
    const reference_price = refDigits ? Number(refDigits) : null;
    if (refDigits && !Number.isFinite(reference_price as number)) {
      setCreateState({ status: "error", message: "Referans fiyat sayısal olmalı" });
      return;
    }

    const items = dealerDrafts
      .map((d) => {
        const dealer_id = d.dealer_id.trim();
        const rawCash = d.cash_price.trim();
        const rawCredit = d.credit_price.trim();
        if (!dealer_id) return null;

        const cashDigits = digitsOnly(rawCash);
        const creditDigits = digitsOnly(rawCredit);

        const cash_price = cashDigits ? Number(cashDigits) : null;
        const credit_price = creditDigits ? Number(creditDigits) : null;

        if (cashDigits && !Number.isFinite(cash_price as number)) throw new Error("Nakit fiyat sayısal olmalı.");
        if (creditDigits && !Number.isFinite(credit_price as number)) throw new Error("Kredili fiyat sayısal olmalı.");

        const creditAmountDigits = digitsOnly(d.credit_amount);
        const credit_amount = creditAmountDigits ? Number(creditAmountDigits) : null;
        if (creditAmountDigits && !Number.isFinite(credit_amount as number)) throw new Error("Kredi tutarı sayısal olmalı.");

        const termDigits = digitsOnly(d.credit_term_months);
        const credit_term_months = termDigits ? clampInt(termDigits, 0, 1, 60) : null;

        const interestDigits = digitsOnly(d.credit_interest_rate);
        const credit_interest_rate = interestDigits ? clampInt(interestDigits, 0, 0, 100) : null;

        return {
          dealer_id,
          cash_price,
          credit_price,
          credit_amount,
          credit_term_months,
          credit_interest_rate,
          note: null,
          is_selected: false,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    setCreateState({ status: "saving" });
    try {
      const createRes = await fetch("/api/price-researches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customer_id: customerId, vehicle_id: vehicleId, vehicle_count: vc, reference_price }),
      });
      const createJson = (await createRes.json().catch(() => null)) as CreateApi | null;
      if (!createJson) throw new Error("Geçersiz yanıt");
      if (!createRes.ok || createJson.ok === false) throw new Error((createJson as any).error ?? `HTTP ${createRes.status}`);

      const id = getString(createJson.research, "id");
      if (!id) throw new Error("Araştırma oluşturuldu ama id yok");

      // Save dealer quotes (optional)
      if (items.length > 0) {
        const quotesRes = await fetch(`/api/price-researches/${id}/quotes`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ items }),
        });
        const quotesJson = (await quotesRes.json().catch(() => null)) as SaveQuotesApi | null;
        if (!quotesJson) throw new Error("Bayi teklifleri: geçersiz yanıt");
        if (!quotesRes.ok || quotesJson.ok === false) throw new Error((quotesJson as any).error ?? `HTTP ${quotesRes.status}`);
      }

      setCreateOpen(false);
      setCreateState({ status: "idle" });
      await loadList();
      router.push(`/price-researches/${id}`);
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Taslaklar</h1>
        <button
          type="button"
          onClick={() => void openCreate()}
          style={{
            border: "1px solid rgba(0,0,0,0.15)",
            background: "#111827",
            color: "#fff",
            borderRadius: 10,
            padding: "9px 11px",
            cursor: "pointer",
            font: "inherit",
          }}
        >
          Yeni Araştırma
        </button>
      </div>

      {state.status === "loading" ? <p style={{ marginTop: 12 }}>Loading…</p> : null}
      {state.status === "error" ? <p style={{ marginTop: 12, color: "#b91c1c" }}>{state.message}</p> : null}

      {state.status === "success" ? (
        <div
          style={{
            marginTop: 12,
            border: "1px solid rgba(0,0,0,0.12)",
            borderRadius: 12,
            background: "var(--surface)",
            overflowY: "auto",
            overflowX: "hidden",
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
                placeholder="Ara: müşteri / araç / durum"
                aria-label="Araştırma arama"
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
              <span style={{ color: "rgba(17,24,39,0.7)" }}>
                {filteredRows.length} / {rows.length}
              </span>
            </div>
          </div>

          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed" }}>
            <thead>
              <tr>
                {[
                  { label: "Durum", width: 150 },
                  { label: "Araştırma", width: 160 },
                  { label: "Tarih", width: 120 },
                  { label: "Müşteri", width: 260 },
                  { label: "Araç Adedi", width: 110 },
                  { label: "Araç Bilgisi" },
                  { label: "İşlemler", width: 180 },
                ].map((h) => (
                  <th
                    key={h.label}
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
                      width: typeof h.width === "number" ? h.width : undefined,
                    }}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, index) => {
                const id = getString(r, "id");
                const customerIdValue = getString(r, "customer_id");
                const vehicleIdValue = getString(r, "vehicle_id");
                const customer = customerLabel((r as any).customer, customerIdValue);
                const vehicle = vehicleLabel((r as any).vehicle, vehicleIdValue);
                const status = statusLabel((r as any).status);
                const date = formatDate((r as any).created_at);
                const vehicleCount = typeof (r as any).vehicle_count === "number" ? (r as any).vehicle_count : "-";
                const dbResearchNo = getString(r, "research_no");
                const legacyNo = id ? `AR-${id.slice(0, 8).toUpperCase()}` : "-";
                const researchNo = dbResearchNo || legacyNo;

                return (
                  <tr
                    key={id || String(index)}
                    style={{
                      borderTop: index === 0 ? "none" : "1px solid rgba(0,0,0,0.08)",
                    }}
                  >
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 150 }}>{status}</td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 190 }}>
                      <Link href={`/price-researches/${id}`} style={{ color: "#2563eb", textDecoration: "underline" }}>
                        {researchNo}
                      </Link>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 120 }}>{date}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, width: 260 }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={customer}>
                        {customer}
                      </div>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 110 }}>{vehicleCount}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5 }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={vehicle}>
                        {vehicle}
                      </div>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", width: 180 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <Link
                          href={`/price-researches/${id}`}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            background: "white",
                            borderRadius: 10,
                            padding: "6px 10px",
                            cursor: "pointer",
                            font: "inherit",
                            fontSize: 13,
                            textDecoration: "none",
                            color: "inherit",
                          }}
                        >
                          Düzenle
                        </Link>

                        <button
                          type="button"
                          onClick={() => void onDeleteResearch(id, (r as any).status)}
                          disabled={String((r as any).status || "").trim().toLowerCase() === "converted"}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            background: "white",
                            borderRadius: 10,
                            padding: "6px 10px",
                            cursor:
                              String((r as any).status || "").trim().toLowerCase() === "converted" ? "not-allowed" : "pointer",
                            font: "inherit",
                            fontSize: 13,
                            color: "#b91c1c",
                          }}
                          title={
                            String((r as any).status || "").trim().toLowerCase() === "converted"
                              ? "Teklife çevrilen araştırmalar silinemez"
                              : "Sil"
                          }
                        >
                          Sil
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {createOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (createState.status === "saving") return;
            setCreateOpen(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 60,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(920px, 100%)",
              maxHeight: "min(90vh, 900px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <strong>Yeni Araştırma</strong>
              <button
                type="button"
                onClick={() => {
                  if (createState.status === "saving") return;
                  setCreateOpen(false);
                }}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "white",
                  borderRadius: 10,
                  padding: "6px 10px",
                  cursor: createState.status === "saving" ? "not-allowed" : "pointer",
                }}
              >
                Kapat
              </button>
            </div>

            {createState.status === "loading" ? <p style={{ marginTop: 12 }}>Form yükleniyor…</p> : null}
            {createState.status === "error" ? <p style={{ marginTop: 12, color: "#b91c1c" }}>{createState.message}</p> : null}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Müşteri</span>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setCustomerPickerOpen(true)}
                    disabled={createState.status === "loading" || createState.status === "saving"}
                    style={{
                      border: "1px solid rgba(0,0,0,0.15)",
                      background: "white",
                      borderRadius: 10,
                      padding: "9px 11px",
                      cursor: createState.status === "loading" || createState.status === "saving" ? "not-allowed" : "pointer",
                      font: "inherit",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Müşteri Ara
                  </button>

                  <div
                    title={selectedCustomer ? customerOptionLabel(selectedCustomer) : ""}
                    style={{
                      flex: "0 1 280px",
                      width: 280,
                      maxWidth: "100%",
                      minWidth: 0,
                      padding: "9px 11px",
                      borderRadius: 10,
                      border: "1px solid rgba(0,0,0,0.15)",
                      background: "white",
                      color: selectedCustomer ? "inherit" : "rgba(17,24,39,0.55)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {selectedCustomer ? customerOptionLabel(selectedCustomer) : "Seçilmedi"}
                  </div>

                  {customerId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerId("");
                        setSelectedCustomer(null);
                      }}
                      disabled={createState.status === "loading" || createState.status === "saving"}
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        background: "white",
                        borderRadius: 10,
                        padding: "9px 11px",
                        cursor: createState.status === "loading" || createState.status === "saving" ? "not-allowed" : "pointer",
                        font: "inherit",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Temizle
                    </button>
                  ) : null}
                </div>
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Araç Markası</span>
                <select
                  value={vehicleBrand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setVehicleBrand(nextBrand);
                    setVehicleId("");
                  }}
                  disabled={createState.status === "loading" || createState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  <option value="">Marka seçin…</option>
                  {vehicleBrandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Araç</span>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  disabled={createState.status === "loading" || createState.status === "saving" || !vehicleBrand.trim()}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  <option value="">{vehicleBrand.trim() ? "Araç seçin…" : "Önce marka seçin…"}</option>
                  {vehiclesFiltered.map((v) => (
                    <option key={String(v.id)} value={String(v.id)}>
                      {vehicleOptionLabel(v)}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Araç Adedi</span>
                <input
                  value={vehicleCount}
                  onChange={(e) => setVehicleCount(e.target.value)}
                  inputMode="numeric"
                  disabled={createState.status === "loading" || createState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Referans Fiyat</span>
                <input
                  value={referencePrice}
                  onChange={(e) => setReferencePrice(formatTryCurrencyInput(e.target.value))}
                  inputMode="numeric"
                  placeholder="(Opsiyonel)"
                  disabled={createState.status === "loading" || createState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>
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
                  zIndex: 70,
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
                    <strong>Müşteri Ara</strong>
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
                      ref={customerQueryRef}
                      value={customerQuery}
                      onChange={(e) => setCustomerQuery(e.target.value)}
                      placeholder="Ad Soyad / Firma Ünvanı / TCKN / Vergi No"
                      style={{
                        padding: "9px 11px",
                        borderRadius: 10,
                        border: "1px solid rgba(0,0,0,0.15)",
                        font: "inherit",
                      }}
                    />

                    <div style={{ fontSize: 12, color: "rgba(17,24,39,0.65)" }}>
                      En az 2 karakter yazın (TCKN/Vergi No için en az 3 rakam).
                    </div>

                    {customerSearchState.status === "loading" ? (
                      <div style={{ fontSize: 13 }}>Aranıyor…</div>
                    ) : null}
                    {customerSearchState.status === "error" ? (
                      <div style={{ fontSize: 13, color: "#b91c1c" }}>{customerSearchState.message}</div>
                    ) : null}

                    <div style={{ display: "grid", gap: 8, marginTop: 4 }}>
                      {customerResults.length === 0 && customerSearchState.status === "success" ? (
                        <div style={{ display: "grid", gap: 10 }}>
                          <div style={{ fontSize: 13, color: "rgba(17,24,39,0.7)" }}>Sonuç bulunamadı.</div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              onClick={() => {
                                const q = customerQuery.trim();
                                const digits = digitsOnly(q);
                                const tokens = q
                                  .split(/\s+/g)
                                  .map((t) => t.trim())
                                  .filter(Boolean);

                                let type: "individual" | "corporate" = "individual";
                                if (digits.length === 11) type = "individual";
                                else if (digits.length >= 10) type = "corporate";
                                else if (tokens.length >= 2) type = "individual";
                                else type = "corporate";

                                const url = `/customers?create=1&type=${type}&q=${encodeURIComponent(q)}`;

                                // One-shot return behavior: when user comes back to this tab,
                                // reopen the picker and auto-search with the same query.
                                try {
                                  sessionStorage.setItem(CUSTOMER_RETURN_QUERY_KEY, q);
                                } catch {
                                  // ignore
                                }

                                const w = window.open(url, "_blank", "noopener,noreferrer");
                                if (!w) {
                                  // Popup blocked: fall back to same-tab navigation.
                                  window.location.href = url;
                                }
                              }}
                              style={{
                                border: "1px solid rgba(0,0,0,0.15)",
                                background: "#111827",
                                color: "white",
                                borderRadius: 10,
                                padding: "9px 11px",
                                cursor: "pointer",
                                font: "inherit",
                              }}
                            >
                              Yeni Müşteri Ekle
                            </button>
                            <div style={{ fontSize: 12, color: "rgba(17,24,39,0.65)" }}>
                              Yeni sekmede açılır. Kaydettikten sonra buradan tekrar arayabilirsiniz.
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {customerResults.map((c) => {
                        const title = customerOptionLabel(c);
                        const tckn = getString(c, "tckn");
                        const tax = getString(c, "tax_number");
                        const sub = [tckn ? `TCKN: ${tckn}` : "", tax ? `Vergi: ${tax}` : ""].filter(Boolean).join(" • ");
                        return (
                          <button
                            key={String(c.id)}
                            type="button"
                            onClick={() => {
                              setCustomerId(String(c.id));
                              setSelectedCustomer(c);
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

            <div style={{ marginTop: 14, borderTop: "1px solid rgba(0,0,0,0.08)", paddingTop: 12 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <strong>Bayi Teklifleri</strong>
                <button
                  type="button"
                  onClick={() =>
                    setDealerDrafts((prev) => [
                      ...prev,
                      {
                        dealer_id: dealers[0]?.id ? String(dealers[0].id) : "",
                        cash_price: "",
                        credit_price: "",
                        credit_amount: "600.000₺",
                        credit_term_months: "60",
                        credit_interest_rate: "%15",
                      },
                    ])
                  }
                  disabled={createState.status === "loading" || createState.status === "saving"}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "white",
                    borderRadius: 10,
                    padding: "7px 11px",
                    cursor: "pointer",
                    font: "inherit",
                  }}
                >
                  Bayi Ekle
                </button>
              </div>

              <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
                {dealerDrafts.map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 220px 220px auto",
                      gap: 10,
                      alignItems: "center",
                    }}
                  >
                    <select
                      value={row.dealer_id}
                      onChange={(e) => {
                        const next = e.target.value;
                        setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, dealer_id: next } : p)));
                      }}
                      disabled={createState.status === "loading" || createState.status === "saving"}
                      style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                    >
                      {dealersFiltered.length === 0 ? <option value="">Bu marka için bayi yok</option> : null}
                      {dealersFiltered.map((d) => (
                        <option key={String(d.id)} value={String(d.id)}>
                          {dealerOptionLabel(d)}
                        </option>
                      ))}
                    </select>

                    <input
                      value={row.cash_price}
                      onChange={(e) => {
                        const next = formatTryCurrencyInput(e.target.value);
                        setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, cash_price: next } : p)));
                      }}
                      inputMode="numeric"
                      placeholder="Nakit fiyat"
                      disabled={createState.status === "loading" || createState.status === "saving"}
                      style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                    />

                    <input
                      value={row.credit_price}
                      onChange={(e) => {
                        const next = formatTryCurrencyInput(e.target.value);
                        setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, credit_price: next } : p)));
                      }}
                      inputMode="numeric"
                      placeholder="Kredili fiyat"
                      disabled={createState.status === "loading" || createState.status === "saving"}
                      style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                    />

                    <button
                      type="button"
                      onClick={() => setDealerDrafts((prev) => prev.filter((_, i) => i !== idx))}
                      disabled={createState.status === "loading" || createState.status === "saving" || dealerDrafts.length <= 1}
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        background: "white",
                        borderRadius: 10,
                        padding: "7px 11px",
                        cursor: dealerDrafts.length <= 1 ? "not-allowed" : "pointer",
                        font: "inherit",
                      }}
                    >
                      Sil
                    </button>
                  </div>
                ))}
              </div>

              {dealerDrafts.some((d) => digitsOnly(d.credit_price).length > 0) ? (
                <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                  <div style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Kredili fiyat girilen satırlar için kredi detayları</div>
                  {dealerDrafts.map((row, idx) => {
                    const hasCredit = digitsOnly(row.credit_price).length > 0;
                    if (!hasCredit) return null;
                    return (
                      <div
                        key={`credit-${idx}`}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 220px 220px 220px",
                          gap: 10,
                          alignItems: "center",
                        }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)", fontSize: 13 }}>Satır {idx + 1}</div>

                        <input
                          value={row.credit_amount}
                          onChange={(e) => {
                            const next = formatTryCurrencyInput(e.target.value);
                            setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, credit_amount: next } : p)));
                          }}
                          inputMode="numeric"
                          placeholder="Kredi tutarı"
                          disabled={createState.status === "loading" || createState.status === "saving"}
                          style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                        />

                        <select
                          value={row.credit_term_months}
                          onChange={(e) => {
                            const next = e.target.value;
                            setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, credit_term_months: next } : p)));
                          }}
                          disabled={createState.status === "loading" || createState.status === "saving"}
                          style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                        >
                          {Array.from({ length: 60 }, (_, i) => i + 1).map((m) => (
                            <option key={m} value={String(m)}>
                              {m} ay
                            </option>
                          ))}
                        </select>

                        <input
                          value={row.credit_interest_rate}
                          onChange={(e) => {
                            const next = formatPercentInput(e.target.value);
                            setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, credit_interest_rate: next } : p)));
                          }}
                          inputMode="numeric"
                          placeholder="Faiz (örn. 15)"
                          disabled={createState.status === "loading" || createState.status === "saving"}
                          style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <button
                type="button"
                onClick={() => {
                  if (createState.status === "saving") return;
                  setCreateOpen(false);
                }}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "white",
                  borderRadius: 10,
                  padding: "9px 11px",
                  cursor: "pointer",
                  font: "inherit",
                }}
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void onCreateResearch()}
                disabled={createState.status === "loading" || createState.status === "saving"}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: createState.status === "saving" ? "#e5e7eb" : "#111827",
                  color: createState.status === "saving" ? "#111827" : "#fff",
                  borderRadius: 10,
                  padding: "9px 11px",
                  cursor: createState.status === "saving" ? "not-allowed" : "pointer",
                  font: "inherit",
                }}
              >
                {createState.status === "saving" ? "Kaydediliyor…" : "Araştırmayı Oluştur"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
