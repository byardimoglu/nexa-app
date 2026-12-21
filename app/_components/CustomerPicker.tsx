"use client";

import { useEffect, useId, useRef, useState } from "react";

import CustomerFields from "@/app/_components/CustomerFields";
import ui from "@/app/_components/panelUi.module.css";
import cp from "@/app/rental-researches/customerPicker.module.css";
import {
  EMPTY_CUSTOMER_FORM,
  customerFormMissing,
  customerFormPayload,
  inferCustomerType,
  prefillCustomerForm,
  type CustomerForm,
  type CustomerType,
} from "@/lib/customers/form";

export type CustomerRow = { id: string } & Record<string, unknown>;

type ListApi = { ok: true; data: CustomerRow[] } | { ok: false; error: string };

type CreateApi = { ok: true; data: CustomerRow } | { ok: false; error: string };

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

/** Company title first, then the person's full name, then the raw id. */
export function customerDisplayLabel(customer: unknown, fallbackId = ""): string {
  const company =
    getString(customer, "company_name") ||
    getString(customer, "customer_name") ||
    getString(customer, "title");
  if (company) return company;

  const full = [getString(customer, "first_name"), getString(customer, "last_name")]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (full) return full;

  return getString(customer, "name") || fallbackId || "-";
}

export function isCorporateCustomer(customer: unknown): boolean {
  const type = getString(customer, "type");
  if (type) return type === "corporate";
  // Records saved before the type field existed: treat a company title as corporate.
  return Boolean(getString(customer, "company_name"));
}

/**
 * Modal search over /api/customers.
 * Leasing companies live in the same registry, so `onlyCorporate` narrows the
 * results down to company records when picking a "kiralama firması".
 *
 * When the customer is not registered yet it can be added right here: the
 * window switches to the customer form, saves to /api/customers and hands the
 * new record to `onSelect`, so the draft behind it never has to be closed.
 */
export default function CustomerPicker(props: {
  open: boolean;
  title?: string;
  placeholder?: string;
  onlyCorporate?: boolean;
  onClose: () => void;
  onSelect: (customer: CustomerRow) => void;
}) {
  const {
    open,
    title = "Müşteri ara",
    placeholder = "Ad soyad, firma ünvanı, TCKN veya vergi no",
    onlyCorporate = false,
    onClose,
    onSelect,
  } = props;

  const titleId = useId();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<CustomerRow[]>([]);
  const [searchState, setSearchState] = useState<
    { status: "idle" } | { status: "loading" } | { status: "success" } | { status: "error"; message: string }
  >({ status: "idle" });
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<"search" | "create">("search");
  const [createType, setCreateType] = useState<CustomerType>("individual");
  const [form, setForm] = useState<CustomerForm>(EMPTY_CUSTOMER_FORM);
  // Kullanıcı forma bir şey yazdıysa aramaya dönüp gelince bilgileri kaybolmasın.
  const [formTouched, setFormTouched] = useState(false);
  const [createState, setCreateState] = useState<
    { status: "idle" } | { status: "saving" } | { status: "error"; message: string }
  >({ status: "idle" });
  const sheetRef = useRef<HTMLElement | null>(null);

  const saving = createState.status === "saving";
  const addLabel = onlyCorporate ? "Yeni firma ekle" : "Yeni müşteri ekle";

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setDebounced("");
    setResults([]);
    setSearchState({ status: "idle" });
    setMode("search");
    setForm(EMPTY_CUSTOMER_FORM);
    setFormTouched(false);
    setCreateState({ status: "idle" });
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const q = debounced.trim();
    const digits = digitsOnly(q);

    if (q.length < 2 && digits.length < 3) {
      setResults([]);
      setSearchState({ status: "idle" });
      return;
    }

    const ac = new AbortController();
    setSearchState({ status: "loading" });

    void (async () => {
      try {
        const res = await fetch(`/api/customers?q=${encodeURIComponent(q)}&limit=50`, {
          cache: "no-store",
          signal: ac.signal,
        });
        const json = (await res.json().catch(() => null)) as ListApi | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (!res.ok || json.ok === false) {
          throw new Error(json.ok === false ? json.error : `HTTP ${res.status}`);
        }
        const rows = json.data ?? [];
        setResults(onlyCorporate ? rows.filter((c) => isCorporateCustomer(c)) : rows);
        setSearchState({ status: "success" });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setSearchState({
          status: "error",
          message: e instanceof Error ? e.message : "Unknown error",
        });
      }
    })();

    return () => ac.abort();
  }, [debounced, open, onlyCorporate]);

  // Form açılınca pencere başa kaysın ve ilk alana odak gelsin.
  useEffect(() => {
    if (!open || mode !== "create") return;
    const raf = requestAnimationFrame(() => {
      const sheet = sheetRef.current;
      if (!sheet) return;
      sheet.scrollTop = 0;
      sheet.querySelector<HTMLInputElement>("fieldset input")?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open, mode]);

  if (!open) return null;

  function startCreate() {
    if (!formTouched) {
      const q = query.trim();
      const type: CustomerType = onlyCorporate ? "corporate" : inferCustomerType(q);
      setCreateType(type);
      setForm(prefillCustomerForm(EMPTY_CUSTOMER_FORM, q, type));
    }
    setCreateState({ status: "idle" });
    setMode("create");
  }

  function backToSearch() {
    if (saving) return;
    setMode("search");
    setCreateState({ status: "idle" });
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function requestClose() {
    if (saving) return;
    onClose();
  }

  const missing = customerFormMissing(form, createType);

  async function onCreate() {
    if (saving || missing.length) return;
    setCreateState({ status: "saving" });
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: createType, ...customerFormPayload(form, createType) }),
      });
      const json = (await res.json().catch(() => null)) as CreateApi | null;
      if (!json) throw new Error("Geçersiz yanıt");
      if (!res.ok || json.ok === false) {
        throw new Error(json.ok === false ? json.error : `HTTP ${res.status}`);
      }
      setCreateState({ status: "idle" });
      onSelect(json.data);
    } catch (e) {
      setCreateState({
        status: "error",
        message: e instanceof Error ? e.message : "Unknown error",
      });
    }
  }

  const creating = mode === "create";
  const heading = creating ? (onlyCorporate ? "Yeni firma" : "Yeni müşteri") : title;

  return (
    <div
      className={`${ui.backdrop} ${cp.layer}`}
      onClick={() => {
        // Doldurulmakta olan form dışarı tıklanınca kaybolmasın.
        if (!creating) requestClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // Arkadaki pencere (yeni taslak, teklif) de Escape'i dinliyor: yalnızca bu kapansın.
          e.stopPropagation();
          if (creating) backToSearch();
          else requestClose();
        }
      }}
    >
      <section
        ref={sheetRef}
        className={`${ui.sheet} ${cp.sheet}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <span className={cp.grabber} aria-hidden="true" />
        <div className={ui.sheetHead}>
          <div className={cp.titleBox}>
            <h2 id={titleId} className={cp.title}>
              {heading}
            </h2>
            <p className={cp.hint}>
              {creating
                ? "Bütün alanlar zorunlu. Kaydedince doğrudan seçilir."
                : `En az 2 karakter yazın (TCKN veya vergi no için en az 3 rakam).${
                    onlyCorporate ? " Yalnızca kurumsal kayıtlar listelenir." : ""
                  }`}
            </p>
          </div>
          <button className={cp.close} type="button" onClick={requestClose} disabled={saving}>
            Kapat
          </button>
        </div>

        {creating ? (
          <>
            <button type="button" className={cp.backBtn} onClick={backToSearch} disabled={saving}>
              ← Aramaya dön
            </button>

            {onlyCorporate ? null : (
              <div className={cp.typeSwitch}>
                <span className={ui.labelText} id={`${titleId}-type`}>
                  Müşteri tipi
                </span>
                <div className={ui.chips} role="group" aria-labelledby={`${titleId}-type`}>
                  {(["individual", "corporate"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={ui.chip}
                      aria-pressed={createType === t}
                      onClick={() => {
                        setCreateType(t);
                        // Henüz bir şey yazılmadıysa aranan metni yeni tipin alanlarına taşı
                        // (ör. "ABC LOJİSTİK" ad / soyad yerine firma unvanına).
                        if (!formTouched) setForm(prefillCustomerForm(EMPTY_CUSTOMER_FORM, query, t));
                      }}
                      disabled={saving}
                    >
                      {t === "corporate" ? "Kurumsal (şirket)" : "Bireysel"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <CustomerFields
              type={createType}
              value={form}
              onChange={(patch) => {
                setFormTouched(true);
                setForm((p) => ({ ...p, ...patch }));
              }}
              disabled={saving}
            />

            {createState.status === "error" ? (
              <p className={cp.error} role="alert">
                {createState.message}
              </p>
            ) : null}

            <div className={cp.createFoot}>
              {missing.length && !saving ? (
                <span className={cp.hint}>Eksik: {missing.join(", ")}</span>
              ) : (
                <span />
              )}
              <div className={cp.createActions}>
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnSecondary}`}
                  onClick={backToSearch}
                  disabled={saving}
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnPrimary}`}
                  onClick={() => void onCreate()}
                  disabled={saving || missing.length > 0}
                >
                  {saving ? "Kaydediliyor…" : "Kaydet ve seç"}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <label className={cp.search}>
              <svg
                className={cp.searchIcon}
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <circle cx="8" cy="8" r="5.5" />
                <path d="M12.5 12.5L16 16" />
              </svg>
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                aria-label={title}
                autoComplete="off"
              />
            </label>

            {searchState.status === "loading" ? (
              <p className={cp.status} role="status">
                Aranıyor…
              </p>
            ) : null}
            {searchState.status === "error" ? <p className={cp.error}>{searchState.message}</p> : null}

            {results.length === 0 && searchState.status === "success" ? (
              <div className={cp.empty}>
                <span className={cp.emptyTitle}>Sonuç bulunamadı.</span>
                <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={startCreate}>
                  {addLabel}
                </button>
                <span className={cp.hint}>
                  Kayıt bu pencerede açılır; kaydedince doğrudan seçilir.
                </span>
              </div>
            ) : null}

            {results.length ? (
              <ul className={cp.results} aria-label="Arama sonuçları">
                {results.map((c) => {
                  const label = customerDisplayLabel(c, String(c.id ?? ""));
                  const tckn = getString(c, "tckn");
                  const tax = getString(c, "tax_number");
                  const sub = [tckn ? `TCKN: ${tckn}` : "", tax ? `Vergi no: ${tax}` : ""]
                    .filter(Boolean)
                    .join(" · ");
                  const corporate = isCorporateCustomer(c);
                  return (
                    <li key={String(c.id)}>
                      <button type="button" className={cp.result} onClick={() => onSelect(c)}>
                        <span className={cp.resultText}>
                          <span className={cp.resultName}>{label}</span>
                          {sub ? <span className={cp.resultSub}>{sub}</span> : null}
                        </span>
                        <span className={`${cp.typeTag} ${corporate ? "" : cp.typeTagPlain}`}>
                          {corporate ? "Kurumsal" : "Bireysel"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {results.length || searchState.status === "idle" ? (
              <p className={cp.hint}>
                Aradığınız kayıtlı değil mi?{" "}
                <button type="button" className={cp.inlineLink} onClick={startCreate}>
                  {addLabel}
                </button>
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
