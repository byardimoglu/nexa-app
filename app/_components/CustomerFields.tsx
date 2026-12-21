"use client";

import ui from "@/app/_components/panelUi.module.css";
import {
  TURKEY_CITIES,
  formatTRPhone,
  toTitleTRInput,
  toUpperTR,
  type CustomerForm,
  type CustomerType,
} from "@/lib/customers/form";

import styles from "./customerFields.module.css";

/**
 * Müşteri ekleme ve düzenleme formunun alanları (müşteriler sayfası ve arama
 * penceresindeki hızlı kayıt). Girdi dönüşümleri (büyük harf, telefon biçimi) burada yapılır.
 */
export default function CustomerFields({
  type,
  value,
  onChange,
  disabled = false,
}: {
  type: CustomerType;
  value: CustomerForm;
  onChange: (patch: Partial<CustomerForm>) => void;
  disabled?: boolean;
}) {
  const input = `${ui.input} ${styles.control}`;
  return (
    <fieldset className={`${ui.form} ${styles.formGrid} ${styles.fieldset}`} disabled={disabled}>
      {type === "corporate" ? (
        <>
          <label className={`${ui.fieldLabel} ${ui.formWide}`}>
            Firma unvanı
            <input
              className={input}
              value={value.company_name}
              onChange={(e) => onChange({ company_name: toUpperTR(e.target.value) })}
              autoComplete="organization"
            />
          </label>
          <label className={ui.fieldLabel}>
            Yetkili ad
            <input
              className={input}
              value={value.first_name}
              onChange={(e) => onChange({ first_name: toUpperTR(e.target.value) })}
            />
          </label>
          <label className={ui.fieldLabel}>
            Yetkili soyad
            <input
              className={input}
              value={value.last_name}
              onChange={(e) => onChange({ last_name: toUpperTR(e.target.value) })}
            />
          </label>
          <label className={ui.fieldLabel}>
            Vergi dairesi
            <input
              className={input}
              value={value.tax_office}
              onChange={(e) => onChange({ tax_office: toUpperTR(e.target.value) })}
            />
          </label>
          <label className={ui.fieldLabel}>
            Vergi numarası
            <input
              className={input}
              inputMode="numeric"
              value={value.tax_number}
              onChange={(e) => onChange({ tax_number: e.target.value })}
            />
          </label>
        </>
      ) : (
        <>
          <label className={ui.fieldLabel}>
            Ad
            <input
              className={input}
              value={value.first_name}
              onChange={(e) => onChange({ first_name: toUpperTR(e.target.value) })}
            />
          </label>
          <label className={ui.fieldLabel}>
            Soyad
            <input
              className={input}
              value={value.last_name}
              onChange={(e) => onChange({ last_name: toUpperTR(e.target.value) })}
            />
          </label>
          <label className={ui.fieldLabel}>
            TCKN (11 hane)
            <input
              className={input}
              inputMode="numeric"
              value={value.tckn}
              onChange={(e) => onChange({ tckn: e.target.value })}
            />
          </label>
        </>
      )}

      <label className={ui.fieldLabel}>
        Telefon
        <input
          className={input}
          inputMode="numeric"
          value={value.phone}
          onChange={(e) => onChange({ phone: formatTRPhone(e.target.value) })}
          autoComplete="tel"
        />
      </label>
      <label className={ui.fieldLabel}>
        E-posta
        <input
          className={input}
          inputMode="email"
          value={value.email}
          onChange={(e) => onChange({ email: e.target.value })}
          autoComplete="email"
        />
      </label>
      <label className={`${ui.fieldLabel} ${ui.formWide}`}>
        Adres
        <textarea
          className={ui.textarea}
          value={value.address}
          onChange={(e) => onChange({ address: toUpperTR(e.target.value) })}
          rows={3}
        />
      </label>
      <label className={ui.fieldLabel}>
        İlçe
        <input
          className={input}
          value={value.district}
          onChange={(e) => onChange({ district: toTitleTRInput(e.target.value) })}
        />
      </label>
      <label className={ui.fieldLabel}>
        İl
        <select
          className={`${ui.select} ${styles.control}`}
          value={value.city}
          onChange={(e) => onChange({ city: e.target.value })}
        >
          <option value="">Seçiniz…</option>
          {TURKEY_CITIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}
