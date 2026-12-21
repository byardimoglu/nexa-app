"use client";

import BrandLogo from "../_components/BrandLogo";
import ui from "@/app/_components/panelUi.module.css";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  NO_ADVANTAGE_SHORT,
  formatPercentInput,
  hasAdvantage,
  parsePercentInput,
} from "@/lib/format/try";
import { brandKey, normalizeForCompare } from "@/lib/text/normalize";

import { OfferDetail } from "./[id]/OfferDetail";

import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";

import styles from "./offers.module.css";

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
  if (s === "sent") return "Müşteriye gönderildi";
  if (s === "approved") return "Onaylandı";
  if (s === "rejected") return "Reddedildi";
  if (s === "sold") return "Satıldı";
  return s || "-";
}

/** Durum çipi: bütün panel sayfalarında aynı anlam, aynı görünüm. */
function statusChipClass(status: unknown): string {
  const s = typeof status === "string" ? status : "";
  if (s === "sent") return ui.statusSent;
  if (s === "approved") return ui.statusApproved;
  if (s === "rejected") return ui.statusRejected;
  if (s === "sold") return ui.statusSold;
  return ui.statusDraft;
}

type StatusFilter = "all" | "draft" | "sent" | "approved" | "rejected";

const STATUS_FILTERS: ReadonlyArray<readonly [StatusFilter, string]> = [
  ["all", "Tümü"],
  ["draft", "Taslak"],
  ["sent", "Müşteriye gönderildi"],
  ["approved", "Onaylandı"],
  ["rejected", "Reddedildi"],
];

/** "Onaylandı" süzgeci satılmış teklifleri de gösterir: ikisi de olumlu sonuç. */
function matchesStatus(status: unknown, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  const s = typeof status === "string" ? status : "";
  if (filter === "approved") return s === "approved" || s === "sold";
  return s === filter;
}

function customerKindLabel(customer: unknown): string {
  if (!customer || typeof customer !== "object") return "";
  const type = (customer as Record<string, unknown>).type;
  if (type === "corporate") return "Kurumsal";
  if (type === "individual") return "Bireysel";
  return "";
}

/** 870400 -> "870.400 ₺" (taslaklardaki yazım). */
function formatMoneyTr(value: number): string {
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.round(value))} ₺`;
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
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

// No model year here: the list already has its own "Model Yılı" column, which
// reads the offer's own year rather than the catalog year on the vehicle record.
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
    if (parts.length > 0) {
      return parts.join(" ");
    }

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

  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)}\u00a0₺`;
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function getScalarString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return "";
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

  return parts.length ? parts.join(" ") : id;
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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Önce arama: durum çiplerindeki sayılar aramaya uyan teklifleri sayar.
  const searchedOffers = useMemo(() => {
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
      // Searched separately now that the label carries no year: the same value the
      // "Model Yılı" column shows, so typing 2026 still finds the row.
      const modelYear =
        getScalarString(row, "model_year") ||
        getScalarString(row.vehicle, "model_year") ||
        getScalarString(row.vehicle, "registration_year") ||
        getScalarString(row.vehicle, "year");
      const haystack = normalize(
        [offerNo, customer, vehicle, modelYear, statusLabel(row.status)].join(" "),
      );
      return haystack.includes(nq);
    });
  }, [search, state]);

  const filteredOffers = useMemo(
    () => searchedOffers.filter((row) => matchesStatus(row.status, statusFilter)),
    [searchedOffers, statusFilter],
  );

  const statusCounts = useMemo(
    () =>
      Object.fromEntries(
        STATUS_FILTERS.map(([key]) => [key, searchedOffers.filter((row) => matchesStatus(row.status, key)).length]),
      ) as Record<StatusFilter, number>,
    [searchedOffers],
  );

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

        const credit_interest_rate = parsePercentInput(d.credit_interest_rate);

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

  useEffect(() => {
    if (!createOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && createState.status !== "saving") setCreateOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createOpen, createState.status]);

  const createBusy = createState.status === "loading" || createState.status === "saving";

  /** Bir satırın tabloda ve mobil kartta gösterilen hâli. */
  function rowView(row: Record<string, unknown>, index: number) {
    const id = String(row.id ?? "");
    const offerNo = String(row.offer_no ?? id);
    const date = formatDate(row.offer_date ?? row.created_at ?? row.date);
    const vehicleCount = typeof row.vehicle_count === "number" ? row.vehicle_count : "-";
    const customer = customerLabel(row.customer, String(row.customer_id ?? ""));
    const customerKind = customerKindLabel(row.customer);
    const vehicle = vehicleLabel(row.vehicle, String(row.vehicle_id ?? ""));
    // An offer can cover several brands/models; the header names the primary one.
    const vehicleVariety = getNumber(row, "vehicle_variety") ?? 0;
    const extraVehicles = Math.max(0, vehicleVariety - 1);
    const vehicleYear =
      getScalarString(row, "model_year") ||
      getScalarString(row.vehicle, "model_year") ||
      getScalarString(row.vehicle, "registration_year") ||
      getScalarString(row.vehicle, "year") ||
      "";
    const firstWord = vehicle.split(" ")[0] ?? "";
    const hasBrandLogo = Boolean(getBrandLogoSrc(firstWord));
    // Teklifte kayıtlı net avantaj (bayi fiyatları kaydedilirken hesaplanır).
    const net = getNumber(row, "net_total_advantage");
    const netText = net === null ? "—" : hasAdvantage(net) ? formatMoneyTr(net) : NO_ADVANTAGE_SHORT;
    // Çok araçlı teklifte toplam, araçların hepsi alınırsa geçerli.
    const netSub = net !== null && hasAdvantage(net) && extraVehicles > 0 ? "tümü alınırsa" : "";

    return {
      key: id || String(index),
      id,
      offerNo,
      date,
      vehicleCount,
      customer,
      customerKind,
      vehicle,
      vehicleVariety,
      extraVehicles,
      vehicleYear,
      firstWord,
      hasBrandLogo,
      netText,
      netSub,
      status: row.status,
    };
  }

  const views = filteredOffers.map(rowView);

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Teklifler</h1>
          <span className={ui.meta}>
            {state.status === "success"
              ? `${state.data.length} teklif · durumlarını yönetin, PDF'i indirin veya e-postayla gönderin`
              : "Hazırlanan teklifleri izleyin ve durumlarını yönetin"}
          </span>
        </div>
        <div className={ui.actions}>
          <Link href="/price-researches" className={`${ui.btn} ${ui.btnPrimary}`}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M7 1v12M1 7h12" />
            </svg>
            Taslaktan teklif oluştur
          </Link>
        </div>
      </div>

      {state.status === "loading" ? <p className={ui.note}>Teklifler yükleniyor…</p> : null}
      {state.status === "error" ? <p className={ui.errorText}>{state.message}</p> : null}

      {state.status === "success" ? (
        <>
          <div className={styles.filterRow}>
            <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Durum filtresi">
              {STATUS_FILTERS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={ui.chip}
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                  <span className={styles.chipCount}>{statusCounts[key]}</span>
                </button>
              ))}
            </div>
            <label className={`${ui.search} ${styles.searchBox}`}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ color: "var(--p-muted)", flex: "none" }}>
                <circle cx="8" cy="8" r="5.5" />
                <path d="M12.5 12.5L16 16" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="No, müşteri, araç veya durum"
                aria-label="Teklif arama"
              />
            </label>
          </div>

          <div className={ui.countLine}>
            <span>
              {filteredOffers.length} / {state.data.length} teklif
            </span>
            {search.trim() || statusFilter !== "all" ? (
              <button
                type="button"
                className={ui.linkBtn}
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                }}
              >
                Temizle
              </button>
            ) : null}
          </div>

          <div className={ui.tableWrap}>
            <table className={`${ui.tableFluid} ${styles.offerTable}`}>
              <thead>
                <tr>
                  <th scope="col">No</th>
                  <th scope="col">Müşteri</th>
                  <th scope="col">Araçlar</th>
                  <th scope="col" className={ui.right}>Adet</th>
                  <th scope="col" className={ui.right}>Net avantaj</th>
                  <th scope="col">Durum</th>
                  <th scope="col" className={ui.right}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {views.map((v) => (
                  <tr key={v.key}>
                    <td>
                      <div className={ui.cellStack}>
                        <button
                          type="button"
                          className={styles.offerNo}
                          onClick={() => setSelectedOfferId(v.id)}
                          aria-haspopup="dialog"
                        >
                          {v.offerNo}
                        </button>
                        <span className={`${ui.sub} ${ui.num}`}>{v.date}</span>
                      </div>
                    </td>
                    <td>
                      <div className={`${ui.cellStack} ${styles.customerCell}`}>
                        <span className={`${ui.semibold} ${styles.wrapAny}`}>{v.customer}</span>
                        {v.customerKind ? <span className={ui.sub}>{v.customerKind}</span> : null}
                      </div>
                    </td>
                    <td>
                      <div className={styles.vehCell}>
                        {v.hasBrandLogo ? <BrandLogo brand={v.firstWord} size={20} /> : null}
                        <div className={ui.cellStack}>
                          <span className={styles.vehLabel}>
                            {v.vehicle}
                            {v.extraVehicles > 0 ? (
                              <span
                                className={`${ui.badge} ${ui.badgeInfo} ${styles.moreBadge}`}
                                title={`Bu teklifte ${v.vehicleVariety} farklı araç var`}
                              >
                                +{v.extraVehicles} araç
                              </span>
                            ) : null}
                          </span>
                          {v.vehicleYear ? (
                            <span className={`${ui.sub} ${ui.num}`}>Model yılı {v.vehicleYear}</span>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className={`${ui.right} ${ui.num} ${ui.semibold}`}>{v.vehicleCount}</td>
                    <td className={`${ui.right} ${ui.num}`}>
                      <div className={ui.cellStackRight}>
                        <span className={ui.strong}>{v.netText}</span>
                        {v.netSub ? <span className={`${ui.sub} ${styles.nowrap}`}>{v.netSub}</span> : null}
                      </div>
                    </td>
                    <td>
                      <span className={`${ui.status} ${statusChipClass(v.status)}`}>{statusLabel(v.status)}</span>
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={`${ui.btn} ${ui.btnSecondary} ${styles.smallBtn}`}
                          onClick={() => setSelectedOfferId(v.id)}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger} ${styles.smallBtn}`}
                          onClick={() => void onDeleteOffer(v.id)}
                          disabled={deletingOfferId === v.id}
                          aria-label={`${v.offerNo} teklifini sil`}
                        >
                          {deletingOfferId === v.id ? "Siliniyor…" : "Sil"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {views.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={ui.muted}>
                      Bu filtrede teklif yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {views.map((v) => (
              <div key={v.key} className={styles.card}>
                <div className={styles.cardTop}>
                  <div className={ui.cellStack}>
                    <button
                      type="button"
                      className={styles.offerNo}
                      onClick={() => setSelectedOfferId(v.id)}
                      aria-haspopup="dialog"
                    >
                      {v.offerNo}
                    </button>
                    <span className={`${ui.sub} ${ui.num}`}>{v.date}</span>
                  </div>
                  <span className={`${ui.status} ${statusChipClass(v.status)}`}>{statusLabel(v.status)}</span>
                </div>
                <div className={ui.cellStack}>
                  <span className={`${ui.strong} ${styles.wrapAny}`}>{v.customer}</span>
                  <div className={styles.vehCell}>
                    {v.hasBrandLogo ? <BrandLogo brand={v.firstWord} size={18} /> : null}
                    <span className={ui.vehPkg}>
                      {v.vehicle}
                      {v.vehicleYear ? ` · ${v.vehicleYear}` : ""}
                      {v.extraVehicles > 0 ? (
                        <span className={`${ui.badge} ${ui.badgeInfo} ${styles.moreBadge}`}>+{v.extraVehicles} araç</span>
                      ) : null}
                    </span>
                  </div>
                </div>
                <div className={ui.vPriceRow}>
                  <div className={ui.cellStack}>
                    <span className={ui.label}>Net avantaj</span>
                    <span className={ui.big}>{v.netText}</span>
                  </div>
                  <div className={ui.cellStackRight}>
                    <span className={ui.label}>Adet</span>
                    <span className={ui.big}>{v.vehicleCount}</span>
                  </div>
                </div>
                <div className={styles.cardActions}>
                  <button
                    type="button"
                    className={`${ui.btn} ${ui.btnSecondary}`}
                    onClick={() => setSelectedOfferId(v.id)}
                  >
                    Düzenle
                  </button>
                  <button
                    type="button"
                    className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                    onClick={() => void onDeleteOffer(v.id)}
                    disabled={deletingOfferId === v.id}
                    aria-label={`${v.offerNo} teklifini sil`}
                  >
                    {deletingOfferId === v.id ? "Siliniyor…" : "Sil"}
                  </button>
                </div>
              </div>
            ))}
            {views.length === 0 ? <p className={ui.empty}>Bu filtrede teklif yok.</p> : null}
          </div>
        </>
      ) : null}

      {selectedOfferId ? (
        <div className={ui.backdrop} onClick={() => setSelectedOfferId(null)}>
          <section
            className={styles.detailSheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="offer-detail-sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.detailBar}>
              <h2 id="offer-detail-sheet-title" className={ui.h3}>
                Teklif detayı
              </h2>
              <div className={styles.detailBarActions}>
                <Link href={`/offers/${selectedOfferId}`} className={ui.linkBtn}>
                  Tam sayfada aç
                </Link>
                <button type="button" className={ui.closeBtn} onClick={() => setSelectedOfferId(null)}>
                  Kapat
                </button>
              </div>
            </div>
            <div className={styles.detailBody}>
              <OfferDetail
                id={selectedOfferId}
                printMode="modal"
                onOfferUpdated={() => {
                  void refreshOffers();
                }}
              />
            </div>
          </section>
        </div>
      ) : null}

      {createOpen ? (
        <div
          className={ui.backdrop}
          onClick={() => {
            if (createState.status === "saving") return;
            setCreateOpen(false);
          }}
        >
          <section
            className={`${ui.sheet} ${styles.formSheet}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="offer-create-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <h2 id="offer-create-title" className={ui.h2}>
                Teklif ver
              </h2>
              <button
                type="button"
                className={ui.closeBtn}
                onClick={() => {
                  if (createState.status === "saving") return;
                  setCreateOpen(false);
                }}
              >
                Kapat
              </button>
            </div>

            {createState.status === "loading" ? <p className={ui.note}>Form yükleniyor…</p> : null}
            {createState.status === "error" ? <p className={ui.errorText}>{createState.message}</p> : null}

            <div className={ui.form}>
              <label className={ui.fieldLabel}>
                Müşteri
                <select
                  className={ui.input}
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  disabled={createBusy}
                >
                  {customers.map((c) => (
                    <option key={String(c.id)} value={String(c.id)}>
                      {customerOptionLabel(c)}
                    </option>
                  ))}
                </select>
              </label>

              <label className={ui.fieldLabel}>
                Araç markası
                <select
                  className={ui.input}
                  value={vehicleBrand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setVehicleBrand(nextBrand);
                    setVehicleId("");
                  }}
                  disabled={createBusy}
                >
                  <option value="">Marka seçin…</option>
                  {vehicleBrandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label className={`${ui.fieldLabel} ${ui.formWide}`}>
                Araç
                <select
                  className={ui.input}
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  disabled={createBusy || !vehicleBrand.trim()}
                >
                  <option value="">{vehicleBrand.trim() ? "Araç seçin…" : "Önce marka seçin…"}</option>
                  {vehiclesFiltered.map((v) => (
                    <option key={String(v.id)} value={String(v.id)}>
                      {vehicleOptionLabel(v)}
                    </option>
                  ))}
                </select>
              </label>

              <label className={ui.fieldLabel}>
                Araç adedi
                <input
                  className={ui.input}
                  value={vehicleCount}
                  onChange={(e) => setVehicleCount(e.target.value)}
                  inputMode="numeric"
                  disabled={createBusy}
                />
              </label>

              <label className={ui.fieldLabel}>
                Referans fiyat
                <input
                  className={ui.input}
                  value={referencePrice}
                  onChange={(e) => setReferencePrice(formatTryCurrencyInput(e.target.value))}
                  inputMode="numeric"
                  placeholder="(Opsiyonel)"
                  disabled={createBusy}
                />
              </label>
            </div>

            <div className={ui.sectionHead}>
              <h3 className={ui.h3}>Bayi teklifleri</h3>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnSecondary}`}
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
                disabled={createBusy}
              >
                Bayi ekle
              </button>
            </div>

            {dealerDrafts.map((row, idx) => (
              <div key={idx} className={styles.dealerRow}>
                <select
                  className={ui.input}
                  value={row.dealer_id}
                  aria-label={`Satır ${idx + 1}: bayi`}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, dealer_id: next } : p)));
                  }}
                  disabled={createBusy}
                >
                  {dealersFiltered.length === 0 ? <option value="">Bu marka için bayi yok</option> : null}
                  {dealersFiltered.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {dealerOptionLabel(d)}
                    </option>
                  ))}
                </select>

                <input
                  className={ui.input}
                  value={row.cash_price}
                  aria-label={`Satır ${idx + 1}: nakit fiyat`}
                  onChange={(e) => {
                    const next = formatTryCurrencyInput(e.target.value);
                    setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, cash_price: next } : p)));
                  }}
                  inputMode="numeric"
                  placeholder="Nakit fiyat"
                  disabled={createBusy}
                />

                <input
                  className={ui.input}
                  value={row.credit_price}
                  aria-label={`Satır ${idx + 1}: kredili fiyat`}
                  onChange={(e) => {
                    const next = formatTryCurrencyInput(e.target.value);
                    setDealerDrafts((prev) => prev.map((p, i) => (i === idx ? { ...p, credit_price: next } : p)));
                  }}
                  inputMode="numeric"
                  placeholder="Kredili fiyat"
                  disabled={createBusy}
                />

                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnSecondary}`}
                  onClick={() => setDealerDrafts((prev) => prev.filter((_, i) => i !== idx))}
                  disabled={createBusy || dealerDrafts.length <= 1}
                >
                  Sil
                </button>
              </div>
            ))}

            {dealerDrafts.some((d) => digitsOnly(d.credit_price).length > 0) ? (
              <>
                <p className={ui.note}>Kredili fiyat girilen satırlar için kredi detayları</p>
                {dealerDrafts.map((row, idx) => {
                  const hasCredit = digitsOnly(row.credit_price).length > 0;
                  if (!hasCredit) return null;
                  return (
                    <div key={`credit-${idx}`} className={styles.creditRow}>
                      <span className={ui.muted}>Satır {idx + 1}</span>

                      <input
                        className={ui.input}
                        value={row.credit_amount}
                        aria-label={`Satır ${idx + 1}: kredi tutarı`}
                        onChange={(e) => {
                          const next = formatTryCurrencyInput(e.target.value);
                          setDealerDrafts((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, credit_amount: next } : p)),
                          );
                        }}
                        inputMode="numeric"
                        placeholder="Kredi tutarı"
                        disabled={createBusy}
                      />

                      <select
                        className={ui.input}
                        value={row.credit_term_months}
                        aria-label={`Satır ${idx + 1}: vade`}
                        onChange={(e) => {
                          const next = e.target.value;
                          setDealerDrafts((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, credit_term_months: next } : p)),
                          );
                        }}
                        disabled={createBusy}
                      >
                        {Array.from({ length: 60 }, (_, i) => i + 1).map((m) => (
                          <option key={m} value={String(m)}>
                            {m} ay
                          </option>
                        ))}
                      </select>

                      <input
                        className={ui.input}
                        value={row.credit_interest_rate}
                        aria-label={`Satır ${idx + 1}: faiz`}
                        onChange={(e) => {
                          const next = formatPercentInput(e.target.value);
                          setDealerDrafts((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, credit_interest_rate: next } : p)),
                          );
                        }}
                        inputMode="decimal"
                        placeholder="Faiz (örn. 1,77)"
                        disabled={createBusy}
                      />
                    </div>
                  );
                })}
              </>
            ) : null}

            <div className={`${ui.actions} ${styles.formActions}`}>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnSecondary}`}
                onClick={() => {
                  if (createState.status === "saving") return;
                  setCreateOpen(false);
                }}
              >
                Vazgeç
              </button>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnPrimary}`}
                onClick={() => void onCreateOffer()}
                disabled={createBusy}
              >
                {createState.status === "saving" ? "Kaydediliyor…" : "Teklifi oluştur"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
