"use client";

import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { useEffect, useMemo, useRef, useState } from "react";

import BrandLogo from "@/app/_components/BrandLogo";
import PlakasizLogo from "@/app/_components/PlakasizLogo";
import ui from "@/app/_components/panelUi.module.css";
import { brandKey, normalizeForCompare } from "@/lib/text/normalize";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";

import styles from "./opportunities.module.css";

const OPPORTUNITIES_PDF_EXPORT_WIDTH = 1500;
const OPPORTUNITIES_PDF_CAPTURE_SCALE = 2.2;
const OPPORTUNITIES_PDF_JPEG_QUALITY = 0.84;

type ApiErr = { ok: false; error: string };

type ApiOk<T> = { ok: true } & T;

type ListApi<T> = ApiOk<{ data: T[]; count?: number }> | ApiErr;

type CreateApi = ApiOk<{ opportunity: Record<string, unknown> }> | ApiErr;

type UpdateApi = ApiOk<{ opportunity: Record<string, unknown> }> | ApiErr;

type DeleteApi = ApiOk<{ id: string }> | ApiErr;

type VehicleRow = { id: string; brand?: string | null } & Record<string, unknown>;

type DealerRow = { id: string; brand?: string | null; dealer_name?: string | null; city?: string | null } & Record<string, unknown>;

/** API satırı: bilinen alanlar tipli, gerisi serbest. */
type OpportunityRow = Record<string, unknown> & {
  vehicle?: VehicleRow | null;
  dealer?: DealerRow | null;
  model_year?: unknown;
  min_vehicle_count?: unknown;
  special_price?: unknown;
  dealer_price?: unknown;
  list_price?: unknown;
};

type VehiclePriceRow = {
  id: string;
  vehicle_id: string;
  list_price: number | null;
  price_date: string | null;
  created_at?: string | null;
};

type OpportunityHistoryRow = {
  id: string;
  vehicle_id: string;
  deal_date: string | null;
  special_price: number | null;
  dealer_price: number | null;
};

/** Boş değerler ekranda tek tip görünsün. */
const EMPTY = "—";

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return EMPTY;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return EMPTY;
  return d.toLocaleDateString("tr-TR");
}

function formatIsoDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  // allow YYYY-MM-DD
  return value.slice(0, 10);
}

function formatIsoDateTr(value: unknown): string {
  if (typeof value !== "string" || !value) return EMPTY;
  const s = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return EMPTY;
  return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTry(n: unknown): string {
  const num = typeof n === "number" ? n : typeof n === "string" ? Number(n) : NaN;
  if (!Number.isFinite(num)) return EMPTY;
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(num))} ₺`;
}

function formatTryInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(n))}\u00a0₺`;
}

function parseTryInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function formatPctChange(value: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  const digits = abs < 0.01 ? 2 : 1;
  const s = new Intl.NumberFormat("tr-TR", {
    style: "percent",
    minimumFractionDigits: digits,
  }).format(value);
  return value > 0 ? `+${s}` : s;
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function getScalarString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function vehicleModelYear(v: VehicleRow): string {
  const modelYear = getScalarString(v, "model_year");
  if (modelYear) return modelYear;

  const registrationYear = getScalarString(v, "registration_year");
  if (registrationYear) return registrationYear;

  const year = getScalarString(v, "year");
  return year;
}

// No model year here: the year belongs to the opportunity row, and this page
// already prints it in its own "Model Yılı" column.
function vehicleOptionLabel(v: VehicleRow): string {
  const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name"), getString(v, "engine_power")].filter(Boolean);
  return parts.length ? parts.join(" ") : String(v.id ?? "");
}

/** Tabloda iki satır: kalın marka + model, altında paket ve güç (paket adında güç zaten yazıyorsa tekrar etmez). */
function vehicleTitleParts(v: VehicleRow | null | undefined, fallback: string): { name: string; pkg: string } {
  if (!v) return { name: fallback || EMPTY, pkg: "" };
  const name = [getString(v, "brand"), getString(v, "model")].filter(Boolean).join(" ");
  const pkgName = getString(v, "package_name");
  const power = getString(v, "engine_power");
  const powerNum = (power.match(/\d+/) ?? [""])[0];
  const pkgParts = [pkgName];
  if (power && !(powerNum && pkgName.includes(powerNum))) pkgParts.push(power);
  return { name: name || vehicleOptionLabel(v), pkg: pkgParts.filter(Boolean).join(" · ") };
}

function dealerOptionLabel(d: DealerRow): string {
  const name = getString(d, "dealer_name") || "Bayi";
  const city = getString(d, "city");
  const brand = getString(d, "brand");
  const suffix = [brand, city].filter(Boolean).join(" / ");
  return suffix ? `${name} — ${suffix}` : name;
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function istanbulTodayISODate(): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const byType = new Map(parts.map((p) => [p.type, p.value] as const));
  const year = byType.get("year") ?? "1970";
  const month = byType.get("month") ?? "01";
  const day = byType.get("day") ?? "01";
  return `${year}-${month}-${day}`;
}

function isoMonth(value: string): string {
  // YYYY-MM-DD -> YYYY-MM
  return value ? value.slice(0, 7) : "";
}

const MONTH_FMT = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" });

/** "2026-03" → "Mart 2026" (yalnızca gösterim). */
function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  const s = MONTH_FMT.format(new Date(y, m - 1, 1));
  return s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
}

function modelYearOf(r: OpportunityRow, vehicle: VehicleRow | null): string {
  const explicitYearRaw = r.model_year;
  const explicitYear =
    typeof explicitYearRaw === "number"
      ? String(explicitYearRaw)
      : typeof explicitYearRaw === "string" && explicitYearRaw.trim()
        ? explicitYearRaw.trim()
        : "";
  return explicitYear || (vehicle ? vehicleModelYear(vehicle) : "");
}

function advantageOf(r: OpportunityRow): number {
  const sp = r.special_price;
  const dp = r.dealer_price;
  const spN = typeof sp === "number" ? sp : Number(sp);
  const dpN = typeof dp === "number" ? dp : Number(dp);
  return Number.isFinite(spN) && Number.isFinite(dpN) ? dpN - spN : NaN;
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className={styles.muted}
    >
      <circle cx="8" cy="8" r="5.5" />
      <path d="M12.5 12.5L16 16" />
    </svg>
  );
}

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: OpportunityRow[] }
  >({ status: "loading" });

  const [search, setSearch] = useState("");
  const [monthFilter, setMonthFilter] = useState(() => isoMonth(istanbulTodayISODate()));
  const [showAll, setShowAll] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [dealers, setDealers] = useState<DealerRow[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OpportunityRow | null>(null);
  const [formState, setFormState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "saving" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [dealDate, setDealDate] = useState(istanbulTodayISODate());
  const [vehicleBrand, setVehicleBrand] = useState("");
  const [vehicleYear, setVehicleYear] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [minVehicleCount, setMinVehicleCount] = useState("1");
  const [specialPrice, setSpecialPrice] = useState("");
  const [dealerPrice, setDealerPrice] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [note, setNote] = useState("");

  const [dealerReveal, setDealerReveal] = useState<Record<string, boolean>>({});

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyVehicle, setHistoryVehicle] = useState<{ id: string; label: string } | null>(null);
  const [historyState, setHistoryState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; prices: VehiclePriceRow[]; opps: OpportunityHistoryRow[] }
  >({ status: "idle" });

  async function loadList() {
    setState({ status: "loading" });
    try {
      const qs = new URLSearchParams();
      qs.set("limit", "500");
      if (showAll) {
        qs.set("all", "1");
      } else if (monthFilter) {
        qs.set("month", monthFilter);
      }

      const res = await fetch(`/api/opportunities?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as ListApi<OpportunityRow> | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      setState({ status: "success", data: json.data ?? [] });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  useEffect(() => {
    void loadList();
  }, [monthFilter, showAll]);

  const rows = useMemo(() => (state.status === "success" ? state.data : []), [state]);

  const filteredRows = useMemo(() => {
    const q = normalize(search.trim());
    if (!q) return rows;

    return rows.filter((r) => {
      const id = getString(r, "id");
      const dealDate = getString(r, "deal_date") || getString(r, "created_at");
      const vehicle = r.vehicle;
      const dealer = r.dealer;

      const brand = vehicle ? getString(vehicle, "brand") : "";
      const vehicleLabel = vehicle ? vehicleOptionLabel(vehicle) : getString(r, "vehicle_id");
      const dealerLabel = dealer ? dealerOptionLabel(dealer) : getString(r, "dealer_id");
      const note = getString(r, "note");
      // Searched separately now that the label carries no year: the same value the
      // "Model Yılı" column shows, so typing 2026 still finds the row.
      const modelYear =
        getScalarString(r, "model_year") || (vehicle ? vehicleModelYear(vehicle) : "");

      const hay = normalize([id, dealDate, brand, vehicleLabel, modelYear, dealerLabel, note].filter(Boolean).join(" "));
      return hay.includes(q);
    });
  }, [rows, search]);

  // Listede görünen satırların ortalama avantajı (bayi fiyatı − özel fiyat); yalnızca yüklenmiş veriden.
  const avgAdvantage = useMemo(() => {
    const values = filteredRows.map(advantageOf).filter((n) => Number.isFinite(n));
    if (!values.length) return null;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }, [filteredRows]);

  const vehicleBrandOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehicles) {
      if (isGazelleVehicle(v as unknown as Record<string, unknown>)) continue;
      const b = inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand);
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [vehicles]);

  const vehiclesByBrand = useMemo(() => {
    const b = brandKey(vehicleBrand);
    if (!b) return vehicles.filter((v) => !isGazelleVehicle(v as unknown as Record<string, unknown>));
    return vehicles.filter(
      (v) =>
        !isGazelleVehicle(v as unknown as Record<string, unknown>) &&
        (inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand)) === b,
    );
  }, [vehicleBrand, vehicles]);

  const vehicleYearOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehiclesByBrand) {
      const y = vehicleModelYear(v as VehicleRow);
      if (y) set.add(y);
    }

    // Araştırma / fırsat için model yılı serbest seçilebilsin diye 2020-2100 aralığını da ekle.
    for (let y = 2020; y <= 2100; y += 1) set.add(String(y));

    return Array.from(set).sort();
  }, [vehiclesByBrand]);

  const vehiclesFiltered = useMemo(() => {
    // Model yılı fırsat alanıdır; araç listesini filtrelemez.
    if (!vehicleId) return vehiclesByBrand;

    const exists = vehiclesByBrand.some((v) => String(v.id) === String(vehicleId));
    if (exists) return vehiclesByBrand;

    const selected = vehicles.find((v) => String(v.id) === String(vehicleId));
    return selected ? [selected, ...vehiclesByBrand] : vehiclesByBrand;
  }, [vehicles, vehiclesByBrand, vehicleId]);

  const dealersFiltered = useMemo(() => {
    const b = brandKey(vehicleBrand);
    if (!b) return dealers;
    return dealers.filter((d) => brandKey(d.brand) === b);
  }, [dealers, vehicleBrand]);

  async function ensureLookupsLoaded() {
    if (vehicles.length > 0 && dealers.length > 0) return;

    // Vehicles are paged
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

    // Sayfalama sırasında aynı araç iki kez gelirse React seçenek listesinde eski satırları bırakıyor.
    const uniqueVehicles = Array.from(new Map(allVehicles.map((v) => [String(v.id), v])).values());
    const vehiclesSorted = [...uniqueVehicles].sort((a, b) =>
      normalizeForCompare(vehicleOptionLabel(a)).localeCompare(normalizeForCompare(vehicleOptionLabel(b)), "tr-TR"),
    );

    const dealersRes = await fetch("/api/dealers?limit=1000", { cache: "no-store" });
    const dealersJson = (await dealersRes.json().catch(() => null)) as ListApi<DealerRow> | null;
    if (!dealersJson) throw new Error("Bayi listesi: geçersiz yanıt");
    if (dealersJson.ok === false) throw new Error(dealersJson.error);

    const dealersSorted = [...(dealersJson.data ?? [])].sort((a, b) => dealerOptionLabel(a).localeCompare(dealerOptionLabel(b), "tr"));

    setVehicles(vehiclesSorted);
    setDealers(dealersSorted);

    const currentVehicleId = vehicleId;
    const currentDealerId = dealerId;
    const currentBrand = brandKey(vehicleBrand);

    const selectedVehicle = currentVehicleId ? allVehicles.find((v) => String(v.id) === String(currentVehicleId)) : undefined;
    const selectedBrandFromVehicle = selectedVehicle ? brandKey(selectedVehicle.brand) : "";

    const brandToUse = selectedBrandFromVehicle || currentBrand;
    if (brandToUse) setVehicleBrand(brandToUse);

    const yearToUse = selectedVehicle ? vehicleModelYear(selectedVehicle) : "";
    if (yearToUse) setVehicleYear(yearToUse);

    const vehicleExists = Boolean(currentVehicleId && allVehicles.some((v) => String(v.id) === String(currentVehicleId)));
    const vehicleToUse = vehicleExists ? String(currentVehicleId) : "";
    setVehicleId(vehicleToUse);

    const dealerExists = Boolean(currentDealerId && dealersSorted.some((d) => String(d.id) === String(currentDealerId)));
    const defaultDealer = brandToUse
      ? dealersSorted.find((d) => brandKey(d.brand) === brandToUse)
      : undefined;
    const dealerToUse = dealerExists ? String(currentDealerId) : defaultDealer?.id ? String(defaultDealer.id) : "";
    if (dealerToUse) setDealerId(dealerToUse);
  }

  async function updateListPriceFromVehicle(nextVehicleId: string) {
    if (!nextVehicleId) {
      setListPrice("");
      return;
    }

    try {
      const res = await fetch(`/api/vehicle-prices?vehicle_id=${encodeURIComponent(nextVehicleId)}&limit=1`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; data: VehiclePriceRow[] }
        | { ok: false; error: string }
        | null;
      if (!json) return;
      if (json.ok === false) return;
      const first = (json.data ?? [])[0];
      if (!first) return;
      const lp = typeof first.list_price === "number" ? first.list_price : null;
      if (lp === null) return;
      setListPrice(formatTryInput(String(lp)));
    } catch {
      // ignore
    }
  }

  function resetForm() {
    setDealDate(istanbulTodayISODate());
    setMinVehicleCount("1");
    setVehicleBrand("");
    setVehicleYear("");
    setVehicleId("");
    setDealerId("");
    setSpecialPrice("");
    setDealerPrice("");
    setListPrice("");
    setNote("");
    setEditing(null);
  }

  async function openCreate() {
    setCreateOpen(true);
    setFormState({ status: "loading" });
    try {
      await ensureLookupsLoaded();
      resetForm();
      setFormState({ status: "idle" });
    } catch (e) {
      setFormState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function openEdit(row: OpportunityRow) {
    setCreateOpen(true);
    setEditing(row);
    setFormState({ status: "loading" });

    const deal_date = formatIsoDate(getString(row, "deal_date")) || istanbulTodayISODate();
    setDealDate(deal_date);

    const vId = getString(row, "vehicle_id");
    setVehicleId(vId);

    const vehicle = row.vehicle ?? undefined;
    setVehicleBrand(vehicle ? inferVehicleBrandKey(vehicle) || brandKey(getString(vehicle, "brand")) : "");
    const explicitYear = typeof row.model_year === "number" ? String(row.model_year) : "";
    const vYear = explicitYear || (vehicle ? vehicleModelYear(vehicle) : "");
    setVehicleYear(vYear);

    const dId = getString(row, "dealer_id");
    setDealerId(dId);

    const mvc = String(row.min_vehicle_count ?? "1");
    setMinVehicleCount(mvc);

    const sp = row.special_price;
    setSpecialPrice(sp === null || sp === undefined ? "" : formatTryInput(String(sp)));

    const dp = row.dealer_price;
    setDealerPrice(dp === null || dp === undefined ? "" : formatTryInput(String(dp)));

    const lp = row.list_price;
    setListPrice(lp === null || lp === undefined ? "" : formatTryInput(String(lp)));

    const n = getString(row, "note");
    setNote(n || "");

    try {
      await ensureLookupsLoaded();
      setFormState({ status: "idle" });
    } catch (e) {
      setFormState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function onSave() {
    const mvcN = Number(digitsOnly(minVehicleCount) || "1");
    const mvc = Math.max(1, Math.min(1_000_000, Math.trunc(mvcN)));

    const sp = parseTryInput(specialPrice);
    const dp = parseTryInput(dealerPrice);
    const lp = parseTryInput(listPrice);

    if (!vehicleId) {
      setFormState({ status: "error", message: "Araç seçin" });
      return;
    }
    if (sp === null) {
      setFormState({ status: "error", message: "Özel fiyat girin" });
      return;
    }
    if (dp === null) {
      setFormState({ status: "error", message: "Bayi fiyatı girin" });
      return;
    }

    const modelYearNum = vehicleYear ? Number(vehicleYear) : NaN;
    const model_year = Number.isFinite(modelYearNum) ? Math.trunc(modelYearNum) : null;

    setFormState({ status: "saving" });
    try {
      let savedMonth = "";
      if (!editing) {
        const res = await fetch("/api/opportunities", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            deal_date: dealDate,
            vehicle_id: vehicleId,
            dealer_id: dealerId || null,
            min_vehicle_count: mvc,
            special_price: sp,
            dealer_price: dp,
            list_price: lp,
            note: note.trim() ? note.trim() : null,
            model_year,
          }),
        });
        const json = (await res.json().catch(() => null)) as CreateApi | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (!res.ok || json.ok === false) throw new Error(("error" in json ? json.error : undefined) ?? `HTTP ${res.status}`);
        savedMonth = isoMonth(formatIsoDate(getString(json.opportunity, "deal_date")) || dealDate);
      } else {
        const id = getString(editing, "id");
        const res = await fetch(`/api/opportunities/${encodeURIComponent(id)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            deal_date: dealDate,
            vehicle_id: vehicleId,
            dealer_id: dealerId || null,
            min_vehicle_count: mvc,
            special_price: sp,
            dealer_price: dp,
            list_price: lp,
            note: note.trim() ? note.trim() : null,
            model_year,
          }),
        });
        const json = (await res.json().catch(() => null)) as UpdateApi | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (!res.ok || json.ok === false) throw new Error(("error" in json ? json.error : undefined) ?? `HTTP ${res.status}`);
        savedMonth = isoMonth(formatIsoDate(getString(json.opportunity, "deal_date")) || dealDate);
      }

      setCreateOpen(false);
      setEditing(null);
      setFormState({ status: "idle" });

      // If user is backfilling older months, auto-switch so the saved row is visible.
      if (!showAll && savedMonth && savedMonth !== monthFilter) {
        setMonthFilter(savedMonth);
      } else {
        await loadList();
      }
    } catch (e) {
      setFormState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function onDelete(row: OpportunityRow) {
    const id = getString(row, "id");
    if (!id) return;

    const ok = window.confirm("Bu fırsatı silmek istediğinize emin misiniz?");
    if (!ok) return;

    const res = await fetch(`/api/opportunities/${encodeURIComponent(id)}`, { method: "DELETE" });
    const json = (await res.json().catch(() => null)) as DeleteApi | null;
    if (!json) return window.alert("Geçersiz yanıt");
    if (!res.ok || json.ok === false) return window.alert(("error" in json ? json.error : undefined) ?? `HTTP ${res.status}`);

    await loadList();
  }

  async function openHistory(vehicleId: string, label: string) {
    setHistoryOpen(true);
    setHistoryVehicle({ id: vehicleId, label });
    setHistoryState({ status: "loading" });

    try {
      const [pricesRes, oppsRes] = await Promise.all([
        fetch(`/api/vehicle-prices?vehicle_id=${encodeURIComponent(vehicleId)}&limit=1000`, { cache: "no-store" }),
        fetch(`/api/opportunities?vehicle_id=${encodeURIComponent(vehicleId)}&all=1&limit=1000`, { cache: "no-store" }),
      ]);

      const pricesJson = (await pricesRes.json().catch(() => null)) as
        | { ok: true; data: VehiclePriceRow[] }
        | { ok: false; error: string }
        | null;
      if (!pricesJson) throw new Error("Geçersiz yanıt (liste fiyatları)");
      if (pricesJson.ok === false) throw new Error(pricesJson.error);

      const oppsJson = (await oppsRes.json().catch(() => null)) as
        | { ok: true; data: OpportunityHistoryRow[] }
        | { ok: false; error: string }
        | null;
      if (!oppsJson) throw new Error("Geçersiz yanıt (fırsatlar)");
      if (oppsJson.ok === false) throw new Error(oppsJson.error);

      setHistoryState({
        status: "success",
        prices: pricesJson.data ?? [],
        opps: oppsJson.data ?? [],
      });
    } catch (e) {
      setHistoryState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  function closeHistory() {
    setHistoryOpen(false);
    setHistoryVehicle(null);
    setHistoryState({ status: "idle" });
  }

  function closeForm() {
    if (formState.status === "saving") return;
    setCreateOpen(false);
    setEditing(null);
  }

  // Escape: önce üstteki pencere (fiyat geçmişi), sonra form kapanır. Kayıt sürerken form açık kalır.
  useEffect(() => {
    if (!historyOpen && !createOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (historyOpen) {
        setHistoryOpen(false);
        setHistoryVehicle(null);
        setHistoryState({ status: "idle" });
        return;
      }
      if (createOpen && formState.status !== "saving") {
        setCreateOpen(false);
        setEditing(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyOpen, createOpen, formState.status]);

  const historyRows = useMemo(() => {
    if (historyState.status !== "success") {
      return [] as Array<{
        key: string;
        period: string;
        dateKey: string;
        monthKey: string;
        idxInMonth: number;
        list_price: number | null;
        special_price: number | null;
        dealer_price: number | null;
        advantage: number | null;
        pctChangeVsPrev: number | null;
        deltaVsPrev: number | null;
      }>;
    }

    const priceRows = (historyState.prices ?? [])
      .map((p) => {
        const price_date = p.price_date ? String(p.price_date) : "";
        const created_at = p.created_at ? String(p.created_at) : "";
        const list_price = typeof p.list_price === "number" && Number.isFinite(p.list_price) ? p.list_price : null;
        return { price_date, created_at, list_price };
      })
      .filter((p) => Boolean(p.price_date))
      .sort((a, b) => {
        // Chronological ASC so we can collapse duplicates correctly.
        if (a.price_date !== b.price_date) return a.price_date.localeCompare(b.price_date);
        return a.created_at.localeCompare(b.created_at);
      });

    const byMonth = new Map<string, Array<{ price_date: string; created_at: string; list_price: number | null }>>();
    for (const r of priceRows) {
      const monthKey = r.price_date.slice(0, 7);
      const list = byMonth.get(monthKey) ?? [];
      list.push(r);
      byMonth.set(monthKey, list);
    }

    const changePoints: Array<{
      monthKey: string;
      idxInMonth: number;
      price_date: string;
      list_price: number | null;
    }> = [];

    for (const [monthKey, list] of byMonth.entries()) {
      const points: Array<{ price_date: string; list_price: number | null }> = [];
      for (const r of list) {
        const prev = points.length ? points[points.length - 1] : null;
        // Collapse consecutive duplicates but keep the latest capture date.
        if (prev && prev.list_price === r.list_price) {
          prev.price_date = r.price_date;
          continue;
        }
        points.push({ price_date: r.price_date, list_price: r.list_price });
      }

      for (let i = 0; i < points.length; i += 1) {
        changePoints.push({
          monthKey,
          idxInMonth: i,
          price_date: points[i].price_date,
          list_price: points[i].list_price,
        });
      }
    }

    // Opportunities (dealer/special) are monthly; apply the same values to all rows within the month.
    const oppByMonth = new Map<string, OpportunityHistoryRow>();
    for (const r of historyState.opps ?? []) {
      const dd = r.deal_date ? String(r.deal_date) : "";
      const key = dd ? dd.slice(0, 7) : "";
      if (!key) continue;
      const prev = oppByMonth.get(key);
      if (!prev) {
        oppByMonth.set(key, r);
        continue;
      }
      const prevDd = prev.deal_date ? String(prev.deal_date) : "";
      if (dd && (!prevDd || dd > prevDd)) oppByMonth.set(key, r);
    }

    // Newest first for display.
    const sorted = [...changePoints].sort((a, b) => b.price_date.localeCompare(a.price_date));

    return sorted.map((p, i) => {
      const period = p.idxInMonth === 0 ? p.monthKey : `${p.monthKey}/Zam${p.idxInMonth}`;

      const prev = sorted[i + 1];
      const prevPrice = prev?.list_price;
      const curPrice = p.list_price;
      const pctChangeVsPrev =
        typeof prevPrice === "number" && prevPrice > 0 && typeof curPrice === "number"
          ? (curPrice - prevPrice) / prevPrice
          : null;
      const deltaVsPrev =
        typeof prevPrice === "number" && prevPrice > 0 && typeof curPrice === "number" ? curPrice - prevPrice : null;

      const o = oppByMonth.get(p.monthKey);
      const sp = o?.special_price ?? null;
      const dp = o?.dealer_price ?? null;
      const advantage = typeof dp === "number" && typeof sp === "number" ? dp - sp : null;

      return {
        key: `${p.monthKey}|${p.price_date}|${p.idxInMonth}`,
        period,
        dateKey: p.price_date,
        monthKey: p.monthKey,
        idxInMonth: p.idxInMonth,
        list_price: p.list_price,
        special_price: sp,
        dealer_price: dp,
        advantage,
        pctChangeVsPrev,
        deltaVsPrev,
      };
    });
  }, [historyState]);

  function downloadPdfForCurrentList() {
    if (filteredRows.length === 0) {
      window.alert("Seçili listede araç bulunmuyor.");
      return;
    }

    const container = exportRef.current;
    if (!container) {
      window.alert("PDF için görünüm hazırlanamadı.");
      return;
    }

    const filenameBase = (() => {
      if (showAll) return "firsatlar_tumu";
      if (monthFilter) return `firsatlar_${monthFilter}`;
      return "firsatlar";
    })();

    const scale = Math.max(OPPORTUNITIES_PDF_CAPTURE_SCALE, Math.min(3, (window.devicePixelRatio || 1) * 1.6));

    void html2canvas(container, {
      scale,
      useCORS: true,
      backgroundColor: "#ffffff",
      width: OPPORTUNITIES_PDF_EXPORT_WIDTH,
      windowWidth: OPPORTUNITIES_PDF_EXPORT_WIDTH,
      logging: false,
      scrollX: 0,
      scrollY: 0,
    })
      .then((canvas) => {
        const pdf = new jsPDF({
          orientation: "landscape",
          unit: "mm",
          format: "a4",
          compress: true,
        });

        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const margin = 5;

        const usableWidth = pdfWidth - margin * 2;
        const usableHeight = pdfHeight - margin * 2;
        const pageSliceHeightPx = Math.max(1, Math.floor(canvas.width * (usableHeight / usableWidth)));

        let offsetY = 0;
        let pageIndex = 0;

        while (offsetY < canvas.height) {
          const sliceHeight = Math.min(pageSliceHeightPx, canvas.height - offsetY);
          const pageCanvas = document.createElement("canvas");
          pageCanvas.width = canvas.width;
          pageCanvas.height = sliceHeight;

          const pageCtx = pageCanvas.getContext("2d");
          if (!pageCtx) {
            throw new Error("PDF sayfası hazırlanamadı.");
          }

          pageCtx.fillStyle = "#ffffff";
          pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          pageCtx.drawImage(
            canvas,
            0,
            offsetY,
            canvas.width,
            sliceHeight,
            0,
            0,
            pageCanvas.width,
            pageCanvas.height,
          );

          const pageImgData = pageCanvas.toDataURL("image/jpeg", OPPORTUNITIES_PDF_JPEG_QUALITY);
          const renderedHeight = (sliceHeight * usableWidth) / canvas.width;

          if (pageIndex > 0) {
            pdf.addPage();
          }

          pdf.addImage(
            pageImgData,
            "JPEG",
            margin,
            margin,
            usableWidth,
            renderedHeight,
            undefined,
            "MEDIUM",
          );

          offsetY += sliceHeight;
          pageIndex += 1;
        }

        pdf.save(`${filenameBase}.pdf`);
      })
      .catch((err) => {
        console.error(err);
        window.alert("PDF oluşturulurken bir hata oluştu.");
      });
  }

  const periodText = showAll ? "Tüm aylar" : monthFilter ? monthLabel(monthFilter) : "Bu ay";
  const formBusy = formState.status === "saving";

  return (
    <main className={`${ui.page} ${styles.root}`}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Fırsatlar</h1>
          <span className={ui.meta}>Bayilerden gelen aylık özel fiyatlar · {periodText}</span>
        </div>
        <div className={`${ui.actions} ${styles.headActions}`}>
          <button
            className={`${ui.btn} ${ui.btnSecondary}`}
            type="button"
            onClick={downloadPdfForCurrentList}
            disabled={filteredRows.length === 0}
            title="Seçili listedeki tüm araçları PDF olarak indir"
          >
            PDF paylaş
          </button>
          <button className={`${ui.btn} ${ui.btnPrimary}`} type="button" onClick={() => void openCreate()}>
            Fırsat ekle
          </button>
        </div>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.monthLabel}>
          Ay
          <input
            type="month"
            className={`${ui.input} ${styles.monthInput}`}
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            disabled={showAll}
            aria-label="Ay"
          />
        </label>
        <button
          className={ui.chip}
          type="button"
          onClick={() => setShowAll((v) => !v)}
          aria-pressed={showAll}
          title={showAll ? "Sadece seçili ayı göster" : "Tüm ayları göster"}
        >
          Tüm aylar
        </button>
        <label className={`${ui.search} ${styles.searchBox}`}>
          <SearchIcon />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Marka, model, bayi, not ara"
            aria-label="Fırsatlarda ara"
          />
        </label>
        <div className={styles.count}>
          <span>
            {state.status === "loading"
              ? "Fırsatlar yükleniyor…"
              : state.status === "success"
                ? `${filteredRows.length.toLocaleString("tr-TR")} fırsat${
                    avgAdvantage != null ? ` · ort. avantaj ${formatTry(Math.round(avgAdvantage))}` : ""
                  }`
                : ""}
          </span>
          {search.trim() ? (
            <button type="button" className={ui.linkBtn} onClick={() => setSearch("")}>
              Aramayı temizle
            </button>
          ) : null}
        </div>
      </div>

      {state.status === "error" ? (
        <div className={ui.warnBox} role="alert">
          <strong>Fırsatlar yüklenemedi.</strong> {state.message}
        </div>
      ) : null}

      {state.status === "success" && rows.length === 0 ? (
        <div className={ui.empty}>
          {showAll ? "Kayıtlı fırsat yok." : `${periodText} için kayıtlı fırsat yok.`}{" "}
          {!showAll ? (
            <button type="button" className={ui.linkBtn} onClick={() => setShowAll(true)}>
              Tüm ayları göster
            </button>
          ) : null}
        </div>
      ) : null}

      {state.status === "success" && rows.length > 0 ? (
        <>
          <div className={ui.tableWrap}>
            <table className={`${ui.table} ${styles.table}`}>
              <thead>
                <tr>
                  <th scope="col" className={styles.colVehicle}>Araç</th>
                  <th scope="col" className={styles.colDate}>Tarih</th>
                  <th scope="col" className={`${styles.colYear} ${styles.wrapHead}`}>Model yılı</th>
                  <th scope="col" className={`${styles.colCount} ${styles.wrapHead} ${ui.right}`}>Min. adet</th>
                  <th scope="col" className={`${styles.colPrice} ${ui.right}`}>Liste fiyatı</th>
                  <th scope="col" className={`${styles.colPrice} ${ui.right}`}>Bayi fiyatı</th>
                  <th scope="col" className={`${styles.colPrice} ${ui.right}`}>Özel fiyat</th>
                  <th scope="col" className={`${styles.colAdv} ${ui.right}`}>Avantaj</th>
                  <th scope="col" className={styles.colDealer}>Bayi</th>
                  <th scope="col" className={styles.colNote}>Not</th>
                  <th scope="col" className={styles.colActions}>
                    <span className={styles.srOnly}>İşlem</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r, idx) => {
                  const id = getString(r, "id") || String(idx);
                  const deal_date = getString(r, "deal_date") || getString(r, "created_at");

                  const vehicle = r.vehicle ?? null;
                  const rowVehicleId = getString(r, "vehicle_id");
                  const vLabel = vehicle ? vehicleOptionLabel(vehicle) : rowVehicleId;
                  const title = vehicleTitleParts(vehicle, rowVehicleId);
                  const vModelYear = modelYearOf(r, vehicle);

                  const dealer = r.dealer ?? null;
                  const dealerLabel = dealer ? dealerOptionLabel(dealer) : getString(r, "dealer_id") || EMPTY;

                  const mvc = String(r.min_vehicle_count ?? EMPTY);
                  const advantage = advantageOf(r);
                  const noteText = getString(r, "note");
                  const reveal = Boolean(dealerReveal[id]);
                  const isOpen = historyOpen && historyVehicle?.id === rowVehicleId;

                  return (
                    <tr key={id} className={isOpen ? styles.selected : undefined}>
                      <td>
                        <button
                          type="button"
                          className={styles.vehBtn}
                          onClick={() => void openHistory(rowVehicleId, vLabel)}
                          title="Fiyat geçmişini aç"
                        >
                          <span className={styles.vehName}>{title.name}</span>
                          {title.pkg ? <span className={styles.vehPkg}>{title.pkg}</span> : null}
                        </button>
                      </td>
                      <td className={`${ui.num} ${styles.nowrap}`}>{formatDate(deal_date)}</td>
                      <td className={ui.num}>{vModelYear || EMPTY}</td>
                      <td className={`${ui.right} ${ui.num}`}>{mvc}</td>
                      <td className={`${ui.right} ${ui.num} ${styles.nowrap} ${styles.listPrice}`}>{formatTry(r.list_price)}</td>
                      <td className={`${ui.right} ${ui.num} ${styles.nowrap}`}>{formatTry(r.dealer_price)}</td>
                      <td className={`${ui.right} ${ui.num} ${styles.nowrap} ${styles.special}`}>{formatTry(r.special_price)}</td>
                      <td className={`${ui.right} ${ui.num} ${styles.nowrap} ${styles.adv}`}>
                        {Number.isFinite(advantage) ? formatTry(advantage) : EMPTY}
                      </td>
                      <td>
                        {dealer ? (
                          reveal ? (
                            <button
                              type="button"
                              className={styles.dealerText}
                              onClick={() => setDealerReveal((prev) => ({ ...prev, [id]: false }))}
                              title="Gizlemek için tıklayın"
                            >
                              {dealerLabel}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={ui.linkBtn}
                              onClick={() => setDealerReveal((prev) => ({ ...prev, [id]: true }))}
                              aria-label={`${title.name}: bayiyi göster`}
                            >
                              Göster
                            </button>
                          )
                        ) : (
                          <span className={styles.muted}>{EMPTY}</span>
                        )}
                      </td>
                      <td>
                        {noteText ? (
                          <span className={styles.note} title={noteText}>
                            {noteText}
                          </span>
                        ) : (
                          <span className={styles.muted}>{EMPTY}</span>
                        )}
                      </td>
                      <td>
                        <div className={styles.rowActions}>
                          <button type="button" className={ui.linkBtn} onClick={() => void openEdit(r)}>
                            Düzenle
                          </button>
                          <button
                            type="button"
                            className={`${ui.linkBtn} ${styles.danger}`}
                            onClick={() => void onDelete(r)}
                          >
                            Sil
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!filteredRows.length ? (
                  <tr>
                    <td colSpan={11} className={ui.muted}>
                      Aramayla eşleşen fırsat yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {filteredRows.map((r, idx) => {
              const id = getString(r, "id") || String(idx);
              const deal_date = getString(r, "deal_date") || getString(r, "created_at");
              const vehicle = r.vehicle ?? null;
              const rowVehicleId = getString(r, "vehicle_id");
              const vLabel = vehicle ? vehicleOptionLabel(vehicle) : rowVehicleId;
              const title = vehicleTitleParts(vehicle, rowVehicleId);
              const vModelYear = modelYearOf(r, vehicle);
              const dealer = r.dealer ?? null;
              const dealerLabel = dealer ? dealerOptionLabel(dealer) : EMPTY;
              const mvc = String(r.min_vehicle_count ?? EMPTY);
              const advantage = advantageOf(r);
              const noteText = getString(r, "note");
              const reveal = Boolean(dealerReveal[id]);

              return (
                <div key={id} className={`${ui.vCard} ${styles.oCard}`}>
                  <div className={styles.oTop}>
                    <button
                      type="button"
                      className={styles.vehBtn}
                      onClick={() => void openHistory(rowVehicleId, vLabel)}
                    >
                      <span className={styles.vehName}>{title.name}</span>
                      {title.pkg ? <span className={styles.vehPkg}>{title.pkg}</span> : null}
                    </button>
                    <span className={styles.oWhen}>
                      {formatDate(deal_date)}
                      <br />
                      {vModelYear ? `Model ${vModelYear}` : EMPTY}
                    </span>
                  </div>
                  <div className={ui.vPriceRow}>
                    <div className={ui.cellStack}>
                      <span className={ui.label}>Özel fiyat</span>
                      <span className={ui.big}>{formatTry(r.special_price)}</span>
                    </div>
                    <div className={ui.cellStackRight}>
                      <span className={ui.label}>Avantaj</span>
                      <span className={`${ui.big} ${styles.adv}`}>
                        {Number.isFinite(advantage) ? formatTry(advantage) : EMPTY}
                      </span>
                    </div>
                  </div>
                  <div className={ui.vMeta}>
                    <span>
                      Liste {formatTry(r.list_price)} · Bayi {formatTry(r.dealer_price)}
                    </span>
                    <span>Min. {mvc} adet</span>
                  </div>
                  {noteText ? <div className={`${ui.band} ${ui.bandPlain}`}>{noteText}</div> : null}
                  {dealer ? (
                    <div className={styles.oDealer}>
                      <span>Bayi</span>
                      {reveal ? (
                        <button
                          type="button"
                          className={styles.dealerText}
                          onClick={() => setDealerReveal((prev) => ({ ...prev, [id]: false }))}
                          title="Gizlemek için tıklayın"
                        >
                          {dealerLabel}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`${ui.linkBtn} ${styles.revealBtn}`}
                          onClick={() => setDealerReveal((prev) => ({ ...prev, [id]: true }))}
                          aria-label={`${title.name}: bayiyi göster`}
                        >
                          Göster
                        </button>
                      )}
                    </div>
                  ) : null}
                  <div className={styles.oActions}>
                    <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => void openEdit(r)}>
                      Düzenle
                    </button>
                    <button
                      type="button"
                      className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                      onClick={() => void onDelete(r)}
                    >
                      Sil
                    </button>
                  </div>
                </div>
              );
            })}
            {!filteredRows.length ? <p className={ui.empty}>Aramayla eşleşen fırsat yok.</p> : null}
          </div>

          <p className={ui.note}>
            Avantaj, bayi fiyatı ile özel fiyat arasındaki farktır. Bayi adı listede ve paylaşılan PDF&apos;te gizlidir;
            &quot;Göster&quot; ile yalnızca bu ekranda açılır. Araç adına dokununca fiyat geçmişi açılır.
          </p>
        </>
      ) : null}

      {state.status === "success" && filteredRows.length ? (
        <div
          ref={exportRef}
          aria-hidden="true"
          style={{
            position: "fixed",
            top: -10000,
            left: -10000,
            width: OPPORTUNITIES_PDF_EXPORT_WIDTH,
            padding: 28,
            background: "#ffffff",
            color: "#111827",
            fontSize: 14,
            lineHeight: 1.45,
            boxSizing: "border-box",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              marginBottom: 18,
            }}
          >
            <div style={{ padding: "6px 4px" }}>
              <PlakasizLogo size={44} tone="onLight" />
            </div>
            <div
              style={{
                marginLeft: "auto",
                textAlign: "right",
                fontSize: 18,
                color: "rgba(15,23,42,0.9)",
              }}
            >
              <div style={{ fontSize: 26, fontWeight: 700 }}>Fırsatlar listesi</div>
              <div style={{ fontSize: 20 }}>Toplam {filteredRows.length} araç</div>
            </div>
          </div>

          <table
            style={{
              width: "100%",
              borderCollapse: "separate",
              borderSpacing: 0,
              tableLayout: "fixed",
              fontSize: 12.5,
            }}
          >
            <colgroup>
              <col style={{ width: "4%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "30%" }} />
              {/* Model Yılı — the label no longer carries the year, so the shared PDF
                  would otherwise lose it entirely. Taken out of the Araç column so the
                  ten widths still add up to 100%. */}
              <col style={{ width: "6%" }} />
              <col style={{ width: "7%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "9%" }} />
            </colgroup>
            <thead>
              <tr>
                {["Sıra", "Tarih", "Araç", "Model yılı", "Min. adet", "Özel fiyat", "Bayi fiyatı", "Liste fiyatı", "Avantaj", "Notlar"].map(
                  (label) => (
                    <th
                      key={label}
                      style={{
                        textAlign: "left",
                        fontSize: 11,
                        fontWeight: 700,
                        color: "rgba(15,23,42,0.7)",
                        borderBottom: "1px solid rgba(148,163,184,0.6)",
                        padding: "10px 12px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, idx) => {
                const deal_date = getString(r, "deal_date") || getString(r, "created_at");

                const vehicle = r.vehicle ?? null;
                const rowVehicleId = getString(r, "vehicle_id");
                const vLabel = vehicle ? vehicleOptionLabel(vehicle) : rowVehicleId;
                const vModelYear =
                  getScalarString(r, "model_year") || (vehicle ? vehicleModelYear(vehicle) : "");

                const mvc = String(r.min_vehicle_count ?? "-");
                const advantage = advantageOf(r);

                const noteText = getString(r, "note");

                return (
                  <tr key={getString(r, "id") || String(idx)}>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid #e5e7eb", color: "rgba(17,24,39,0.75)" }}>{idx + 1}</td>
                    <td
                      style={{
                        padding: "10px 12px",
                        borderBottom: "1px solid #e5e7eb",
                        whiteSpace: "nowrap",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatDate(deal_date)}
                    </td>
                    <td
                      style={{
                        padding: "10px 12px",
                        borderBottom: "1px solid #e5e7eb",
                        whiteSpace: "normal",
                        verticalAlign: "top",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "flex-start", gap: 8 }}>
                        {(() => {
                          const firstWord = (vLabel || "").split(" ")[0] ?? "";
                          const logoSrc = getBrandLogoSrc(firstWord);
                          return logoSrc ? <BrandLogo brand={firstWord} size={20} /> : null;
                        })()}
                        <span>{vLabel || "-"}</span>
                      </span>
                    </td>
                    <td
                      style={{
                        padding: "10px 12px",
                        borderBottom: "1px solid #e5e7eb",
                        whiteSpace: "nowrap",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {vModelYear || "-"}
                    </td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid #e5e7eb", textAlign: "right" }}>{mvc}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid #e5e7eb", textAlign: "right" }}>{formatTry(r.special_price)}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid #e5e7eb", textAlign: "right" }}>{formatTry(r.dealer_price)}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid #e5e7eb", textAlign: "right" }}>{formatTry(r.list_price)}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid #e5e7eb", textAlign: "right" }}>
                      {Number.isFinite(advantage) ? formatTry(advantage) : "-"}
                    </td>
                    <td
                      style={{
                        padding: "10px 12px",
                        borderBottom: "1px solid #e5e7eb",
                        whiteSpace: "normal",
                        verticalAlign: "top",
                      }}
                    >
                      {noteText || "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {createOpen ? (
        <div className={ui.backdrop} onClick={closeForm}>
          <section
            className={ui.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="opportunity-form-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <div className={ui.titleBox}>
                <h2 id="opportunity-form-title" className={ui.h2}>
                  {editing ? "Fırsatı düzenle" : "Fırsat ekle"}
                </h2>
                <span className={ui.sectionSub}>Araç, özel fiyat ve bayi fiyatı zorunlu. Avantaj, bayi fiyatı ile özel fiyatın farkıdır.</span>
              </div>
              <button type="button" className={ui.closeBtn} onClick={closeForm} disabled={formBusy}>
                Kapat
              </button>
            </div>

            {formState.status === "loading" ? <p className={ui.note}>Form yükleniyor…</p> : null}
            {formState.status === "error" ? (
              <p className={ui.errorText} role="alert">
                {formState.message}
              </p>
            ) : null}

            <div className={ui.form}>
              <label className={ui.fieldLabel}>
                Tarih
                <input
                  type="date"
                  className={`${ui.input} ${styles.control}`}
                  value={dealDate}
                  onChange={(e) => setDealDate(e.target.value)}
                  disabled={formBusy}
                />
              </label>

              <label className={ui.fieldLabel}>
                Araç markası
                <select
                  className={`${ui.select} ${styles.control}`}
                  value={vehicleBrand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setVehicleBrand(nextBrand);
                    setVehicleYear("");
                    const nextVehicleId = "";
                    setVehicleId(nextVehicleId);
                    const nextDealer = dealers.find((d) => brandKey(d.brand) === brandKey(nextBrand));
                    setDealerId(nextDealer?.id ? String(nextDealer.id) : "");
                    void updateListPriceFromVehicle(nextVehicleId);
                  }}
                  disabled={formBusy}
                >
                  <option value="">Marka seçin…</option>
                  {vehicleBrandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label className={ui.fieldLabel}>
                Model yılı
                <select
                  className={`${ui.select} ${styles.control}`}
                  value={vehicleYear}
                  onChange={(e) => {
                    const nextYear = e.target.value;
                    // Model yılı sadece filtre; seçilmiş aracı ve liste fiyatını koru.
                    setVehicleYear(nextYear);
                  }}
                  disabled={formBusy || !vehicleBrand.trim() || vehicleYearOptions.length === 0}
                >
                  <option value="">{vehicleBrand.trim() ? "Tümü" : "Önce marka seçin…"}</option>
                  {vehicleYearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>

              <label className={`${ui.fieldLabel} ${ui.formWide}`}>
                Araç
                <select
                  className={`${ui.select} ${styles.control}`}
                  value={vehicleId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setVehicleId(next);
                    void updateListPriceFromVehicle(next);
                  }}
                  disabled={formBusy || !vehicleBrand.trim()}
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
                Min. adet
                <input
                  className={`${ui.input} ${styles.control}`}
                  value={minVehicleCount}
                  onChange={(e) => setMinVehicleCount(e.target.value)}
                  inputMode="numeric"
                  disabled={formBusy}
                />
              </label>

              <label className={ui.fieldLabel}>
                Özel fiyat
                <input
                  className={`${ui.input} ${styles.control}`}
                  value={specialPrice}
                  onChange={(e) => setSpecialPrice(formatTryInput(e.target.value))}
                  inputMode="numeric"
                  disabled={formBusy}
                />
              </label>

              <label className={ui.fieldLabel}>
                Bayi fiyatı
                <input
                  className={`${ui.input} ${styles.control}`}
                  value={dealerPrice}
                  onChange={(e) => setDealerPrice(formatTryInput(e.target.value))}
                  inputMode="numeric"
                  disabled={formBusy}
                />
              </label>

              <label className={ui.fieldLabel}>
                Liste fiyatı
                <input
                  className={`${ui.input} ${styles.control}`}
                  value={listPrice}
                  onChange={(e) => setListPrice(formatTryInput(e.target.value))}
                  inputMode="numeric"
                  placeholder="(Opsiyonel)"
                  disabled={formBusy}
                />
              </label>

              <label className={`${ui.fieldLabel} ${ui.formWide}`}>
                Bayi
                <select
                  className={`${ui.select} ${styles.control}`}
                  value={dealerId}
                  onChange={(e) => setDealerId(e.target.value)}
                  disabled={formBusy}
                >
                  {dealersFiltered.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {dealerOptionLabel(d)}
                    </option>
                  ))}
                </select>
              </label>

              <label className={`${ui.fieldLabel} ${ui.formWide}`}>
                Özel not
                <textarea
                  className={ui.textarea}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={formBusy}
                  rows={3}
                  placeholder="(Opsiyonel)"
                />
              </label>
            </div>

            <div className={styles.formFoot}>
              <button
                className={`${ui.btn} ${ui.btnPrimary}`}
                type="button"
                onClick={() => void onSave()}
                disabled={formBusy}
              >
                {formBusy ? "Kaydediliyor…" : "Kaydet"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {historyOpen ? (
        <div className={ui.backdrop} onClick={closeHistory}>
          <section
            className={ui.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="opportunity-history-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <div className={ui.titleBox}>
                <h2 id="opportunity-history-title" className={ui.h2}>
                  Fiyat geçmişi
                </h2>
                <span className={ui.sectionSub}>{historyVehicle ? historyVehicle.label : ""}</span>
              </div>
              <button type="button" className={ui.closeBtn} onClick={closeHistory}>
                Kapat
              </button>
            </div>

            {historyState.status === "loading" ? <p className={ui.note}>Yükleniyor…</p> : null}
            {historyState.status === "error" ? (
              <p className={ui.errorText} role="alert">
                {historyState.message}
              </p>
            ) : null}

            {historyState.status === "success" ? (
              historyRows.length ? (
                <>
                  <div className={styles.histWrap}>
                    <table className={ui.tableFluid}>
                      <thead>
                        <tr>
                          <th scope="col">Dönem</th>
                          <th scope="col" className={ui.right}>
                            Liste fiyatı
                          </th>
                          <th scope="col">Değişim</th>
                          <th scope="col" className={ui.right}>
                            Bayi fiyatı
                          </th>
                          <th scope="col" className={ui.right}>
                            Özel fiyat
                          </th>
                          <th scope="col" className={ui.right}>
                            Avantaj
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyRows.map((x, i) => (
                          <tr key={x.key}>
                            <td>
                              <div className={ui.cellStack}>
                                <span className={styles.period}>
                                  {monthLabel(x.monthKey)}
                                  {x.idxInMonth > 0 ? ` · ${x.idxInMonth}. zam` : ""}
                                </span>
                                <span className={`${ui.sub} ${ui.num}`}>{formatIsoDateTr(x.dateKey)}</span>
                              </div>
                            </td>
                            <td className={`${ui.right} ${ui.num} ${ui.semibold}`}>{formatTry(x.list_price)}</td>
                            <td className={ui.num}>
                              <ChangeText delta={x.deltaVsPrev} pct={x.pctChangeVsPrev} isFirst={i === historyRows.length - 1} />
                            </td>
                            <td className={`${ui.right} ${ui.num} ${x.dealer_price != null ? "" : styles.muted}`}>{formatTry(x.dealer_price)}</td>
                            <td className={`${ui.right} ${ui.num} ${x.special_price != null ? styles.special : styles.muted}`}>{formatTry(x.special_price)}</td>
                            <td className={`${ui.right} ${ui.num} ${x.advantage != null ? styles.adv : styles.muted}`}>{formatTry(x.advantage)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className={`${ui.histList} ${styles.histMobile}`}>
                    {historyRows.map((x, i) => (
                      <div key={x.key} className={ui.histRow}>
                        <div className={ui.cellStack}>
                          <span className={styles.period}>
                            {monthLabel(x.monthKey)}
                            {x.idxInMonth > 0 ? ` · ${x.idxInMonth}. zam` : ""}
                          </span>
                          <span className={ui.sub}>{formatIsoDateTr(x.dateKey)}</span>
                          {x.dealer_price != null || x.special_price != null ? (
                            <span className={ui.sub}>
                              Bayi {formatTry(x.dealer_price)} · Özel {formatTry(x.special_price)}
                              {x.advantage != null ? ` · Avantaj ${formatTry(x.advantage)}` : ""}
                            </span>
                          ) : null}
                        </div>
                        <div className={ui.cellStackRight}>
                          <span className={ui.strong}>{formatTry(x.list_price)}</span>
                          <span className={ui.sub}>
                            <ChangeText delta={x.deltaVsPrev} pct={x.pctChangeVsPrev} isFirst={i === historyRows.length - 1} />
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className={ui.note}>
                    Liste fiyatları günlük kayıtlardan; bayi ve özel fiyat, o ay fırsat kaydı varsa görünür.
                  </p>
                </>
              ) : (
                <p className={ui.empty}>Bu araç için fiyat geçmişi bulunamadı.</p>
              )
            ) : null}
          </section>
        </div>
      ) : null}
    </main>
  );
}

/** Bir önceki fiyata göre değişim: artış turuncu, azalış mavi (taslaktaki gibi). */
function ChangeText({ delta, pct, isFirst }: { delta: number | null; pct: number | null; isFirst: boolean }) {
  if (delta == null || pct == null) {
    return <span className={styles.muted}>{isFirst ? "İlk kayıt" : EMPTY}</span>;
  }
  if (delta === 0) return <span className={styles.muted}>Değişim yok</span>;
  const up = delta > 0;
  return (
    <span className={up ? styles.up : styles.down}>
      {up ? "▲" : "▼"} {formatTry(Math.abs(delta))} {up ? "artış" : "azalış"}{" "}
      <span className={styles.pct}>({formatPctChange(pct)})</span>
    </span>
  );
}
