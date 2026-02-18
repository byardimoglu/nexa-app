"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { brandKey, normalizeForCompare } from "@/lib/text/normalize";

import { OfferDetail } from "./[id]/OfferDetail";

import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";

type OffersApi =
  | { ok: true; data: Array<Record<string, unknown>> }
  | { ok: false; error: string };

type CreateOfferApi =
  | { ok: true; offer: Record<string, unknown>; offerDealerPrices: Array<Record<string, unknown>> }
  | { ok: false; error: string };

type ListApi<T> =
  | { ok: true; data: T[] }
  | { ok: false; error: string };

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

function statusLabel(status: unknown): string {
  const s = typeof status === "string" ? status : "";
  if (s === "draft") return "Taslak";
  if (s === "sent") return "Müşteriye Gönderildi";
  if (s === "approved") return "Onaylandı";
  if (s === "rejected") return "Reddedildi";
  return s || "-";
}

function customerLabel(customer: unknown, fallbackId: string): string {
  if (customer && typeof customer === "object") {
    const c = customer as Record<string, unknown>;
    const company = typeof c.company_name === "string" ? c.company_name : "";

    const first =
      (typeof c.first_name === "string" && c.first_name) ||
      (typeof c.firstname === "string" && c.firstname) ||
      "";
    const last =
      (typeof c.last_name === "string" && c.last_name) ||
      (typeof c.lastname === "string" && c.lastname) ||
      "";
    const fullName = [first, last].filter(Boolean).join(" ").trim();

    const name =
      company ||
      (typeof c.customer_name === "string" && c.customer_name) ||
      fullName ||
      (typeof c.name === "string" && c.name) ||
      (typeof c.title === "string" && c.title) ||
      "";
    if (name) return name;
  }
  return fallbackId || "-";
}

function vehicleLabel(vehicle: unknown, fallbackId: string): string {
  if (vehicle && typeof vehicle === "object") {
    const v = vehicle as Record<string, unknown>;
    const parts = [
      typeof v.brand === "string" ? v.brand : null,
      typeof v.make === "string" ? v.make : null,
      typeof v.model === "string" ? v.model : null,
      typeof v.package_name === "string" ? v.package_name : null,
      typeof v.engine_power === "string" ? v.engine_power : null,
      typeof v.trim === "string" ? v.trim : null,
      typeof v.version === "string" ? v.version : null,
      typeof v.engine === "string" ? v.engine : null,
      typeof v.fuel === "string" ? v.fuel : null,
      typeof v.gearbox === "string" ? v.gearbox : null,
    ].filter((p): p is string => Boolean(p));
    if (parts.length > 0) return parts.join(" ");

    const name =
      (typeof v.vehicle_name === "string" && v.vehicle_name) ||
      (typeof v.name === "string" && v.name) ||
      "";
    if (name) return name;
  }
  return fallbackId || "-";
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

  // Keep as integer TRY (no kuruş)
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

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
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
  const parts = [
    getString(v, "brand"),
    getString(v, "model"),
    getString(v, "package_name"),
    getString(v, "engine_power"),
  ].filter(Boolean);

  if (parts.length) return parts.join(" ");
  return id;
}

function dealerOptionLabel(d: DealerRow): string {
  const id = String(d.id ?? "");
  const name = getString(d, "dealer_name") || "Bayi";
  const city = getString(d, "city");
  const brand = getString(d, "brand");
  const suffix = [brand, city].filter(Boolean).join(" / ");
  void id;
  return suffix ? `${name} — ${suffix}` : name;
}

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: Array<Record<string, unknown>> }
  >({ status: "loading" });

  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [deletingOfferId, setDeletingOfferId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createState, setCreateState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "saving" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [dealers, setDealers] = useState<DealerRow[]>([]);

  const [customerId, setCustomerId] = useState("");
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

  const [search, setSearch] = useState("");
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

  const filteredOffers = useMemo(() => {
    if (state.status !== "success") return [] as Array<Record<string, unknown>>;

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
    return state.data.filter((row) => {
      const id = String(row.id ?? "");
      const offerNo = String(row.offer_no ?? id);
      const customerId = String(row.customer_id ?? "");
      const vehicleId = String(row.vehicle_id ?? "");
      const customer = customerLabel(row.customer, customerId);
      const vehicle = vehicleLabel(row.vehicle, vehicleId);
      const haystack = normalize([offerNo, customer, vehicle, statusLabel(row.status)].join(" "));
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

  async function onDeleteOffer(offerId: string) {
    const id = String(offerId || "");
    if (!id) return;
    if (deletingOfferId) return;

    const ok = window.confirm("Bu teklifi silmek istiyor musunuz? Bu işlem geri alınamaz.");
    if (!ok) return;

    setDeletingOfferId(id);
    try {
      const res = await fetch(`/api/offers/${id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as
        | { ok: true }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Invalid response");
      if (!res.ok || (json as any).ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);

      setState((prev) => {
        if (prev.status !== "success") return prev;
        return { status: "success", data: prev.data.filter((r) => String(r.id ?? "") !== id) };
      });
      setSelectedOfferId((prev) => (prev === id ? null : prev));
    } catch (error) {
      alert(error instanceof Error ? error.message : "Silme başarısız");
    } finally {
      setDeletingOfferId(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadOffers() {
      try {
        const res = await fetch("/api/offers?limit=200", {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as OffersApi | null;
        if (!json) throw new Error("Invalid response");
        if (json.ok === false) throw new Error(json.error);
        setState({ status: "success", data: json.data ?? [] });
      } catch (error) {
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    void loadOffers();
    return () => controller.abort();
  }, []);

  async function refreshOffers() {
    try {
      const res = await fetch("/api/offers?limit=200", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as OffersApi | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      setState({ status: "success", data: json.data ?? [] });
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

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
    const v = vehicles.find((x) => String(x.id ?? "") === String(vehicleId ?? ""));
    return v ? inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand) : "";
  }, [vehicleId, vehicles]);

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
      const [customersRes, dealersRes] = await Promise.all([
        fetch("/api/customers?limit=1000", { cache: "no-store" }),
        fetch("/api/dealers?limit=1000", { cache: "no-store" }),
      ]);

      const customersJson = (await customersRes.json().catch(() => null)) as ListApi<CustomerRow> | null;
      const dealersJson = (await dealersRes.json().catch(() => null)) as ListApi<DealerRow> | null;

      if (!customersJson) throw new Error("Müşteri listesi: geçersiz yanıt");
      if (customersJson.ok === false) throw new Error(customersJson.error);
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

      const customersSorted = [...(customersJson.data ?? [])].sort((a, b) =>
        customerOptionLabel(a).localeCompare(customerOptionLabel(b), "tr"),
      );
      const dealersSorted = [...(dealersJson.data ?? [])].sort((a, b) =>
        dealerOptionLabel(a).localeCompare(dealerOptionLabel(b), "tr"),
      );

      setCustomers(customersSorted);
      setDealers(dealersSorted);
      setVehicles(vehiclesSorted);

      setCustomerId(customersSorted[0]?.id ? String(customersSorted[0].id) : "");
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

  async function onCreateOffer() {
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

    const dealerPrices = dealerDrafts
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

        const dealer_price = (cash_price ?? credit_price) ?? null;

        return {
          dealer_id,
          dealer_price,
          cash_price,
          credit_price,
          credit_amount,
          credit_term_months,
          credit_interest_rate,
          is_selected: false,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    setCreateState({ status: "saving" });
    try {
      const res = await fetch("/api/offers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customer_id: customerId,
          vehicle_id: vehicleId,
          vehicle_count: vc,
          reference_price,
          dealerPrices,
        }),
      });

      const json = (await res.json().catch(() => null)) as CreateOfferApi | null;
      if (!json) throw new Error("Invalid response");
      if (!res.ok || json.ok === false) throw new Error((json as any)?.error ?? `HTTP ${res.status}`);

      const newId = String((json as any).offer?.id ?? "");
      setCreateOpen(false);
      setCreateState({ status: "idle" });
      await refreshOffers();
      if (newId) setSelectedOfferId(newId);
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  useEffect(() => {
    if (!selectedOfferId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedOfferId(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOfferId]);

  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Teklifler</h1>
        <Link
          href="/price-researches"
          style={{
            border: "1px solid rgba(0,0,0,0.15)",
            background: "#111827",
            color: "#fff",
            borderRadius: 10,
            padding: "9px 11px",
            cursor: "pointer",
            font: "inherit",
            textDecoration: "none",
          }}
        >
          Teklif Oluştur (Araştırmadan)
        </Link>
      </div>
      {state.status === "loading" && <p style={{ marginTop: 12 }}>Loading…</p>}
      {state.status === "error" && (
        <p style={{ marginTop: 12, color: "#b91c1c" }}>{state.message}</p>
      )}
      {state.status === "success" && (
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
                placeholder="Ara: teklif no / müşteri / araç / durum"
                aria-label="Teklif arama"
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
                {filteredOffers.length} / {state.data.length}
              </span>

            </div>
          </div>

          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed" }}>
            <thead>
              <tr>
                <th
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
                  Durum
                </th>
                <th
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
                  Teklif No
                </th>
                <th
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
                  Tarih
                </th>
                <th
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
                  Müşteri
                </th>
                <th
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
                  Araç Adedi
                </th>
                <th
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
                  Araç Bilgisi
                </th>
                <th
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
                    width: 180,
                  }}
                >
                  İşlemler
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredOffers.map((row, index) => {
                const id = String(row.id ?? "");
                const offerNo = String(row.offer_no ?? id);
                const status = statusLabel(row.status);
                const date = formatDate(row.offer_date ?? row.created_at ?? row.date);
                const vehicleCount =
                  typeof row.vehicle_count === "number" ? row.vehicle_count : "-";
                const customerId = String(row.customer_id ?? "");
                const vehicleId = String(row.vehicle_id ?? "");
                const customer = customerLabel(row.customer, customerId);
                const vehicle = vehicleLabel(row.vehicle, vehicleId);

                return (
                  <tr
                    key={id || String(index)}
                    style={{
                      borderTop: index === 0 ? "none" : "1px solid rgba(0,0,0,0.08)",
                    }}
                  >
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 150 }}>
                      {status}
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 150 }}>
                      <button
                        type="button"
                        onClick={() => setSelectedOfferId(id)}
                        style={{
                          padding: 0,
                          background: "transparent",
                          border: "none",
                          color: "#2563eb",
                          textDecoration: "underline",
                          cursor: "pointer",
                          font: "inherit",
                        }}
                      >
                        {offerNo}
                      </button>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 120 }}>
                      {date}
                    </td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, width: 260 }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={customer}>
                        {customer}
                      </div>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5, width: 110 }}>
                      {vehicleCount}
                    </td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5 }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={vehicle}>
                        {vehicle}
                      </div>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", width: 180 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <button
                          type="button"
                          onClick={() => setSelectedOfferId(id)}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            background: "white",
                            borderRadius: 10,
                            padding: "6px 10px",
                            cursor: "pointer",
                            font: "inherit",
                            fontSize: 13,
                          }}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteOffer(id)}
                          disabled={deletingOfferId === id}
                          style={{
                            border: "1px solid rgba(220,38,38,0.35)",
                            background: "rgba(220,38,38,0.06)",
                            color: "#b91c1c",
                            borderRadius: 10,
                            padding: "6px 10px",
                            cursor: deletingOfferId === id ? "not-allowed" : "pointer",
                            font: "inherit",
                            fontSize: 13,
                          }}
                        >
                          {deletingOfferId === id ? "Siliniyor…" : "Sil"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredOffers.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}>
                    Sonuç bulunamadı.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      {selectedOfferId ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedOfferId(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 50,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(980px, 100%)",
              maxHeight: "min(90vh, 900px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                marginBottom: 10,
              }}
            >
              <strong>Teklif Detayı</strong>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <Link href={`/offers/${selectedOfferId}`}>Tam sayfada aç</Link>
                <button
                  type="button"
                  onClick={() => setSelectedOfferId(null)}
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
            </div>

            <OfferDetail
              id={selectedOfferId}
              printMode="modal"
              onOfferUpdated={() => {
                void refreshOffers();
              }}
            />
          </div>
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
              <strong>Teklif Ver</strong>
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

            {createState.status === "loading" ? (
              <p style={{ marginTop: 12 }}>Form yükleniyor…</p>
            ) : null}
            {createState.status === "error" ? (
              <p style={{ marginTop: 12, color: "#b91c1c" }}>{createState.message}</p>
            ) : null}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Müşteri</span>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  disabled={createState.status === "loading" || createState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  {customers.map((c) => (
                    <option key={String(c.id)} value={String(c.id)}>
                      {customerOptionLabel(c)}
                    </option>
                  ))}
                </select>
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
                      {dealersFiltered.length === 0 ? (
                        <option value="">Bu marka için bayi yok</option>
                      ) : null}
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
                  <div style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>
                    Kredili fiyat girilen satırlar için kredi detayları
                  </div>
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
                        <div style={{ color: "rgba(17,24,39,0.7)", fontSize: 13 }}>
                          Satır {idx + 1}
                        </div>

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
                onClick={() => void onCreateOffer()}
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
                {createState.status === "saving" ? "Kaydediliyor…" : "Teklifi Oluştur"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

