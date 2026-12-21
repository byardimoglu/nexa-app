"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import { customerDisplayLabel, isCorporateCustomer } from "../_components/CustomerPicker";
import { RentalOfferDetail } from "./[id]/RentalOfferDetail";
import s from "../rental-researches/rentalList.module.css";
import {
  OFFER_STATUS_KEYS,
  formatRentRange,
  formatTrNumber,
  rentalOfferStatus,
  statusChipClass,
} from "../rental-researches/rentalStatus";

import { vehicleDisplayLabel, vehicleModelYear } from "@/lib/vehicles/labels";
import { rentalStatusLabel } from "@/lib/rental/format";

type OfferRow = Record<string, unknown>;

type OffersApi = { ok: true; data: OfferRow[] } | { ok: false; error: string };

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
 * Model years covered by an offer, for the search box only.
 *
 * The vehicle labels deliberately no longer carry a year, so without this a search for
 * "2026" would stop matching offers of 2026 cars. The row's own year wins over the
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

/** Distinct vehicle labels of an offer, in row order. */
function vehicleLabels(prices: unknown): string[] {
  if (!Array.isArray(prices) || prices.length === 0) return [];
  return Array.from(
    new Set(
      prices
        .map((p) => vehicleDisplayLabel((p as Record<string, unknown>).vehicle, ""))
        .filter((l) => l && l !== "-"),
    ),
  );
}

/** "OPEL Corsa, RENAULT Clio +2" — a compact peek at the vehicles in an offer. */
function vehiclesSummary(prices: unknown): string {
  const labels = vehicleLabels(prices);
  if (labels.length === 0) return "-";
  const head = labels.slice(0, 2).join(", ");
  return labels.length > 2 ? `${head} +${labels.length - 2}` : head;
}

type StatusFilter = "all" | (typeof OFFER_STATUS_KEYS)[number];

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: OfferRow[] }
  >({ status: "loading" });

  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [deletingOfferId, setDeletingOfferId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  async function loadOffers(signal?: AbortSignal) {
    try {
      const res = await fetch("/api/rental-offers?limit=200", { cache: "no-store", signal });
      const json = (await res.json().catch(() => null)) as OffersApi | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);
      setState({ status: "success", data: json.data ?? [] });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadOffers(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedOfferId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedOfferId(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOfferId]);

  const searchedOffers = useMemo(() => {
    if (state.status !== "success") return [] as OfferRow[];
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
      const companies = Array.isArray(row.company_prices)
        ? (row.company_prices as Array<Record<string, unknown>>)
            .map((p) => customerDisplayLabel(p.company, ""))
            .join(" ")
        : "";

      const haystack = normalize(
        [
          getString(row, "offer_no"),
          customerDisplayLabel(row.customer, getString(row, "customer_id")),
          companies,
          vehiclesSummary(row.company_prices),
          vehicleLabels(row.company_prices).join(" "),
          modelYearsSearchText(row.company_prices),
          rentalStatusLabel(row.status),
          rentalOfferStatus(row.status).label,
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
    for (const r of searchedOffers) {
      const key = rentalOfferStatus(r.status).key;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [searchedOffers]);

  const filteredOffers = useMemo(
    () =>
      statusFilter === "all"
        ? searchedOffers
        : searchedOffers.filter((r) => rentalOfferStatus(r.status).key === statusFilter),
    [searchedOffers, statusFilter],
  );

  const chips: Array<[StatusFilter, string, number]> = [
    ["all", "Tümü", searchedOffers.length],
    ...OFFER_STATUS_KEYS.map(
      (key) =>
        [key, rentalOfferStatus(key).label, statusCounts.get(key) ?? 0] as [
          StatusFilter,
          string,
          number,
        ],
    ),
  ];

  async function onDeleteOffer(offerId: string) {
    if (!offerId || deletingOfferId) return;
    if (!window.confirm("Bu kiralama teklifini silmek istiyor musunuz? Bu işlem geri alınamaz."))
      return;

    setDeletingOfferId(offerId);
    try {
      const res = await fetch(`/api/rental-offers/${offerId}`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!json || json.ok === false) throw new Error(json?.error ?? `HTTP ${res.status}`);

      setState((prev) =>
        prev.status === "success"
          ? { status: "success", data: prev.data.filter((r) => getString(r, "id") !== offerId) }
          : prev,
      );
      setSelectedOfferId((prev) => (prev === offerId ? null : prev));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Silme başarısız");
    } finally {
      setDeletingOfferId(null);
    }
  }

  const allCount = state.status === "success" ? state.data.length : 0;
  const anyFilter = Boolean(search.trim()) || statusFilter !== "all";

  const items = filteredOffers.map((row, index) => {
    const id = getString(row, "id");
    const labels = vehicleLabels(row.company_prices);
    const selectedRow = row.selected_row as Record<string, unknown> | null;
    const selectedPrice = selectedRow ? getNumber(selectedRow, "monthly_price") : null;
    return {
      key: id || String(index),
      id,
      no: getString(row, "offer_no") || id,
      date: formatDate(row.offer_date ?? row.created_at),
      customer: customerDisplayLabel(row.customer, getString(row, "customer_id")),
      customerKind: row.customer ? (isCorporateCustomer(row.customer) ? "Kurumsal" : "Bireysel") : "",
      vehicle: labels[0] ?? "Araç yok",
      moreVehicles: Math.max(0, labels.length - 1),
      vehiclesTitle: labels.join(", "),
      rowCount: getNumber(row, "row_count") ?? 0,
      companyCount: getNumber(row, "company_count") ?? 0,
      range: formatRentRange(getNumber(row, "min_monthly_price"), getNumber(row, "max_monthly_price")),
      recommended: selectedRow
        ? selectedPrice !== null
          ? `${formatTrNumber(selectedPrice)} ₺`
          : "Fiyat yok"
        : "Seçilmedi",
      recommendedTitle: selectedRow
        ? `${customerDisplayLabel(selectedRow.company, "")} — ${vehicleDisplayLabel(selectedRow.vehicle, "")}`
        : "Önerilen satır işaretlenmemiş",
      status: rentalOfferStatus(row.status),
    };
  });

  const emptyText = allCount
    ? "Bu filtrede kiralama teklifi yok."
    : "Henüz kiralama teklifi yok. Teklifler kiralama taslaklarından oluşturulur.";

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Kiralama teklifleri</h1>
          <span className={ui.meta}>
            Bir müşteri için farklı firmaların araç tekliflerini tek belgede sunun. Kiralamada
            müşteriden komisyon alınmaz.
          </span>
        </div>
        <div className={ui.actions}>
          <Link href="/rental-researches" className={`${ui.btn} ${ui.btnPrimary}`}>
            Taslaktan teklif oluştur
          </Link>
        </div>
      </div>

      {state.status === "loading" ? <p className={ui.note}>Teklifler yükleniyor…</p> : null}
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
              <svg className={s.searchIcon} aria-hidden="true" width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="8" cy="8" r="5.5" />
                <path d="M12.5 12.5L16 16" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="No, müşteri, firma veya araç"
                aria-label="Kiralama tekliflerinde ara"
              />
            </label>
          </div>

          <div className={ui.countLine}>
            <span>
              {filteredOffers.length} teklif
              {anyFilter ? ` (toplam ${allCount})` : ""}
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
                        <button
                          type="button"
                          className={`${s.no} ${s.noBtn} ${ui.num}`}
                          onClick={() => setSelectedOfferId(it.id)}
                          aria-haspopup="dialog"
                        >
                          {it.no}
                        </button>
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
                    <td className={`${ui.right} ${ui.num}`} title={it.recommendedTitle}>
                      <div className={ui.cellStackRight}>
                        <span className={ui.strong}>{it.range ?? "—"}</span>
                        <span className={ui.sub}>Önerilen: {it.recommended}</span>
                      </div>
                    </td>
                    <td>
                      <span className={statusChipClass(it.status.tone)}>{it.status.label}</span>
                    </td>
                    <td className={s.lastCell}>
                      <div className={s.rowActions}>
                        <button
                          className={`${ui.btn} ${ui.btnSecondary} ${s.rowBtn}`}
                          type="button"
                          onClick={() => setSelectedOfferId(it.id)}
                          aria-haspopup="dialog"
                        >
                          Düzenle
                        </button>
                        <button
                          className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger} ${s.rowBtn}`}
                          type="button"
                          onClick={() => void onDeleteOffer(it.id)}
                          disabled={deletingOfferId === it.id}
                        >
                          {deletingOfferId === it.id ? "Siliniyor…" : "Sil"}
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
                    <button
                      type="button"
                      className={`${s.no} ${s.noBtn} ${ui.num}`}
                      onClick={() => setSelectedOfferId(it.id)}
                      aria-haspopup="dialog"
                    >
                      {it.no}
                    </button>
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
                    <span className={ui.label}>Önerilen</span>
                    <span className={`${ui.semibold} ${ui.num}`}>{it.recommended}</span>
                  </div>
                </div>
                <div className={s.cardActions}>
                  <button
                    className={`${ui.btn} ${ui.btnSecondary}`}
                    type="button"
                    onClick={() => setSelectedOfferId(it.id)}
                    aria-haspopup="dialog"
                  >
                    Aç
                  </button>
                  <button
                    className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                    type="button"
                    onClick={() => void onDeleteOffer(it.id)}
                    disabled={deletingOfferId === it.id}
                  >
                    {deletingOfferId === it.id ? "Siliniyor…" : "Sil"}
                  </button>
                </div>
              </article>
            ))}
            {items.length === 0 ? <p className={ui.empty}>{emptyText}</p> : null}
          </div>
        </>
      ) : null}

      {selectedOfferId ? (
        <div className={ui.backdrop} onClick={() => setSelectedOfferId(null)}>
          <section
            className={`${ui.sheet} ${ui.sheetWide} ${s.offerSheet}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rental-offer-sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={ui.sheetBar}>
              <div className={s.sheetTitle}>
                <h2 id="rental-offer-sheet-title" className={ui.h3}>
                  Kiralama teklifi
                </h2>
              </div>
              <div className={s.sheetBarActions}>
                <Link
                  href={`/rental-offers/${selectedOfferId}`}
                  className={`${ui.btn} ${ui.btnSecondary} ${s.rowBtn}`}
                >
                  Tam sayfada aç
                </Link>
                <button className={ui.closeBtn} type="button" onClick={() => setSelectedOfferId(null)}>
                  Kapat
                </button>
              </div>
            </div>

            <div className={s.sheetBody}>
              <RentalOfferDetail
                id={selectedOfferId}
                printMode="modal"
                onOfferUpdated={() => {
                  void loadOffers();
                }}
              />
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
