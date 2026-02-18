"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { brandKey, normalizeForCompare } from "@/lib/text/normalize";
import { inferVehicleBrandKey, isGazelleVehicle } from "@/lib/vehicles/inferBrand";

type ApiErr = { ok: false; error: string };

type ApiOk<T> = { ok: true } & T;

type ListApi<T> = ApiOk<{ data: T[]; count?: number }> | ApiErr;

type CreateApi = ApiOk<{ opportunity: Record<string, unknown> }> | ApiErr;

type UpdateApi = ApiOk<{ opportunity: Record<string, unknown> }> | ApiErr;

type DeleteApi = ApiOk<{ id: string }> | ApiErr;

type OpportunityRow = Record<string, unknown>;

type VehicleRow = { id: string; brand?: string | null } & Record<string, unknown>;

type DealerRow = { id: string; brand?: string | null; dealer_name?: string | null; city?: string | null } & Record<string, unknown>;

type VehiclePriceRow = {
  id: string;
  vehicle_id: string;
  list_price: number | null;
  price_date: string | null;
  created_at?: string | null;
};

type OpportunityHistoryRow = {
  id: string;
  vehicle_id: string;
  deal_date: string | null;
  special_price: number | null;
  dealer_price: number | null;
};

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

function formatIsoDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  // allow YYYY-MM-DD
  return value.slice(0, 10);
}

function formatIsoDateTr(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const s = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "-";
  return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function formatTry(n: unknown): string {
  const num = typeof n === "number" ? n : typeof n === "string" ? Number(n) : NaN;
  if (!Number.isFinite(num)) return "-";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(num))}₺`;
}

function formatTryInput(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const n = Number(digits);
  if (!Number.isFinite(n)) return "";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(n))}₺`;
}

function parseTryInput(value: string): number | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function formatPctChange(value: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  const digits = abs < 0.01 ? 2 : 1;
  const s = new Intl.NumberFormat("tr-TR", {
    style: "percent",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
  return value > 0 ? `+${s}` : s;
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function vehicleOptionLabel(v: VehicleRow): string {
  const parts = [getString(v, "brand"), getString(v, "model"), getString(v, "package_name"), getString(v, "engine_power")].filter(Boolean);
  return parts.length ? parts.join(" ") : String(v.id ?? "");
}

function dealerOptionLabel(d: DealerRow): string {
  const name = getString(d, "dealer_name") || "Bayi";
  const city = getString(d, "city");
  const brand = getString(d, "brand");
  const suffix = [brand, city].filter(Boolean).join(" / ");
  return suffix ? `${name} — ${suffix}` : name;
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function istanbulTodayISODate(): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const byType = new Map(parts.map((p) => [p.type, p.value] as const));
  const year = byType.get("year") ?? "1970";
  const month = byType.get("month") ?? "01";
  const day = byType.get("day") ?? "01";
  return `${year}-${month}-${day}`;
}

function isoMonth(value: string): string {
  // YYYY-MM-DD -> YYYY-MM
  return value ? value.slice(0, 7) : "";
}

export default function Page() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; data: OpportunityRow[] }
  >({ status: "loading" });

  const [search, setSearch] = useState("");
  const [monthFilter, setMonthFilter] = useState(() => isoMonth(istanbulTodayISODate()));
  const [showAll, setShowAll] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [dealers, setDealers] = useState<DealerRow[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OpportunityRow | null>(null);
  const [formState, setFormState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "saving" }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [dealDate, setDealDate] = useState(istanbulTodayISODate());
  const [vehicleBrand, setVehicleBrand] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [minVehicleCount, setMinVehicleCount] = useState("1");
  const [specialPrice, setSpecialPrice] = useState("");
  const [dealerPrice, setDealerPrice] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [note, setNote] = useState("");

  const [dealerReveal, setDealerReveal] = useState<Record<string, boolean>>({});

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyVehicle, setHistoryVehicle] = useState<{ id: string; label: string } | null>(null);
  const [historyState, setHistoryState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; prices: VehiclePriceRow[]; opps: OpportunityHistoryRow[] }
  >({ status: "idle" });

  async function loadList() {
    setState({ status: "loading" });
    try {
      const qs = new URLSearchParams();
      qs.set("limit", "500");
      if (showAll) {
        qs.set("all", "1");
      } else if (monthFilter) {
        qs.set("month", monthFilter);
      }

      const res = await fetch(`/api/opportunities?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as ListApi<OpportunityRow> | null;
      if (!json) throw new Error("Invalid response");
      if (json.ok === false) throw new Error(json.error);
      setState({ status: "success", data: json.data ?? [] });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  useEffect(() => {
    void loadList();
  }, [monthFilter, showAll]);

  useEffect(() => {
    if (state.status !== "success") {
      setToolbarHeight(0);
      return;
    }

    const el = toolbarRef.current;
    if (!el) return;

    const update = () => setToolbarHeight(el.getBoundingClientRect().height);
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
  }, [state.status]);

  const rows = useMemo(() => (state.status === "success" ? state.data : []), [state]);

  const filteredRows = useMemo(() => {
    const q = normalize(search.trim());
    if (!q) return rows;

    return rows.filter((r) => {
      const id = getString(r, "id");
      const dealDate = getString(r, "deal_date") || getString(r, "created_at");
      const vehicle = (r as any).vehicle;
      const dealer = (r as any).dealer;

      const brand = vehicle ? getString(vehicle, "brand") : "";
      const vehicleLabel = vehicle ? vehicleOptionLabel(vehicle as any) : getString(r, "vehicle_id");
      const dealerLabel = dealer ? dealerOptionLabel(dealer as any) : getString(r, "dealer_id");
      const note = getString(r, "note");

      const hay = normalize([id, dealDate, brand, vehicleLabel, dealerLabel, note].filter(Boolean).join(" "));
      return hay.includes(q);
    });
  }, [rows, search]);

  const vehicleBrandOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehicles) {
      if (isGazelleVehicle(v as unknown as Record<string, unknown>)) continue;
      const b = inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand);
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [vehicles]);

  const vehiclesFiltered = useMemo(() => {
    const b = brandKey(vehicleBrand);
    if (!b) return vehicles.filter((v) => !isGazelleVehicle(v as unknown as Record<string, unknown>));
    return vehicles.filter(
      (v) =>
        !isGazelleVehicle(v as unknown as Record<string, unknown>) &&
        (inferVehicleBrandKey(v as unknown as Record<string, unknown>) || brandKey(v.brand)) === b,
    );
  }, [vehicleBrand, vehicles]);

  const dealersFiltered = useMemo(() => {
    const b = brandKey(vehicleBrand);
    if (!b) return dealers;
    return dealers.filter((d) => brandKey(d.brand) === b);
  }, [dealers, vehicleBrand]);

  async function ensureLookupsLoaded() {
    if (vehicles.length > 0 && dealers.length > 0) return;

    // Vehicles are paged
    const allVehicles: VehicleRow[] = [];
    let nextOffset: number | null = 0;
    let guard = 0;
    while (nextOffset !== null) {
      guard += 1;
      if (guard > 200) break;
      const r = await fetch(`/api/vehicles?limit=500&offset=${nextOffset}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as
        | { ok: true; data: VehicleRow[]; nextOffset: number | null }
        | { ok: false; error: string }
        | null;
      if (!j) throw new Error("Araç listesi: geçersiz yanıt");
      if (j.ok === false) throw new Error(j.error);
      allVehicles.push(...(j.data ?? []));
      nextOffset = j.nextOffset ?? null;
    }

    const vehiclesSorted = [...allVehicles].sort((a, b) =>
      normalizeForCompare(vehicleOptionLabel(a)).localeCompare(normalizeForCompare(vehicleOptionLabel(b)), "tr-TR"),
    );

    const dealersRes = await fetch("/api/dealers?limit=1000", { cache: "no-store" });
    const dealersJson = (await dealersRes.json().catch(() => null)) as ListApi<DealerRow> | null;
    if (!dealersJson) throw new Error("Bayi listesi: geçersiz yanıt");
    if (dealersJson.ok === false) throw new Error(dealersJson.error);

    const dealersSorted = [...(dealersJson.data ?? [])].sort((a, b) => dealerOptionLabel(a).localeCompare(dealerOptionLabel(b), "tr"));

    setVehicles(vehiclesSorted);
    setDealers(dealersSorted);

    const currentVehicleId = vehicleId;
    const currentDealerId = dealerId;
    const currentBrand = brandKey(vehicleBrand);

    const selectedVehicle = currentVehicleId ? allVehicles.find((v) => String(v.id) === String(currentVehicleId)) : undefined;
    const selectedBrandFromVehicle = selectedVehicle ? brandKey(selectedVehicle.brand) : "";

    const brandToUse = selectedBrandFromVehicle || currentBrand;
    if (brandToUse) setVehicleBrand(brandToUse);

    const vehicleExists = Boolean(currentVehicleId && allVehicles.some((v) => String(v.id) === String(currentVehicleId)));
    const vehicleToUse = vehicleExists ? String(currentVehicleId) : "";
    setVehicleId(vehicleToUse);

    const dealerExists = Boolean(currentDealerId && dealersSorted.some((d) => String(d.id) === String(currentDealerId)));
    const defaultDealer = brandToUse
      ? dealersSorted.find((d) => brandKey(d.brand) === brandToUse)
      : undefined;
    const dealerToUse = dealerExists ? String(currentDealerId) : defaultDealer?.id ? String(defaultDealer.id) : "";
    if (dealerToUse) setDealerId(dealerToUse);
  }

  async function updateListPriceFromVehicle(nextVehicleId: string) {
    if (!nextVehicleId) {
      setListPrice("");
      return;
    }

    try {
      const res = await fetch(`/api/vehicle-prices?vehicle_id=${encodeURIComponent(nextVehicleId)}&limit=1`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; data: VehiclePriceRow[] }
        | { ok: false; error: string }
        | null;
      if (!json) return;
      if (json.ok === false) return;
      const first = (json.data ?? [])[0];
      if (!first) return;
      const lp = typeof first.list_price === "number" ? first.list_price : null;
      if (lp === null) return;
      setListPrice(formatTryInput(String(lp)));
    } catch {
      // ignore
    }
  }

  function resetForm() {
    setDealDate(istanbulTodayISODate());
    setMinVehicleCount("1");
    setVehicleBrand("");
    setVehicleId("");
    setDealerId("");
    setSpecialPrice("");
    setDealerPrice("");
    setListPrice("");
    setNote("");
    setEditing(null);
  }

  async function openCreate() {
    setCreateOpen(true);
    setFormState({ status: "loading" });
    try {
      await ensureLookupsLoaded();
      resetForm();
      setFormState({ status: "idle" });
    } catch (e) {
      setFormState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function openEdit(row: OpportunityRow) {
    setCreateOpen(true);
    setEditing(row);
    setFormState({ status: "loading" });

    const deal_date = formatIsoDate(getString(row, "deal_date")) || istanbulTodayISODate();
    setDealDate(deal_date);

    const vId = getString(row, "vehicle_id");
    setVehicleId(vId);

    const vehicle = (row as any).vehicle;
    setVehicleBrand(vehicle ? inferVehicleBrandKey(vehicle as Record<string, unknown>) || brandKey(getString(vehicle, "brand")) : "");

    const dId = getString(row, "dealer_id");
    setDealerId(dId);

    const mvc = String((row as any).min_vehicle_count ?? "1");
    setMinVehicleCount(mvc);

    const sp = (row as any).special_price;
    setSpecialPrice(sp === null || sp === undefined ? "" : formatTryInput(String(sp)));

    const dp = (row as any).dealer_price;
    setDealerPrice(dp === null || dp === undefined ? "" : formatTryInput(String(dp)));

    const lp = (row as any).list_price;
    setListPrice(lp === null || lp === undefined ? "" : formatTryInput(String(lp)));

    const n = getString(row, "note");
    setNote(n || "");

    try {
      await ensureLookupsLoaded();
      setFormState({ status: "idle" });
    } catch (e) {
      setFormState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function onSave() {
    const mvcN = Number(digitsOnly(minVehicleCount) || "1");
    const mvc = Math.max(1, Math.min(1_000_000, Math.trunc(mvcN)));

    const sp = parseTryInput(specialPrice);
    const dp = parseTryInput(dealerPrice);
    const lp = parseTryInput(listPrice);

    if (!vehicleId) {
      setFormState({ status: "error", message: "Araç seçin" });
      return;
    }
    if (sp === null) {
      setFormState({ status: "error", message: "Özel fiyat girin" });
      return;
    }
    if (dp === null) {
      setFormState({ status: "error", message: "Bayi fiyatı girin" });
      return;
    }

    setFormState({ status: "saving" });
    try {
      let savedMonth = "";
      if (!editing) {
        const res = await fetch("/api/opportunities", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            deal_date: dealDate,
            vehicle_id: vehicleId,
            dealer_id: dealerId || null,
            min_vehicle_count: mvc,
            special_price: sp,
            dealer_price: dp,
            list_price: lp,
            note: note.trim() ? note.trim() : null,
          }),
        });
        const json = (await res.json().catch(() => null)) as CreateApi | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (!res.ok || json.ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);
        savedMonth = isoMonth(formatIsoDate(getString((json as any).opportunity, "deal_date")) || dealDate);
      } else {
        const id = getString(editing, "id");
        const res = await fetch(`/api/opportunities/${encodeURIComponent(id)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            deal_date: dealDate,
            vehicle_id: vehicleId,
            dealer_id: dealerId || null,
            min_vehicle_count: mvc,
            special_price: sp,
            dealer_price: dp,
            list_price: lp,
            note: note.trim() ? note.trim() : null,
          }),
        });
        const json = (await res.json().catch(() => null)) as UpdateApi | null;
        if (!json) throw new Error("Geçersiz yanıt");
        if (!res.ok || json.ok === false) throw new Error((json as any).error ?? `HTTP ${res.status}`);
        savedMonth = isoMonth(formatIsoDate(getString((json as any).opportunity, "deal_date")) || dealDate);
      }

      setCreateOpen(false);
      setEditing(null);
      setFormState({ status: "idle" });

      // If user is backfilling older months, auto-switch so the saved row is visible.
      if (!showAll && savedMonth && savedMonth !== monthFilter) {
        setMonthFilter(savedMonth);
      } else {
        await loadList();
      }
    } catch (e) {
      setFormState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  async function onDelete(row: OpportunityRow) {
    const id = getString(row, "id");
    if (!id) return;

    const ok = window.confirm("Bu fırsatı silmek istediğinize emin misiniz?");
    if (!ok) return;

    const res = await fetch(`/api/opportunities/${encodeURIComponent(id)}`, { method: "DELETE" });
    const json = (await res.json().catch(() => null)) as DeleteApi | null;
    if (!json) return window.alert("Geçersiz yanıt");
    if (!res.ok || json.ok === false) return window.alert((json as any).error ?? `HTTP ${res.status}`);

    await loadList();
  }

  async function openHistory(vehicleId: string, label: string) {
    setHistoryOpen(true);
    setHistoryVehicle({ id: vehicleId, label });
    setHistoryState({ status: "loading" });

    try {
      const [pricesRes, oppsRes] = await Promise.all([
        fetch(`/api/vehicle-prices?vehicle_id=${encodeURIComponent(vehicleId)}&limit=1000`, { cache: "no-store" }),
        fetch(`/api/opportunities?vehicle_id=${encodeURIComponent(vehicleId)}&all=1&limit=1000`, { cache: "no-store" }),
      ]);

      const pricesJson = (await pricesRes.json().catch(() => null)) as
        | { ok: true; data: VehiclePriceRow[] }
        | { ok: false; error: string }
        | null;
      if (!pricesJson) throw new Error("Geçersiz yanıt (liste fiyatları)");
      if (pricesJson.ok === false) throw new Error(pricesJson.error);

      const oppsJson = (await oppsRes.json().catch(() => null)) as
        | { ok: true; data: OpportunityHistoryRow[] }
        | { ok: false; error: string }
        | null;
      if (!oppsJson) throw new Error("Geçersiz yanıt (fırsatlar)");
      if (oppsJson.ok === false) throw new Error(oppsJson.error);

      setHistoryState({
        status: "success",
        prices: pricesJson.data ?? [],
        opps: oppsJson.data ?? [],
      });
    } catch (e) {
      setHistoryState({ status: "error", message: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  const historyRows = useMemo(() => {
    if (historyState.status !== "success") {
      return [] as Array<{
        key: string;
        period: string;
        dateKey: string;
        monthKey: string;
        list_price: number | null;
        special_price: number | null;
        dealer_price: number | null;
        advantage: number | null;
        pctChangeVsPrev: number | null;
      }>;
    }

    const priceRows = (historyState.prices ?? [])
      .map((p) => {
        const price_date = p.price_date ? String(p.price_date) : "";
        const created_at = p.created_at ? String(p.created_at) : "";
        const list_price = typeof p.list_price === "number" && Number.isFinite(p.list_price) ? p.list_price : null;
        return { price_date, created_at, list_price };
      })
      .filter((p) => Boolean(p.price_date))
      .sort((a, b) => {
        // Chronological ASC so we can collapse duplicates correctly.
        if (a.price_date !== b.price_date) return a.price_date.localeCompare(b.price_date);
        return a.created_at.localeCompare(b.created_at);
      });

    const byMonth = new Map<string, Array<{ price_date: string; created_at: string; list_price: number | null }>>();
    for (const r of priceRows) {
      const monthKey = r.price_date.slice(0, 7);
      const list = byMonth.get(monthKey) ?? [];
      list.push(r);
      byMonth.set(monthKey, list);
    }

    const changePoints: Array<{
      monthKey: string;
      idxInMonth: number;
      price_date: string;
      list_price: number | null;
    }> = [];

    for (const [monthKey, list] of byMonth.entries()) {
      const points: Array<{ price_date: string; list_price: number | null }> = [];
      for (const r of list) {
        const prev = points.length ? points[points.length - 1] : null;
        // Collapse consecutive duplicates but keep the latest capture date.
        if (prev && prev.list_price === r.list_price) {
          prev.price_date = r.price_date;
          continue;
        }
        points.push({ price_date: r.price_date, list_price: r.list_price });
      }

      for (let i = 0; i < points.length; i += 1) {
        changePoints.push({
          monthKey,
          idxInMonth: i,
          price_date: points[i].price_date,
          list_price: points[i].list_price,
        });
      }
    }

    // Opportunities (dealer/special) are monthly; apply the same values to all rows within the month.
    const oppByMonth = new Map<string, OpportunityHistoryRow>();
    for (const r of historyState.opps ?? []) {
      const dd = r.deal_date ? String(r.deal_date) : "";
      const key = dd ? dd.slice(0, 7) : "";
      if (!key) continue;
      const prev = oppByMonth.get(key);
      if (!prev) {
        oppByMonth.set(key, r);
        continue;
      }
      const prevDd = prev.deal_date ? String(prev.deal_date) : "";
      if (dd && (!prevDd || dd > prevDd)) oppByMonth.set(key, r);
    }

    // Newest first for display.
    const sorted = [...changePoints].sort((a, b) => b.price_date.localeCompare(a.price_date));

    return sorted.map((p, i) => {
      const period = p.idxInMonth === 0 ? p.monthKey : `${p.monthKey}/Zam${p.idxInMonth}`;

      const prev = sorted[i + 1];
      const prevPrice = prev?.list_price;
      const curPrice = p.list_price;
      const pctChangeVsPrev =
        typeof prevPrice === "number" && prevPrice > 0 && typeof curPrice === "number"
          ? (curPrice - prevPrice) / prevPrice
          : null;

      const o = oppByMonth.get(p.monthKey);
      const sp = o?.special_price ?? null;
      const dp = o?.dealer_price ?? null;
      const advantage = typeof dp === "number" && typeof sp === "number" ? dp - sp : null;

      return {
        key: `${p.monthKey}|${p.price_date}|${p.idxInMonth}`,
        period,
        dateKey: p.price_date,
        monthKey: p.monthKey,
        list_price: p.list_price,
        special_price: sp,
        dealer_price: dp,
        advantage,
        pctChangeVsPrev,
      };
    });
  }, [historyState]);

  return (
    <main style={{ padding: 16, fontSize: 13, lineHeight: 1.3 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Fırsatlar</h1>
        <button
          type="button"
          onClick={() => void openCreate()}
          style={{
            border: "1px solid rgba(0,0,0,0.15)",
            background: "#111827",
            color: "#fff",
            borderRadius: 10,
            padding: "9px 11px",
            cursor: "pointer",
            font: "inherit",
          }}
        >
          Fırsat Ekle
        </button>
      </div>

      {state.status === "loading" ? <p style={{ marginTop: 12 }}>Loading…</p> : null}
      {state.status === "error" ? <p style={{ marginTop: 12, color: "#b91c1c" }}>{state.message}</p> : null}

      {state.status === "success" ? (
        <div
          style={{
            marginTop: 12,
            border: "1px solid rgba(0,0,0,0.12)",
            borderRadius: 12,
            background: "var(--surface)",
            overflowY: "auto",
            overflowX: "hidden",
            maxHeight: "72vh",
          }}
        >
          <div
            ref={toolbarRef}
            style={{
              position: "sticky",
              top: 0,
              zIndex: 10,
              padding: 10,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
              background: "rgba(255,255,255,0.98)",
              borderBottom: "1px solid rgba(0,0,0,0.08)",
              backdropFilter: "blur(8px)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ara…"
                style={{
                  padding: "9px 11px",
                  borderRadius: 10,
                  border: "1px solid rgba(0,0,0,0.15)",
                  font: "inherit",
                  minWidth: 260,
                }}
              />
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, color: "rgba(17,24,39,0.7)", fontSize: 13 }}>
                  <span>Tarih:</span>
                  <input
                    type="month"
                    value={monthFilter}
                    onChange={(e) => setMonthFilter(e.target.value)}
                    disabled={showAll}
                    style={{
                      padding: "7px 10px",
                      borderRadius: 10,
                      border: "1px solid rgba(0,0,0,0.15)",
                      font: "inherit",
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: showAll ? "#111827" : "white",
                    color: showAll ? "white" : "#111827",
                    borderRadius: 10,
                    padding: "7px 10px",
                    cursor: "pointer",
                    font: "inherit",
                    whiteSpace: "nowrap",
                  }}
                  title={showAll ? "Sadece seçili ayı göster" : "Tüm ayları göster"}
                >
                  {showAll ? "Tümü (Açık)" : "Tümü"}
                </button>
              </div>
              <span style={{ color: "rgba(17,24,39,0.7)", fontSize: 13 }}>Toplam: {filteredRows.length}</span>
            </div>
          </div>

          <table
            style={{
              width: "100%",
              borderCollapse: "separate",
              borderSpacing: 0,
              tableLayout: "fixed",
              fontSize: 12,
              lineHeight: 1.25,
            }}
          >
            <colgroup>
              <col style={{ width: "4%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "26%" }} />
              <col style={{ width: "7%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "8%" }} />
            </colgroup>
            <thead>
              <tr>
                {[
                  { label: "Sıra", width: 60 },
                  { label: "Tarih", width: 120 },
                  { label: "Araç", width: 320 },
                  { label: "Min.Adet", width: 170 },
                  { label: "Özel Fiyat", width: 130 },
                  { label: "Bayi Fiyatı", width: 130 },
                  { label: "Liste Fiyatı", width: 130 },
                  { label: "Avantaj", width: 160 },
                  { label: "Bayi Adı", width: 220 },
                  { label: "Notlar", width: 260 },
                  { label: "İşlem", width: 140 },
                ].map((h) => (
                  <th
                    key={h.label}
                    style={{
                      position: "sticky",
                      top: toolbarHeight,
                      zIndex: 9,
                      textAlign: "left",
                      fontSize: 11,
                      color: "rgba(17,24,39,0.7)",
                      background: "rgba(255,255,255,0.98)",
                      borderBottom: "1px solid rgba(0,0,0,0.08)",
                      padding: "10px 12px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredRows.map((r, idx) => {
                const id = getString(r, "id") || String(idx);
                const deal_date = getString(r, "deal_date") || getString(r, "created_at");

                const vehicle = (r as any).vehicle as VehicleRow | null;
                const vehicleId = getString(r, "vehicle_id");
                const vLabel = vehicle ? vehicleOptionLabel(vehicle) : vehicleId;

                const dealer = (r as any).dealer as DealerRow | null;
                const dealerLabel = dealer ? dealerOptionLabel(dealer) : getString(r, "dealer_id") || "-";

                const mvc = String((r as any).min_vehicle_count ?? "-");
                const sp = (r as any).special_price;
                const dp = (r as any).dealer_price;
                const lp = (r as any).list_price;

                const spN = typeof sp === "number" ? sp : Number(sp);
                const dpN = typeof dp === "number" ? dp : Number(dp);
                const advantage = Number.isFinite(spN) && Number.isFinite(dpN) ? dpN - spN : NaN;

                const noteText = getString(r, "note");

                const reveal = Boolean(dealerReveal[id]);

                return (
                  <tr key={id}>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", color: "rgba(17,24,39,0.7)" }}>
                      {idx + 1}
                    </td>
                    <td
                      style={{
                        padding: "10px 12px",
                        borderBottom: "1px solid rgba(0,0,0,0.06)",
                        whiteSpace: "nowrap",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatDate(deal_date)}
                    </td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", overflow: "hidden" }}>
                      <button
                        type="button"
                        onClick={() => void openHistory(vehicleId, vLabel)}
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 0,
                          cursor: "pointer",
                          color: "#111827",
                          textDecoration: "underline",
                          textUnderlineOffset: 2,
                          textAlign: "left",
                          font: "inherit",
                          maxWidth: "100%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {vLabel || "-"}
                      </button>
                    </td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{mvc}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(sp)}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(dp)}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(lp)}</td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>
                      {Number.isFinite(advantage) ? formatTry(advantage) : "-"}
                    </td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", overflow: "hidden" }}>
                      {dealer ? (
                        reveal ? (
                          <button
                            type="button"
                            onClick={() => setDealerReveal((prev) => ({ ...prev, [id]: false }))}
                            title="Gizlemek için tıklayın"
                            style={{
                              border: "none",
                              background: "transparent",
                              padding: 0,
                              cursor: "pointer",
                              font: "inherit",
                              color: "#111827",
                              textDecoration: "underline",
                              textUnderlineOffset: 2,
                              textAlign: "left",
                              maxWidth: "100%",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {dealerLabel}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDealerReveal((prev) => ({ ...prev, [id]: true }))}
                            style={{
                              border: "1px solid rgba(0,0,0,0.15)",
                              background: "white",
                              borderRadius: 10,
                              padding: "6px 9px",
                              cursor: "pointer",
                              font: "inherit",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Bayi Gör
                          </button>
                        )
                      ) : (
                        <span>-</span>
                      )}
                    </td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", overflow: "hidden" }}>
                      {noteText ? (
                        <span
                          title={noteText}
                          style={{
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {noteText}
                        </span>
                      ) : (
                        <span style={{ color: "rgba(17,24,39,0.55)" }}>-</span>
                      )}
                    </td>
                    <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          onClick={() => void openEdit(r)}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            background: "white",
                            borderRadius: 10,
                            padding: "6px 9px",
                            cursor: "pointer",
                            font: "inherit",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDelete(r)}
                          style={{
                            border: "1px solid rgba(0,0,0,0.15)",
                            background: "white",
                            borderRadius: 10,
                            padding: "6px 9px",
                            cursor: "pointer",
                            font: "inherit",
                            color: "#b91c1c",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Sil
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {createOpen ? (
        <div
          onClick={() => {
            if (formState.status === "saving") return;
            setCreateOpen(false);
            setEditing(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 60,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(920px, 100%)",
              maxHeight: "min(90vh, 900px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <strong>{editing ? "Fırsat Düzenle" : "Fırsat Ekle"}</strong>
              <button
                type="button"
                onClick={() => {
                  if (formState.status === "saving") return;
                  setCreateOpen(false);
                  setEditing(null);
                }}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "white",
                  borderRadius: 10,
                  padding: "6px 10px",
                  cursor: formState.status === "saving" ? "not-allowed" : "pointer",
                }}
              >
                Kapat
              </button>
            </div>

            {formState.status === "loading" ? <p style={{ marginTop: 12 }}>Form yükleniyor…</p> : null}
            {formState.status === "error" ? <p style={{ marginTop: 12, color: "#b91c1c" }}>{formState.message}</p> : null}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Tarih</span>
                <input
                  type="date"
                  value={dealDate}
                  onChange={(e) => setDealDate(e.target.value)}
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Araç Markası</span>
                <select
                  value={vehicleBrand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setVehicleBrand(nextBrand);
                    const nextVehicleId = "";
                    setVehicleId(nextVehicleId);
                    const nextDealer = dealers.find((d) => brandKey(d.brand) === brandKey(nextBrand));
                    setDealerId(nextDealer?.id ? String(nextDealer.id) : "");
                    void updateListPriceFromVehicle(nextVehicleId);
                  }}
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  <option value="">Marka seçin…</option>
                  {vehicleBrandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Araç</span>
                <select
                  value={vehicleId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setVehicleId(next);
                    void updateListPriceFromVehicle(next);
                  }}
                  disabled={formState.status === "saving" || !vehicleBrand.trim()}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  <option value="">{vehicleBrand.trim() ? "Araç seçin…" : "Önce marka seçin…"}</option>
                  {vehiclesFiltered.map((v) => (
                    <option key={String(v.id)} value={String(v.id)}>
                      {vehicleOptionLabel(v)}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Min.Adet</span>
                <input
                  value={minVehicleCount}
                  onChange={(e) => setMinVehicleCount(e.target.value)}
                  inputMode="numeric"
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Özel Fiyat</span>
                <input
                  value={specialPrice}
                  onChange={(e) => setSpecialPrice(formatTryInput(e.target.value))}
                  inputMode="numeric"
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Bayi Fiyatı</span>
                <input
                  value={dealerPrice}
                  onChange={(e) => setDealerPrice(formatTryInput(e.target.value))}
                  inputMode="numeric"
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Liste Fiyatı</span>
                <input
                  value={listPrice}
                  onChange={(e) => setListPrice(formatTryInput(e.target.value))}
                  inputMode="numeric"
                  placeholder="(Opsiyonel)"
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Bayi Adı</span>
                <select
                  value={dealerId}
                  onChange={(e) => setDealerId(e.target.value)}
                  disabled={formState.status === "saving"}
                  style={{ padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                >
                  {dealersFiltered.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {dealerOptionLabel(d)}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                <span style={{ fontSize: 12, color: "rgba(17,24,39,0.7)" }}>Özel Not</span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={formState.status === "saving"}
                  rows={3}
                  placeholder="(Opsiyonel)"
                  style={{
                    padding: "9px 11px",
                    borderRadius: 10,
                    border: "1px solid rgba(0,0,0,0.15)",
                    font: "inherit",
                    resize: "vertical",
                  }}
                />
              </label>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <button
                type="button"
                onClick={() => void onSave()}
                disabled={formState.status === "saving"}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  background: "#111827",
                  color: "#fff",
                  borderRadius: 10,
                  padding: "9px 11px",
                  cursor: formState.status === "saving" ? "not-allowed" : "pointer",
                  font: "inherit",
                }}
              >
                Kaydet
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {historyOpen ? (
        <div
          onClick={() => {
            setHistoryOpen(false);
            setHistoryVehicle(null);
            setHistoryState({ status: "idle" });
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "grid",
            placeItems: "center",
            padding: 16,
            zIndex: 70,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(860px, 100%)",
              maxHeight: "min(85vh, 720px)",
              overflow: "auto",
              background: "white",
              borderRadius: 14,
              border: "1px solid rgba(0,0,0,0.12)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
              padding: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <strong>Fiyat Geçmişi</strong>
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen(false);
                  setHistoryVehicle(null);
                  setHistoryState({ status: "idle" });
                }}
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

            <div style={{ marginTop: 8, color: "rgba(17,24,39,0.75)", fontSize: 13 }}>
              {historyVehicle ? historyVehicle.label : ""}
            </div>

            {historyState.status === "loading" ? <p style={{ marginTop: 12 }}>Yükleniyor…</p> : null}
            {historyState.status === "error" ? <p style={{ marginTop: 12, color: "#b91c1c" }}>{historyState.message}</p> : null}

            {historyState.status === "success" ? (
              <div style={{ marginTop: 12 }}>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0 }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: "left", fontSize: 12, color: "rgba(17,24,39,0.7)", borderBottom: "1px solid rgba(0,0,0,0.08)", padding: "10px 12px" }}>Dönem</th>
                        <th style={{ textAlign: "right", fontSize: 12, color: "rgba(17,24,39,0.7)", borderBottom: "1px solid rgba(0,0,0,0.08)", padding: "10px 12px" }}>Liste Fiyatı</th>
                        <th style={{ textAlign: "right", fontSize: 12, color: "rgba(17,24,39,0.7)", borderBottom: "1px solid rgba(0,0,0,0.08)", padding: "10px 12px" }}>Bayi Fiyatı</th>
                        <th style={{ textAlign: "right", fontSize: 12, color: "rgba(17,24,39,0.7)", borderBottom: "1px solid rgba(0,0,0,0.08)", padding: "10px 12px" }}>Özel Fiyat</th>
                        <th style={{ textAlign: "right", fontSize: 12, color: "rgba(17,24,39,0.7)", borderBottom: "1px solid rgba(0,0,0,0.08)", padding: "10px 12px" }}>Avantaj</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyRows.length ? (
                        historyRows.map((x) => {
                          const pct = x.pctChangeVsPrev;
                          const isUp = typeof pct === "number" ? pct > 0 : false;
                          const isDown = typeof pct === "number" ? pct < 0 : false;
                          const pctText =
                            typeof pct === "number"
                              ? new Intl.NumberFormat("tr-TR", {
                                  style: "percent",
                                  maximumFractionDigits: Math.abs(pct) >= 0.1 ? 1 : 2,
                                }).format(pct)
                              : "";

                          return (
                            <tr key={x.key}>
                              <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)" }}>
                                <div style={{ display: "grid", gap: 2 }}>
                                  <div>{x.period}</div>
                                  <div style={{ fontSize: 12, color: "rgba(17,24,39,0.55)", fontVariantNumeric: "tabular-nums" }}>
                                    {formatIsoDateTr(x.dateKey)}
                                  </div>
                                </div>
                              </td>
                              <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>
                                <div style={{ display: "grid", justifyItems: "end", gap: 6 }}>
                                  <div>{formatTry(x.list_price)}</div>
                                  {typeof pct === "number" ? (
                                    <span
                                      title="Bir önceki fiyata göre değişim"
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 6,
                                        fontSize: 12,
                                        padding: "3px 8px",
                                        borderRadius: 999,
                                        border: `1px solid ${isUp ? "rgba(22,163,74,0.25)" : isDown ? "rgba(220,38,38,0.25)" : "rgba(0,0,0,0.12)"}`,
                                        background: isUp ? "rgba(22,163,74,0.10)" : isDown ? "rgba(220,38,38,0.10)" : "rgba(0,0,0,0.04)",
                                        color: isUp ? "#166534" : isDown ? "#991b1b" : "rgba(17,24,39,0.65)",
                                        fontVariantNumeric: "tabular-nums",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      <span style={{ fontSize: 11 }}>{isUp ? "▲" : isDown ? "▼" : "•"}</span>
                                      <span>{pctText}</span>
                                      <span style={{ color: "rgba(17,24,39,0.55)" }}>{isUp ? "artış" : isDown ? "azalış" : "değişim yok"}</span>
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                              <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(x.dealer_price)}</td>
                              <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(x.special_price)}</td>
                              <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(x.advantage)}</td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={5} style={{ padding: "12px", color: "#6b7280" }}>
                            Bu araç için fiyat geçmişi bulunamadı.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}
