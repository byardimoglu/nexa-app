"use client";

import { useMemo } from "react";

import BrandLogo from "./BrandLogo";
import q from "./quoteRows.module.css";

import { brandKey } from "@/lib/text/normalize";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import type { VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleOptionLabel, vehicleModelYear } from "@/lib/vehicles/labels";
import {
  digitsOnly,
  formatPercentInput,
  formatTryCurrencyInput,
  parsePercentInput,
  parseTryCurrencyInput,
} from "@/lib/format/try";

type Row = Record<string, unknown>;

export type DealerCatalogRow = { id: string } & Record<string, unknown>;

/**
 * One dealer quote being edited.
 *
 * The vehicle lives on the row, not on the draft header: a single research can
 * cover an OPEL COMBO and a CITROEN BERLINGO at the same time, and each of
 * them can be quoted by several dealers.
 */
export type DealerRowDraft = {
  key: string;
  brand: string;
  vehicle_id: string;
  model_year: string;
  vehicle_count: string;
  reference_price: string;
  dealer_id: string;
  cash_price: string;
  credit_price: string;
  credit_amount: string;
  credit_term_months: string;
  credit_interest_rate: string;
  note: string;
  is_selected: boolean;
};

const MODEL_YEAR_MIN = 2020;
const MODEL_YEAR_MAX = 2100;
/** Shared with the offer document so the two model-year pickers cannot drift apart. */
export const MODEL_YEAR_OPTIONS = Array.from(
  { length: MODEL_YEAR_MAX - MODEL_YEAR_MIN + 1 },
  (_, i) => String(MODEL_YEAR_MIN + i),
);

export const DEFAULT_CREDIT_AMOUNT = "600.000₺";
export const DEFAULT_CREDIT_TERM_MONTHS = "60";
export const DEFAULT_CREDIT_INTEREST_RATE = "%15";

let rowKeySeq = 0;
function nextRowKey(): string {
  rowKeySeq += 1;
  return `dealer-row-${rowKeySeq}`;
}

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

export function dealerOptionLabel(dealer: unknown, fallbackId = ""): string {
  const name = getString(dealer, "dealer_name") || getString(dealer, "name") || fallbackId || "Bayi";
  const suffix = [getString(dealer, "brand"), getString(dealer, "city")].filter(Boolean).join(" / ");
  return suffix ? `${name} — ${suffix}` : name;
}

/**
 * A fresh row. Vehicle, model year, count and reference price carry over from
 * the previous row, because the common next step is "same car, another dealer".
 */
export function makeDealerRowDraft(previous?: DealerRowDraft): DealerRowDraft {
  return {
    key: nextRowKey(),
    brand: previous?.brand ?? "",
    vehicle_id: previous?.vehicle_id ?? "",
    model_year: previous?.model_year ?? "",
    vehicle_count: previous?.vehicle_count ?? "1",
    reference_price: previous?.reference_price ?? "",
    dealer_id: "",
    cash_price: "",
    credit_price: "",
    credit_amount: previous?.credit_amount ?? DEFAULT_CREDIT_AMOUNT,
    credit_term_months: previous?.credit_term_months ?? DEFAULT_CREDIT_TERM_MONTHS,
    credit_interest_rate: previous?.credit_interest_rate ?? DEFAULT_CREDIT_INTEREST_RATE,
    note: "",
    is_selected: false,
  };
}

export function dealerRowDraftFromApi(quote: Row, vehiclesById: Map<string, Row>): DealerRowDraft {
  const vehicleId = getString(quote, "vehicle_id");
  const vehicle = vehiclesById.get(vehicleId) ?? null;

  const cash = getNumber(quote, "cash_price");
  const credit = getNumber(quote, "credit_price");
  const creditAmount = getNumber(quote, "credit_amount");
  const term = getNumber(quote, "credit_term_months");
  const rate = getNumber(quote, "credit_interest_rate");
  const modelYear = getNumber(quote, "model_year");
  const reference = getNumber(quote, "reference_price");

  return {
    key: nextRowKey(),
    brand: vehicle ? inferVehicleBrandKey(vehicle) || brandKey(getString(vehicle, "brand")) : "",
    vehicle_id: vehicleId,
    model_year: modelYear ? String(modelYear) : vehicle ? vehicleModelYear(vehicle) : "",
    vehicle_count: String(getNumber(quote, "vehicle_count") ?? 1),
    reference_price: reference !== null ? formatTryCurrencyInput(String(reference)) : "",
    dealer_id: getString(quote, "dealer_id"),
    cash_price: cash !== null ? formatTryCurrencyInput(String(cash)) : "",
    credit_price: credit !== null ? formatTryCurrencyInput(String(credit)) : "",
    credit_amount: creditAmount !== null ? formatTryCurrencyInput(String(creditAmount)) : "",
    credit_term_months: term !== null ? String(Math.trunc(term)) : "",
    credit_interest_rate: rate !== null ? formatPercentInput(String(rate)) : "",
    note: getString(quote, "note"),
    is_selected: Boolean(quote.is_selected),
  };
}

/** Payload shape accepted by the quotes / dealer-prices endpoints. */
export function dealerRowDraftToApi(row: DealerRowDraft) {
  const credit = parseTryCurrencyInput(row.credit_price);

  return {
    dealer_id: row.dealer_id.trim(),
    vehicle_id: row.vehicle_id.trim() || null,
    model_year: row.model_year ? Number(row.model_year) : null,
    vehicle_count: Number(digitsOnly(row.vehicle_count)) || 1,
    reference_price: parseTryCurrencyInput(row.reference_price),
    cash_price: parseTryCurrencyInput(row.cash_price),
    credit_price: credit,
    // Credit detail only means something next to a credit price.
    credit_amount: credit === null ? null : parseTryCurrencyInput(row.credit_amount),
    credit_term_months:
      credit === null ? null : Number(digitsOnly(row.credit_term_months)) || null,
    credit_interest_rate: credit === null ? null : parsePercentInput(row.credit_interest_rate),
    note: row.note.trim() || null,
    is_selected: row.is_selected,
  };
}

/** True when the user added a row but never filled anything in. */
export function isBlankDealerRowDraft(row: DealerRowDraft): boolean {
  return (
    !row.dealer_id.trim() &&
    !row.vehicle_id.trim() &&
    !row.cash_price.trim() &&
    !row.credit_price.trim() &&
    !row.note.trim()
  );
}

export default function DealerQuoteRows(props: {
  rows: DealerRowDraft[];
  vehicles: VehicleCatalogRow[];
  dealers: DealerCatalogRow[];
  disabled?: boolean;
  onChange: (rows: DealerRowDraft[]) => void;
}) {
  const { rows, vehicles, dealers, disabled = false, onChange } = props;

  const brandOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehicles) {
      if (isGazelleVehicle(v)) continue;
      const b = inferVehicleBrandKey(v) || brandKey(v.brand);
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [vehicles]);

  const vehiclesByBrand = useMemo(() => {
    const map = new Map<string, VehicleCatalogRow[]>();
    for (const v of vehicles) {
      if (isGazelleVehicle(v)) continue;
      const b = inferVehicleBrandKey(v) || brandKey(v.brand);
      if (!b) continue;
      const list = map.get(b) ?? [];
      list.push(v);
      map.set(b, list);
    }
    return map;
  }, [vehicles]);

  const vehiclesById = useMemo(() => {
    const map = new Map<string, VehicleCatalogRow>();
    for (const v of vehicles) map.set(String(v.id), v);
    return map;
  }, [vehicles]);

  const dealersByBrand = useMemo(() => {
    const map = new Map<string, DealerCatalogRow[]>();
    for (const d of dealers) {
      const b = brandKey(getString(d, "brand"));
      const list = map.get(b) ?? [];
      list.push(d);
      map.set(b, list);
    }
    return map;
  }, [dealers]);

  const dealersById = useMemo(() => {
    const map = new Map<string, DealerCatalogRow>();
    for (const d of dealers) map.set(String(d.id), d);
    return map;
  }, [dealers]);

  function patch(key: string, changes: Partial<DealerRowDraft>) {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  }

  return (
    <div className={`${q.root} ${q.rows}`}>
      {rows.map((row, index) => {
        const rowBrand = brandKey(row.brand);
        const brandVehicles = vehiclesByBrand.get(rowBrand) ?? [];
        // Dealers are brand-bound; an already saved dealer from another brand
        // must stay visible so the row is not silently reassigned.
        const brandDealers = rowBrand ? dealersByBrand.get(rowBrand) ?? [] : dealers;
        const dealerInList = brandDealers.some((d) => String(d.id) === row.dealer_id);
        const selectedVehicle = row.vehicle_id ? vehiclesById.get(row.vehicle_id) ?? null : null;
        const selectedDealer = row.dealer_id ? dealersById.get(row.dealer_id) : undefined;
        const id = (name: string) => `${row.key}-${name}`;

        return (
          <div key={row.key} className={q.rowCard} role="group" aria-label={`${index + 1}. fiyat satırı`}>
            <div className={q.rowHead}>
              <div className={q.rowTitle}>
                <span className={q.kicker}>{index + 1}. fiyat</span>
                <span className={`${q.rowVehicle} ${selectedVehicle ? "" : q.rowVehicleEmpty}`}>
                  {selectedVehicle && getBrandLogoSrc(row.brand) ? <BrandLogo brand={row.brand} size={22} /> : null}
                  {selectedVehicle ? vehicleOptionLabel(selectedVehicle, row.vehicle_id) : "Araç seçilmedi"}
                </span>
                {row.dealer_id ? (
                  <span className={q.rowDealer}>{dealerOptionLabel(selectedDealer, row.dealer_id)}</span>
                ) : null}
              </div>

              <button
                type="button"
                className={q.removeBtn}
                disabled={disabled || rows.length <= 1}
                onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
                title={rows.length <= 1 ? "En az 1 satır kalmalı" : "Satırı sil"}
                aria-label={`${index + 1}. fiyat satırını sil`}
              >
                Sil
              </button>
            </div>

            <div className={q.part}>
              <span className={q.partLabel}>Araç</span>
              <div className={q.grid}>
                <label className={q.field} htmlFor={id("brand")}>
                  Marka
                  <select
                    id={id("brand")}
                    className={q.select}
                    disabled={disabled}
                    value={row.brand}
                    onChange={(e) =>
                      patch(row.key, { brand: e.target.value, vehicle_id: "", dealer_id: "" })
                    }
                  >
                    <option value="">Seçin…</option>
                    {brandOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={`${q.field} ${q.wide}`} htmlFor={id("vehicle")}>
                  Araç
                  <span className={q.withLogo}>
                    {getBrandLogoSrc(row.brand) ? <BrandLogo brand={row.brand} size={22} /> : null}
                    <select
                      id={id("vehicle")}
                      className={q.select}
                      disabled={disabled || !row.brand}
                      value={row.vehicle_id}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const v = nextId ? vehiclesById.get(nextId) ?? null : null;
                        patch(row.key, {
                          vehicle_id: nextId,
                          model_year: row.model_year || (v ? vehicleModelYear(v) : ""),
                        });
                      }}
                    >
                      <option value="">{row.brand ? "Araç seçin…" : "Önce marka seçin…"}</option>
                      {brandVehicles.map((v) => (
                        <option key={String(v.id)} value={String(v.id)}>
                          {vehicleOptionLabel(v, String(v.id))}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>

                <label className={q.field} htmlFor={id("year")}>
                  Model yılı
                  <select
                    id={id("year")}
                    className={q.select}
                    disabled={disabled}
                    value={row.model_year}
                    onChange={(e) => patch(row.key, { model_year: e.target.value })}
                  >
                    <option value="">Seçin…</option>
                    {MODEL_YEAR_OPTIONS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={q.field} htmlFor={id("count")}>
                  Adet
                  <input
                    id={id("count")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="numeric"
                    value={row.vehicle_count}
                    onChange={(e) => patch(row.key, { vehicle_count: digitsOnly(e.target.value) })}
                    placeholder="1"
                  />
                </label>

                <label className={q.field} htmlFor={id("reference")}>
                  Referans fiyat
                  <input
                    id={id("reference")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="numeric"
                    value={row.reference_price}
                    placeholder="Liste fiyatı"
                    onChange={(e) =>
                      patch(row.key, { reference_price: formatTryCurrencyInput(e.target.value) })
                    }
                  />
                </label>
              </div>
            </div>

            <div className={q.part}>
              <span className={q.partLabel}>Bayi teklifi</span>
              <div className={q.grid}>
                <label className={`${q.field} ${q.wide}`} htmlFor={id("dealer")}>
                  Bayi
                  <select
                    id={id("dealer")}
                    className={q.select}
                    disabled={disabled}
                    value={row.dealer_id}
                    onChange={(e) => patch(row.key, { dealer_id: e.target.value })}
                  >
                    <option value="">Seçin…</option>

                    {row.dealer_id && !dealerInList ? (
                      <option value={row.dealer_id}>
                        {`${dealerOptionLabel(dealersById.get(row.dealer_id), row.dealer_id)} (diğer marka)`}
                      </option>
                    ) : null}

                    {brandDealers.length === 0 ? (
                      <option value="" disabled>
                        Bu marka için bayi yok
                      </option>
                    ) : null}

                    {brandDealers.map((d) => (
                      <option key={String(d.id)} value={String(d.id)}>
                        {dealerOptionLabel(d, String(d.id))}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={q.field} htmlFor={id("cash")}>
                  Nakit fiyat
                  <input
                    id={id("cash")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="numeric"
                    value={row.cash_price}
                    placeholder="0"
                    onChange={(e) =>
                      patch(row.key, { cash_price: formatTryCurrencyInput(e.target.value) })
                    }
                  />
                </label>

                <label className={q.field} htmlFor={id("credit")}>
                  Kredili fiyat
                  <input
                    id={id("credit")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="numeric"
                    value={row.credit_price}
                    placeholder="0"
                    onChange={(e) =>
                      patch(row.key, { credit_price: formatTryCurrencyInput(e.target.value) })
                    }
                  />
                </label>

                <label className={q.field} htmlFor={id("credit-amount")}>
                  Kredi tutarı
                  <input
                    id={id("credit-amount")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="numeric"
                    value={row.credit_amount}
                    placeholder="-"
                    onChange={(e) =>
                      patch(row.key, { credit_amount: formatTryCurrencyInput(e.target.value) })
                    }
                  />
                </label>

                <label className={q.field} htmlFor={id("term")}>
                  Vade (ay)
                  <input
                    id={id("term")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="numeric"
                    value={row.credit_term_months}
                    placeholder="60"
                    onChange={(e) =>
                      patch(row.key, { credit_term_months: digitsOnly(e.target.value) })
                    }
                  />
                </label>

                <label className={q.field} htmlFor={id("rate")}>
                  Faiz
                  <input
                    id={id("rate")}
                    className={q.input}
                    disabled={disabled}
                    inputMode="decimal"
                    value={row.credit_interest_rate}
                    placeholder="%1,77"
                    onChange={(e) =>
                      patch(row.key, { credit_interest_rate: formatPercentInput(e.target.value) })
                    }
                  />
                </label>

                <label className={`${q.field} ${q.wide}`} htmlFor={id("note")}>
                  Not
                  <input
                    id={id("note")}
                    className={q.input}
                    disabled={disabled}
                    value={row.note}
                    placeholder="Opsiyon / açıklama"
                    onChange={(e) => patch(row.key, { note: e.target.value })}
                  />
                </label>
              </div>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        className={q.addBtn}
        disabled={disabled}
        onClick={() => onChange([...rows, makeDealerRowDraft(rows[rows.length - 1])])}
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M7 1v12M1 7h12" />
        </svg>
        Fiyat satırı ekle
      </button>
    </div>
  );
}
