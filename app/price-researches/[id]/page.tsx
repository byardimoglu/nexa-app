"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";

import CustomerPicker, {
  customerDisplayLabel,
  type CustomerRow,
} from "@/app/_components/CustomerPicker";
import DealerQuoteRows, {
  dealerRowDraftFromApi,
  dealerRowDraftToApi,
  isBlankDealerRowDraft,
  makeDealerRowDraft,
  type DealerCatalogRow,
  type DealerRowDraft,
} from "@/app/_components/DealerQuoteRows";
import VehicleQuoteGroups from "@/app/_components/VehicleQuoteGroups";
import ui from "@/app/_components/panelUi.module.css";

import s from "../drafts.module.css";
import { customerKindLabel, researchStatusClass, researchStatusLabel } from "../researchStatus";

import {
  NO_ADVANTAGE_SHORT,
  formatTry,
  hasAdvantage,
  parseTryCurrencyInput,
} from "@/lib/format/try";
import {
  DEFAULT_CONSULTANCY_RATE,
  consultancyRateOf,
  formatConsultancyRate,
  isValidConsultancyRate,
} from "@/lib/offers/calc";
import { buildVehicleGroups, sumGroupTotals } from "@/lib/offers/groups";
import { normalizeForCompare } from "@/lib/text/normalize";
import { fetchAllVehicles, type VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleDisplayLabel, vehicleOptionLabel } from "@/lib/vehicles/labels";

type Row = Record<string, unknown>;
type ApiErr = { ok: false; error: string };

type DetailOk = {
  ok: true;
  research: Row;
  customer: Row | null;
  vehicle: Row | null;
  quotes: Row[];
  vehicles: Row[];
  dealers: Row[];
  locked: boolean;
  offer?: { id: string; offer_no: string; status: string } | null;
  /** Teklife çevrilmiş ama teklif Taslak / Gönderildi: bayi fiyatı eklenebilir. */
  offerOpen?: boolean;
};

type DetailApi = DetailOk | ApiErr;
type DealersApi = { ok: true; data: DealerCatalogRow[] } | ApiErr;
type ConvertApi = { ok: true; offerId: string; offerNo: string; warning?: string } | ApiErr;

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("tr-TR");
}

/** "40" → 40, "37,5" → 37.5; boş ya da geçersizse null. */
function parseRateInput(value: string): number | null {
  const t = value.trim().replace(/^%/, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return isValidConsultancyRate(n) ? n : null;
}

function rateInputValue(rate: number): string {
  return rate.toLocaleString("tr-TR", { maximumFractionDigits: 2, useGrouping: false });
}

/** Values stay the API's own; only the visible names are Turkish. */
const STATUS_OPTIONS: Array<[string, string]> = [
  ["draft", "Taslak"],
  ["in_progress", "Devam ediyor"],
  ["completed", "Tamamlandı"],
];

function CheckMark() {
  return (
    <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 6.2l2.4 2.4 4.6-5" />
    </svg>
  );
}

export default function Page() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: DetailOk }
  >({ status: "loading" });

  const [vehiclesAll, setVehiclesAll] = useState<VehicleCatalogRow[]>([]);
  const [dealersAll, setDealersAll] = useState<DealerCatalogRow[]>([]);

  const [headerCustomerId, setHeaderCustomerId] = useState("");
  const [headerSelectedCustomer, setHeaderSelectedCustomer] = useState<Row | null>(null);
  const [headerNote, setHeaderNote] = useState("");
  const [headerStatus, setHeaderStatus] = useState("draft");
  /** Danışmanlık oranı, yüzde; kutuda yazıldığı gibi tutulur ("37,5"). */
  const [headerRate, setHeaderRate] = useState(rateInputValue(DEFAULT_CONSULTANCY_RATE));
  const [rows, setRows] = useState<DealerRowDraft[]>([]);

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

  // Teklife çevrilmiş taslakta yeni bayi fiyatını teklife aktarma.
  const [offerUpdate, setOfferUpdate] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "done"; offerNo: string; wasSent: boolean }
    | { status: "error"; message: string }
  >({ status: "idle" });

  async function fetchDetail() {
    const res = await fetch(`/api/price-researches/${id}`, { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as DetailApi | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);

    setState({ status: "success", data: json });

    setHeaderCustomerId(getString(json.research, "customer_id"));
    setHeaderSelectedCustomer(json.customer ?? null);
    setHeaderNote(getString(json.research, "note"));
    setHeaderStatus(getString(json.research, "status") || "draft");
    setHeaderRate(rateInputValue(consultancyRateOf(json.research)));

    const vehiclesById = new Map<string, Row>();
    for (const v of json.vehicles ?? []) {
      const vid = getString(v, "id");
      if (vid) vehiclesById.set(vid, v);
    }

    const nextRows = (json.quotes ?? []).map((q) => dealerRowDraftFromApi(q, vehiclesById));
    setRows(nextRows.length ? nextRows : [makeDealerRowDraft()]);
  }

  async function fetchDealers() {
    const res = await fetch("/api/dealers?limit=1000", { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as DealersApi | null;
    if (!json) throw new Error("Bayi listesi: geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);
    setDealersAll(json.data ?? []);
  }

  useEffect(() => {
    if (!id) return;
    void (async () => {
      try {
        const [, , allVehicles] = await Promise.all([
          fetchDetail(),
          fetchDealers(),
          fetchAllVehicles(),
        ]);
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
  const offerOpen = locked && state.status === "success" && state.data.offerOpen === true;
  // Başlık (müşteri, oran, not) çevrilince kilitlenir; bayi satırları teklif
  // onaylanana ya da reddedilene kadar açık kalır.
  const rowsLocked = locked && !offerOpen;

  // Veritabanında oran kolonu yoksa (scripts/sql/consultancy_rate.sql çalışmadıysa)
  // oran gösterilir ama değiştirilemez.
  const rateSupported = state.status === "success" && "consultancy_rate" in state.data.research;
  const savedRate = state.status === "success" ? consultancyRateOf(state.data.research) : DEFAULT_CONSULTANCY_RATE;
  const typedRate = parseRateInput(headerRate);
  const rateInvalid = rateSupported && typedRate === null;
  // Yazılırken geçersizse (boş, 120 gibi) hesap kayıtlı oranla devam eder.
  const consultancyRate = rateSupported && typedRate !== null ? typedRate : savedRate;

  const totals = useMemo(() => {
    const groups = buildVehicleGroups(
      rows
        .filter((r) => !isBlankDealerRowDraft(r))
        .map((row) => {
          const cash = parseTryCurrencyInput(row.cash_price);
          const credit = parseTryCurrencyInput(row.credit_price);
          return {
            item: row,
            vehicleId: row.vehicle_id.trim(),
            price: cash ?? credit,
            vehicleCount: Number(row.vehicle_count.replace(/\D+/g, "")) || 1,
            referencePrice: parseTryCurrencyInput(row.reference_price),
            modelYear: row.model_year,
          };
        }),
      { consultancyRate },
    );
    return { groups, ...sumGroupTotals(groups) };
  }, [rows, consultancyRate]);

  const vehiclesById = useMemo(() => {
    const map = new Map<string, VehicleCatalogRow>();
    for (const v of vehiclesAll) map.set(String(v.id), v);
    return map;
  }, [vehiclesAll]);

  // Read-only facts for the summary and the "before converting" list. They only
  // describe the rows; saving and converting keep their own validation.
  const facts = useMemo(() => {
    const filled = rows.filter((r) => !isBlankDealerRowDraft(r));
    const pricedQuotes = filled.filter(
      (r) => parseTryCurrencyInput(r.cash_price) !== null || parseTryCurrencyInput(r.credit_price) !== null,
    ).length;
    const missingVehicle = filled.filter((r) => !r.vehicle_id.trim()).length;
    const missingDealer = filled.filter((r) => !r.dealer_id.trim()).length;
    const unpricedVehicles = totals.groups.filter((g) => g.minPrice === undefined).length;
    const noReference = totals.groups.filter((g) => g.referencePrice === null).length;
    return { filled: filled.length, pricedQuotes, missingVehicle, missingDealer, unpricedVehicles, noReference };
  }, [rows, totals.groups]);

  function validateRows(): DealerRowDraft[] {
    const filled = rows.filter((r) => !isBlankDealerRowDraft(r));
    if (filled.some((r) => !r.vehicle_id.trim())) throw new Error("Her satırda araç seçilmeli");
    if (filled.some((r) => !r.dealer_id.trim())) throw new Error("Her satırda bayi seçilmeli");
    return filled;
  }

  async function saveHeaderCore(): Promise<void> {
    if (!headerCustomerId.trim()) throw new Error("Müşteri seçin");
    if (rateInvalid) throw new Error("Danışmanlık oranı 0 ile 100 arasında olmalı");

    const res = await fetch(`/api/price-researches/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customer_id: headerCustomerId,
        note: headerNote || null,
        status: headerStatus,
        ...(rateSupported && typedRate !== null ? { consultancy_rate: typedRate } : {}),
      }),
    });

    const json = (await res.json().catch(() => null)) as DetailApi | null;
    if (!json) throw new Error("Geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);
  }

  async function saveRowsCore(): Promise<void> {
    const filled = validateRows();

    const res = await fetch(`/api/price-researches/${id}/quotes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: filled.map(dealerRowDraftToApi) }),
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

  async function onUpdateOffer() {
    if (!offerOpen || offerUpdate.status === "saving") return;
    setSaveError(null);
    setSaveOk(null);
    setOfferUpdate({ status: "saving" });
    try {
      await saveRowsCore();
      const offer = state.status === "success" ? state.data.offer : null;
      await fetchDetail();
      setOfferUpdate({
        status: "done",
        offerNo: offer?.offer_no ?? "",
        wasSent: (offer?.status ?? "").toLowerCase() === "sent",
      });
    } catch (e) {
      setOfferUpdate({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function onConvert() {
    setConvertState({ status: "converting" });
    try {
      if (!locked) {
        await saveHeaderCore();
        await saveRowsCore();
      }

      const res = await fetch(`/api/price-researches/${id}/convert-to-offer`, { method: "POST" });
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
        <Link href="/price-researches" className={s.back}>
          ← Taslaklar
        </Link>
        <p className={ui.note}>Taslak yükleniyor…</p>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className={ui.page}>
        <Link href="/price-researches" className={s.back}>
          ← Taslaklar
        </Link>
        <div className={ui.warnBox} role="alert">
          <strong>Taslak açılamadı.</strong> {state.message}
        </div>
      </main>
    );
  }

  const research = state.data.research;
  const researchNo = getString(research, "research_no") || String(id ?? "");
  const savedStatus = getString(research, "status");
  const customerName = customerDisplayLabel(headerSelectedCustomer, headerCustomerId);
  const customerKind = customerKindLabel(headerSelectedCustomer);
  const createdAt = formatDate(research.created_at);
  const converting = convertState.status === "converting";
  const saveDisabled = locked || saveBusy || converting;
  const convertDisabled = locked || converting;
  // Bu oturumda çevrildiyse dönen teklif, daha önce çevrildiyse bağlı teklif.
  const linkedOffer =
    convertState.status === "done"
      ? { id: convertState.offerId, no: convertState.offerNo }
      : locked && state.data.offer
        ? { id: state.data.offer.id, no: state.data.offer.offer_no }
        : null;
  const saveTitle = locked ? "Teklife çevrildiği için kilitli" : "Başlık + fiyat satırları birlikte kaydedilir";
  const offerStatus = (state.data.offer?.status ?? "").toLowerCase();
  const offerClosedText =
    offerStatus === "approved"
      ? "Teklif onaylandığı için taslaktan fiyat eklenemez."
      : offerStatus === "rejected"
        ? "Teklif reddedildiği için taslaktan fiyat eklenemez."
        : "Bu taslak teklife çevrildi; düzenleme kapalı.";
  const updating = offerUpdate.status === "saving";

  const updateButton = (extraClass = "") => (
    <button
      className={`${ui.btn} ${ui.btnPrimary}${extraClass ? ` ${extraClass}` : ""}`}
      type="button"
      disabled={updating}
      onClick={() => void onUpdateOffer()}
      title="Bayi satırlarını kaydeder ve aynı teklifi yeniden hesaplar; teklif numarası değişmez."
    >
      {updating ? "Güncelleniyor…" : "Teklifi güncelle"}
    </button>
  );

  const offerUpdateAlerts =
    offerUpdate.status === "done" ? (
      <>
        <div className="nexa-alert is-success">
          Teklif güncellendi{offerUpdate.offerNo ? <>: <strong>{offerUpdate.offerNo}</strong></> : null}
        </div>
        {offerUpdate.wasSent ? (
          <div className="nexa-alert is-warning">
            Teklif &quot;Müşteriye gönderildi&quot; durumunda. Müşteriye ilettiyseniz elindeki dosya eski fiyatları
            gösteriyor; güncel hâlini yeniden gönderin.
          </div>
        ) : null}
      </>
    ) : offerUpdate.status === "error" ? (
      <div className="nexa-alert is-error" role="alert">
        {offerUpdate.message}
      </div>
    ) : null;
  const advantageOk = hasAdvantage(totals.totalAdvantage);

  const checks: Array<{ ok: boolean; label: string; state: string }> = [
    {
      ok: Boolean(headerCustomerId.trim()),
      label: "Müşteri",
      state: headerCustomerId.trim() ? customerName : "seçilmedi",
    },
    {
      ok: facts.filled > 0 && !facts.missingVehicle && !facts.missingDealer,
      label: "Araç ve bayi",
      state:
        facts.filled === 0
          ? "henüz fiyat satırı yok"
          : facts.missingVehicle || facts.missingDealer
            ? [
                facts.missingVehicle ? `${facts.missingVehicle} satırda araç yok` : "",
                facts.missingDealer ? `${facts.missingDealer} satırda bayi yok` : "",
              ]
                .filter(Boolean)
                .join(", ")
            : "her satırda seçili",
    },
    {
      ok: totals.groupCount > 0 && facts.unpricedVehicles === 0,
      label: "Bayi fiyatı",
      state:
        totals.groupCount === 0
          ? "yok"
          : facts.unpricedVehicles
            ? `${facts.unpricedVehicles} araçta fiyat yok`
            : "her araçta en az bir fiyat var",
    },
    {
      ok: totals.groupCount > 0 && facts.noReference === 0,
      label: "Referans fiyat",
      state:
        totals.groupCount === 0
          ? "yok"
          : facts.noReference
            ? `${facts.noReference} araçta yok; en yüksek bayi fiyatı esas alınır`
            : "her araçta girildi",
    },
  ];

  const priceRange =
    totals.minDealerPrice === undefined
      ? "-"
      : totals.minDealerPrice === totals.maxDealerPrice
        ? formatTry(totals.minDealerPrice)
        : `${formatTry(totals.minDealerPrice)} – ${formatTry(totals.maxDealerPrice)}`;

  function vehicleLabelFor(vehicleId: string): string {
    const v = vehicleId ? vehiclesById.get(vehicleId) : null;
    return v ? vehicleDisplayLabel(v, vehicleId) : "Araç seçilmedi";
  }

  const preview = totals.groups.map((g) => ({
    key: g.vehicleId || "unknown",
    name: vehicleLabelFor(g.vehicleId),
    year: g.modelYear,
    qty: g.vehicleCount,
    best: g.best ? formatTry(g.best.price) : "Fiyat yok",
    hasAdv: hasAdvantage(g.calc.totalAdvantage),
    adv: hasAdvantage(g.calc.totalAdvantage) ? formatTry(g.calc.totalAdvantage) : g.best ? NO_ADVANTAGE_SHORT : "-",
    advSub:
      hasAdvantage(g.calc.vehicleAdvantage) && g.vehicleCount > 1
        ? `araç başı ${formatTry(g.calc.vehicleAdvantage)}`
        : "",
    fee: hasAdvantage(g.calc.totalAdvantage) ? formatTry(g.calc.consultancyTotal) : "-",
    net: hasAdvantage(g.calc.totalAdvantage) ? formatTry(g.calc.netTotalAdvantage) : "-",
  }));

  const totalAdvText = advantageOk ? formatTry(totals.totalAdvantage) : NO_ADVANTAGE_SHORT;
  const totalFeeText = advantageOk ? formatTry(totals.consultancyTotal ?? null) : "-";
  const totalNetText = advantageOk ? formatTry(totals.netTotalAdvantage ?? null) : "-";
  const rateText = formatConsultancyRate(consultancyRate);
  const rateDirty = rateSupported && typedRate !== null && typedRate !== savedRate;

  return (
    <main className={ui.page}>
      <Link href="/price-researches" className={s.back}>
        ← Taslaklar
      </Link>

      <div className={ui.head}>
        <div className={ui.titleBox}>
          <div className={s.titleRow}>
            <h1 className={ui.h1}>
              {researchNo}
              {headerCustomerId ? ` · ${customerName}` : ""}
            </h1>
            <span className={researchStatusClass(savedStatus)}>{researchStatusLabel(savedStatus)}</span>
            {rowsLocked ? <span className={`${ui.badge} ${ui.badgeWarn}`}>Kilitli</span> : null}
          </div>
          <span className={ui.meta}>
            {[
              createdAt ? `${createdAt} tarihinde oluşturuldu` : "",
              `${totals.groupCount} araç tipi · ${facts.pricedQuotes} bayi fiyatı`,
              offerOpen
                ? "teklife çevrildi; yalnız bayi fiyatları değiştirilebilir"
                : locked
                  ? "teklife çevrildiği için düzenlenemez"
                  : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <div className={ui.actions}>
          {offerOpen ? null : (
            <button
              className={`${ui.btn} ${ui.btnSecondary}`}
              type="button"
              disabled={saveDisabled}
              onClick={() => void onSaveAll()}
              title={saveTitle}
            >
              {saveBusy ? "Kaydediliyor…" : "Kaydet"}
            </button>
          )}
          {linkedOffer && offerOpen ? (
            <>
              <Link href={`/offers/${linkedOffer.id}`} className={`${ui.btn} ${ui.btnSecondary}`}>
                Teklife git
              </Link>
              {updateButton()}
            </>
          ) : linkedOffer ? (
            <Link href={`/offers/${linkedOffer.id}`} className={`${ui.btn} ${ui.btnPrimary}`}>
              Teklife git
            </Link>
          ) : (
            <button
              className={`${ui.btn} ${ui.btnPrimary}`}
              type="button"
              disabled={convertDisabled}
              onClick={() => void onConvert()}
            >
              {converting ? "Çevriliyor…" : "Teklife çevir"}
            </button>
          )}
        </div>
      </div>

      {saveOk ||
      saveError ||
      convertState.status === "done" ||
      convertState.status === "error" ||
      offerUpdateAlerts ? (
        <div className={s.alerts} role="status">
          {offerUpdateAlerts}
          {saveOk ? <div className="nexa-alert is-success">{saveOk}</div> : null}
          {saveError ? <div className="nexa-alert is-error">{saveError}</div> : null}
          {convertState.status === "done" ? (
            <>
              <div className="nexa-alert is-success">
                Teklif oluşturuldu: <strong>{convertState.offerNo}</strong>
              </div>
              <div className={s.alertActions}>
                <Link href={`/offers/${convertState.offerId}`} className={`${ui.btn} ${ui.btnPrimary}`}>
                  Teklife git
                </Link>
                <Link href="/offers" className={`${ui.btn} ${ui.btnSecondary}`}>
                  Teklifler
                </Link>
              </div>
              {convertState.warning ? <div className="nexa-alert is-warning">{convertState.warning}</div> : null}
            </>
          ) : convertState.status === "error" ? (
            <div className="nexa-alert is-error">{convertState.message}</div>
          ) : null}
        </div>
      ) : null}

      <nav aria-label="Taslak adımları" className={`${s.steps} ${ui.onlyDesktop}`}>
        <a href="#fiyatlar" className={s.step}>
          <span aria-hidden="true" className={s.stepNum}>
            1
          </span>
          <span className={s.stepText}>
            <span className={s.stepTitle}>Araçlar ve bayi fiyatları</span>
            <span className={s.stepSub}>
              {totals.groupCount} araç · {totals.totalVehicleCount} adet · {facts.filled} satır
            </span>
          </span>
        </a>
        <a href="#siralama" className={s.step}>
          <span aria-hidden="true" className={s.stepNum}>
            2
          </span>
          <span className={s.stepText}>
            <span className={s.stepTitle}>Bayi karşılaştırması</span>
            <span className={s.stepSub}>{facts.pricedQuotes} bayi fiyatı</span>
          </span>
        </a>
        <a href="#onizleme" className={s.step}>
          <span aria-hidden="true" className={`${s.stepNum} ${s.stepNumOutline}`}>
            3
          </span>
          <span className={s.stepText}>
            <span className={s.stepTitle}>Teklif önizleme</span>
            <span className={s.stepSub}>{advantageOk ? `net avantaj ${totalNetText}` : "fiyat girildikçe oluşur"}</span>
          </span>
        </a>
      </nav>

      <div className={s.layout}>
        <div className={s.mainCol}>
          <section className={`${ui.section} ${s.fill}`} aria-labelledby="h-baslik">
            <h2 id="h-baslik" className={ui.h2}>
              Müşteri, ücret ve not
            </h2>
            <div className={s.headerGrid}>
              <div className={s.customerCell}>
                <span className={s.cellLabel}>Müşteri</span>
                <span className={s.customerName}>{customerName}</span>
                {customerKind ? <span className={ui.sub}>{customerKind}</span> : null}
                {locked ? null : (
                  <button className={ui.linkBtn} type="button" onClick={() => setCustomerPickerOpen(true)}>
                    Değiştir
                  </button>
                )}
              </div>

              <label className={ui.fieldLabel}>
                Durum
                <select
                  className={`${ui.input} ${s.lockable}`}
                  disabled={locked}
                  value={headerStatus}
                  onChange={(e) => setHeaderStatus(e.target.value)}
                >
                  {STATUS_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                  {STATUS_OPTIONS.some(([value]) => value === headerStatus) ? null : (
                    <option value={headerStatus}>{researchStatusLabel(headerStatus)}</option>
                  )}
                </select>
              </label>

              <label className={ui.fieldLabel}>
                Danışmanlık oranı
                <span className={s.rateBox}>
                  <span className={s.ratePrefix} aria-hidden="true">
                    %
                  </span>
                  <input
                    className={`${ui.input} ${s.lockable} ${s.rateInput}`}
                    inputMode="decimal"
                    disabled={locked || !rateSupported}
                    value={headerRate}
                    onChange={(e) => setHeaderRate(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))}
                    onBlur={() => {
                      if (typedRate !== null) setHeaderRate(rateInputValue(typedRate));
                    }}
                    aria-invalid={rateInvalid || undefined}
                    aria-describedby="rate-hint"
                  />
                </span>
                <span id="rate-hint" className={rateInvalid ? ui.errorText : ui.sub}>
                  {!rateSupported
                    ? `Şu an ${rateText}. Değiştirmek için veritabanında scripts/sql/consultancy_rate.sql çalıştırılmalı.`
                    : rateInvalid
                      ? "0 ile 100 arasında bir oran yazın."
                      : rateDirty
                        ? `Kayıtlı oran ${formatConsultancyRate(savedRate)}; kaydedince ${rateText} olur.`
                        : `Ücret = avantaj × ${rateText}. Yeni taslaklarda ${formatConsultancyRate(DEFAULT_CONSULTANCY_RATE)}.`}
                </span>
              </label>

              <label className={`${ui.fieldLabel} ${ui.formWide} ${s.noteField}`}>
                Not (yalnız ekip görür)
                <textarea
                  className={`${ui.textarea} ${s.textareaSm} ${s.lockable}`}
                  disabled={locked}
                  value={headerNote}
                  onChange={(e) => setHeaderNote(e.target.value)}
                  rows={3}
                />
              </label>
            </div>
          </section>
        </div>

        <aside className={s.aside} aria-label="Taslak özeti">
          <div className={s.sumCard}>
            <span className={s.sumKicker}>CANLI ÖZET</span>
            <div className={s.sumKpis}>
              <div className={s.sumKpi}>
                <span className={s.sumKpiNum}>{totals.groupCount}</span>
                araç tipi
              </div>
              <div className={s.sumKpi}>
                <span className={s.sumKpiNum}>{totals.totalVehicleCount}</span>
                araç
              </div>
              <div className={s.sumKpi}>
                <span className={s.sumKpiNum}>{facts.pricedQuotes}</span>
                bayi fiyatı
              </div>
            </div>
            <div className={s.sumRows}>
              <div className={s.sumRow}>
                <span>Fiyat aralığı</span>
                <span>{priceRange}</span>
              </div>
              <div className={s.sumRow}>
                <span>Toplam avantaj</span>
                <span>{totalAdvText}</span>
              </div>
              <div className={s.sumRow}>
                <span>Danışmanlık ücreti ({rateText})</span>
                <span>{totalFeeText}</span>
              </div>
              <div className={`${s.sumRow} ${s.sumNet}`}>
                <span>Müşterinin net kazancı</span>
                <span className={s.sumNetValue}>{totalNetText}</span>
              </div>
            </div>
            <span className={s.sumNote}>
              Adet, referans, bayi fiyatı ya da danışmanlık oranı değişince hemen yeniden hesaplanır.
            </span>
          </div>
        </aside>
      </div>

      <section id="fiyatlar" className={`${ui.section} ${s.anchor}`} aria-labelledby="h-fiyatlar">
        <div className={ui.titleBox}>
          <h2 id="h-fiyatlar" className={ui.h2}>
            1 · Araçlar ve bayi fiyatları
          </h2>
          <span className={ui.sectionSub}>
            Her satır bir bayi fiyatıdır ve kendi aracını taşır. Aynı araç için birden çok bayi ekleyebilir, aynı
            müşteri için farklı marka/modelleri yan yana araştırabilirsiniz.
          </span>
        </div>

        <DealerQuoteRows
          rows={rows}
          vehicles={vehiclesAll}
          dealers={dealersAll}
          disabled={rowsLocked || offerUpdate.status === "saving"}
          onChange={(next) => {
            setRows(next);
            if (offerUpdate.status === "done") setOfferUpdate({ status: "idle" });
          }}
        />
      </section>

      <section id="siralama" className={`${ui.section} ${s.anchor}`} aria-labelledby="h-siralama">
        <div className={ui.titleBox}>
          <h2 id="h-siralama" className={ui.h2}>
            2 · Bayi karşılaştırması
          </h2>
          <span className={ui.sectionSub}>
            Fiyatlar her marka ve model için en düşükten en yükseğe sıralanır. Araçlar arası karşılaştırmada nakit ve
            kredili fiyatlar ayrı ayrı sıralanır; en uygun nakit ve kredili fiyat vurgulanır.
          </span>
        </div>

        <VehicleQuoteGroups
          rows={rows}
          vehicles={vehiclesAll}
          dealers={dealersAll}
          consultancyRate={consultancyRate}
        />
      </section>

      <section id="onizleme" className={`${ui.section} ${s.anchor}`} aria-labelledby="h-onizleme">
        <div className={ui.titleBox}>
          <h2 id="h-onizleme" className={ui.h2}>
            3 · Teklif önizleme
          </h2>
          <span className={ui.sectionSub}>
            Her araç ayrı hesaplanır: avantaj = (referans − en uygun bayi fiyatı) × adet; danışmanlık ücreti =
            avantaj × {rateText}. Referans fiyat yoksa en yüksek bayi fiyatı esas alınır.
          </span>
        </div>

        {preview.length === 0 ? (
          <div className={ui.empty}>Araç ve bayi fiyatı ekledikçe teklif önizlemesi burada oluşur.</div>
        ) : (
          <>
            <div className={s.previewWrap}>
              <table className={`${ui.tableFluid} ${s.previewTable}`}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "32%" }}>Araç</th>
                    <th scope="col" style={{ width: "9%" }}>Model yılı</th>
                    <th scope="col" className={ui.right} style={{ width: "7%" }}>Adet</th>
                    <th scope="col" className={ui.right} style={{ width: "13%" }}>En uygun fiyat</th>
                    <th scope="col" className={ui.right} style={{ width: "14%" }}>Toplam avantaj</th>
                    <th scope="col" className={ui.right} style={{ width: "12%" }}>Danışmanlık ({rateText})</th>
                    <th scope="col" className={ui.right} style={{ width: "13%" }}>Net avantaj</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((p) => (
                    <tr key={p.key}>
                      <th scope="row">{p.name}</th>
                      <td className={ui.num}>{p.year ?? "-"}</td>
                      <td className={`${ui.right} ${ui.num}`}>{p.qty}</td>
                      <td className={`${ui.right} ${ui.num}`}>{p.best}</td>
                      <td className={`${ui.right} ${ui.num}`}>
                        <div className={ui.cellStackRight}>
                          <span className={p.hasAdv ? ui.strong : ui.muted}>{p.adv}</span>
                          {p.advSub ? <span className={`${ui.sub} ${s.nowrap}`}>{p.advSub}</span> : null}
                        </div>
                      </td>
                      <td className={`${ui.right} ${ui.num}`}>{p.fee}</td>
                      <td className={`${ui.right} ${ui.num} ${p.hasAdv ? s.netCell : ui.muted}`}>{p.net}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Toplam</th>
                    <td />
                    <td className={`${ui.right} ${ui.num}`}>{totals.totalVehicleCount}</td>
                    <td />
                    <td className={`${ui.right} ${ui.num}`}>{totalAdvText}</td>
                    <td className={`${ui.right} ${ui.num}`}>{totalFeeText}</td>
                    <td className={`${ui.right} ${ui.num} ${advantageOk ? s.netCell : ""}`}>{totalNetText}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className={s.previewCards}>
              {preview.map((p) => (
                <div key={p.key} className={s.previewCard}>
                  <span className={ui.strong}>{p.name}</span>
                  <span className={ui.sub}>
                    {[p.year ? `Model yılı ${p.year}` : "", `${p.qty} adet`, `en uygun ${p.best}`].filter(Boolean).join(" · ")}
                  </span>
                  <div className={ui.kv}>
                    <div className={ui.kvRow}>
                      <span>Toplam avantaj</span>
                      <span>{p.adv}</span>
                    </div>
                    <div className={ui.kvRow}>
                      <span>Danışmanlık</span>
                      <span>{p.fee}</span>
                    </div>
                    <div className={ui.kvRow}>
                      <span>Net avantaj</span>
                      <span className={p.hasAdv ? s.netCell : undefined}>{p.net}</span>
                    </div>
                  </div>
                </div>
              ))}
              <div className={`${s.previewCard} ${s.previewTotal}`}>
                <span className={ui.strong}>Toplam · {totals.totalVehicleCount} araç</span>
                <div className={ui.kv}>
                  <div className={ui.kvRow}>
                    <span>Toplam avantaj</span>
                    <span>{totalAdvText}</span>
                  </div>
                  <div className={ui.kvRow}>
                    <span>Danışmanlık</span>
                    <span>{totalFeeText}</span>
                  </div>
                  <div className={ui.kvRow}>
                    <span>Net avantaj</span>
                    <span className={advantageOk ? s.netCell : undefined}>{totalNetText}</span>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </section>

      <section className={s.convertBar} aria-labelledby="h-cevir">
        <div className={s.convertMain}>
          <h2 id="h-cevir" className={s.checkTitle}>
            {offerOpen ? "Teklifi güncellemeden önce" : "Teklife çevirmeden önce"}
          </h2>
          <ul className={`${s.checkList} ${s.checkGrid}`}>
            {checks.map((c) => (
              <li key={c.label} className={s.checkItem}>
                {c.ok ? (
                  <span className={s.checkOk}>
                    <CheckMark />
                  </span>
                ) : (
                  <span className={s.checkNo} aria-hidden="true" />
                )}
                <span>
                  <span className={ui.semibold}>{c.label}</span>{" "}
                  <span className={s.checkState}>
                    {c.ok ? "" : "eksik: "}
                    {c.state}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className={s.convertSide}>
          {linkedOffer && offerOpen ? (
            <div className={s.convertBtns}>
              <Link href={`/offers/${linkedOffer.id}`} className={`${ui.btn} ${ui.btnSecondary} ${s.convertBtn}`}>
                Teklife git
              </Link>
              {updateButton(s.convertBtn)}
            </div>
          ) : linkedOffer ? (
            <div className={s.convertBtns}>
              <button className={`${ui.btn} ${ui.btnSecondary} ${s.convertBtn}`} type="button" disabled>
                Teklife çevrildi
              </button>
              <Link href={`/offers/${linkedOffer.id}`} className={`${ui.btn} ${ui.btnPrimary} ${s.convertBtn}`}>
                Teklife git
              </Link>
            </div>
          ) : (
            <button
              className={`${ui.btn} ${ui.btnPrimary} ${s.convertBtn}`}
              type="button"
              disabled={convertDisabled}
              onClick={() => void onConvert()}
            >
              {converting ? "Çevriliyor…" : "Teklife çevir"}
            </button>
          )}
          {convertState.status === "error" ? (
            <div className="nexa-alert is-error" role="alert">
              {convertState.message}
            </div>
          ) : null}
          {convertState.status === "done" && convertState.warning ? (
            <div className="nexa-alert is-warning">{convertState.warning}</div>
          ) : null}
          {offerUpdateAlerts}
          <span className={ui.note}>
            {linkedOffer && offerOpen
              ? `${linkedOffer.no ? `${linkedOffer.no} numaralı teklife bağlı. ` : ""}Yeni bayi fiyatı ekleyip "Teklifi güncelle"ye basın; aynı teklif yeniden hesaplanır, numarası değişmez.`
              : linkedOffer && locked
                ? `${linkedOffer.no ? `${linkedOffer.no} numaralı teklif. ` : ""}${offerClosedText}`
                : linkedOffer
                  ? `${linkedOffer.no ? `${linkedOffer.no} numaralı teklif oluşturuldu; ` : "Bu taslak teklife çevrildi; "}taslak kilitlendi.`
                  : locked
                    ? offerClosedText
                    : "Çevirmeden önce taslak kaydedilir; çevirince taslak kilitlenir ve fiyatlar teklife aktarılır."}
          </span>
        </div>
      </section>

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
