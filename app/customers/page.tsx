"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type CustomerType = "individual" | "corporate";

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

const TURKEY_CITIES = [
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
] as const;

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function toUpperTR(value: string): string {
  return value.toLocaleUpperCase("tr-TR");
}

function toTitleTR(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";

  const lower = trimmed.toLocaleLowerCase("tr-TR");
  const words = lower.split(" ");

  return words
    .map((word) =>
      word
        .split("-")
        .map((part) => {
          if (!part) return part;
          return part.slice(0, 1).toLocaleUpperCase("tr-TR") + part.slice(1);
        })
        .join("-")
    )
    .join(" ");
}

function formatTRPhone(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";

  let d = digits;

  // Accept +90 or 90XXXXXXXXXX and normalize to 0XXXXXXXXXX
  if (d.startsWith("90") && d.length >= 12) {
    d = `0${d.slice(2)}`;
  }

  // If user entered 10 digits without leading 0, add 0 once length is sufficient.
  if (!d.startsWith("0") && d.length >= 10) {
    d = `0${d}`;
  }

  d = d.slice(0, 11);

  // If still not in 0XXXXXXXXXX form (partial), keep raw digits.
  if (!d.startsWith("0")) return d;

  const groups = [1, 3, 3, 2, 2];
  const out: string[] = [];
  let idx = 0;
  for (const g of groups) {
    if (idx >= d.length) break;
    out.push(d.slice(idx, idx + g));
    idx += g;
  }
  return out.join(" ");
}

function formatDate(value: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

function typeLabel(value: CustomerType): string {
  return value === "corporate" ? "Ticari" : "Bireysel";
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

function truncateWords(text: string, maxWords: number): string {
  const raw = text.trim();
  if (!raw) return "-";

  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return raw;
  return `${words.slice(0, maxWords).join(" ")}…`;
}

function identifierLabel(c: CustomerRow): string {
  return c.type === "corporate" ? c.tax_number ?? "-" : c.tckn ?? "-";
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

export default function Page() {
  const initialCreateHandledRef = useRef(false);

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
  const [editForm, setEditForm] = useState({
    first_name: "",
    last_name: "",
    company_name: "",
    tckn: "",
    tax_office: "",
    tax_number: "",
    phone: "",
    email: "",
    address: "",
    district: "",
    city: "",
  });
  const [editState, setEditState] = useState<
    | { status: "idle" }
    | { status: "saving" }
    | { status: "error"; message: string }
    | { status: "saved" }
  >({ status: "idle" });

  const [createOpen, setCreateOpen] = useState(false);
  const [createType, setCreateType] = useState<CustomerType>("individual");
  const [search, setSearch] = useState("");

  const listToolbarRef = useRef<HTMLDivElement | null>(null);
  const [listToolbarHeight, setListToolbarHeight] = useState(0);
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    company_name: "",
    tckn: "",
    tax_office: "",
    tax_number: "",
    phone: "",
    email: "",
    address: "",
    district: "",
    city: "",
  });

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
    const typeParam = (sp.get("type") ?? "").trim() as CustomerType | "";

    const qDigits = digitsOnly(q);
    const tokens = q
      .split(/\s+/g)
      .map((t) => t.trim())
      .filter(Boolean);

    let inferredType: CustomerType = "individual";
    if (typeParam === "individual" || typeParam === "corporate") {
      inferredType = typeParam;
    } else if (qDigits.length === 11) {
      inferredType = "individual";
    } else if (qDigits.length >= 10) {
      inferredType = "corporate";
    } else if (tokens.length >= 2) {
      inferredType = "individual";
    } else {
      inferredType = "corporate";
    }

    setCreateType(inferredType);
    setCreateOpen(true);

    setForm((prev) => {
      if (!q) return prev;
      if (inferredType === "individual") {
        const first_name = tokens[0] ?? "";
        const last_name = tokens.slice(1).join(" ");
        return {
          ...prev,
          first_name: first_name ? toUpperTR(first_name) : prev.first_name,
          last_name: last_name ? toUpperTR(last_name) : prev.last_name,
          tckn: qDigits.length === 11 ? qDigits : prev.tckn,
        };
      }

      return {
        ...prev,
        company_name: qDigits ? prev.company_name : (q ? toUpperTR(q) : prev.company_name),
        tax_number: qDigits.length >= 10 ? qDigits : prev.tax_number,
      };
    });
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

  useEffect(() => {
    if (listState.status !== "success") {
      setListToolbarHeight(0);
      return;
    }

    const el = listToolbarRef.current;
    if (!el) return;

    const update = () => setListToolbarHeight(el.getBoundingClientRect().height);
    const raf = requestAnimationFrame(() => update());

    if (typeof ResizeObserver === "undefined") {
      return () => cancelAnimationFrame(raf);
    }

    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [listState.status]);

  const missingFields = useMemo(() => {
    const missing: string[] = [];

    if (!form.phone.trim()) missing.push("Telefon");
    if (!form.email.trim()) missing.push("E-posta");
    if (!form.address.trim()) missing.push("Adres");
    if (!form.district.trim()) missing.push("İlçe");
    if (!form.city.trim()) missing.push("İl");

    if (!form.first_name.trim()) missing.push(createType === "corporate" ? "Yetkili Ad" : "Ad");
    if (!form.last_name.trim()) missing.push(createType === "corporate" ? "Yetkili Soyad" : "Soyad");

    if (createType === "individual") {
      if (digitsOnly(form.tckn).length !== 11) missing.push("TCKN (11 hane)");
    } else {
      if (!form.company_name.trim()) missing.push("Firma Ünvanı");
      if (!form.tax_office.trim()) missing.push("Vergi Dairesi");
      if (digitsOnly(form.tax_number).length < 10) missing.push("Vergi Numarası (en az 10 hane)");
    }

    return missing;
  }, [form, createType]);

  const canSubmit = missingFields.length === 0;

  async function onCreateSubmit() {
    setCreateState({ status: "saving" });
    try {
      const normalized = {
        ...form,
        first_name: toUpperTR(form.first_name),
        last_name: toUpperTR(form.last_name),
        company_name: toUpperTR(form.company_name),
        tax_office: toUpperTR(form.tax_office),
        phone: formatTRPhone(form.phone),
        address: toUpperTR(form.address),
        district: toTitleTR(form.district),
      };

      const combinedAddress = [
        normalized.address.trim(),
        normalized.district.trim(),
        normalized.city.trim(),
      ]
        .filter(Boolean)
        .join("\n");

      const payload = {
        type: createType,
        first_name: normalized.first_name.trim(),
        last_name: normalized.last_name.trim(),
        company_name: createType === "corporate" ? normalized.company_name.trim() : undefined,
        tckn: createType === "individual" ? digitsOnly(normalized.tckn) : undefined,
        tax_office: createType === "corporate" ? normalized.tax_office.trim() : undefined,
        tax_number: createType === "corporate" ? digitsOnly(normalized.tax_number) : undefined,
        phone: normalized.phone.trim(),
        email: normalized.email.trim(),
        address: combinedAddress,
      };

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
      setForm({
        first_name: "",
        last_name: "",
        company_name: "",
        tckn: "",
        tax_office: "",
        tax_number: "",
        phone: "",
        email: "",
        address: "",
        district: "",
        city: "",
      });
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

  const editMissingFields = useMemo(() => {
    const missing: string[] = [];
    if (detailState.status !== "success") return missing;

    if (!editForm.phone.trim()) missing.push("Telefon");
    if (!editForm.email.trim()) missing.push("E-posta");
    if (!editForm.address.trim()) missing.push("Adres");
    if (!editForm.district.trim()) missing.push("İlçe");
    if (!editForm.city.trim()) missing.push("İl");

    const type = detailState.data.type;
    if (!editForm.first_name.trim()) missing.push(type === "corporate" ? "Yetkili Ad" : "Ad");
    if (!editForm.last_name.trim()) missing.push(type === "corporate" ? "Yetkili Soyad" : "Soyad");

    if (type === "individual") {
      if (digitsOnly(editForm.tckn).length !== 11) missing.push("TCKN (11 hane)");
    } else {
      if (!editForm.company_name.trim()) missing.push("Firma Ünvanı");
      if (!editForm.tax_office.trim()) missing.push("Vergi Dairesi");
      if (digitsOnly(editForm.tax_number).length < 10)
        missing.push("Vergi Numarası (en az 10 hane)");
    }

    return missing;
  }, [editForm, detailState]);

  const canUpdate = detailState.status === "success" && editMissingFields.length === 0;

  async function onUpdateCustomer() {
    if (detailState.status !== "success") return;

    setEditState({ status: "saving" });
    try {
      const normalized = {
        ...editForm,
        first_name: toUpperTR(editForm.first_name),
        last_name: toUpperTR(editForm.last_name),
        company_name: toUpperTR(editForm.company_name),
        tax_office: toUpperTR(editForm.tax_office),
        phone: formatTRPhone(editForm.phone),
        address: toUpperTR(editForm.address),
        district: toTitleTR(editForm.district),
      };

      const combinedAddress = [normalized.address.trim(), normalized.district.trim(), normalized.city.trim()]
        .filter(Boolean)
        .join("\n");

      const type = detailState.data.type;
      const payload = {
        first_name: normalized.first_name.trim(),
        last_name: normalized.last_name.trim(),
        company_name: type === "corporate" ? normalized.company_name.trim() : undefined,
        tckn: type === "individual" ? digitsOnly(normalized.tckn) : undefined,
        tax_office: type === "corporate" ? normalized.tax_office.trim() : undefined,
        tax_number: type === "corporate" ? digitsOnly(normalized.tax_number) : undefined,
        phone: normalized.phone.trim(),
        email: normalized.email.trim(),
        address: combinedAddress,
      };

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

  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Müşteriler</h1>
        <button
          type="button"
          onClick={() => {
            setCreateState({ status: "idle" });
            setCreateOpen(true);
          }}
          style={{
            border: "1px solid rgba(0,0,0,0.15)",
            background: "white",
            borderRadius: 10,
            padding: "7px 11px",
            cursor: "pointer",
          }}
        >
          + Müşteri Ekle
        </button>
      </div>

      {listState.status === "loading" && <p style={{ marginTop: 12 }}>Loading…</p>}
      {listState.status === "error" && (
        <p style={{ marginTop: 12, color: "#b91c1c" }}>{listState.message}</p>
      )}
      {listState.status === "success" && (
        <div
          style={{
            marginTop: 12,
            border: "1px solid rgba(0,0,0,0.12)",
            borderRadius: 12,
            background: "var(--surface)",
            overflow: "auto",
            maxHeight: "72vh",
          }}
        >
          <div
            ref={listToolbarRef}
            style={{
              position: "sticky",
              top: 0,
              zIndex: 5,
              background: "#fff",
              padding: 10,
              borderBottom: "1px solid rgba(0,0,0,0.08)",
            }}
          >
            <div
              style={{
                display: "flex",
                gap: 10,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ara: müşteri adı/ünvan, isim soyisim, TCKN / Vergi No"
                aria-label="Müşteri arama"
                style={{
                  width: "min(680px, 100%)",
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                }}
              />
              {search.trim() ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "white",
                    borderRadius: 10,
                    padding: "7px 11px",
                    cursor: "pointer",
                    fontSize: 13.5,
                  }}
                >
                  Temizle
                </button>
              ) : null}
              <span style={{ color: "rgba(17,24,39,0.7)" }}>
                {filteredCustomers.length} / {listState.data.length}
              </span>
            </div>
          </div>

          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 980 }}>
            <thead>
              <tr>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Tip
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                    width: 260,
                  }}
                >
                  Müşteri
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  TCKN / Vergi No
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Telefon
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  E-posta
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Tarih
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: listToolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  İşlem
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}
                  >
                    Sonuç bulunamadı.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c, index) => (
                  <tr
                    key={c.id}
                    style={{
                      borderTop: index === 0 ? "none" : "1px solid rgba(0,0,0,0.08)",
                      cursor: "pointer",
                    }}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedCustomerId(c.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedCustomerId(c.id);
                      }
                    }}
                  >
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      {typeLabel(c.type)}
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      <span
                        title={customerDisplayName(c)}
                        style={{
                          fontWeight: 600,
                          display: "inline-block",
                          maxWidth: "100%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          verticalAlign: "bottom",
                        }}
                      >
                        {truncateWords(customerDisplayName(c), 3)}
                      </span>
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      {identifierLabel(c)}
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      {c.phone ? formatTRPhone(c.phone) : "-"}
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      {c.email ?? "-"}
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      {formatDate(c.created_at)}
                    </td>
                    <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 13.5 }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void onDeleteCustomer(c.id);
                        }}
                        style={{
                          border: "1px solid rgba(185, 28, 28, 0.35)",
                          background: "rgba(185, 28, 28, 0.08)",
                          color: "#b91c1c",
                          borderRadius: 10,
                          padding: "5px 9px",
                          cursor: "pointer",
                          fontSize: 13.5,
                        }}
                      >
                        Sil
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {selectedCustomerId ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedCustomerId(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 50,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(720px, 100%)",
              maxHeight: "min(90vh, 860px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                marginBottom: 10,
              }}
            >
              <strong>Müşteri Kartı</strong>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <button
                  type="button"
                  onClick={() => {
                    if (detailState.status === "success") {
                      setEditState({ status: "idle" });
                      setEditOpen((v) => !v);
                    }
                  }}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "white",
                    borderRadius: 10,
                    padding: "6px 10px",
                    cursor: "pointer",
                  }}
                >
                  {editOpen ? "Vazgeç" : "Düzenle"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (detailState.status === "success") {
                      void onDeleteCustomer(detailState.data.id);
                    }
                  }}
                  style={{
                    border: "1px solid rgba(185, 28, 28, 0.35)",
                    background: "rgba(185, 28, 28, 0.08)",
                    color: "#b91c1c",
                    borderRadius: 10,
                    padding: "6px 10px",
                    cursor: "pointer",
                  }}
                >
                  Sil
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCustomerId(null)}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: "white",
                    borderRadius: 10,
                    padding: "6px 10px",
                    cursor: "pointer",
                  }}
                >
                  Kapat
                </button>
              </div>
            </div>

            {detailState.status === "loading" && <p>Loading…</p>}
            {detailState.status === "error" && (
              <p style={{ color: "#b91c1c" }}>{detailState.message}</p>
            )}
            {detailState.status === "success" && (
              <div
                style={{
                  border: "1px solid rgba(0,0,0,0.10)",
                  borderRadius: 12,
                  padding: 12,
                  display: "grid",
                  gap: 10,
                }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                  <div style={{ color: "rgba(17,24,39,0.7)" }}>Tip</div>
                  <div style={{ fontWeight: 700 }}>{typeLabel(detailState.data.type)}</div>
                </div>

                {!editOpen ? (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                      <div style={{ color: "rgba(17,24,39,0.7)" }}>Müşteri</div>
                      <div style={{ fontWeight: 700 }}>
                        {customerDisplayName(detailState.data)}
                      </div>
                    </div>

                    {detailState.data.type === "corporate" ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "160px 1fr",
                            gap: 10,
                          }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Vergi Dairesi</div>
                          <div>{detailState.data.tax_office ?? "-"}</div>
                        </div>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "160px 1fr",
                            gap: 10,
                          }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Vergi No</div>
                          <div>{detailState.data.tax_number ?? "-"}</div>
                        </div>
                      </>
                    ) : (
                      <div
                        style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)" }}>TCKN</div>
                        <div>{detailState.data.tckn ?? "-"}</div>
                      </div>
                    )}

                    <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                      <div style={{ color: "rgba(17,24,39,0.7)" }}>Telefon</div>
                      <div>
                        {detailState.data.phone ? formatTRPhone(detailState.data.phone) : "-"}
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                      <div style={{ color: "rgba(17,24,39,0.7)" }}>E-posta</div>
                      <div>{detailState.data.email ?? "-"}</div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                      <div style={{ color: "rgba(17,24,39,0.7)" }}>Adres</div>
                      <div style={{ whiteSpace: "pre-wrap" }}>
                        {parseAddressParts(detailState.data.address).address}
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                      <div style={{ color: "rgba(17,24,39,0.7)" }}>İlçe</div>
                      <div>{parseAddressParts(detailState.data.address).district}</div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
                      <div style={{ color: "rgba(17,24,39,0.7)" }}>İl</div>
                      <div>{parseAddressParts(detailState.data.address).city}</div>
                    </div>
                  </>
                ) : (
                  <div style={{ display: "grid", gap: 12 }}>
                    {detailState.data.type === "corporate" ? (
                      <div style={{ display: "grid", gap: 12 }}>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Firma Ünvanı</div>
                          <input
                            value={editForm.company_name}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, company_name: toUpperTR(e.target.value) }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Yetkili Ad</div>
                          <input
                            value={editForm.first_name}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, first_name: toUpperTR(e.target.value) }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Yetkili Soyad</div>
                          <input
                            value={editForm.last_name}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, last_name: toUpperTR(e.target.value) }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Vergi Dairesi</div>
                          <input
                            value={editForm.tax_office}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, tax_office: toUpperTR(e.target.value) }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Vergi Numarası</div>
                          <input
                            inputMode="numeric"
                            value={editForm.tax_number}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, tax_number: e.target.value }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: 12 }}>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Ad</div>
                          <input
                            value={editForm.first_name}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, first_name: toUpperTR(e.target.value) }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>Soyad</div>
                          <input
                            value={editForm.last_name}
                            onChange={(e) =>
                              setEditForm((p) => ({ ...p, last_name: toUpperTR(e.target.value) }))
                            }
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                        >
                          <div style={{ color: "rgba(17,24,39,0.7)" }}>TCKN (11 hane)</div>
                          <input
                            inputMode="numeric"
                            value={editForm.tckn}
                            onChange={(e) => setEditForm((p) => ({ ...p, tckn: e.target.value }))}
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              borderRadius: 10,
                              padding: "8px 10px",
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <div style={{ display: "grid", gap: 12 }}>
                      <div
                        style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)" }}>Telefon</div>
                        <input
                          inputMode="numeric"
                          value={editForm.phone}
                          onChange={(e) =>
                            setEditForm((p) => ({ ...p, phone: formatTRPhone(e.target.value) }))
                          }
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            borderRadius: 10,
                            padding: "8px 10px",
                          }}
                        />
                      </div>
                      <div
                        style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)" }}>E-posta</div>
                        <input
                          value={editForm.email}
                          onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            borderRadius: 10,
                            padding: "8px 10px",
                          }}
                        />
                      </div>
                      <div
                        style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)" }}>Adres</div>
                        <textarea
                          value={editForm.address}
                          onChange={(e) =>
                            setEditForm((p) => ({ ...p, address: toUpperTR(e.target.value) }))
                          }
                          rows={3}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            borderRadius: 10,
                            padding: "8px 10px",
                            resize: "vertical",
                          }}
                        />
                      </div>
                      <div
                        style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)" }}>İlçe</div>
                        <input
                          value={editForm.district}
                          onChange={(e) =>
                            setEditForm((p) => ({ ...p, district: toTitleTR(e.target.value) }))
                          }
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            borderRadius: 10,
                            padding: "8px 10px",
                          }}
                        />
                      </div>
                      <div
                        style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}
                      >
                        <div style={{ color: "rgba(17,24,39,0.7)" }}>İl</div>
                        <select
                          value={editForm.city}
                          onChange={(e) =>
                            setEditForm((p) => ({ ...p, city: e.target.value }))
                          }
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            borderRadius: 10,
                            padding: "8px 10px",
                            background: "white",
                          }}
                        >
                          <option value="">Seçiniz…</option>
                          {TURKEY_CITIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => void onUpdateCustomer()}
                        disabled={!canUpdate || editState.status === "saving"}
                        style={{
                          background: "#111827",
                          color: "white",
                          borderRadius: 12,
                          padding: "10px 14px",
                          opacity: !canUpdate || editState.status === "saving" ? 0.65 : 1,
                          cursor:
                            !canUpdate || editState.status === "saving"
                              ? "not-allowed"
                              : "pointer",
                        }}
                      >
                        {editState.status === "saving" ? "Güncelleniyor…" : "Güncelle"}
                      </button>
                      {!canUpdate && editState.status !== "saving" ? (
                        <span style={{ color: "rgba(17,24,39,0.7)" }}>
                          Eksik: {editMissingFields.join(", ")}
                        </span>
                      ) : null}
                      {editState.status === "error" ? (
                        <span style={{ color: "#b91c1c" }}>{editState.message}</span>
                      ) : null}
                      {editState.status === "saved" ? (
                        <span style={{ color: "#047857" }}>Güncellendi.</span>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {createOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 50,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(760px, 100%)",
              maxHeight: "min(90vh, 860px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                marginBottom: 10,
              }}
            >
              <strong>Yeni Müşteri</strong>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "white",
                  borderRadius: 10,
                  padding: "6px 10px",
                  cursor: "pointer",
                }}
              >
                Kapat
              </button>
            </div>

            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                <div style={{ color: "rgba(17,24,39,0.7)" }}>Müşteri Tipi</div>
                <select
                  value={createType}
                  onChange={(e) => setCreateType(e.target.value as CustomerType)}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    borderRadius: 10,
                    padding: "8px 10px",
                    background: "white",
                  }}
                >
                  <option value="individual">Bireysel</option>
                  <option value="corporate">Ticari (Şirket)</option>
                </select>
              </div>

              {createType === "corporate" ? (
                <div style={{ display: "grid", gap: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Firma Ünvanı</div>
                    <input
                      value={form.company_name}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, company_name: toUpperTR(e.target.value) }))
                        }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Yetkili Ad</div>
                    <input
                      value={form.first_name}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, first_name: toUpperTR(e.target.value) }))
                      }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Yetkili Soyad</div>
                    <input
                      value={form.last_name}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, last_name: toUpperTR(e.target.value) }))
                      }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Vergi Dairesi</div>
                    <input
                      value={form.tax_office}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, tax_office: toUpperTR(e.target.value) }))
                      }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Vergi Numarası</div>
                    <input
                      inputMode="numeric"
                      value={form.tax_number}
                      onChange={(e) => setForm((p) => ({ ...p, tax_number: e.target.value }))}
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div style={{ display: "grid", gap: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Ad</div>
                    <input
                      value={form.first_name}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, first_name: toUpperTR(e.target.value) }))
                      }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>Soyad</div>
                    <input
                      value={form.last_name}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, last_name: toUpperTR(e.target.value) }))
                      }
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                    <div style={{ color: "rgba(17,24,39,0.7)" }}>TCKN (11 hane)</div>
                    <input
                      inputMode="numeric"
                      value={form.tckn}
                      onChange={(e) => setForm((p) => ({ ...p, tckn: e.target.value }))}
                      style={{
                        border: "1px solid rgba(0,0,0,0.15)",
                        borderRadius: 10,
                        padding: "8px 10px",
                      }}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: "grid", gap: 12 }}>
                <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                  <div style={{ color: "rgba(17,24,39,0.7)" }}>Telefon</div>
                  <input
                    inputMode="numeric"
                    value={form.phone}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, phone: formatTRPhone(e.target.value) }))
                    }
                    style={{
                      border: "1px solid rgba(0,0,0,0.15)",
                      borderRadius: 10,
                      padding: "8px 10px",
                    }}
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                  <div style={{ color: "rgba(17,24,39,0.7)" }}>E-posta</div>
                  <input
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    style={{
                      border: "1px solid rgba(0,0,0,0.15)",
                      borderRadius: 10,
                      padding: "8px 10px",
                    }}
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                  <div style={{ color: "rgba(17,24,39,0.7)" }}>Adres</div>
                  <textarea
                    value={form.address}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, address: toUpperTR(e.target.value) }))
                    }
                    rows={3}
                    style={{
                      border: "1px solid rgba(0,0,0,0.15)",
                      borderRadius: 10,
                      padding: "8px 10px",
                      resize: "vertical",
                    }}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                  <div style={{ color: "rgba(17,24,39,0.7)" }}>İlçe</div>
                  <input
                    value={form.district}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, district: toTitleTR(e.target.value) }))
                    }
                    style={{
                      border: "1px solid rgba(0,0,0,0.15)",
                      borderRadius: 10,
                      padding: "8px 10px",
                    }}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 10 }}>
                  <div style={{ color: "rgba(17,24,39,0.7)" }}>İl</div>
                  <select
                    value={form.city}
                    onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                    style={{
                      border: "1px solid rgba(0,0,0,0.15)",
                      borderRadius: 10,
                      padding: "8px 10px",
                      background: "white",
                    }}
                  >
                    <option value="">Seçiniz…</option>
                    {TURKEY_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => void onCreateSubmit()}
                  disabled={!canSubmit || createState.status === "saving"}
                  style={{
                    background: "#111827",
                    color: "white",
                    borderRadius: 12,
                    padding: "10px 14px",
                    opacity: !canSubmit || createState.status === "saving" ? 0.65 : 1,
                    cursor:
                      !canSubmit || createState.status === "saving" ? "not-allowed" : "pointer",
                  }}
                >
                  {createState.status === "saving" ? "Kaydediliyor…" : "Kaydet"}
                </button>
                {!canSubmit && createState.status !== "saving" ? (
                  <span style={{ color: "rgba(17,24,39,0.7)" }}>
                    Eksik: {missingFields.join(", ")}
                  </span>
                ) : null}
                {createState.status === "error" ? (
                  <span style={{ color: "#b91c1c" }}>{createState.message}</span>
                ) : null}
                {createState.status === "saved" ? (
                  <span style={{ color: "#047857" }}>Kaydedildi.</span>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

