"use client";

import { useEffect, useMemo, useRef, useState } from "react";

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

export default function Page() {
  const [items, setItems] = useState<Dealer[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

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
    } catch (e: any) {
      setError(e?.message ?? "Bir hata oluştu");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;

    const update = () => {
      const next = Math.ceil(el.getBoundingClientRect().height);
      setToolbarHeight((prev) => (prev === next ? prev : next));
    };

    update();

    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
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

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const byBrand = (a.brand ?? "").localeCompare(b.brand ?? "", "tr");
      if (byBrand !== 0) return byBrand;
      const byCity = (a.city ?? "").localeCompare(b.city ?? "", "tr");
      if (byCity !== 0) return byCity;
      return (a.dealer_name ?? "").localeCompare(b.dealer_name ?? "", "tr");
    });
  }, [filtered]);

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
      if (!res.ok || !json.ok) throw new Error((json as any)?.error ?? `HTTP ${res.status}`);
      setIsCreateOpen(false);
      await reload();
    } catch (e: any) {
      setCreateError(e?.message ?? "Bir hata oluştu");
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
      if (!res.ok || !json.ok) throw new Error((json as any)?.error ?? `HTTP ${res.status}`);
      setIsEditOpen(false);
      setEditId(null);
      await reload();
    } catch (e: any) {
      setEditError(e?.message ?? "Bir hata oluştu");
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
      if (!res.ok || !json.ok) throw new Error((json as any)?.error ?? `HTTP ${res.status}`);
      await reload();
    } catch (e: any) {
      window.alert(e?.message ?? "Silme sırasında hata oluştu");
    }
  };

  const formDisabled =
    !brand.trim() || !dealerName.trim() || !city.trim() || !contactName.trim() || !digitsOnly(phone);

  const createDisabled = createLoading || formDisabled;
  const editDisabled = editLoading || formDisabled;

  return (
    <main style={{ padding: 16 }}>
      <h1 style={{ marginBottom: 12 }}>
        Bayiler ({(totalCount ?? items.length).toLocaleString("tr-TR")} adet)
      </h1>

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

      <div
        style={{
          marginTop: 10,
          border: "1px solid rgba(0,0,0,0.12)",
          borderRadius: 12,
          background: "var(--surface)",
          overflow: "auto",
          maxHeight: "72vh",
        }}
      >
        <div
          ref={toolbarRef}
          style={{
            position: "sticky",
            top: 0,
            background: "#fff",
            padding: 10,
            zIndex: 5,
            borderBottom: "1px solid rgba(0,0,0,0.08)",
          }}
        >
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ara (marka, bayi adı, şehir, kişi, telefon)"
              style={{ flex: 1, minWidth: 260, padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
            />
            <button
              onClick={() => void reload()}
              style={{ padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, background: "#fff" }}
              disabled={loading}
            >
              Yenile
            </button>
            <button
              onClick={onOpenCreate}
              style={{
                padding: "8px 12px",
                border: "1px solid #0b5fff",
                borderRadius: 6,
                background: "#0b5fff",
                color: "#fff",
              }}
            >
              Bayi Ekle
            </button>
          </div>
          {loading && <div style={{ marginTop: 8, fontSize: 12 }}>Yükleniyor…</div>}
          {error && <div style={{ marginTop: 8, fontSize: 12, color: "crimson" }}>Hata: {error}</div>}
          {brandsLoading && (
            <div style={{ marginTop: 6, fontSize: 12, color: "#666" }}>Marka listesi yükleniyor…</div>
          )}
        </div>

      {isCreateOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 50,
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsCreateOpen(false);
          }}
        >
          <div style={{ width: "100%", maxWidth: 520, background: "#fff", borderRadius: 10, padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Bayi Ekle</h2>
              <button
                onClick={() => setIsCreateOpen(false)}
                style={{ padding: "6px 10px", border: "1px solid #ddd", borderRadius: 6, background: "#fff" }}
              >
                Kapat
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 12 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>Marka</span>
                <input
                  value={brand}
                  onChange={(e) => setBrand(e.target.value.toUpperCase())}
                  list="dealer-brand-suggestions"
                  placeholder="Örn. CITROEN"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>Şehir</span>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  list="dealer-city-suggestions"
                  placeholder="Örn. İstanbul"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                <span style={{ fontSize: 12, color: "#444" }}>Bayi Adı</span>
                <input
                  value={dealerName}
                  onChange={(e) => setDealerName(e.target.value)}
                  placeholder="Örn. Bayi A"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>İlgili Kişi</span>
                <input
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Örn. Yetkili 1"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>Telefon</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(formatTrPhone(e.target.value))}
                  inputMode="tel"
                  placeholder="0500 000 00 00"
                  maxLength={15}
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
            </div>

            {createError && <div style={{ marginTop: 10, fontSize: 12, color: "crimson" }}>Hata: {createError}</div>}

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
              <button
                onClick={() => setIsCreateOpen(false)}
                style={{ padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, background: "#fff" }}
              >
                Vazgeç
              </button>
              <button
                onClick={() => void onCreate()}
                disabled={createDisabled}
                style={{
                  padding: "8px 12px",
                  border: "1px solid #0b5fff",
                  borderRadius: 6,
                  background: createDisabled ? "#98b8ff" : "#0b5fff",
                  color: "#fff",
                }}
              >
                {createLoading ? "Kaydediliyor…" : "Kaydet"}
              </button>
            </div>
          </div>
        </div>
      )}

      {isEditOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 50,
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setIsEditOpen(false);
              setEditId(null);
            }
          }}
        >
          <div style={{ width: "100%", maxWidth: 520, background: "#fff", borderRadius: 10, padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Bayi Düzenle</h2>
              <button
                onClick={() => {
                  setIsEditOpen(false);
                  setEditId(null);
                }}
                style={{ padding: "6px 10px", border: "1px solid #ddd", borderRadius: 6, background: "#fff" }}
              >
                Kapat
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 12 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>Marka</span>
                <input
                  value={brand}
                  onChange={(e) => setBrand(e.target.value.toUpperCase())}
                  list="dealer-brand-suggestions"
                  placeholder="Örn. CITROEN"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>Şehir</span>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  list="dealer-city-suggestions"
                  placeholder="Örn. İstanbul"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                <span style={{ fontSize: 12, color: "#444" }}>Bayi Adı</span>
                <input
                  value={dealerName}
                  onChange={(e) => setDealerName(e.target.value)}
                  placeholder="Örn. Bayi A"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>İlgili Kişi</span>
                <input
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Örn. Yetkili 1"
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#444" }}>Telefon</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(formatTrPhone(e.target.value))}
                  inputMode="tel"
                  placeholder="0500 000 00 00"
                  maxLength={15}
                  style={{ padding: 8, border: "1px solid #ddd", borderRadius: 6 }}
                />
              </label>
            </div>

            {editError && <div style={{ marginTop: 10, fontSize: 12, color: "crimson" }}>Hata: {editError}</div>}

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
              <button
                onClick={() => {
                  setIsEditOpen(false);
                  setEditId(null);
                }}
                style={{ padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, background: "#fff" }}
              >
                Vazgeç
              </button>
              <button
                onClick={() => void onUpdate()}
                disabled={editDisabled}
                style={{
                  padding: "8px 12px",
                  border: "1px solid #0b5fff",
                  borderRadius: 6,
                  background: editDisabled ? "#98b8ff" : "#0b5fff",
                  color: "#fff",
                }}
              >
                {editLoading ? "Kaydediliyor…" : "Kaydet"}
              </button>
            </div>
          </div>
        </div>
      )}

        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              {[
                { key: "brand", label: "Marka" },
                { key: "dealer_name", label: "Bayi Adı" },
                { key: "city", label: "Şehir" },
                { key: "contact_name", label: "İlgili Kişi" },
                { key: "phone", label: "Telefon" },
                { key: "actions", label: "İşlemler" },
              ].map((c) => (
                <th
                  key={c.key}
                  style={{
                    textAlign: "left",
                    position: "sticky",
                    top: toolbarHeight,
                    background: "#fff",
                    borderBottom: "1px solid #eee",
                    padding: 8,
                    fontSize: 12,
                    zIndex: 4,
                    whiteSpace: "nowrap",
                  }}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.id}>
                <td style={{ borderBottom: "1px solid #f1f1f1", padding: 8, fontSize: 13 }}>{row.brand}</td>
                <td style={{ borderBottom: "1px solid #f1f1f1", padding: 8, fontSize: 13 }}>{row.dealer_name}</td>
                <td style={{ borderBottom: "1px solid #f1f1f1", padding: 8, fontSize: 13 }}>{row.city}</td>
                <td style={{ borderBottom: "1px solid #f1f1f1", padding: 8, fontSize: 13 }}>{row.contact_name}</td>
                <td style={{ borderBottom: "1px solid #f1f1f1", padding: 8, fontSize: 13 }}>{row.phone}</td>
                <td style={{ borderBottom: "1px solid #f1f1f1", padding: 8, fontSize: 13, whiteSpace: "nowrap" }}>
                  <button
                    onClick={() => onOpenEdit(row)}
                    style={{ padding: "6px 10px", border: "1px solid #ddd", borderRadius: 6, background: "#fff" }}
                  >
                    Düzenle
                  </button>
                  <button
                    onClick={() => void onDelete(row)}
                    style={{
                      marginLeft: 8,
                      padding: "6px 10px",
                      border: "1px solid #ffb4b4",
                      borderRadius: 6,
                      background: "#fff",
                      color: "#b00020",
                    }}
                  >
                    Sil
                  </button>
                </td>
              </tr>
            ))}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={6} style={{ padding: 12, fontSize: 13, color: "#666" }}>
                  Kayıt bulunamadı.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}

