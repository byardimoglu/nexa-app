"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import ui from "@/app/_components/panelUi.module.css";
import CustomerPicker, {
  customerDisplayLabel,
  isCorporateCustomer,
  type CustomerRow,
} from "../_components/CustomerPicker";
import RentalQuoteRows, {
  isBlankRentalRowDraft,
  makeRentalRowDraft,
  rentalRowDraftToApi,
  type RentalRowDraft,
} from "../_components/RentalQuoteRows";
import s from "./rentalList.module.css";
import {
  RESEARCH_STATUS_KEYS,
  formatRentRange,
  rentalResearchStatus,
  statusChipClass,
} from "./rentalStatus";

import { normalizeForCompare } from "@/lib/text/normalize";
import { fetchAllVehicles, type VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleDisplayLabel, vehicleModelYear, vehicleOptionLabel } from "@/lib/vehicles/labels";
import { rentalStatusLabel } from "@/lib/rental/format";

type ApiErr = { ok: false; error: string };
type CreateApi = { ok: true; research: Record<string, unknown> } | ApiErr;
type SaveRowsApi = { ok: true } | ApiErr;
type DeleteApi = { ok: true } | ApiErr;

type ResearchRow = Record<string, unknown>;

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

/**
 * Model years covered by a draft, for the search box only.
 *
 * The vehicle labels deliberately no longer carry a year, so without this a search for
 * "2026" would stop matching drafts of 2026 cars. The quote's own year wins over the
 * catalog year — it is the one the user picked.
 */
function modelYearsSearchText(rows: unknown): string {
  if (!Array.isArray(rows)) return "";
  const years = new Set<string>();
  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const year = getNumber(row, "model_year");
    if (year !== null) {
      years.add(String(Math.trunc(year)));
      continue;
    }
    const fromVehicle = vehicleModelYear(row.vehicle);
    if (fromVehicle) years.add(fromVehicle);
  }
  return [...years].join(" ");
}

/** Distinct vehicle labels of a draft, in row order. */
function vehicleLabels(quotes: unknown): string[] {
  if (!Array.isArray(quotes) || quotes.length === 0) return [];
  return Array.from(
    new Set(
      quotes
        .map((q) => vehicleDisplayLabel((q as Record<string, unknown>).vehicle, ""))
        .filter((l) => l && l !== "-"),
    ),
  );
}

/** "OPEL Corsa, RENAULT Clio +2" — a compact peek at the vehicles in a draft. */
function vehiclesSummary(quotes: unknown): string {
  const labels = vehicleLabels(quotes);
  if (labels.length === 0) return "-";
  const head = labels.slice(0, 2).join(", ");
  return labels.length > 2 ? `${head} +${labels.length - 2}` : head;
}

function SearchIcon() {
  return (
    <svg className={s.searchIcon} aria-hidden="true" width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M12.5 12.5L16 16" />
    </svg>
  );
}

type StatusFilter = "all" | (typeof RESEARCH_STATUS_KEYS)[number];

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

  const [vehicles, setVehicles] = useState<VehicleCatalogRow[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRow | null>(null);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [rows, setRows] = useState<RentalRowDraft[]>([]);

  async function loadList() {
    setState({ status: "loading" });
    try {
      const res = await fetch("/api/rental-researches?limit=100", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; data: ResearchRow[] }
        | ApiErr
        | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);
      setState({ status: "success", data: json.data ?? [] });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  useEffect(() => {
    void loadList();
  }, []);

  const allRows = useMemo(() => (state.status === "success" ? state.data : []), [state]);

  const searchedRows = useMemo(() => {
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
      const haystack = normalize(
        [
          getString(r, "research_no"),
          customerDisplayLabel(r.customer, getString(r, "customer_id")),
          vehiclesSummary(r.quotes),
          vehicleLabels(r.quotes).join(" "),
          modelYearsSearchText(r.quotes),
          rentalStatusLabel(r.status),
          rentalResearchStatus(r.status).label,
          formatDate(r.created_at),
        ]
          .filter(Boolean)
          .join(" "),
      );
      return haystack.includes(nq);
    });
  }, [search, state]);

  // Durum çipleri yalnızca yüklenmiş listeyi süzer; sayılar aramadan sonraki kayıtlardan.
  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of searchedRows) {
      const key = rentalResearchStatus(r.status).key;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [searchedRows]);

  const filteredRows = useMemo(
    () =>
      statusFilter === "all"
        ? searchedRows
        : searchedRows.filter((r) => rentalResearchStatus(r.status).key === statusFilter),
    [searchedRows, statusFilter],
  );

  const chips: Array<[StatusFilter, string, number]> = [
    ["all", "Tümü", searchedRows.length],
    ...RESEARCH_STATUS_KEYS.map(
      (key) =>
        [key, rentalResearchStatus(key).label, statusCounts.get(key) ?? 0] as [
          StatusFilter,
          string,
          number,
        ],
    ),
  ];

  async function openCreate() {
    setCreateOpen(true);
    setCreateState({ status: "loading" });

    try {
      const allVehicles = await fetchAllVehicles();
      setVehicles(
        [...allVehicles].sort((a, b) =>
          normalizeForCompare(vehicleOptionLabel(a)).localeCompare(
            normalizeForCompare(vehicleOptionLabel(b)),
            "tr-TR",
          ),
        ),
      );

      setCustomerId("");
      setSelectedCustomer(null);
      setRows([makeRentalRowDraft()]);
      setCreateState({ status: "idle" });
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  function closeCreate() {
    if (createState.status === "saving") return;
    setCreateOpen(false);
  }

  // Escape yeni taslak penceresini kapatır. Müşteri / firma arama penceresi açıkken
  // Escape'i o yakalar (yayılmayı durdurur), bu yüzden burada iki kez kapanmaz.
  useEffect(() => {
    if (!createOpen || customerPickerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && createState.status !== "saving") setCreateOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createOpen, customerPickerOpen, createState.status]);

  async function onDeleteResearch(id: string, status: unknown) {
    if (!id) return;
    if (String(status || "").trim().toLowerCase() === "converted") {
      window.alert("Teklife çevrilen taslak silinemez.");
      return;
    }
    if (!window.confirm("Bu kiralama taslağını silmek istediğinize emin misiniz?")) return;

    const res = await fetch(`/api/rental-researches/${id}`, { method: "DELETE" });
    const json = (await res.json().catch(() => null)) as DeleteApi | null;
    if (!json) return window.alert("Geçersiz yanıt");
    if (!res.ok || json.ok === false) {
      return window.alert(json && json.ok === false ? json.error : `HTTP ${res.status}`);
    }
    await loadList();
  }

  async function onCreateResearch() {
    if (!customerId) {
      setCreateState({ status: "error", message: "Müşteri seçin" });
      return;
    }

    const filled = rows.filter((r) => !isBlankRentalRowDraft(r));
    const missingCompany = filled.find((r) => !r.company_id.trim());
    if (missingCompany) {
      setCreateState({ status: "error", message: "Her satırda kiralama firması seçilmeli" });
      return;
    }
    const missingVehicle = filled.find((r) => !r.vehicle_id.trim());
    if (missingVehicle) {
      setCreateState({ status: "error", message: "Her satırda araç seçilmeli" });
      return;
    }

    setCreateState({ status: "saving" });
    try {
      const createRes = await fetch("/api/rental-researches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customer_id: customerId }),
      });
      const createJson = (await createRes.json().catch(() => null)) as CreateApi | null;
      if (!createJson) throw new Error("Geçersiz yanıt");
      if (!createRes.ok || createJson.ok === false) {
        throw new Error(
          createJson && createJson.ok === false ? createJson.error : `HTTP ${createRes.status}`,
        );
      }

      const id = getString(createJson.research, "id");
      if (!id) throw new Error("Taslak oluşturuldu ama id dönmedi");

      if (filled.length > 0) {
        const rowsRes = await fetch(`/api/rental-researches/${id}/quotes`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ items: filled.map(rentalRowDraftToApi) }),
        });
        const rowsJson = (await rowsRes.json().catch(() => null)) as SaveRowsApi | null;
        if (!rowsJson) throw new Error("Teklif satırları: geçersiz yanıt");
        if (!rowsRes.ok || rowsJson.ok === false) {
          throw new Error(
            rowsJson && rowsJson.ok === false ? rowsJson.error : `HTTP ${rowsRes.status}`,
          );
        }
      }

      setCreateOpen(false);
      setCreateState({ status: "idle" });
      await loadList();
      router.push(`/rental-researches/${id}`);
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  const busy = createState.status === "loading" || createState.status === "saving";
  const anyFilter = Boolean(search.trim()) || statusFilter !== "all";

  const items = filteredRows.map((r, index) => {
    const id = getString(r, "id");
    const status = rentalResearchStatus(r.status);
    const labels = vehicleLabels(r.quotes);
    return {
      key: id || String(index),
      id,
      raw: r,
      no: getString(r, "research_no") || (id ? `KA-${id.slice(0, 8).toUpperCase()}` : "-"),
      date: formatDate(r.created_at),
      customer: customerDisplayLabel(r.customer, getString(r, "customer_id")),
      customerKind: r.customer ? (isCorporateCustomer(r.customer) ? "Kurumsal" : "Bireysel") : "",
      vehicle: labels[0] ?? "Araç yok",
      moreVehicles: Math.max(0, labels.length - 1),
      vehiclesTitle: labels.join(", "),
      rowCount: getNumber(r, "row_count") ?? 0,
      companyCount: getNumber(r, "company_count") ?? 0,
      range: formatRentRange(getNumber(r, "min_monthly_price"), getNumber(r, "max_monthly_price")),
      status,
      isConverted: status.key === "converted",
    };
  });

  const emptyText = allRows.length
    ? "Bu filtrede kiralama taslağı yok."
    : "Henüz kiralama taslağı yok. Yeni bir taslakla başlayın.";

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Kiralama taslakları</h1>
          <span className={ui.meta}>
            Bir müşteri için farklı firmalardan gelen araç tekliflerini tek çalışmada toplayın,
            önerdiğinizi işaretleyip teklife çevirin.
          </span>
        </div>
        <div className={ui.actions}>
          <Link href="/rental-offers" className={`${ui.btn} ${ui.btnSecondary}`}>
            Kiralama teklifleri
          </Link>
          <button
            className={`${ui.btn} ${ui.btnPrimary}`}
            type="button"
            onClick={() => void openCreate()}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M7 1v12M1 7h12" />
            </svg>
            Yeni kiralama taslağı
          </button>
        </div>
      </div>

      {state.status === "loading" ? <p className={ui.note}>Taslaklar yükleniyor…</p> : null}
      {state.status === "error" ? <p className={ui.errorText}>{state.message}</p> : null}

      {state.status === "success" ? (
        <>
          <div className={s.filterRow}>
            <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Durum filtresi">
              {chips.map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  className={ui.chip}
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                  <span className={s.chipCount}>{count}</span>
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
                aria-label="Kiralama taslaklarında ara"
              />
            </label>
          </div>

          <div className={ui.countLine}>
            <span>
              {filteredRows.length} taslak
              {anyFilter ? ` (toplam ${allRows.length})` : ""}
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

          <div className={ui.tableWrap}>
            <table className={`${ui.table} ${s.fixedTable}`}>
              <thead>
                <tr>
                  <th scope="col" className={`${s.colNo} ${s.firstCell}`}>No</th>
                  <th scope="col" className={s.colCustomer}>Müşteri</th>
                  <th scope="col" className={s.colVehicles}>Araçlar</th>
                  <th scope="col" className={`${s.colPrice} ${ui.right}`}>Aylık kira</th>
                  <th scope="col" className={s.colStatus}>Durum</th>
                  <th scope="col" className={`${s.colActions} ${s.lastCell} ${ui.right}`}>
                    <span className={ui.muted}>İşlemler</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.key}>
                    <td className={s.firstCell}>
                      <div className={ui.cellStack}>
                        <Link className={`${s.no} ${ui.num}`} href={`/rental-researches/${it.id}`}>
                          {it.no}
                        </Link>
                        <span className={`${ui.sub} ${ui.num}`}>{it.date}</span>
                      </div>
                    </td>
                    <td>
                      <div className={ui.cellStack}>
                        <span className={`${ui.semibold} ${s.clip}`} title={it.customer}>
                          {it.customer}
                        </span>
                        {it.customerKind ? <span className={ui.sub}>{it.customerKind}</span> : null}
                      </div>
                    </td>
                    <td>
                      <div className={s.vehicleCell}>
                        <div className={s.vehicles} title={it.vehiclesTitle}>
                          <span className={s.vehicleName}>{it.vehicle}</span>
                          {it.moreVehicles ? (
                            <span className={s.more}>+{it.moreVehicles} araç</span>
                          ) : null}
                        </div>
                        <span className={`${ui.sub} ${ui.num}`}>
                          {it.rowCount} seçenek · {it.companyCount} firma
                        </span>
                      </div>
                    </td>
                    <td className={`${ui.right} ${ui.num}`}>
                      <div className={ui.cellStackRight}>
                        <span className={ui.strong}>{it.range ?? "—"}</span>
                        <span className={ui.sub}>{it.range ? "+ KDV, aralık" : "fiyat yok"}</span>
                      </div>
                    </td>
                    <td>
                      <span className={statusChipClass(it.status.tone)}>{it.status.label}</span>
                    </td>
                    <td className={s.lastCell}>
                      <div className={s.rowActions}>
                        <Link
                          href={`/rental-researches/${it.id}`}
                          className={`${ui.btn} ${ui.btnSecondary} ${s.rowBtn}`}
                        >
                          {it.isConverted ? "Aç" : "Düzenle"}
                        </Link>
                        <button
                          className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger} ${s.rowBtn}`}
                          type="button"
                          onClick={() => void onDeleteResearch(it.id, it.raw.status)}
                          disabled={it.isConverted}
                          title={it.isConverted ? "Teklife çevrilen taslaklar silinemez" : "Sil"}
                        >
                          Sil
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={s.emptyCell}>
                      {emptyText}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {items.map((it) => (
              <article key={it.key} className={`${ui.vCard} ${s.cardStatic}`}>
                <div className={s.cardTop}>
                  <div className={ui.cellStack}>
                    <Link className={`${s.no} ${ui.num}`} href={`/rental-researches/${it.id}`}>
                      {it.no}
                    </Link>
                    <span className={`${ui.sub} ${ui.num}`}>{it.date}</span>
                  </div>
                  <span className={statusChipClass(it.status.tone)}>{it.status.label}</span>
                </div>
                <div className={ui.cellStack}>
                  <span className={s.cardCustomer}>{it.customer}</span>
                  {it.customerKind ? <span className={ui.sub}>{it.customerKind}</span> : null}
                </div>
                <div className={s.vehicles}>
                  <span className={s.vehicleName}>{it.vehicle}</span>
                  {it.moreVehicles ? <span className={s.more}>+{it.moreVehicles} araç</span> : null}
                </div>
                <div className={ui.vPriceRow}>
                  <div className={ui.cellStack}>
                    <span className={ui.label}>Aylık kira (+ KDV)</span>
                    <span className={ui.big}>{it.range ?? "—"}</span>
                  </div>
                  <div className={ui.cellStackRight}>
                    <span className={ui.label}>Seçenek</span>
                    <span className={`${ui.semibold} ${ui.num}`}>
                      {it.rowCount} · {it.companyCount} firma
                    </span>
                  </div>
                </div>
                <div className={s.cardActions}>
                  <Link href={`/rental-researches/${it.id}`} className={`${ui.btn} ${ui.btnSecondary}`}>
                    {it.isConverted ? "Aç" : "Düzenle"}
                  </Link>
                  <button
                    className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                    type="button"
                    onClick={() => void onDeleteResearch(it.id, it.raw.status)}
                    disabled={it.isConverted}
                    title={it.isConverted ? "Teklife çevrilen taslaklar silinemez" : "Sil"}
                  >
                    Sil
                  </button>
                </div>
              </article>
            ))}
            {items.length === 0 ? <p className={ui.empty}>{emptyText}</p> : null}
          </div>
        </>
      ) : null}

      {createOpen ? (
        <div className={ui.backdrop} onClick={closeCreate}>
          <section
            className={`${ui.sheet} ${s.createSheet}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rental-create-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <div className={s.sheetIntro}>
                <h2 id="rental-create-title" className={ui.h2}>
                  Yeni kiralama taslağı
                </h2>
                <span className={ui.sectionSub}>
                  Müşteriyi seçin, kiralama firmalarından gelen seçenekleri ekleyin.
                </span>
              </div>
              <button className={ui.closeBtn} type="button" onClick={closeCreate}>
                Kapat
              </button>
            </div>

            {createState.status === "loading" ? (
              <p className={ui.note} role="status">
                Araç listesi yükleniyor…
              </p>
            ) : null}
            {createState.status === "error" ? (
              <p className={ui.errorText} role="alert">
                {createState.message}
              </p>
            ) : null}

            <div className={ui.field}>
              <span id="rental-create-customer">Müşteri</span>
              <div className={s.customerRow}>
                <div
                  className={`${s.customerBox} ${selectedCustomer ? "" : s.customerEmpty}`}
                  aria-live="polite"
                  title={selectedCustomer ? customerDisplayLabel(selectedCustomer, customerId) : undefined}
                >
                  {selectedCustomer
                    ? customerDisplayLabel(selectedCustomer, customerId)
                    : "Müşteri seçilmedi"}
                </div>
                <button
                  className={`${ui.btn} ${ui.btnSecondary}`}
                  type="button"
                  onClick={() => setCustomerPickerOpen(true)}
                  disabled={busy}
                  aria-haspopup="dialog"
                >
                  {selectedCustomer ? "Değiştir" : "Müşteri ara"}
                </button>
                {selectedCustomer ? (
                  <button
                    className={ui.linkBtn}
                    type="button"
                    onClick={() => {
                      setCustomerId("");
                      setSelectedCustomer(null);
                    }}
                    disabled={busy}
                  >
                    Temizle
                  </button>
                ) : null}
              </div>
            </div>

            <div className={s.sheetBlock}>
              <div className={s.sheetIntro}>
                <h3 className={ui.h3}>Kiralama seçenekleri</h3>
                <span className={ui.sectionSub}>
                  Her satır ayrı bir seçenektir: farklı firmalar farklı araçlar teklif edebilir, aynı
                  firma birden çok araç verebilir. Müşteriye önereceğiniz satırı işaretleyin.
                </span>
              </div>

              <RentalQuoteRows rows={rows} vehicles={vehicles} disabled={busy} onChange={setRows} />
            </div>

            <div className={s.sheetFooter}>
              <button className={`${ui.btn} ${ui.btnSecondary}`} type="button" onClick={closeCreate}>
                Vazgeç
              </button>
              <button
                className={`${ui.btn} ${ui.btnPrimary}`}
                type="button"
                onClick={() => void onCreateResearch()}
                disabled={busy}
              >
                {createState.status === "saving" ? "Kaydediliyor…" : "Taslağı oluştur"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <CustomerPicker
        open={customerPickerOpen}
        title="Müşteri ara"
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
