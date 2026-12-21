"use client";

import BrandLogo from "../_components/BrandLogo";
import CustomerPicker from "../_components/CustomerPicker";
import DealerQuoteRows, {
  dealerRowDraftToApi,
  isBlankDealerRowDraft,
  makeDealerRowDraft,
  type DealerRowDraft,
} from "../_components/DealerQuoteRows";
import VehicleQuoteGroups from "../_components/VehicleQuoteGroups";
import ui from "@/app/_components/panelUi.module.css";

import s from "./drafts.module.css";
import {
  customerKindLabel,
  researchStatusClass,
  researchStatusKey,
  researchStatusLabel,
  type ResearchStatusKey,
} from "./researchStatus";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { NO_ADVANTAGE_SHORT, formatTry, hasAdvantage } from "@/lib/format/try";
import { DEFAULT_CONSULTANCY_RATE, formatConsultancyRate } from "@/lib/offers/calc";
import { groupQuoteRows, sumGroupTotals } from "@/lib/offers/groups";
import { normalizeForCompare } from "@/lib/text/normalize";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";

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

function getScalarString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function errorOf(json: unknown, status: number): string {
  const e = getString(json, "error");
  return e || `HTTP ${status}`;
}

function vehicleModelYear(v: VehicleRow): string {
  const modelYear = getScalarString(v, "model_year");
  if (modelYear) return modelYear;

  const registrationYear = getScalarString(v, "registration_year");
  if (registrationYear) return registrationYear;

  const year = getScalarString(v, "year");
  return year;
}

function vehicleOptionLabel(v: VehicleRow): string {
  const id = String(v.id ?? "");
  const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name"), getString(v, "engine_power")].filter(Boolean);
  return parts.length ? parts.join(" ") : id;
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

// No model year here: the research's own year is shown on its own line.
function vehicleLabel(vehicle: unknown, fallbackId: string): string {
  if (vehicle && typeof vehicle === "object") {
    const v = vehicle as Record<string, unknown>;
    const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name")].filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  return fallbackId || "-";
}

function normalizeSearch(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type StatusFilter = "all" | ResearchStatusKey;

const STATUS_FILTERS: Array<[StatusFilter, string]> = [
  ["all", "Tümü"],
  ["draft", "Taslak"],
  ["in_progress", "Devam ediyor"],
  ["completed", "Tamamlandı"],
  ["converted", "Teklife çevrildi"],
  ["other", "Diğer"],
];

/** One list row, prepared once from the API record. */
type ListItem = {
  id: string;
  no: string;
  date: string;
  customer: string;
  customerSub: string;
  vehicle: string;
  brand: string;
  vehicleVariety: number;
  extraVehicles: number;
  modelYear: string;
  count: string;
  advText: string;
  advSub: string;
  rawStatus: unknown;
  statusKey: ResearchStatusKey;
  statusText: string;
  next: string;
  converted: boolean;
  haystack: string;
};

function toListItem(r: ResearchRow, index: number): ListItem {
  const id = getString(r, "id");
  const customerIdValue = getString(r, "customer_id");
  const vehicleIdValue = getString(r, "vehicle_id");
  const quotes = Array.isArray(r.quotes) ? (r.quotes as Array<Record<string, unknown>>) : [];

  const customer = customerLabel(r.customer, customerIdValue);
  // A research can cover several brands/models; the header names the primary one.
  const headerVehicle = r.vehicle && typeof r.vehicle === "object" ? (r.vehicle as VehicleRow) : null;
  const fallbackVehicle = quotes.find((q) => q.vehicle && typeof q.vehicle === "object")?.vehicle as VehicleRow | undefined;
  const vehicleObj = headerVehicle ?? fallbackVehicle ?? null;
  const vehicle = vehicleLabel(vehicleObj, vehicleIdValue);
  const vehicleVariety = getNumber(r, "vehicle_variety") ?? 0;
  const explicitYear = getNumber(r, "model_year");
  const modelYear = explicitYear !== null ? String(explicitYear) : vehicleObj ? vehicleModelYear(vehicleObj) : "";

  // Same grouping and math the draft screen uses, over the quotes the list already returns.
  const groups = groupQuoteRows(quotes, vehicleIdValue);
  const totals = sumGroupTotals(groups);
  const priced = groups.some((g) => g.minPrice !== undefined);
  const unpriced = groups.filter((g) => g.minPrice === undefined).length;

  const statusKey = researchStatusKey(r.status);
  const statusText = researchStatusLabel(r.status);
  const date = formatDate(r.created_at);
  const vehicleCount = getNumber(r, "vehicle_count");
  const researchNo = getString(r, "research_no") || (id ? `AR-${id.slice(0, 8).toUpperCase()}` : "-");

  let next: string;
  if (statusKey === "converted") next = "Teklif oluşturuldu";
  else if (!groups.length) next = "Araç ve bayi fiyatı eklenmeli";
  else if (unpriced) next = groups.length === 1 ? "Bayi fiyatı bekleniyor" : `${unpriced} araç için bayi fiyatı bekleniyor`;
  else next = "Teklife çevrilebilir";

  const advText = !priced ? "—" : hasAdvantage(totals.totalAdvantage) ? formatTry(totals.totalAdvantage) : NO_ADVANTAGE_SHORT;
  const advSub = !priced ? "fiyat yok" : hasAdvantage(totals.totalAdvantage) ? "tahmini avantaj" : "";

  return {
    id: id || String(index),
    no: researchNo,
    date,
    customer,
    customerSub: customerKindLabel(r.customer),
    vehicle,
    brand: vehicle.split(" ")[0] ?? "",
    vehicleVariety,
    extraVehicles: Math.max(0, vehicleVariety - 1),
    modelYear,
    count: vehicleCount !== null ? String(vehicleCount) : groups.length ? String(totals.totalVehicleCount) : "-",
    advText,
    advSub,
    rawStatus: r.status,
    statusKey,
    statusText,
    next,
    converted: statusKey === "converted",
    // Year is searched on its own so typing 2026 still finds the row.
    haystack: normalizeSearch([id, researchNo, customer, vehicle, modelYear, statusText, date].filter(Boolean).join(" ")),
  };
}

function SearchIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={s.chipIcon}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M12.5 12.5L16 16" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  );
}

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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [dealers, setDealers] = useState<DealerRow[]>([]);

  const [customerId, setCustomerId] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRow | null>(null);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  // Each row carries its own vehicle: one research can cover several
  // brands/models for the same customer.
  const [quoteRows, setQuoteRows] = useState<DealerRowDraft[]>([makeDealerRowDraft()]);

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

  const saving = createState.status === "saving";

  // Escape yeni taslak penceresini kapatır. Müşteri arama penceresi açıkken
  // Escape'i o yakalar (yayılmayı durdurur), bu yüzden burada iki kez kapanmaz.
  useEffect(() => {
    if (!createOpen || customerPickerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) setCreateOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createOpen, customerPickerOpen, saving]);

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
    if (!res.ok || json.ok === false) return window.alert(errorOf(json, res.status));
    await loadList();
  }

  const items = useMemo(
    () => (state.status === "success" ? state.data.map((r, i) => toListItem(r, i)) : []),
    [state],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: items.length,
      draft: 0,
      in_progress: 0,
      completed: 0,
      converted: 0,
      other: 0,
    };
    for (const item of items) counts[item.statusKey] += 1;
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    const nq = normalizeSearch(search.trim());
    return items.filter((item) => {
      if (statusFilter !== "all" && item.statusKey !== statusFilter) return false;
      if (nq && !item.haystack.includes(nq)) return false;
      return true;
    });
  }, [items, search, statusFilter]);

  const anyFilter = statusFilter !== "all" || Boolean(search.trim());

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
      setQuoteRows([makeDealerRowDraft()]);

      setCreateState({ status: "idle" });
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  async function onCreateResearch() {
    if (!customerId) {
      setCreateState({ status: "error", message: "Müşteri seçin" });
      return;
    }

    const filled = quoteRows.filter((r) => !isBlankDealerRowDraft(r));
    if (filled.some((r) => !r.vehicle_id.trim())) {
      setCreateState({ status: "error", message: "Her satırda araç seçilmeli" });
      return;
    }
    if (filled.some((r) => !r.dealer_id.trim())) {
      setCreateState({ status: "error", message: "Her satırda bayi seçilmeli" });
      return;
    }

    setCreateState({ status: "saving" });
    try {
      const createRes = await fetch("/api/price-researches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customer_id: customerId }),
      });
      const createJson = (await createRes.json().catch(() => null)) as CreateApi | null;
      if (!createJson) throw new Error("Geçersiz yanıt");
      if (!createRes.ok || createJson.ok === false) throw new Error(errorOf(createJson, createRes.status));

      const id = getString(createJson.research, "id");
      if (!id) throw new Error("Araştırma oluşturuldu ama id yok");

      if (filled.length > 0) {
        const quotesRes = await fetch(`/api/price-researches/${id}/quotes`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ items: filled.map(dealerRowDraftToApi) }),
        });
        const quotesJson = (await quotesRes.json().catch(() => null)) as SaveQuotesApi | null;
        if (!quotesJson) throw new Error("Bayi fiyatları: geçersiz yanıt");
        if (!quotesRes.ok || quotesJson.ok === false) throw new Error(errorOf(quotesJson, quotesRes.status));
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

  function closeCreate() {
    if (saving) return;
    setCreateOpen(false);
  }

  const formBusy = createState.status === "loading" || saving;

  function renderVehicle(item: ListItem, logoSize: number) {
    return (
      <div className={s.vehCell}>
        {getBrandLogoSrc(item.brand) ? <BrandLogo brand={item.brand} size={logoSize} /> : null}
        <div className={ui.cellStack}>
          <div className={s.vehWrap}>
            <span className={ui.semibold}>{item.vehicle}</span>
            {item.extraVehicles > 0 ? (
              <span className={s.morePill} title={`Bu taslakta ${item.vehicleVariety} farklı araç var`}>
                +{item.extraVehicles} araç
              </span>
            ) : null}
          </div>
          {item.modelYear ? <span className={ui.sub}>Model yılı {item.modelYear}</span> : null}
        </div>
      </div>
    );
  }

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Taslaklar</h1>
          <span className={ui.meta}>
            Satın alma taslakları: araçları ve bayi fiyatlarını toplayın, teklife çevirin
            {state.status === "success" ? ` · ${items.length.toLocaleString("tr-TR")} taslak` : ""}
          </span>
        </div>
        <div className={ui.actions}>
          <Link href="/rental-researches" className={`${ui.btn} ${ui.btnSecondary} ${ui.onlyDesktop}`}>
            Kiralama taslakları
          </Link>
          <button className={`${ui.btn} ${ui.btnPrimary}`} type="button" onClick={() => void openCreate()}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M7 1v12M1 7h12" />
            </svg>
            Yeni taslak
          </button>
        </div>
      </div>

      {state.status === "error" ? (
        <div className={ui.warnBox} role="alert">
          <strong>Taslaklar yüklenemedi.</strong> {state.message}
        </div>
      ) : null}

      <div className={s.filterBar}>
        <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Durum filtresi">
          {STATUS_FILTERS.filter(
            ([key]) => key === "all" || key === "draft" || statusCounts[key] > 0 || statusFilter === key,
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={ui.chip}
              aria-pressed={statusFilter === key}
              onClick={() => setStatusFilter(key)}
            >
              {label}
              {state.status === "success" ? (
                <span className={`${s.chipCount} ${ui.num}`}>{statusCounts[key].toLocaleString("tr-TR")}</span>
              ) : null}
            </button>
          ))}
        </div>
        <label className={`${ui.search} ${s.listSearch}`}>
          <SearchIcon />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="No, müşteri veya araç"
            aria-label="Taslaklarda ara"
          />
        </label>
      </div>

      <div className={ui.countLine}>
        <span>
          {state.status === "loading"
            ? "Taslaklar yükleniyor…"
            : `${filteredItems.length.toLocaleString("tr-TR")} taslak${anyFilter ? ` (toplam ${items.length.toLocaleString("tr-TR")})` : ""}`}
        </span>
        {anyFilter ? (
          <button
            type="button"
            className={ui.linkBtn}
            onClick={() => {
              setSearch("");
              setStatusFilter("all");
            }}
          >
            Filtreleri temizle
          </button>
        ) : null}
      </div>

      {state.status === "success" ? (
        <>
          <div className={ui.tableWrap}>
            <table className={`${ui.table} ${s.listTable}`}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "18%" }}>No</th>
                  <th scope="col" style={{ width: "14%" }}>Müşteri</th>
                  <th scope="col" style={{ width: "23%" }}>Araçlar</th>
                  <th scope="col" className={ui.right} style={{ width: "5%" }}>Adet</th>
                  <th scope="col" className={ui.right} style={{ width: "11%" }}>Avantaj</th>
                  <th scope="col" style={{ width: "13%" }}>Durum</th>
                  <th scope="col" style={{ width: "11%" }}>Sonraki adım</th>
                  <th scope="col" style={{ width: 52 }}>
                    <span className="nexa-sr-only">İşlemler</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr
                    key={item.id}
                    className={s.rowLink}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a,button")) return;
                      router.push(`/price-researches/${item.id}`);
                    }}
                  >
                    <td>
                      <div className={ui.cellStack}>
                        <Link href={`/price-researches/${item.id}`} className={s.no}>
                          {item.no}
                        </Link>
                        <span className={`${ui.sub} ${ui.num}`}>{item.date}</span>
                      </div>
                    </td>
                    <td>
                      <div className={ui.cellStack}>
                        <span className={`${ui.semibold} ${s.clamp}`} title={item.customer}>
                          {item.customer}
                        </span>
                        {item.customerSub ? <span className={ui.sub}>{item.customerSub}</span> : null}
                      </div>
                    </td>
                    <td>{renderVehicle(item, 22)}</td>
                    <td className={`${ui.right} ${ui.num} ${ui.semibold}`}>{item.count}</td>
                    <td className={`${ui.right} ${ui.num}`}>
                      <div className={ui.cellStackRight}>
                        <span className={ui.strong}>{item.advText}</span>
                        {item.advSub ? <span className={ui.sub}>{item.advSub}</span> : null}
                      </div>
                    </td>
                    <td>
                      <span className={researchStatusClass(item.rawStatus)}>{item.statusText}</span>
                    </td>
                    <td>
                      <span className={s.nextText}>{item.next}</span>
                    </td>
                    <td>
                      {item.converted ? null : (
                        <button
                          type="button"
                          className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger} ${s.iconSm}`}
                          onClick={() => void onDeleteResearch(item.id, item.rawStatus)}
                          aria-label={`${item.no} taslağını sil`}
                          title="Sil"
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!filteredItems.length ? (
                  <tr>
                    <td colSpan={8} className={ui.muted}>
                      {items.length ? "Bu filtrede taslak yok." : "Henüz taslak yok. Yeni taslak ile başlayın."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {filteredItems.map((item) => (
              <article key={item.id} className={s.mCard}>
                <div className={s.mTop}>
                  <div className={ui.cellStack}>
                    <Link href={`/price-researches/${item.id}`} className={s.no}>
                      {item.no}
                    </Link>
                    <span className={`${ui.sub} ${ui.num}`}>{item.date}</span>
                  </div>
                  <span className={researchStatusClass(item.rawStatus)}>{item.statusText}</span>
                </div>
                <div className={ui.cellStack}>
                  <span className={ui.strong}>{item.customer}</span>
                  {item.customerSub ? <span className={ui.sub}>{item.customerSub}</span> : null}
                </div>
                {renderVehicle(item, 26)}
                <div className={s.mNums}>
                  <div className={ui.cellStack}>
                    <span className={ui.label}>Adet</span>
                    <span className={ui.big}>{item.count}</span>
                  </div>
                  <div className={ui.cellStackRight}>
                    <span className={ui.label}>{item.advSub || "Avantaj"}</span>
                    <span className={ui.big}>{item.advText}</span>
                  </div>
                </div>
                <div className={`${ui.band} ${ui.bandPlain}`}>{item.next}</div>
                <div className={s.mActions}>
                  <Link href={`/price-researches/${item.id}`} className={`${ui.btn} ${ui.btnSecondary}`}>
                    Taslağı aç
                  </Link>
                  {item.converted ? null : (
                    <button
                      type="button"
                      className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                      onClick={() => void onDeleteResearch(item.id, item.rawStatus)}
                      aria-label={`${item.no} taslağını sil`}
                    >
                      Sil
                    </button>
                  )}
                </div>
              </article>
            ))}
            {!filteredItems.length ? (
              <div className={ui.empty}>{items.length ? "Bu filtrede taslak yok." : "Henüz taslak yok."}</div>
            ) : null}
          </div>

          <p className={ui.note}>
            Numara biçimi: taslak NX-FA… · teklife çevrilen taslak kilitlenir ve silinemez. Avantaj, taslaktaki referans ve
            en uygun bayi fiyatlarından hesaplanan tahmindir.
          </p>
        </>
      ) : null}

      {createOpen ? (
        <div className={ui.backdrop} onClick={closeCreate}>
          <section
            className={`${ui.sheet} ${s.createSheet}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-draft-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <div className={ui.titleBox}>
                <h2 id="create-draft-title" className={ui.h2}>
                  Yeni taslak
                </h2>
                <span className={ui.sectionSub}>
                  Müşteriyi seçin; araçları ve bayi fiyatlarını şimdi ya da taslak ekranında ekleyin.
                </span>
              </div>
              <button type="button" className={ui.closeBtn} onClick={closeCreate} disabled={saving}>
                Kapat
              </button>
            </div>

            {createState.status === "loading" ? <p className={ui.note}>Form yükleniyor…</p> : null}
            {createState.status === "error" ? (
              <p className={ui.errorText} role="alert">
                {createState.message}
              </p>
            ) : null}

            <div className={ui.fieldLabel}>
              <span id="create-customer-label">Müşteri</span>
              <div className={s.customerRow}>
                <div
                  className={`${s.customerBox} ${selectedCustomer ? "" : s.customerBoxEmpty}`}
                  aria-labelledby="create-customer-label"
                  title={selectedCustomer ? customerLabel(selectedCustomer, getString(selectedCustomer, "id")) : undefined}
                >
                  {selectedCustomer ? customerLabel(selectedCustomer, getString(selectedCustomer, "id")) : "Müşteri seçilmedi"}
                </div>
                <button
                  className={`${ui.btn} ${ui.btnSecondary}`}
                  type="button"
                  onClick={() => setCustomerPickerOpen(true)}
                  disabled={formBusy}
                >
                  Müşteri ara
                </button>
                {selectedCustomer ? (
                  <button
                    className={`${ui.btn} ${ui.btnSecondary}`}
                    type="button"
                    onClick={() => {
                      setCustomerId("");
                      setSelectedCustomer(null);
                    }}
                    disabled={formBusy}
                  >
                    Temizle
                  </button>
                ) : null}
              </div>
            </div>

            <div className={s.sheetBlock}>
              <h3 className={ui.h3}>Araçlar ve bayi fiyatları</h3>
              <p className={ui.note}>
                Her satır bir bayi fiyatıdır ve kendi aracını taşır. Aynı araç için birden çok bayi ekleyebilir, aynı
                müşteri için farklı marka/modelleri yan yana araştırabilirsiniz.
              </p>
              <DealerQuoteRows
                rows={quoteRows}
                vehicles={vehicles}
                dealers={dealers}
                disabled={formBusy}
                onChange={setQuoteRows}
              />
            </div>

            <div className={s.sheetBlock}>
              <h3 className={ui.h3}>Marka / model bazında sıralama</h3>
              <p className={ui.note}>
                Danışmanlık oranı {formatConsultancyRate(DEFAULT_CONSULTANCY_RATE)} (ücret = avantaj × oran). Oranı
                taslak ekranında değiştirebilirsiniz.
              </p>
              <VehicleQuoteGroups
                rows={quoteRows}
                vehicles={vehicles}
                dealers={dealers}
                consultancyRate={DEFAULT_CONSULTANCY_RATE}
              />
            </div>

            <div className={s.sheetFoot}>
              <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={closeCreate} disabled={saving}>
                Vazgeç
              </button>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnPrimary}`}
                onClick={() => void onCreateResearch()}
                disabled={formBusy}
              >
                {saving ? "Kaydediliyor…" : "Taslağı oluştur"}
              </button>
            </div>
          </section>

        </div>
      ) : null}

      <CustomerPicker
        open={createOpen && customerPickerOpen}
        onClose={() => setCustomerPickerOpen(false)}
        onSelect={(c) => {
          setCustomerId(String(c.id));
          setSelectedCustomer(c);
          setCustomerPickerOpen(false);
        }}
      />
    </main>
  );
}
