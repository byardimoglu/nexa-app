"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import BrandLogo from "@/app/_components/BrandLogo";
import ui from "@/app/_components/panelUi.module.css";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";

import s from "./dealers.module.css";

type Dealer = {
  id: string;
  brand: string;
  dealer_name: string;
  city: string;
  contact_name: string;
  phone: string;
  created_at: string;
};

type ApiListResponse = {
  ok: true;
  count: number;
  total: number;
  data: Dealer[];
  latencyMs: number;
};

type ApiErrorResponse = {
  ok: false;
  error: string;
  latencyMs: number;
};

type ApiCreateResponse =
  | { ok: true; data: Dealer; latencyMs: number }
  | { ok: false; error: string; latencyMs: number };

type ApiUpdateResponse = ApiCreateResponse;

type ApiDeleteResponse =
  | { ok: true; latencyMs: number }
  | { ok: false; error: string; latencyMs: number };

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTrPhone(value: string): string {
  let digits = digitsOnly(value);
  if (digits.length === 10 && digits.startsWith("5")) digits = `0${digits}`;

  // 0XXX XXX XX XX
  if (digits.length >= 1) {
    const parts: string[] = [];
    parts.push(digits.slice(0, 1));
    if (digits.length > 1) parts.push(digits.slice(1, 4));
    if (digits.length > 4) parts.push(digits.slice(4, 7));
    if (digits.length > 7) parts.push(digits.slice(7, 9));
    if (digits.length > 9) parts.push(digits.slice(9, 11));
    return parts.filter(Boolean).join(" ").trim();
  }

  return "";
}

/** Yalnızca gösterim: 05XX XXX XX XX. Kayıttaki değer ve düzenleme alanı değişmez. */
function displayPhone(value: string | null | undefined): string {
  const d = digitsOnly(value ?? "");
  if (d.length === 11 && d.startsWith("0")) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  if (d.length === 10 && !d.startsWith("0")) return displayPhone(`0${d}`);
  return (value ?? "").trim();
}

const TR_CITIES = [
  "Adana",
  "Adıyaman",
  "Afyonkarahisar",
  "Ağrı",
  "Amasya",
  "Ankara",
  "Antalya",
  "Artvin",
  "Aydın",
  "Balıkesir",
  "Bilecik",
  "Bingöl",
  "Bitlis",
  "Bolu",
  "Burdur",
  "Bursa",
  "Çanakkale",
  "Çankırı",
  "Çorum",
  "Denizli",
  "Diyarbakır",
  "Edirne",
  "Elazığ",
  "Erzincan",
  "Erzurum",
  "Eskişehir",
  "Gaziantep",
  "Giresun",
  "Gümüşhane",
  "Hakkâri",
  "Hatay",
  "Isparta",
  "Mersin",
  "İstanbul",
  "İzmir",
  "Kars",
  "Kastamonu",
  "Kayseri",
  "Kırklareli",
  "Kırşehir",
  "Kocaeli",
  "Konya",
  "Kütahya",
  "Malatya",
  "Manisa",
  "Kahramanmaraş",
  "Mardin",
  "Muğla",
  "Muş",
  "Nevşehir",
  "Niğde",
  "Ordu",
  "Rize",
  "Sakarya",
  "Samsun",
  "Siirt",
  "Sinop",
  "Sivas",
  "Tekirdağ",
  "Tokat",
  "Trabzon",
  "Tunceli",
  "Şanlıurfa",
  "Uşak",
  "Van",
  "Yozgat",
  "Zonguldak",
  "Aksaray",
  "Bayburt",
  "Karaman",
  "Kırıkkale",
  "Batman",
  "Şırnak",
  "Bartın",
  "Ardahan",
  "Iğdır",
  "Yalova",
  "Karabük",
  "Kilis",
  "Osmaniye",
  "Düzce",
];

function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === "object" && "message" in e && typeof (e as { message: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return fallback;
}

function BrandMark({ brand, large }: { brand: string; large?: boolean }) {
  const size = large ? 36 : 26;
  if (getBrandLogoSrc(brand)) return <BrandLogo brand={brand} size={size} borderRadius={99} />;
  const initials = (brand || "?")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toLocaleUpperCase("tr-TR");
  return (
    <span aria-hidden="true" className={`${s.mark} ${large ? s.markLg : ""}`}>
      {initials}
    </span>
  );
}

type DealerFormProps = {
  title: string;
  titleId: string;
  brand: string;
  setBrand: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  dealerName: string;
  setDealerName: (v: string) => void;
  contactName: string;
  setContactName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  brandsLoading: boolean;
  error: string | null;
  saving: boolean;
  submitDisabled: boolean;
  onSubmit: () => void;
  onClose: () => void;
};

/** Bayi ekleme / düzenleme penceresi: masaüstünde ortada, mobilde alttan açılır. */
function DealerFormSheet(p: DealerFormProps) {
  const firstRef = useRef<HTMLInputElement | null>(null);
  const { onClose } = p;
  // Kapatma işlevi her çizimde yeniden oluşuyor; odak yalnızca açılışta verilsin diye ref'te tutulur.
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className={ui.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className={`${ui.sheet} ${s.formSheet}`} role="dialog" aria-modal="true" aria-labelledby={p.titleId}>
        <span className={ui.grabber} aria-hidden="true" />
        <div className={ui.sheetHead}>
          <h2 id={p.titleId} className={ui.h2}>
            {p.title}
          </h2>
          <button type="button" className={ui.closeBtn} onClick={onClose}>
            Kapat
          </button>
        </div>

        <div className={ui.form}>
          <label className={ui.fieldLabel}>
            Marka
            <input
              ref={firstRef}
              className={ui.input}
              value={p.brand}
              onChange={(e) => p.setBrand(e.target.value.toUpperCase())}
              list="dealer-brand-suggestions"
              placeholder="Örn. CITROEN"
              autoComplete="off"
            />
          </label>
          <label className={ui.fieldLabel}>
            Şehir
            <input
              className={ui.input}
              value={p.city}
              onChange={(e) => p.setCity(e.target.value)}
              list="dealer-city-suggestions"
              placeholder="Örn. İstanbul"
              autoComplete="off"
            />
          </label>
          <label className={`${ui.fieldLabel} ${s.formWide}`}>
            Bayi adı
            <input
              className={ui.input}
              value={p.dealerName}
              onChange={(e) => p.setDealerName(e.target.value)}
              placeholder="Örn. Bayi A"
            />
          </label>
          <label className={ui.fieldLabel}>
            İlgili kişi
            <input
              className={ui.input}
              value={p.contactName}
              onChange={(e) => p.setContactName(e.target.value)}
              placeholder="Örn. Yetkili 1"
            />
          </label>
          <label className={ui.fieldLabel}>
            Telefon
            <input
              className={ui.input}
              value={p.phone}
              onChange={(e) => p.setPhone(formatTrPhone(e.target.value))}
              inputMode="tel"
              placeholder="0500 000 00 00"
              maxLength={15}
            />
          </label>
        </div>

        <p className={ui.note}>
          Marka büyük harfle kaydedilir; listede olmayan marka da yazılabilir.
          {p.brandsLoading ? " Marka önerileri yükleniyor…" : ""}
        </p>

        {p.error ? (
          <p className={ui.errorText} role="alert">
            Hata: {p.error}
          </p>
        ) : null}

        <div className={s.sheetFoot}>
          <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={p.onSubmit} disabled={p.submitDisabled}>
            {p.saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </section>
    </div>
  );
}

export default function Page() {
  const [items, setItems] = useState<Dealer[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [brandOptions, setBrandOptions] = useState<string[]>([]);
  const [brandsLoading, setBrandsLoading] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [brand, setBrand] = useState("");
  const [dealerName, setDealerName] = useState("");
  const [city, setCity] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dealers?limit=1000", { cache: "no-store" });
      const json = (await res.json()) as ApiListResponse | ApiErrorResponse;
      if (!res.ok || !json?.ok) throw new Error((json as ApiErrorResponse)?.error ?? `HTTP ${res.status}`);
      setItems(json.data ?? []);
      setTotalCount((json as ApiListResponse).total ?? null);

      // Merge dealer brands into options.
      const fromDealers = (json.data ?? [])
        .map((d) => (d.brand ?? "").trim())
        .filter(Boolean)
        .map((b) => b.toUpperCase());
      setBrandOptions((prev) => {
        const merged = new Set([...(prev ?? []), ...fromDealers]);
        return Array.from(merged).sort((a, b) => a.localeCompare(b, "tr"));
      });
    } catch (e) {
      setError(errorMessage(e, "Bir hata oluştu"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();

    // Fetch ALL vehicle brands (paged) so brand dropdown shows everything.
    void (async () => {
      setBrandsLoading(true);
      try {
        const brands = new Set<string>();
        let nextOffset: number | null = 0;
        let guard = 0;

        while (nextOffset !== null) {
          guard += 1;
          if (guard > 200) break; // safety

          const res = await fetch(`/api/vehicles?limit=500&offset=${nextOffset}`, { cache: "no-store" });
          const json = (await res.json().catch(() => null)) as
            | {
                ok: true;
                data: Array<{ brand?: string | null }>;
                nextOffset: number | null;
              }
            | { ok: false; error: string }
            | null;

          if (!json || json.ok === false) break;

          for (const v of json.data ?? []) {
            const b = (v.brand ?? "").trim();
            if (b) brands.add(b.toUpperCase());
          }

          nextOffset = json.nextOffset ?? null;
        }

        setBrandOptions((prev) => {
          const merged = new Set([...(prev ?? []), ...Array.from(brands)]);
          return Array.from(merged).sort((a, b) => a.localeCompare(b, "tr"));
        });
      } catch {
        // ignore
      } finally {
        setBrandsLoading(false);
      }
    })();
  }, []);

  /** Arama kutusu: marka, bayi adı, şehir, kişi ve telefonda arar (önceki davranış). */
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((d) => {
      const hay = [d.brand, d.dealer_name, d.city, d.contact_name, d.phone]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, query]);

  /** Marka çipleri ve şehir seçimi yalnızca yüklenmiş listeyi süzer. */
  const brandChips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of searched) {
      if (cityFilter && d.city !== cityFilter) continue;
      const b = (d.brand ?? "").trim();
      if (b) counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    // Seçili marka, sayısı sıfıra düşse de görünür kalsın.
    if (brandFilter && !counts.has(brandFilter)) counts.set(brandFilter, 0);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [searched, cityFilter, brandFilter]);

  const cityOptions = useMemo(
    () =>
      [...new Set(items.map((d) => (d.city ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")),
    [items],
  );

  const filtered = useMemo(
    () => searched.filter((d) => (!brandFilter || d.brand === brandFilter) && (!cityFilter || d.city === cityFilter)),
    [searched, brandFilter, cityFilter],
  );

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const byBrand = (a.brand ?? "").localeCompare(b.brand ?? "", "tr");
      if (byBrand !== 0) return byBrand;
      const byCity = (a.city ?? "").localeCompare(b.city ?? "", "tr");
      if (byCity !== 0) return byCity;
      return (a.dealer_name ?? "").localeCompare(b.dealer_name ?? "", "tr");
    });
  }, [filtered]);

  const brandCount = useMemo(() => new Set(items.map((d) => d.brand).filter(Boolean)).size, [items]);
  const total = totalCount ?? items.length;
  const anyFilter = Boolean(query.trim() || brandFilter || cityFilter);

  const resetForm = () => {
    setBrand("");
    setDealerName("");
    setCity("");
    setContactName("");
    setPhone("");
  };

  const onOpenCreate = () => {
    setCreateError(null);
    resetForm();
    setIsCreateOpen(true);
  };

  const onCreate = async () => {
    setCreateLoading(true);
    setCreateError(null);
    try {
      const payload = {
        brand: brand.trim().toUpperCase(),
        dealer_name: dealerName.trim(),
        city: city.trim(),
        contact_name: contactName.trim(),
        phone: digitsOnly(phone),
      };
      const res = await fetch("/api/dealers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as ApiCreateResponse;
      if (!res.ok || !json.ok) throw new Error((json as ApiErrorResponse)?.error ?? `HTTP ${res.status}`);
      setIsCreateOpen(false);
      await reload();
    } catch (e) {
      setCreateError(errorMessage(e, "Bir hata oluştu"));
    } finally {
      setCreateLoading(false);
    }
  };

  const onOpenEdit = (dealer: Dealer) => {
    setEditError(null);
    setEditId(dealer.id);
    setBrand(dealer.brand ?? "");
    setDealerName(dealer.dealer_name ?? "");
    setCity(dealer.city ?? "");
    setContactName(dealer.contact_name ?? "");
    setPhone(formatTrPhone(dealer.phone ?? ""));
    setIsEditOpen(true);
  };

  const onUpdate = async () => {
    if (!editId) return;
    setEditLoading(true);
    setEditError(null);
    try {
      const payload = {
        brand: brand.trim().toUpperCase(),
        dealer_name: dealerName.trim(),
        city: city.trim(),
        contact_name: contactName.trim(),
        phone: digitsOnly(phone),
      };
      const res = await fetch(`/api/dealers/${editId}` as string, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as ApiUpdateResponse;
      if (!res.ok || !json.ok) throw new Error((json as ApiErrorResponse)?.error ?? `HTTP ${res.status}`);
      setIsEditOpen(false);
      setEditId(null);
      await reload();
    } catch (e) {
      setEditError(errorMessage(e, "Bir hata oluştu"));
    } finally {
      setEditLoading(false);
    }
  };

  const onDelete = async (dealer: Dealer) => {
    const ok = window.confirm(`Bayi silinsin mi?\n\n${dealer.brand} - ${dealer.dealer_name}`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/dealers/${dealer.id}` as string, { method: "DELETE" });
      const json = (await res.json()) as ApiDeleteResponse;
      if (!res.ok || !json.ok) throw new Error((json as ApiErrorResponse)?.error ?? `HTTP ${res.status}`);
      await reload();
    } catch (e) {
      window.alert(errorMessage(e, "Silme sırasında hata oluştu"));
    }
  };

  const closeCreate = () => setIsCreateOpen(false);
  const closeEdit = () => {
    setIsEditOpen(false);
    setEditId(null);
  };

  const formDisabled =
    !brand.trim() || !dealerName.trim() || !city.trim() || !contactName.trim() || !digitsOnly(phone);

  const createDisabled = createLoading || formDisabled;
  const editDisabled = editLoading || formDisabled;

  const formFields = {
    brand,
    setBrand,
    city,
    setCity,
    dealerName,
    setDealerName,
    contactName,
    setContactName,
    phone,
    setPhone,
    brandsLoading,
  };

  const emptyText = items.length ? "Bu filtrelerle bayi bulunamadı." : "Kayıt bulunamadı.";

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>Bayiler</h1>
          <span className={ui.meta}>
            {items.length || totalCount != null
              ? `${total.toLocaleString("tr-TR")} bayi · ${brandCount} marka · ${cityOptions.length} şehir`
              : loading
                ? "Yükleniyor…"
                : "Bayi ağı ve iletişim bilgileri"}
          </span>
        </div>
        <div className={ui.actions}>
          <button
            type="button"
            className={`${ui.btn} ${ui.btnSecondary} ${ui.iconBtn}`}
            onClick={() => void reload()}
            disabled={loading}
            aria-label="Listeyi yenile"
            title="Listeyi yenile"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 11a8 8 0 1 0-2.3 5.7" />
              <path d="M20 4v7h-7" />
            </svg>
          </button>
          <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={onOpenCreate}>
            Bayi ekle
          </button>
        </div>
      </div>

      <datalist id="dealer-brand-suggestions">
        {brandOptions.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <datalist id="dealer-city-suggestions">
        {TR_CITIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {error ? (
        <div className={ui.warnBox} role="alert">
          <strong>Bayiler yüklenemedi.</strong> {error}
        </div>
      ) : null}

      <div className={s.filters}>
        <label className={ui.search}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={ui.muted}>
            <circle cx="8" cy="8" r="5.5" />
            <path d="M12.5 12.5L16 16" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Bayi, şehir, kişi, telefon ara"
            aria-label="Bayilerde ara"
          />
        </label>
        <label className={s.inlineField}>
          Şehir
          <select
            className={ui.select}
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            disabled={!cityOptions.length}
          >
            <option value="">Tüm şehirler</option>
            {cityOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      {brandChips.length ? (
        <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Marka">
          <button type="button" className={ui.chip} aria-pressed={brandFilter === ""} onClick={() => setBrandFilter("")}>
            Tümü
          </button>
          {brandChips.map(([b, n]) => (
            <button
              key={b}
              type="button"
              className={ui.chip}
              aria-pressed={brandFilter === b}
              onClick={() => setBrandFilter(brandFilter === b ? "" : b)}
            >
              {b}
              <span className={s.chipCount}>{n}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className={ui.countLine}>
        <span>
          {loading && !items.length
            ? "Bayiler yükleniyor…"
            : `${filtered.length.toLocaleString("tr-TR")} bayi${anyFilter ? ` (toplam ${items.length.toLocaleString("tr-TR")})` : ""}`}
        </span>
        {anyFilter ? (
          <button
            type="button"
            className={ui.linkBtn}
            onClick={() => {
              setQuery("");
              setBrandFilter("");
              setCityFilter("");
            }}
          >
            Filtreleri temizle
          </button>
        ) : null}
        {loading && items.length ? <span>Yenileniyor…</span> : null}
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.tableFluid}>
          <thead>
            <tr>
              <th scope="col">Marka</th>
              <th scope="col">Bayi</th>
              <th scope="col">Şehir</th>
              <th scope="col">İlgili kişi</th>
              <th scope="col">Telefon</th>
              <th scope="col" className={ui.right}>
                İşlemler
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.id}>
                <td>
                  <span className={s.brandCell}>
                    <BrandMark brand={row.brand} />
                    {row.brand}
                  </span>
                </td>
                <td>{row.dealer_name}</td>
                <td className={ui.text2}>{row.city}</td>
                <td>{row.contact_name}</td>
                <td className={s.phone}>{displayPhone(row.phone)}</td>
                <td>
                  <div className={s.rowActions}>
                    <button
                      type="button"
                      className={s.smallBtn}
                      onClick={() => onOpenEdit(row)}
                      aria-label={`${row.dealer_name} bayisini düzenle`}
                    >
                      Düzenle
                    </button>
                    <button
                      type="button"
                      className={`${s.smallBtn} ${s.smallDanger}`}
                      onClick={() => void onDelete(row)}
                      aria-label={`${row.dealer_name} bayisini sil`}
                    >
                      Sil
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!loading && filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className={ui.muted}>
                  {emptyText}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className={ui.cardList}>
        {sorted.map((row) => (
          <div key={row.id} className={s.dCard}>
            <div className={s.dTop}>
              <BrandMark brand={row.brand} large />
              <div className={ui.cellStack}>
                <span className={s.dName}>{row.dealer_name}</span>
                <span className={ui.sub}>
                  {[row.brand, row.city].filter(Boolean).join(" · ")}
                </span>
              </div>
            </div>
            <div className={s.contact}>
              <span>{row.contact_name}</span>
              {row.phone ? (
                <a className={s.telLink} href={`tel:${digitsOnly(row.phone)}`}>
                  {displayPhone(row.phone)}
                </a>
              ) : null}
            </div>
            <div className={s.cardActions}>
              <button type="button" className={s.smallBtn} onClick={() => onOpenEdit(row)}>
                Düzenle
              </button>
              <button type="button" className={`${s.smallBtn} ${s.smallDanger}`} onClick={() => void onDelete(row)}>
                Sil
              </button>
            </div>
          </div>
        ))}
        {!loading && filtered.length === 0 ? <div className={ui.empty}>{emptyText}</div> : null}
      </div>

      {isCreateOpen ? (
        <DealerFormSheet
          title="Bayi ekle"
          titleId="dealer-create-title"
          {...formFields}
          error={createError}
          saving={createLoading}
          submitDisabled={createDisabled}
          onSubmit={() => void onCreate()}
          onClose={closeCreate}
        />
      ) : null}

      {isEditOpen ? (
        <DealerFormSheet
          title="Bayi düzenle"
          titleId="dealer-edit-title"
          {...formFields}
          error={editError}
          saving={editLoading}
          submitDisabled={editDisabled}
          onSubmit={() => void onUpdate()}
          onClose={closeEdit}
        />
      ) : null}
    </main>
  );
}
