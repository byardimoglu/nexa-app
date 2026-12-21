"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import CustomerFields from "@/app/_components/CustomerFields";
import ui from "@/app/_components/panelUi.module.css";
import {
  EMPTY_CUSTOMER_FORM as EMPTY_FORM,
  customerFormMissing,
  customerFormPayload,
  digitsOnly,
  formatTRPhone,
  inferCustomerType,
  prefillCustomerForm,
  toTitleTR,
  toUpperTR,
  type CustomerForm,
  type CustomerType,
} from "@/lib/customers/form";

import styles from "./customers.module.css";

type CustomerRow = {
  id: string;
  type: CustomerType;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  tckn: string | null;
  tax_office: string | null;
  tax_number: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_active: boolean | null;
  created_at: string | null;
};

type CustomersApi =
  | { ok: true; data: CustomerRow[] }
  | { ok: false; error: string };

type CustomerDetailApi =
  | { ok: true; data: CustomerRow }
  | { ok: false; error: string };

type CreateCustomerApi =
  | { ok: true; data: CustomerRow }
  | { ok: false; error: string };

type UpdateCustomerApi =
  | { ok: true; data: CustomerRow }
  | { ok: false; error: string };

type TypeFilter = "all" | CustomerType | "missing";

/** Boş alanlar ekranda tek tip görünsün. */
const EMPTY = "—";

function formatDate(value: string | null): string {
  if (!value) return EMPTY;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return EMPTY;
  return d.toLocaleDateString("tr-TR");
}

/**
 * Yalnızca gösterim için: veritabanında metin olarak kalmış "null" / "NULL" / "-" değerleri boş sayar.
 * Kayıtlı veri değişmez; düzenleme formu ham değeri gösterir.
 */
function clean(value: string | null | undefined): string {
  const s = (value ?? "").trim();
  if (!s || s === "-" || /^(null|undefined)$/i.test(s)) return "";
  return s;
}

function display(value: string | null | undefined): string {
  return clean(value) || EMPTY;
}

function typeLabel(value: CustomerType): string {
  return value === "corporate" ? "Kurumsal" : "Bireysel";
}

function personName(c: CustomerRow): string {
  return [clean(c.first_name), clean(c.last_name)].filter(Boolean).join(" ");
}

function customerDisplayName(c: CustomerRow): string {
  if (c.type === "corporate") {
    const company = c.company_name ?? "";
    const person = [c.first_name, c.last_name].filter(Boolean).join(" ");
    if (company && person) return `${company} (${person})`;
    return company || person || "-";
  }

  const person = [c.first_name, c.last_name].filter(Boolean).join(" ");
  return person || "-";
}

/** Listede ve kartta başlık: kurumsalda unvan, bireyselde ad soyad. */
function primaryName(c: CustomerRow): string {
  if (c.type === "corporate") return clean(c.company_name) || personName(c) || EMPTY;
  return personName(c) || EMPTY;
}

function identifierLabel(c: CustomerRow): string {
  return c.type === "corporate" ? c.tax_number ?? "-" : c.tckn ?? "-";
}

/** Listede kimlik numarası maskeli; tamamı müşteri kartında. */
function maskedIdentifier(c: CustomerRow): string {
  const raw = digitsOnly(clean(c.type === "corporate" ? c.tax_number : c.tckn));
  if (!raw) return EMPTY;
  const tail = raw.slice(-2);
  return c.type === "corporate" ? `VKN ••• ••• ••${tail}` : `TCKN ••• •••• ••${tail}`;
}

function parseAddressParts(full: string | null): {
  address: string;
  district: string;
  city: string;
} {
  const raw = (full ?? "").trim();
  if (!raw) return { address: "-", district: "-", city: "-" };

  const parts = raw
    .split(/\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 3) {
    const city = parts[parts.length - 1] ?? "-";
    const district = parts[parts.length - 2] ?? "-";
    const address = parts.slice(0, -2).join("\n").trim() || "-";
    return { address, district, city };
  }

  return { address: raw, district: "-", city: "-" };
}

/** Kayıtta boş kalan zorunlu alanlar (formdaki kurallarla aynı). Yalnızca gösterim ve filtre için. */
function missingInfo(c: CustomerRow): string[] {
  const missing: string[] = [];
  const parts = parseAddressParts(c.address);

  if (!clean(c.phone)) missing.push("Telefon");
  if (!clean(c.email)) missing.push("E-posta");
  if (!clean(parts.address)) missing.push("Adres");
  if (!clean(parts.district)) missing.push("İlçe");
  if (!clean(parts.city)) missing.push("İl");

  if (!clean(c.first_name)) missing.push(c.type === "corporate" ? "Yetkili ad" : "Ad");
  if (!clean(c.last_name)) missing.push(c.type === "corporate" ? "Yetkili soyad" : "Soyad");

  if (c.type === "individual") {
    if (digitsOnly(clean(c.tckn)).length !== 11) missing.push("TCKN");
  } else {
    if (!clean(c.company_name)) missing.push("Firma unvanı");
    if (!clean(c.tax_office)) missing.push("Vergi dairesi");
    if (digitsOnly(clean(c.tax_number)).length < 10) missing.push("Vergi numarası");
  }

  return missing;
}

function TypeBadge({ type }: { type: CustomerType }) {
  return (
    <span className={`${styles.type} ${type === "corporate" ? styles.typeCorporate : styles.typeIndividual}`}>
      {typeLabel(type)}
    </span>
  );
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

function KvRow({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) {
  const isEmpty = value === EMPTY;
  return (
    <div className={ui.outRow}>
      <span>{label}</span>
      <span className={`${wrap ? styles.value : ""} ${isEmpty ? styles.empty : ""}`}>{value}</span>
    </div>
  );
}

export default function Page() {
  const initialCreateHandledRef = useRef(false);
  const cardCloseRef = useRef<HTMLButtonElement | null>(null);
  const createCloseRef = useRef<HTMLButtonElement | null>(null);

  const [listState, setListState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: CustomerRow[] }
  >({ status: "loading" });

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [detailState, setDetailState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: CustomerRow }
  >({ status: "idle" });

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<CustomerForm>(EMPTY_FORM);
  const [editState, setEditState] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "error"; message: string }
    | { status: "saved" }
  >({ status: "idle" });

  const [createOpen, setCreateOpen] = useState(false);
  const [createType, setCreateType] = useState<CustomerType>("individual");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  const [form, setForm] = useState<CustomerForm>(EMPTY_FORM);

  const [createState, setCreateState] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "error"; message: string }
    | { status: "saved" }
  >({ status: "idle" });

  useEffect(() => {
    if (initialCreateHandledRef.current) return;

    // Avoid useSearchParams() to keep this page prerender-safe.
    const sp = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);

    const create = sp.get("create");
    if (create !== "1" && create !== "true") return;

    initialCreateHandledRef.current = true;

    const q = (sp.get("q") ?? "").trim();
    const typeParam = (sp.get("type") ?? "").trim();
    const inferredType: CustomerType =
      typeParam === "individual" || typeParam === "corporate" ? typeParam : inferCustomerType(q);

    setCreateType(inferredType);
    setCreateOpen(true);
    setForm((prev) => prefillCustomerForm(prev, q, inferredType));
  }, []);

  const refreshList = useCallback(async () => {
    setListState({ status: "loading" });
    try {
      const res = await fetch("/api/customers?limit=1000", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as CustomersApi | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      setListState({ status: "success", data: json.data ?? [] });
    } catch (error) {
      setListState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }, []);

  const fetchDetail = useCallback(async (id: string) => {
    setDetailState({ status: "loading" });
    try {
      const res = await fetch(`/api/customers/${id}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as CustomerDetailApi | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      setDetailState({ status: "success", data: json.data });
    } catch (error) {
      setDetailState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    if (!selectedCustomerId) return;
    void fetchDetail(selectedCustomerId);
  }, [selectedCustomerId, fetchDetail]);

  useEffect(() => {
    if (!selectedCustomerId) {
      setEditOpen(false);
      setEditState({ status: "idle" });
    }
  }, [selectedCustomerId]);

  useEffect(() => {
    if (detailState.status !== "success") return;
    const c = detailState.data;
    const parts = parseAddressParts(c.address);
    setEditForm({
      first_name: toUpperTR(c.first_name ?? ""),
      last_name: toUpperTR(c.last_name ?? ""),
      company_name: toUpperTR(c.company_name ?? ""),
      tckn: c.tckn ?? "",
      tax_office: toUpperTR(c.tax_office ?? ""),
      tax_number: c.tax_number ?? "",
      phone: formatTRPhone(c.phone ?? ""),
      email: c.email ?? "",
      address: parts.address === "-" ? "" : toUpperTR(parts.address),
      district: parts.district === "-" ? "" : toTitleTR(parts.district),
      city: parts.city === "-" ? "" : parts.city,
    });
    setEditState({ status: "idle" });
    setEditOpen(false);
  }, [detailState]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSelectedCustomerId(null);
        setCreateOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Pencere açılınca odak "Kapat" düğmesine gelsin (klavye ve ekran okuyucu için).
  useEffect(() => {
    if (selectedCustomerId) cardCloseRef.current?.focus();
  }, [selectedCustomerId]);

  useEffect(() => {
    if (createOpen) createCloseRef.current?.focus();
  }, [createOpen]);

  const filteredCustomers = useMemo(() => {
    if (listState.status !== "success") return [];

    const q = search.trim();
    if (!q) return listState.data;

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
    return listState.data.filter((c) => {
      const haystack = normalize(
        [
          customerDisplayName(c),
          identifierLabel(c),
          c.company_name ?? "",
          c.first_name ?? "",
          c.last_name ?? "",
          c.tckn ?? "",
          c.tax_number ?? "",
          c.phone ?? "",
          c.email ?? "",
        ].join(" ")
      );
      return haystack.includes(nq);
    });
  }, [listState, search]);

  // Tip çipleri yalnızca yüklenmiş listeyi süzer; sayılar aramaya uyar.
  const missingById = useMemo(() => {
    const map = new Map<string, string[]>();
    if (listState.status === "success") {
      for (const c of listState.data) map.set(c.id, missingInfo(c));
    }
    return map;
  }, [listState]);

  const typeCounts = useMemo(() => {
    let corporate = 0;
    let individual = 0;
    let missing = 0;
    for (const c of filteredCustomers) {
      if (c.type === "corporate") corporate += 1;
      else individual += 1;
      if (missingById.get(c.id)?.length) missing += 1;
    }
    return { all: filteredCustomers.length, corporate, individual, missing };
  }, [filteredCustomers, missingById]);

  const visibleCustomers = useMemo(() => {
    if (typeFilter === "all") return filteredCustomers;
    if (typeFilter === "missing") return filteredCustomers.filter((c) => missingById.get(c.id)?.length);
    return filteredCustomers.filter((c) => c.type === typeFilter);
  }, [filteredCustomers, typeFilter, missingById]);

  const selectedListRow = useMemo(() => {
    if (!selectedCustomerId || listState.status !== "success") return null;
    return listState.data.find((c) => c.id === selectedCustomerId) ?? null;
  }, [listState, selectedCustomerId]);

  const missingFields = useMemo(() => customerFormMissing(form, createType), [form, createType]);

  const canSubmit = missingFields.length === 0;

  async function onCreateSubmit() {
    setCreateState({ status: "saving" });
    try {
      const payload = { type: createType, ...customerFormPayload(form, createType) };

      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json().catch(() => null)) as CreateCustomerApi | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);

      setCreateState({ status: "saved" });
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      await refreshList();
    } catch (error) {
      setCreateState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  async function onDeleteCustomer(id: string) {
    const ok = window.confirm("Bu müşteriyi silmek istediğinize emin misiniz?");
    if (!ok) return;

    try {
      const res = await fetch(`/api/customers/${id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as
        | { ok: true }
        | { ok: false; error: string }
        | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);

      setSelectedCustomerId(null);
      await refreshList();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Unknown error");
    }
  }

  const editMissingFields = useMemo(
    () => (detailState.status === "success" ? customerFormMissing(editForm, detailState.data.type) : []),
    [editForm, detailState],
  );

  const canUpdate = detailState.status === "success" && editMissingFields.length === 0;

  async function onUpdateCustomer() {
    if (detailState.status !== "success") return;

    setEditState({ status: "saving" });
    try {
      const payload = customerFormPayload(editForm, detailState.data.type);

      const res = await fetch(`/api/customers/${detailState.data.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json().catch(() => null)) as UpdateCustomerApi | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);

      setEditState({ status: "saved" });
      setEditOpen(false);
      await refreshList();
      await fetchDetail(detailState.data.id);
    } catch (error) {
      setEditState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  function openCustomer(id: string) {
    setSelectedCustomerId(id);
  }

  function onRowKey(e: ReactKeyboardEvent, id: string) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openCustomer(id);
    }
  }

  const listData = listState.status === "success" ? listState.data : null;
  const anyFilter = Boolean(search.trim()) || typeFilter !== "all";

  const chips: Array<[TypeFilter, string, number]> = [
    ["all", "Tümü", typeCounts.all],
    ["corporate", "Kurumsal", typeCounts.corporate],
    ["individual", "Bireysel", typeCounts.individual],
  ];

  // Kartın başlığı: ayrıntı gelene kadar listedeki satır kullanılır.
  const cardRow = detailState.status === "success" ? detailState.data : selectedListRow;
  const cardParts = cardRow ? parseAddressParts(cardRow.address) : null;
  const cardMissing = detailState.status === "success" ? missingInfo(detailState.data) : [];

  return (
    <main className={`${ui.page} ${styles.root}`}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Müşteriler</h1>
          <span className={ui.meta}>
            Bireysel ve kurumsal müşteri kayıtları
            {listData ? ` · ${listData.length.toLocaleString("tr-TR")} müşteri` : ""}
          </span>
        </div>
        <div className={ui.actions}>
          <button
            className={`${ui.btn} ${ui.btnPrimary}`}
            type="button"
            onClick={() => {
              setCreateState({ status: "idle" });
              setCreateOpen(true);
            }}
          >
            Müşteri ekle
          </button>
        </div>
      </div>

      <div className={styles.toolbar}>
        <div className={ui.chips} role="group" aria-label="Müşteri tipi">
          {chips.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              className={ui.chip}
              aria-pressed={typeFilter === key}
              onClick={() => setTypeFilter(key)}
            >
              {label}
              {listData ? ` (${count.toLocaleString("tr-TR")})` : ""}
            </button>
          ))}
          {listData && (typeCounts.missing > 0 || typeFilter === "missing") ? (
            <button
              type="button"
              className={`${ui.chip} ${styles.chipWarn}`}
              aria-pressed={typeFilter === "missing"}
              onClick={() => setTypeFilter(typeFilter === "missing" ? "all" : "missing")}
              title="Telefon, e-posta, adres veya kimlik bilgisi boş olan kayıtlar"
            >
              Eksik bilgili ({typeCounts.missing.toLocaleString("tr-TR")})
            </button>
          ) : null}
        </div>
        <label className={`${ui.search} ${styles.searchBox}`}>
          <SearchIcon />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ad, unvan, TCKN, vergi no, telefon ara"
            aria-label="Müşteri arama"
          />
        </label>
        <div className={styles.count}>
          <span>
            {listState.status === "loading"
              ? "Müşteriler yükleniyor…"
              : listData
                ? `${visibleCustomers.length.toLocaleString("tr-TR")} müşteri${
                    anyFilter ? ` (toplam ${listData.length.toLocaleString("tr-TR")})` : ""
                  }`
                : ""}
          </span>
          {anyFilter ? (
            <button
              type="button"
              className={ui.linkBtn}
              onClick={() => {
                setSearch("");
                setTypeFilter("all");
              }}
            >
              Filtreleri temizle
            </button>
          ) : null}
        </div>
      </div>

      {listState.status === "error" ? (
        <div className={ui.warnBox} role="alert">
          <strong>Müşteriler yüklenemedi.</strong> {listState.message}
        </div>
      ) : null}

      {listData ? (
        <>
          <div className={ui.tableWrap}>
            <table className={`${ui.table} ${styles.table}`}>
              <thead>
                <tr>
                  <th scope="col" className={styles.colType}>Tip</th>
                  <th scope="col" className={styles.colName}>Müşteri</th>
                  <th scope="col" className={styles.colCity}>Şehir</th>
                  <th scope="col" className={styles.colId}>Vergi no / TCKN</th>
                  <th scope="col" className={styles.colContact}>İletişim</th>
                  <th scope="col" className={styles.colDate}>Kayıt tarihi</th>
                </tr>
              </thead>
              <tbody>
                {visibleCustomers.map((c) => {
                  const person = c.type === "corporate" ? personName(c) : "";
                  const city = clean(parseAddressParts(c.address).city);
                  const phone = clean(c.phone);
                  const email = clean(c.email);
                  return (
                    <tr
                      key={c.id}
                      className={`${ui.row} ${selectedCustomerId === c.id ? styles.selected : ""}`}
                      tabIndex={0}
                      onClick={() => openCustomer(c.id)}
                      onKeyDown={(e) => onRowKey(e, c.id)}
                      aria-label={`${primaryName(c)}: müşteri kartını aç`}
                    >
                      <td>
                        <TypeBadge type={c.type} />
                      </td>
                      <td>
                        <div className={ui.cellStack}>
                          <span className={ui.strong}>{primaryName(c)}</span>
                          {person ? <span className={styles.sub}>Yetkili: {person}</span> : null}
                        </div>
                      </td>
                      <td className={city ? "" : styles.muted}>{city || EMPTY}</td>
                      <td className={styles.idText}>{maskedIdentifier(c)}</td>
                      <td>
                        <div className={styles.contact}>
                          <span className={phone ? styles.phone : styles.muted}>
                            {phone ? formatTRPhone(phone) : EMPTY}
                          </span>
                          {email ? (
                            <span className={styles.email} title={email}>
                              {email}
                            </span>
                          ) : (
                            <span className={styles.missingTag}>E-posta eksik</span>
                          )}
                        </div>
                      </td>
                      <td className={`${ui.num} ${ui.text2}`}>{formatDate(c.created_at)}</td>
                    </tr>
                  );
                })}
                {!visibleCustomers.length ? (
                  <tr>
                    <td colSpan={6} className={ui.muted}>
                      {listData.length ? "Bu filtrelerle müşteri bulunamadı." : "Henüz müşteri kaydı yok."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className={ui.cardList}>
            {visibleCustomers.map((c) => {
              const person = c.type === "corporate" ? personName(c) : "";
              const city = clean(parseAddressParts(c.address).city);
              const phone = clean(c.phone);
              const email = clean(c.email);
              return (
                <div
                  key={c.id}
                  className={`${ui.vCard} ${styles.mCard}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => openCustomer(c.id)}
                  onKeyDown={(e) => onRowKey(e, c.id)}
                  aria-label={`${primaryName(c)}: müşteri kartını aç`}
                >
                  <div className={styles.mTop}>
                    <TypeBadge type={c.type} />
                    <span className={`${ui.sub} ${ui.num}`}>{formatDate(c.created_at)}</span>
                  </div>
                  <div className={ui.cellStack}>
                    <span className={styles.mName}>{primaryName(c)}</span>
                    {person ? <span className={styles.sub}>Yetkili: {person}</span> : null}
                  </div>
                  <div className={styles.mMeta}>
                    <span>{city || EMPTY}</span>
                    <span>{maskedIdentifier(c)}</span>
                    <span>{phone ? formatTRPhone(phone) : "Telefon yok"}</span>
                  </div>
                  {email ? (
                    <span className={styles.email}>{email}</span>
                  ) : (
                    <div className={styles.mTags}>
                      <span className={styles.missingTag}>E-posta eksik</span>
                    </div>
                  )}
                </div>
              );
            })}
            {!visibleCustomers.length ? (
              <p className={ui.empty}>
                {listData.length ? "Bu filtrelerle müşteri bulunamadı." : "Henüz müşteri kaydı yok."}
              </p>
            ) : null}
          </div>

          <p className={ui.note}>
            Listede TCKN ve vergi numarasının yalnızca son iki hanesi görünür; tamamı müşteri kartında. Satıra dokununca
            müşteri kartı açılır; düzenleme ve silme oradan yapılır.
          </p>
        </>
      ) : null}

      {selectedCustomerId ? (
        <div className={ui.backdrop} onClick={() => setSelectedCustomerId(null)}>
          <section
            className={ui.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-card-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <div className={ui.titleBox}>
                <span className={styles.eyebrow}>Müşteri kartı</span>
                <h2 id="customer-card-title" className={styles.cardName}>
                  {cardRow ? primaryName(cardRow) : "Müşteri"}
                </h2>
                {cardRow ? (
                  <span className={styles.cardSub}>
                    {[typeLabel(cardRow.type), clean(cardParts?.city), `Kayıt ${formatDate(cardRow.created_at)}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                ) : null}
              </div>
              <button
                ref={cardCloseRef}
                type="button"
                className={ui.closeBtn}
                onClick={() => setSelectedCustomerId(null)}
              >
                Kapat
              </button>
            </div>

            <div className={styles.cardActions}>
              <button
                className={`${ui.btn} ${ui.btnSecondary}`}
                type="button"
                disabled={detailState.status !== "success"}
                aria-expanded={editOpen}
                onClick={() => {
                  if (detailState.status === "success") {
                    setEditState({ status: "idle" });
                    setEditOpen((v) => !v);
                  }
                }}
              >
                {editOpen ? "Vazgeç" : "Düzenle"}
              </button>
              <button
                className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                type="button"
                disabled={detailState.status !== "success"}
                onClick={() => {
                  if (detailState.status === "success") {
                    void onDeleteCustomer(detailState.data.id);
                  }
                }}
              >
                Sil
              </button>
            </div>

            {detailState.status === "loading" ? <p className={ui.note}>Müşteri bilgileri yükleniyor…</p> : null}
            {detailState.status === "error" ? (
              <p className={ui.errorText} role="alert">
                {detailState.message}
              </p>
            ) : null}

            {detailState.status === "success" && !editOpen ? (
              (() => {
                const c = detailState.data;
                const parts = parseAddressParts(c.address);
                const phone = clean(c.phone);
                return (
                  <>
                    <div className={styles.cols}>
                      <div className={styles.col}>
                        <h3 className={ui.h3}>Kimlik</h3>
                        <div className={ui.outList}>
                          <KvRow label="Tip" value={typeLabel(c.type)} />
                          {c.type === "corporate" ? (
                            <>
                              <KvRow label="Unvan" value={display(c.company_name)} wrap />
                              <KvRow label="Yetkili" value={personName(c) || EMPTY} wrap />
                              <KvRow label="Vergi dairesi" value={display(c.tax_office)} wrap />
                              <KvRow label="Vergi no" value={display(c.tax_number)} />
                            </>
                          ) : (
                            <>
                              <KvRow label="Ad soyad" value={personName(c) || EMPTY} wrap />
                              <KvRow label="TCKN" value={display(c.tckn)} />
                            </>
                          )}
                          <KvRow label="Kayıt tarihi" value={formatDate(c.created_at)} />
                        </div>
                      </div>
                      <div className={styles.col}>
                        <h3 className={ui.h3}>İletişim ve adres</h3>
                        <div className={ui.outList}>
                          <KvRow label="Telefon" value={phone ? formatTRPhone(phone) : EMPTY} />
                          <KvRow label="E-posta" value={display(c.email)} wrap />
                          <KvRow label="Adres" value={display(parts.address)} wrap />
                          <KvRow label="İlçe" value={display(parts.district)} />
                          <KvRow label="İl" value={display(parts.city)} />
                        </div>
                      </div>
                    </div>
                    {cardMissing.length ? (
                      <div className={ui.warnBox}>
                        <strong>Eksik bilgi:</strong> {cardMissing.join(", ")}. Düzenle ile tamamlayabilirsiniz.
                      </div>
                    ) : null}
                    {editState.status === "saved" ? <span className={styles.okText}>Güncellendi.</span> : null}
                  </>
                );
              })()
            ) : null}

            {detailState.status === "success" && editOpen ? (
              <>
                <CustomerFields
                  type={detailState.data.type}
                  value={editForm}
                  onChange={(patch) => setEditForm((p) => ({ ...p, ...patch }))}
                />
                <div className={styles.formFoot}>
                  <button
                    className={`${ui.btn} ${ui.btnPrimary}`}
                    type="button"
                    onClick={() => void onUpdateCustomer()}
                    disabled={!canUpdate || editState.status === "saving"}
                  >
                    {editState.status === "saving" ? "Güncelleniyor…" : "Güncelle"}
                  </button>
                  {!canUpdate && editState.status !== "saving" ? (
                    <span className={ui.note}>Eksik: {editMissingFields.join(", ")}</span>
                  ) : null}
                  {editState.status === "error" ? (
                    <span className={ui.errorText} role="alert">
                      {editState.message}
                    </span>
                  ) : null}
                </div>
              </>
            ) : null}
          </section>
        </div>
      ) : null}

      {createOpen ? (
        <div className={ui.backdrop} onClick={() => setCreateOpen(false)}>
          <section
            className={ui.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-create-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className={ui.grabber} aria-hidden="true" />
            <div className={ui.sheetHead}>
              <div className={ui.titleBox}>
                <h2 id="customer-create-title" className={ui.h2}>
                  Yeni müşteri
                </h2>
                <span className={ui.sectionSub}>Bütün alanlar zorunlu.</span>
              </div>
              <button
                ref={createCloseRef}
                type="button"
                className={ui.closeBtn}
                onClick={() => setCreateOpen(false)}
              >
                Kapat
              </button>
            </div>

            <div className={styles.typeSwitch}>
              <span className={ui.labelText} id="customer-type-label">
                Müşteri tipi
              </span>
              <div className={ui.chips} role="group" aria-labelledby="customer-type-label">
                {(["individual", "corporate"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={ui.chip}
                    aria-pressed={createType === t}
                    onClick={() => setCreateType(t)}
                  >
                    {t === "corporate" ? "Kurumsal (şirket)" : "Bireysel"}
                  </button>
                ))}
              </div>
            </div>

            <CustomerFields
              type={createType}
              value={form}
              onChange={(patch) => setForm((p) => ({ ...p, ...patch }))}
            />

            <div className={styles.formFoot}>
              <button
                className={`${ui.btn} ${ui.btnPrimary}`}
                type="button"
                onClick={() => void onCreateSubmit()}
                disabled={!canSubmit || createState.status === "saving"}
              >
                {createState.status === "saving" ? "Kaydediliyor…" : "Kaydet"}
              </button>
              {!canSubmit && createState.status !== "saving" ? (
                <span className={ui.note}>Eksik: {missingFields.join(", ")}</span>
              ) : null}
              {createState.status === "error" ? (
                <span className={ui.errorText} role="alert">
                  {createState.message}
                </span>
              ) : null}
              {createState.status === "saved" ? <span className={styles.okText}>Kaydedildi.</span> : null}
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
