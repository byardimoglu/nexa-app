"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";

import ui from "@/app/_components/panelUi.module.css";
import CustomerPicker, {
  customerDisplayLabel,
  isCorporateCustomer,
  type CustomerRow,
} from "@/app/_components/CustomerPicker";
import RentalQuoteRows, {
  RentalOptionsTable,
  isBlankRentalRowDraft,
  makeRentalRowDraft,
  rentalRowDraftFromApi,
  rentalRowDraftToApi,
  rentalVehicleParts,
  type RentalRowDraft,
} from "@/app/_components/RentalQuoteRows";
import d from "../rentalDetail.module.css";
import {
  formatDateTr,
  formatRentRange,
  formatTrNumber,
  rentalResearchStatus,
  statusChipClass,
} from "../rentalStatus";

import { normalizeForCompare } from "@/lib/text/normalize";
import { fetchAllVehicles, type VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleOptionLabel } from "@/lib/vehicles/labels";
import { calcRental } from "@/lib/rental/calc";
import { parseTryCurrencyInput } from "@/lib/rental/format";

type Row = Record<string, unknown>;
type ApiErr = { ok: false; error: string };

type DetailOk = {
  ok: true;
  research: Row;
  customer: Row | null;
  quotes: Row[];
  companies: Row[];
  vehicles: Row[];
  locked: boolean;
};

type DetailApi = DetailOk | ApiErr;
type ConvertApi = { ok: true; offerId: string; offerNo: string; warning?: string } | ApiErr;

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

const HEADER_STATUS_OPTIONS: Array<[string, string]> = [
  ["draft", "Taslak"],
  ["in_progress", "Devam ediyor"],
  ["completed", "Tamamlandı"],
];

export default function Page() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: DetailOk }
  >({ status: "loading" });

  const [vehiclesAll, setVehiclesAll] = useState<VehicleCatalogRow[]>([]);

  const [headerCustomerId, setHeaderCustomerId] = useState("");
  const [headerSelectedCustomer, setHeaderSelectedCustomer] = useState<Row | null>(null);
  const [headerNote, setHeaderNote] = useState("");
  const [headerStatus, setHeaderStatus] = useState("draft");
  const [rows, setRows] = useState<RentalRowDraft[]>([]);

  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);

  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);

  const [convertState, setConvertState] = useState<
    | { status: "idle" }
    | { status: "converting" }
    | { status: "done"; offerId: string; offerNo: string; warning?: string }
    | { status: "error"; message: string }
  >({ status: "idle" });

  async function fetchDetail() {
    const res = await fetch(`/api/rental-researches/${id}`, { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as DetailApi | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);

    setState({ status: "success", data: json });

    setHeaderCustomerId(getString(json.research, "customer_id"));
    setHeaderSelectedCustomer(json.customer ?? null);
    setHeaderNote(getString(json.research, "note"));
    setHeaderStatus(getString(json.research, "status") || "draft");

    const companiesById = new Map<string, Row>();
    for (const c of json.companies ?? []) {
      const cid = getString(c, "id");
      if (cid) companiesById.set(cid, c);
    }

    const vehiclesById = new Map<string, Row>();
    for (const v of json.vehicles ?? []) {
      const vid = getString(v, "id");
      if (vid) vehiclesById.set(vid, v);
    }

    const nextRows = (json.quotes ?? []).map((q) =>
      rentalRowDraftFromApi(q, companiesById, vehiclesById),
    );
    setRows(nextRows.length ? nextRows : [makeRentalRowDraft()]);
  }

  useEffect(() => {
    if (!id) return;
    void (async () => {
      try {
        const [, allVehicles] = await Promise.all([fetchDetail(), fetchAllVehicles()]);
        setVehiclesAll(
          [...allVehicles].sort((a, b) =>
            normalizeForCompare(vehicleOptionLabel(a)).localeCompare(
              normalizeForCompare(vehicleOptionLabel(b)),
              "tr-TR",
            ),
          ),
        );
      } catch (e) {
        setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const locked = state.status === "success" ? state.data.locked : false;

  const summary = useMemo(
    () =>
      calcRental(
        rows.map((r) => ({
          monthlyPrice: parseTryCurrencyInput(r.monthly_price),
          vehicleCount: Number(r.vehicle_count.replace(/\D+/g, "")) || 1,
          termMonths: Number(r.term_months) || null,
          isSelected: r.is_selected,
        })),
      ),
    [rows],
  );

  /** Seçeneklerde görünen araçlar: taslağın kendi araçları, yoksa katalog. */
  const vehiclesById = useMemo(() => {
    const map = new Map<string, Row>();
    for (const v of vehiclesAll) map.set(String(v.id), v as unknown as Row);
    if (state.status === "success") {
      for (const v of state.data.vehicles ?? []) {
        const vid = getString(v, "id");
        if (vid) map.set(vid, v);
      }
    }
    return map;
  }, [vehiclesAll, state]);

  function validateRows(): RentalRowDraft[] {
    const filled = rows.filter((r) => !isBlankRentalRowDraft(r));
    if (filled.some((r) => !r.company_id.trim())) {
      throw new Error("Her satırda kiralama firması seçilmeli");
    }
    if (filled.some((r) => !r.vehicle_id.trim())) {
      throw new Error("Her satırda araç seçilmeli");
    }
    return filled;
  }

  async function saveHeaderCore(): Promise<void> {
    if (!headerCustomerId.trim()) throw new Error("Müşteri seçin");

    const res = await fetch(`/api/rental-researches/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customer_id: headerCustomerId,
        note: headerNote || null,
        status: headerStatus,
      }),
    });

    const json = (await res.json().catch(() => null)) as DetailApi | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);
  }

  async function saveRowsCore(): Promise<void> {
    const filled = validateRows();

    const res = await fetch(`/api/rental-researches/${id}/quotes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: filled.map(rentalRowDraftToApi) }),
    });

    const json = (await res.json().catch(() => null)) as ({ ok: true } | ApiErr) | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);
  }

  async function onSaveAll() {
    if (locked || saveBusy) return;
    setSaveError(null);
    setSaveOk(null);
    setSaveBusy(true);
    try {
      await saveHeaderCore();
      await saveRowsCore();
      await fetchDetail();
      setSaveOk("Kaydedildi.");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setSaveBusy(false);
    }
  }

  async function onConvert() {
    setConvertState({ status: "converting" });
    try {
      if (!locked) {
        await saveHeaderCore();
        await saveRowsCore();
      }

      const res = await fetch(`/api/rental-researches/${id}/convert-to-offer`, { method: "POST" });
      const json = (await res.json().catch(() => null)) as ConvertApi | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);
      if (!json.offerId) throw new Error("Teklif oluşturuldu ama offerId dönmedi");

      setConvertState({
        status: "done",
        offerId: json.offerId,
        offerNo: json.offerNo,
        warning: json.warning,
      });
      await fetchDetail();
    } catch (e) {
      setConvertState({
        status: "error",
        message: e instanceof Error ? e.message : "Unknown error",
      });
    }
  }

  if (state.status === "loading") {
    return (
      <main className={ui.page}>
        <p className={ui.note} role="status">
          Kiralama taslağı yükleniyor…
        </p>
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main className={ui.page}>
        <Link href="/rental-researches" className={d.back}>
          ‹ Kiralama taslakları
        </Link>
        <p className={ui.errorText} role="alert">
          {state.message}
        </p>
      </main>
    );
  }

  const research = state.data.research;
  const researchNo = getString(research, "research_no") || String(id ?? "");
  const savedStatus = rentalResearchStatus(getString(research, "status") || "draft");
  const customerName = customerDisplayLabel(headerSelectedCustomer, headerCustomerId);
  const customerKind = headerSelectedCustomer
    ? isCorporateCustomer(headerSelectedCustomer)
      ? "Kurumsal"
      : "Bireysel"
    : "";
  const taxOffice = getString(headerSelectedCustomer, "tax_office");

  const selectedRow = summary.selectedIndex >= 0 ? rows[summary.selectedIndex] : null;
  const selectedVehicle = selectedRow
    ? rentalVehicleParts(vehiclesById.get(selectedRow.vehicle_id) ?? null, selectedRow.vehicle_id)
    : null;
  const selectedCompany = selectedRow
    ? selectedRow.company_id
      ? customerDisplayLabel(selectedRow.company, selectedRow.company_id)
      : "Firma seçilmedi"
    : "";
  const companyCount = new Set(rows.map((r) => r.company_id.trim()).filter(Boolean)).size;
  const range = formatRentRange(summary.minMonthlyPrice, summary.maxMonthlyPrice);
  const selectedCount = selectedRow ? Number(selectedRow.vehicle_count.replace(/\D+/g, "")) || 1 : 0;
  const selectedTerm = selectedRow ? Number(selectedRow.term_months) || null : null;

  const converting = convertState.status === "converting";

  return (
    <main className={ui.page}>
      <Link href="/rental-researches" className={d.back}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 3L5 8l5 5" />
        </svg>
        Kiralama taslakları
      </Link>

      <div className={ui.head}>
        <div className={ui.titleBox}>
          <span className={d.kicker}>
            {researchNo} · {formatDateTr(research.created_at)} · Kiralama taslağı
          </span>
          <h1 className={ui.h1}>{customerName}</h1>
          <div className={d.subLine}>
            <span className={statusChipClass(savedStatus.tone)}>{savedStatus.label}</span>
            {locked ? <span>Kilitli</span> : null}
            {[customerKind, taxOffice].filter(Boolean).length ? (
              <span>{[customerKind, taxOffice].filter(Boolean).join(" · ")}</span>
            ) : null}
          </div>
        </div>
        <div className={`${ui.actions} ${d.headActions}`}>
          {convertState.status === "done" ? (
            <Link href={`/rental-offers/${convertState.offerId}`} className={`${ui.btn} ${ui.btnSecondary}`}>
              Teklife git
            </Link>
          ) : null}
          <button
            className={`${ui.btn} ${ui.btnSecondary}`}
            type="button"
            disabled={locked || saveBusy || converting}
            onClick={() => void onSaveAll()}
            title={locked ? "Teklife çevrildiği için kilitli" : "Başlık ve seçenekler birlikte kaydedilir"}
          >
            {saveBusy ? "Kaydediliyor…" : "Kaydet"}
          </button>
          <button
            className={`${ui.btn} ${ui.btnPrimary}`}
            type="button"
            disabled={locked || converting}
            onClick={() => void onConvert()}
          >
            {converting ? "Çevriliyor…" : "Teklife çevir"}
          </button>
        </div>
      </div>

      {convertState.status === "done" ? (
        <div className={d.darkBanner} role="status">
          <span>
            <strong>{convertState.offerNo}</strong> numaralı kiralama teklifi oluşturuldu. Taslak
            kilitlendi; değişiklikler teklif üzerinden yapılır.
          </span>
          <span className={d.bannerLinks}>
            <Link href={`/rental-offers/${convertState.offerId}`} className={d.bannerLink}>
              Teklife git
            </Link>
            <Link href="/rental-offers" className={d.bannerLink}>
              Kiralama teklifleri
            </Link>
          </span>
        </div>
      ) : locked ? (
        <div className={d.darkBanner} role="status">
          <span>Bu taslak teklife çevrildi ve kilitlendi; değişiklikler teklif üzerinden yapılır.</span>
          <span className={d.bannerLinks}>
            <Link href="/rental-offers" className={d.bannerLink}>
              Kiralama teklifleri
            </Link>
          </span>
        </div>
      ) : null}

      {convertState.status === "done" && convertState.warning ? (
        <p className={d.alertWarn}>{convertState.warning}</p>
      ) : null}
      {convertState.status === "error" ? (
        <p className={d.alertError} role="alert">
          {convertState.message}
        </p>
      ) : null}
      {saveError ? (
        <p className={d.alertError} role="alert">
          {saveError}
        </p>
      ) : null}
      {saveOk ? (
        <p className={d.alertOk} role="status">
          {saveOk}
        </p>
      ) : null}

      <div className={d.infoBox}>
        <svg className={d.infoIcon} aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="9" cy="9" r="7.5" />
          <path d="M9 8v5M9 5.2v.1" />
        </svg>
        <span>Kiralamada müşteriden ücret alınmaz; teklifte danışmanlık ücreti gösterilmez.</span>
      </div>

      <section className={ui.section} aria-labelledby="rental-options-title">
        <div className={d.sectionTop}>
          <div className={d.sectionTitle}>
            <h2 id="rental-options-title" className={ui.h2}>
              Kiralama seçenekleri
            </h2>
            <span className={ui.sectionSub}>
              {locked
                ? "Taslak kilitli; seçenekler yalnızca görüntülenir. Değişiklikler teklif üzerinden yapılır."
                : "Her satır ayrı bir seçenektir: farklı firmalar farklı araçlar teklif edebilir, aynı firma birden çok araç verebilir. Müşteriye önereceğiniz satırı işaretleyin."}
            </span>
          </div>
        </div>

        {locked ? (
          <RentalOptionsTable rows={rows} vehiclesById={vehiclesById} />
        ) : (
          <RentalQuoteRows rows={rows} vehicles={vehiclesAll} disabled={locked} onChange={setRows} />
        )}
      </section>

      <div className={ui.split}>
        <section className={`${ui.section} ${ui.splitMain}`} aria-labelledby="rental-header-title">
          <h2 id="rental-header-title" className={ui.h2}>
            Taslak bilgileri
          </h2>
          <div className={ui.form}>
            <div className={`${ui.fieldLabel} ${ui.formWide}`}>
              <span>Müşteri</span>
              <div className={d.customerLine}>
                <span className={d.customerName} title={customerName}>
                  {customerName}
                </span>
                <button
                  className={`${ui.btn} ${ui.btnSecondary}`}
                  type="button"
                  disabled={locked}
                  onClick={() => setCustomerPickerOpen(true)}
                  aria-haspopup="dialog"
                >
                  Değiştir
                </button>
              </div>
            </div>

            <label className={ui.fieldLabel}>
              Durum
              <select
                className={`${ui.select} ${d.select}`}
                disabled={locked}
                value={headerStatus}
                onChange={(e) => setHeaderStatus(e.target.value)}
              >
                {HEADER_STATUS_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                {headerStatus === "converted" ? (
                  <option value="converted" disabled>
                    Teklife çevrildi
                  </option>
                ) : null}
              </select>
            </label>

            <label className={`${ui.fieldLabel} ${ui.formWide}`}>
              Not
              <textarea
                className={ui.textarea}
                disabled={locked}
                value={headerNote}
                onChange={(e) => setHeaderNote(e.target.value)}
                rows={3}
              />
            </label>
          </div>
        </section>

        <aside className={`${ui.section} ${ui.splitSide}`} aria-labelledby="rental-summary-title">
          <h2 id="rental-summary-title" className={ui.h2}>
            Özet
          </h2>
          <div className={d.sumList}>
            <div className={d.sumRow}>
              <span>Seçenek sayısı</span>
              <span>
                {summary.rowCount} seçenek · {summary.pricedCount} fiyatlı
              </span>
            </div>
            <div className={d.sumRow}>
              <span>Firma sayısı</span>
              <span>{companyCount} firma</span>
            </div>
            <div className={d.sumRow}>
              <span>Aylık kira aralığı</span>
              <span>{range ? `${range} + KDV` : "—"}</span>
            </div>
            <div className={d.sumRow}>
              <span>Önerilen seçenek</span>
              <span>
                {selectedRow && selectedVehicle
                  ? `${selectedCompany} · ${selectedVehicle.name}`
                  : "İşaretlenmedi"}
              </span>
            </div>
            <div className={d.sumRow}>
              <span>Önerilen aylık kira</span>
              <span>
                {summary.selectedMonthlyPrice !== undefined
                  ? `${formatTrNumber(summary.selectedMonthlyPrice)} ₺ + KDV`
                  : "—"}
              </span>
            </div>
            <div className={d.sumRow}>
              <span>Aylık toplam</span>
              <span>
                {summary.selectedTotals.monthlyTotal !== undefined
                  ? `${formatTrNumber(summary.selectedTotals.monthlyTotal)} ₺ + KDV`
                  : "—"}
              </span>
            </div>
            <div className={d.sumTotal}>
              <span className={d.sumTotalLabel}>Sözleşme toplamı</span>
              <span className={d.sumTotalValue}>
                {summary.selectedTotals.contractTotal !== undefined
                  ? `${formatTrNumber(summary.selectedTotals.contractTotal)} ₺`
                  : "—"}
              </span>
            </div>
            <span className={d.sumNote}>
              {summary.selectedTotals.contractTotal !== undefined
                ? `+ KDV · ${selectedCount} araç × ${selectedTerm ?? "—"} ay`
                : selectedRow
                  ? "Aylık kira veya süre girilmedi"
                  : "Önerilen seçenek işaretlenince hesaplanır"}
            </span>
          </div>
        </aside>
      </div>

      <CustomerPicker
        open={customerPickerOpen}
        title="Müşteri seç"
        onClose={() => setCustomerPickerOpen(false)}
        onSelect={(c: CustomerRow) => {
          setHeaderCustomerId(String(c.id));
          setHeaderSelectedCustomer(c);
          setCustomerPickerOpen(false);
        }}
      />
    </main>
  );
}
