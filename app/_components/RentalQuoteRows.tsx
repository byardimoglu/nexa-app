"use client";

import { useMemo, useState } from "react";

import CustomerPicker, { customerDisplayLabel, type CustomerRow } from "./CustomerPicker";
import BrandLogo from "./BrandLogo";
import q from "@/app/rental-researches/quoteRows.module.css";

import { brandKey } from "@/lib/text/normalize";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import type { VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleDisplayLabel, vehicleOptionLabel, vehicleModelYear } from "@/lib/vehicles/labels";
import { rentalRowTotals } from "@/lib/rental/calc";
import {
  RENTAL_ANNUAL_KM_OPTIONS,
  RENTAL_DEFAULT_ANNUAL_KM,
  RENTAL_DEFAULT_TERM_MONTHS,
  RENTAL_TERM_OPTIONS,
  formatKmInput,
  formatTry,
  formatTryCurrencyInput,
  parseKmInput,
  parseTryCurrencyInput,
} from "@/lib/rental/format";

type Row = Record<string, unknown>;

/** One leasing option being edited. Every field belongs to this row alone. */
export type RentalRowDraft = {
  key: string;
  company_id: string;
  company: Row | null;
  brand: string;
  vehicle_id: string;
  model_year: string;
  vehicle_condition: "new" | "used";
  vehicle_km: string;
  term_months: string;
  annual_km: string;
  vehicle_count: string;
  monthly_price: string;
  note: string;
  is_selected: boolean;
};

const MODEL_YEAR_MIN = 2020;
const MODEL_YEAR_MAX = 2100;
const MODEL_YEAR_OPTIONS = Array.from(
  { length: MODEL_YEAR_MAX - MODEL_YEAR_MIN + 1 },
  (_, i) => String(MODEL_YEAR_MIN + i),
);

let rowKeySeq = 0;
function nextRowKey(): string {
  rowKeySeq += 1;
  return `rental-row-${rowKeySeq}`;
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

/**
 * A fresh row. Term / annual km / condition are carried over from the previous
 * row, since a tender usually repeats the same conditions across firms.
 */
export function makeRentalRowDraft(previous?: RentalRowDraft): RentalRowDraft {
  return {
    key: nextRowKey(),
    company_id: "",
    company: null,
    brand: "",
    vehicle_id: "",
    model_year: "",
    vehicle_condition: previous?.vehicle_condition ?? "new",
    vehicle_km: "",
    term_months: previous?.term_months ?? String(RENTAL_DEFAULT_TERM_MONTHS),
    annual_km: previous?.annual_km ?? formatKmInput(String(RENTAL_DEFAULT_ANNUAL_KM)),
    vehicle_count: previous?.vehicle_count ?? "1",
    monthly_price: "",
    note: "",
    is_selected: false,
  };
}

export function rentalRowDraftFromApi(
  quote: Row,
  companiesById: Map<string, Row>,
  vehiclesById: Map<string, Row>,
): RentalRowDraft {
  const companyId = getString(quote, "company_id");
  const vehicleId = getString(quote, "vehicle_id");
  const vehicle = vehiclesById.get(vehicleId) ?? null;
  const price = getNumber(quote, "monthly_price");
  const modelYear = getNumber(quote, "model_year");
  const km = getNumber(quote, "vehicle_km");
  const annual = getNumber(quote, "annual_km");
  const term = getNumber(quote, "term_months");

  return {
    key: nextRowKey(),
    company_id: companyId,
    company: companiesById.get(companyId) ?? null,
    brand: vehicle ? inferVehicleBrandKey(vehicle) || brandKey(getString(vehicle, "brand")) : "",
    vehicle_id: vehicleId,
    model_year: modelYear ? String(modelYear) : vehicle ? vehicleModelYear(vehicle) : "",
    vehicle_condition: getString(quote, "vehicle_condition") === "used" ? "used" : "new",
    vehicle_km: km ? formatKmInput(String(km)) : "",
    term_months: term ? String(term) : "",
    annual_km: annual ? formatKmInput(String(annual)) : "",
    vehicle_count: String(getNumber(quote, "vehicle_count") ?? 1),
    monthly_price: typeof price === "number" ? formatTryCurrencyInput(String(price)) : "",
    note: getString(quote, "note"),
    is_selected: Boolean(quote.is_selected),
  };
}

/** Payload shape accepted by the rental quotes / company-prices endpoints. */
export function rentalRowDraftToApi(row: RentalRowDraft) {
  return {
    company_id: row.company_id.trim(),
    vehicle_id: row.vehicle_id.trim() || null,
    model_year: row.model_year ? Number(row.model_year) : null,
    vehicle_count: Number(row.vehicle_count.replace(/\D+/g, "")) || 1,
    term_months: row.term_months ? Number(row.term_months) : null,
    annual_km: parseKmInput(row.annual_km),
    vehicle_condition: row.vehicle_condition,
    vehicle_km: row.vehicle_condition === "used" ? parseKmInput(row.vehicle_km) : null,
    monthly_price: parseTryCurrencyInput(row.monthly_price),
    note: row.note.trim() || null,
    is_selected: row.is_selected,
  };
}

/** True when the user added a row but never filled anything in. */
export function isBlankRentalRowDraft(row: RentalRowDraft): boolean {
  return (
    !row.company_id.trim() &&
    !row.vehicle_id.trim() &&
    !row.monthly_price.trim() &&
    !row.note.trim()
  );
}

/** "RENAULT Clio" + "Evolution 1.0 TCe" — the vehicle split into name and package. */
export function rentalVehicleParts(
  vehicle: unknown,
  fallbackId = "",
): { name: string; pkg: string } {
  const name = [getString(vehicle, "brand"), getString(vehicle, "model")].filter(Boolean).join(" ");
  const pkg = getString(vehicle, "package_name");
  if (name) return { name, pkg };
  return { name: vehicleDisplayLabel(vehicle, fallbackId || "Araç seçilmedi"), pkg: "" };
}

/** Values a row shows in read-only views (panel table, customer document). */
export function rentalRowView(row: RentalRowDraft) {
  const monthly = parseTryCurrencyInput(row.monthly_price);
  const count = Number(row.vehicle_count.replace(/\D+/g, "")) || 1;
  const term = Number(row.term_months) || null;
  const totals = rentalRowTotals({ monthlyPrice: monthly, vehicleCount: count, termMonths: term });
  return {
    monthly,
    count,
    term,
    annualKm: parseKmInput(row.annual_km),
    usedKm: row.vehicle_condition === "used" ? parseKmInput(row.vehicle_km) : null,
    conditionText: row.vehicle_condition === "used" ? "İkinci el" : "Sıfır",
    totals,
  };
}

const trNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

function num(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? trNumber.format(Math.round(value)) : "—";
}

export default function RentalQuoteRows(props: {
  rows: RentalRowDraft[];
  vehicles: VehicleCatalogRow[];
  disabled?: boolean;
  onChange: (rows: RentalRowDraft[]) => void;
}) {
  const { rows, vehicles, disabled = false, onChange } = props;
  const [companyPickerKey, setCompanyPickerKey] = useState<string | null>(null);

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

  function patch(key: string, changes: Partial<RentalRowDraft>) {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  }

  function selectOnly(key: string) {
    onChange(rows.map((r) => ({ ...r, is_selected: r.key === key })));
  }

  return (
    <div className={q.editor}>
      {rows.map((row, index) => {
        const brandVehicles = vehiclesByBrand.get(brandKey(row.brand)) ?? [];
        const totals = rentalRowTotals({
          monthlyPrice: parseTryCurrencyInput(row.monthly_price),
          vehicleCount: Number(row.vehicle_count.replace(/\D+/g, "")) || 1,
          termMonths: Number(row.term_months) || null,
        });
        const n = index + 1;
        const fid = `${row.key}-`;

        return (
          <div key={row.key} className={`${q.option} ${row.is_selected ? q.optionSelected : ""}`}>
            <div className={q.optionHead}>
              <label className={q.pick}>
                <input
                  type="radio"
                  name="rental-recommended-row"
                  checked={row.is_selected}
                  disabled={disabled}
                  onChange={() => selectOnly(row.key)}
                  aria-label={`${n}. seçeneği müşteriye öner`}
                />
                <span className={q.pickTitle}>{n}. seçenek</span>
                {row.is_selected ? (
                  <span className={q.recommended}>Önerilen</span>
                ) : (
                  <span className={q.pickHint}>Öner</span>
                )}
              </label>

              <div className={q.headRight}>
                {totals.monthlyTotal !== undefined ? (
                  <span className={q.totals}>
                    <span>
                      Aylık toplam <strong>{formatTry(totals.monthlyTotal)} + KDV</strong>
                    </span>
                    {totals.contractTotal !== undefined ? (
                      <span>
                        Sözleşme <strong>{formatTry(totals.contractTotal)} + KDV</strong>
                      </span>
                    ) : null}
                  </span>
                ) : null}
                <button
                  type="button"
                  className={q.removeBtn}
                  disabled={disabled || rows.length <= 1}
                  onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
                  title={rows.length <= 1 ? "En az 1 satır kalmalı" : "Satırı sil"}
                  aria-label={`${n}. seçeneği sil`}
                >
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" />
                  </svg>
                  Sil
                </button>
              </div>
            </div>

            <div className={q.grid}>
              <div className={`${q.field} ${q.span4}`}>
                <span className={q.label} id={`${fid}company`}>
                  Kiralama firması
                </span>
                <button
                  type="button"
                  className={q.companyBtn}
                  disabled={disabled}
                  onClick={() => setCompanyPickerKey(row.key)}
                  aria-labelledby={`${fid}company ${fid}company-value`}
                  aria-haspopup="dialog"
                >
                  <span
                    id={`${fid}company-value`}
                    className={`${q.companyText} ${row.company_id ? "" : q.companyEmpty}`}
                  >
                    {row.company_id
                      ? customerDisplayLabel(row.company, row.company_id)
                      : "Firma seçin…"}
                  </span>
                  <svg className={q.companyIcon} aria-hidden="true" width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <circle cx="8" cy="8" r="5.5" />
                    <path d="M12.5 12.5L16 16" />
                  </svg>
                </button>
              </div>

              <label className={`${q.field} ${q.span2} ${q.fullNarrow}`}>
                <span className={q.label}>Marka</span>
                <select
                  className={q.control}
                  disabled={disabled}
                  value={row.brand}
                  onChange={(e) => patch(row.key, { brand: e.target.value, vehicle_id: "" })}
                >
                  <option value="">Seçin…</option>
                  {brandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label className={`${q.field} ${q.span4}`}>
                <span className={q.label}>Araç</span>
                <span className={q.vehicleRow}>
                  {getBrandLogoSrc(row.brand) ? <BrandLogo brand={row.brand} size={20} /> : null}
                  <select
                    className={q.control}
                    disabled={disabled || !row.brand}
                    value={row.vehicle_id}
                    onChange={(e) => patch(row.key, { vehicle_id: e.target.value })}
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

              <label className={`${q.field} ${q.span2}`}>
                <span className={q.label}>Model yılı</span>
                <select
                  className={q.control}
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

              <label className={`${q.field} ${q.span2}`}>
                <span className={q.label}>Araç durumu</span>
                <select
                  className={q.control}
                  disabled={disabled}
                  value={row.vehicle_condition}
                  onChange={(e) => {
                    const next = e.target.value === "used" ? "used" : "new";
                    patch(row.key, {
                      vehicle_condition: next,
                      vehicle_km: next === "new" ? "" : row.vehicle_km,
                    });
                  }}
                >
                  <option value="new">Sıfır</option>
                  <option value="used">İkinci el</option>
                </select>
              </label>

              <label className={`${q.field} ${q.span2}`}>
                <span className={q.label}>Araç km</span>
                <input
                  className={q.control}
                  disabled={disabled || row.vehicle_condition !== "used"}
                  inputMode="numeric"
                  value={row.vehicle_km}
                  placeholder={row.vehicle_condition === "used" ? "72.000" : "—"}
                  onChange={(e) => patch(row.key, { vehicle_km: formatKmInput(e.target.value) })}
                />
              </label>

              <label className={`${q.field} ${q.span2}`}>
                <span className={q.label}>Süre</span>
                <select
                  className={q.control}
                  disabled={disabled}
                  value={row.term_months}
                  onChange={(e) => patch(row.key, { term_months: e.target.value })}
                >
                  <option value="">Seçin…</option>
                  {RENTAL_TERM_OPTIONS.map((m) => (
                    <option key={m} value={String(m)}>
                      {m} ay
                    </option>
                  ))}
                </select>
              </label>

              <label className={`${q.field} ${q.span2}`}>
                <span className={q.label}>Yıllık km</span>
                <input
                  className={q.control}
                  list="nexa-rental-annual-km"
                  disabled={disabled}
                  inputMode="numeric"
                  value={row.annual_km}
                  placeholder="30.000"
                  onChange={(e) => patch(row.key, { annual_km: formatKmInput(e.target.value) })}
                />
              </label>

              <label className={`${q.field} ${q.span1}`}>
                <span className={q.label}>Adet</span>
                <input
                  className={q.control}
                  disabled={disabled}
                  inputMode="numeric"
                  value={row.vehicle_count}
                  onChange={(e) => patch(row.key, { vehicle_count: e.target.value })}
                />
              </label>

              <label className={`${q.field} ${q.span3}`}>
                <span className={q.label}>Aylık kira (KDV hariç)</span>
                <input
                  className={q.control}
                  disabled={disabled}
                  inputMode="numeric"
                  value={row.monthly_price}
                  placeholder="45.000₺"
                  onChange={(e) =>
                    patch(row.key, { monthly_price: formatTryCurrencyInput(e.target.value) })
                  }
                />
              </label>

              <label className={`${q.field} ${q.spanAll}`}>
                <span className={q.label}>Kapsam / not</span>
                <input
                  className={q.control}
                  disabled={disabled}
                  value={row.note}
                  placeholder="Bakım, sigorta, lastik dahil…"
                  onChange={(e) => patch(row.key, { note: e.target.value })}
                />
              </label>
            </div>
          </div>
        );
      })}

      <datalist id="nexa-rental-annual-km">
        {RENTAL_ANNUAL_KM_OPTIONS.map((km) => (
          <option key={km} value={formatKmInput(String(km))} />
        ))}
      </datalist>

      <button
        type="button"
        className={q.addBtn}
        disabled={disabled}
        onClick={() => onChange([...rows, makeRentalRowDraft(rows[rows.length - 1])])}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M8 3v10M3 8h10" />
        </svg>
        Seçenek ekle
      </button>

      <CustomerPicker
        open={companyPickerKey !== null}
        title="Kiralama firması seç"
        placeholder="Firma ünvanı veya vergi no"
        onlyCorporate
        onClose={() => setCompanyPickerKey(null)}
        onSelect={(c: CustomerRow) => {
          if (companyPickerKey) {
            patch(companyPickerKey, { company_id: String(c.id), company: c });
          }
          setCompanyPickerKey(null);
        }}
      />
    </div>
  );
}

/**
 * Read-only comparison of the options, for the panel only: it shows the real
 * leasing company names. The customer document uses "Firma N" instead.
 */
export function RentalOptionsTable(props: {
  rows: RentalRowDraft[];
  vehiclesById: Map<string, Row>;
  /** Optional "as printed on the customer document" alias, e.g. "Firma 2". */
  aliasFor?: (row: RentalRowDraft) => string | undefined;
  emptyText?: string;
}) {
  const { rows, vehiclesById, aliasFor, emptyText = "Henüz kiralama seçeneği eklenmemiş." } = props;

  const visible = rows.filter((r) => !isBlankRentalRowDraft(r));
  if (!visible.length) return <p className={q.emptyText}>{emptyText}</p>;

  const items = visible.map((row) => {
    const vehicle = vehiclesById.get(row.vehicle_id) ?? null;
    const parts = rentalVehicleParts(vehicle, row.vehicle_id);
    const view = rentalRowView(row);
    const company = row.company_id ? customerDisplayLabel(row.company, row.company_id) : "Firma seçilmedi";
    const alias = aliasFor?.(row);
    const pkgLine = [parts.pkg, row.model_year].filter(Boolean).join(" · ");
    return { row, parts, view, company, alias, pkgLine };
  });

  return (
    <>
      <div className={q.tableWrap}>
        <table className={q.table}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "15%" }}>Kiralama firması</th>
              <th scope="col" style={{ width: "22%" }}>Araç</th>
              <th scope="col" style={{ width: "9%" }}>Durum</th>
              <th scope="col" className={q.r} style={{ width: "6%" }}>Süre</th>
              <th scope="col" className={q.r} style={{ width: "8%" }}>Yıllık km</th>
              <th scope="col" className={q.r} style={{ width: "5%" }}>Adet</th>
              <th scope="col" className={q.r} style={{ width: "9%" }}>Aylık kira (₺, KDV hariç)</th>
              <th scope="col" className={q.r} style={{ width: "9%" }}>Aylık toplam (₺)</th>
              <th scope="col" className={q.r} style={{ width: "10%" }}>Sözleşme toplamı (₺)</th>
              <th scope="col">Kapsam</th>
            </tr>
          </thead>
          <tbody>
            {items.map(({ row, parts, view, company, alias, pkgLine }) => (
              <tr key={row.key} className={row.is_selected ? q.rowSelected : undefined}>
                <td>
                  <span className={q.stack}>
                    <span className={`${q.strong} ${q.clamp2}`} title={company}>
                      {company}
                    </span>
                    {alias ? <span className={q.sub}>Dosyada: {alias}</span> : null}
                    {row.is_selected ? <span className={q.recommended}>Önerilen</span> : null}
                  </span>
                </td>
                <td>
                  <span className={q.stack}>
                    <span className={q.strong}>{parts.name}</span>
                    {pkgLine ? <span className={q.sub}>{pkgLine}</span> : null}
                  </span>
                </td>
                <td>
                  <span className={q.stack}>
                    <span>{view.conditionText}</span>
                    {view.usedKm !== null ? <span className={q.sub}>{num(view.usedKm)} km</span> : null}
                  </span>
                </td>
                <td className={q.r}>{view.term ? `${view.term} ay` : "—"}</td>
                <td className={q.r}>{num(view.annualKm)}</td>
                <td className={q.r}>{view.count}</td>
                <td className={`${q.r} ${q.bold}`}>{view.monthly !== null ? num(view.monthly) : "Bekleniyor"}</td>
                <td className={q.r}>{num(view.totals.monthlyTotal)}</td>
                <td className={q.r}>{num(view.totals.contractTotal)}</td>
                <td className={q.scope}>{row.note || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={q.cards}>
        {items.map(({ row, parts, view, company, alias, pkgLine }) => (
          <div key={row.key} className={`${q.card} ${row.is_selected ? q.cardSelected : ""}`}>
            <div className={q.cardTop}>
              <span className={q.stack}>
                <span className={q.bold}>{company}</span>
                {alias ? <span className={q.sub}>Dosyada: {alias}</span> : null}
              </span>
              {row.is_selected ? <span className={q.recommended}>Önerilen</span> : null}
            </div>
            <span className={q.stack}>
              <span className={q.strong}>{parts.name}</span>
              {pkgLine ? <span className={q.sub}>{pkgLine}</span> : null}
            </span>
            <span className={q.cardFacts}>
              <span>
                {view.conditionText}
                {view.usedKm !== null ? ` (${num(view.usedKm)} km)` : ""}
              </span>
              <span>{view.term ? `${view.term} ay` : "Süre yok"}</span>
              <span>{view.annualKm !== null ? `Yıllık ${num(view.annualKm)} km` : "Yıllık km yok"}</span>
              <span>{view.count} adet</span>
            </span>
            {row.note ? <span className={q.scope}>{row.note}</span> : null}
            <div className={q.cardMoney}>
              <span className={q.stack}>
                <span className={q.sub}>Aylık kira (KDV hariç)</span>
                <span className={q.big}>{view.monthly !== null ? `${num(view.monthly)} ₺` : "Bekleniyor"}</span>
              </span>
              <span className={q.stackEnd}>
                <span className={q.sub}>Sözleşme toplamı</span>
                <span className={q.bold}>
                  {view.totals.contractTotal !== undefined ? `${num(view.totals.contractTotal)} ₺` : "—"}
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
