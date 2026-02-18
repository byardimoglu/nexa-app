"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { decodeHtmlEntities } from "@/lib/sifiraracal/text";
import { normalizeFuelType, normalizeTransmission } from "@/lib/sifiraracal/priceList";
import { getVehicleImageUrl } from "@/lib/vehicles/images";

type ApiOk = { ok: true; data: Array<Record<string, unknown>>; count?: number; latencyMs?: number };
type ApiErr = { ok: false; error: string; latencyMs?: number };

type VehiclesApi = ApiOk | ApiErr;
type VehiclePricesApi = ApiOk | ApiErr;
type OpportunitiesApi = ApiOk | ApiErr;

type VehicleRow = Record<string, unknown>;

type PriceRow = Record<string, unknown>;

type OpportunityHistoryRow = {
  id: string;
  vehicle_id: string;
  deal_date: string | null;
  special_price: number | null;
  dealer_price: number | null;
};

function VehicleImage({ vehicle, size }: { vehicle: VehicleRow; size: "thumb" | "card" }) {
  const [src, setSrc] = useState(() => getVehicleImageUrl(vehicle));

  useEffect(() => {
    setSrc(getVehicleImageUrl(vehicle));
  }, [vehicle]);

  const isCard = size === "card";

  return (
    <img
      src={src}
      alt={decodeHtmlEntities(getString(vehicle, "model")) || "Araç"}
      loading="lazy"
      width={isCard ? 420 : 64}
      height={isCard ? 240 : 40}
      onError={() => {
        if (src !== "/vehicle-images/_placeholder.svg") {
          setSrc("/vehicle-images/_placeholder.svg");
        }
      }}
      style={
        isCard
          ? {
              width: "100%",
              height: 150,
              objectFit: "cover",
              borderRadius: 10,
              background: "#f3f4f6",
              border: "1px solid rgba(0,0,0,0.08)",
            }
          : {
              width: 64,
              height: 40,
              objectFit: "cover",
              borderRadius: 8,
              background: "#f3f4f6",
              border: "1px solid rgba(0,0,0,0.08)",
              display: "block",
            }
      }
    />
  );
}

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatTransmissionOnly(raw: string): string {
  const t = raw.trim();
  if (!t) return "-";
  if (/\bManuel\b/i.test(t)) return "Manuel";
  if (/\bOtomatik\b/i.test(t)) return "Otomatik";
  return "-";
}

function formatFuelOnly(raw: string): string {
  const t = raw.trim();
  if (!t) return "-";
  if (/\bDizel\b/i.test(t)) return "Dizel";
  if (/\bElektrik\b/i.test(t)) return "Elektrik";
  if (/\bBenzin\b/i.test(t) || /\bHibrit\b/i.test(t) || /\bPlug-?in\b/i.test(t)) return "Benzin";
  return "-";
}

function getEffectivePackageName(vehicle: VehicleRow): string {
  return decodeHtmlEntities(getString(vehicle, "package_name")).trim();
}

function getEffectiveTransmission(vehicle: VehicleRow): string {
  const pkg = getEffectivePackageName(vehicle);
  const raw = normalizeTransmission(pkg) || getString(vehicle, "transmission");
  return formatTransmissionOnly(raw);
}

function getEffectiveFuelType(vehicle: VehicleRow): string {
  const pkg = getEffectivePackageName(vehicle);
  const raw = normalizeFuelType(pkg) || getString(vehicle, "fuel_type");
  return formatFuelOnly(raw);
}

function formatMoney(value: number | null): string {
  if (typeof value !== "number") return "-";
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatTry(value: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.trunc(value))}₺`;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("tr-TR");
}

function formatEngineCc(vehicle: VehicleRow): string {
  // Prefer explicit cc if it exists in package_name (e.g. "2184cc").
  const packageName = getString(vehicle, "package_name");
  const m = packageName.match(/\b(\d{3,5})\s*cc\b/i);
  if (m?.[1]) return `${m[1]}cc`;

  // Otherwise best-effort derive from engine_volume in liters (e.g. "2.2" -> "2200cc").
  const litersText = getString(vehicle, "engine_volume");
  const liters = litersText ? Number(litersText.replace(",", ".")) : NaN;
  if (Number.isFinite(liters) && liters > 0) {
    const cc = Math.round(liters * 1000);
    return `${cc}cc`;
  }

  return "-";
}

function vehicleLabel(v: VehicleRow): string {
  // Prefer our own DB schema fields first.
  const brand = decodeHtmlEntities(getString(v, "brand"));
  const model = decodeHtmlEntities(getString(v, "model"));
  const packageName = decodeHtmlEntities(getString(v, "package_name"));
  if (brand || model || packageName) {
    const s = [brand, model, packageName].filter(Boolean).join(" ");
    return s
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b(\d{2,3})\s*HP\b/gi, "$1 HP");
  }

  const parts = [
    getString(v, "brand"),
    getString(v, "make"),
    getString(v, "model"),
    getString(v, "vehicle_model"),
    getString(v, "trim"),
    getString(v, "version"),
    getString(v, "package"),
    getString(v, "donanim"),
    getString(v, "engine"),
    getString(v, "fuel"),
    getString(v, "gearbox"),
  ].filter(Boolean);

  if (parts.length) {
    // de-dupe adjacent duplicates (brand/make, model/vehicle_model etc.)
    const dedup: string[] = [];
    for (const p of parts) {
      if (dedup[dedup.length - 1] !== p) dedup.push(p);
    }
    return dedup.join(" ");
  }

  return getString(v, "vehicle_name") || getString(v, "name") || getString(v, "id") || "-";
}

function pickLatestPrice(rows: PriceRow[]): PriceRow | null {
  if (!rows.length) return null;
  // Prefer higher price_date, then created_at
  const sorted = [...rows].sort((a, b) => {
    const ad = getString(a, "price_date");
    const bd = getString(b, "price_date");
    if (ad !== bd) return bd.localeCompare(ad);
    const ac = getString(a, "created_at");
    const bc = getString(b, "created_at");
    return bc.localeCompare(ac);
  });
  return sorted[0] ?? null;
}

function normalizeForDedupe(value: unknown): string {
  return decodeHtmlEntities(typeof value === "string" ? value : "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function makeVehicleCompositeKey(v: VehicleRow): string {
  return [
    normalizeForDedupe(getString(v, "brand")),
    normalizeForDedupe(getString(v, "model")),
    String((v as Record<string, unknown>).model_year ?? ""),
    normalizeForDedupe(getString(v, "package_name")),
  ].join("|");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pickInt(summary: Record<string, unknown>, key: string): number | null {
  const v = summary[key];
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  return null;
}

function formatSyncSummary(summary: unknown): string {
  if (!isRecord(summary)) return "";

  const writes = pickInt(summary, "writes");
  const carryForwarded = pickInt(summary, "carryForwarded");
  const missingAfter =
    pickInt(summary, "missingAfterCarryForward") ?? pickInt(summary, "missingAfterSync") ?? null;
  const brandsTouched = pickInt(summary, "brandsTouched");
  const brandsTotal = pickInt(summary, "brandsTotal");

  const parts: string[] = [];

  if (typeof writes === "number") parts.push(`Güncellenen: ${writes}`);
  if (typeof carryForwarded === "number" && carryForwarded > 0) parts.push(`Taşınan: ${carryForwarded}`);
  if (typeof missingAfter === "number" && missingAfter > 0) parts.push(`Eksik: ${missingAfter}`);

  if (typeof brandsTouched === "number" && typeof brandsTotal === "number" && brandsTotal > 0) {
    parts.push(`Marka: ${brandsTouched}/${brandsTotal}`);
  }

  return parts.length ? parts.join(" • ") : "";
}

export function VehiclePricesPanel() {
  const [state, setState] = useState<
    | { status: "idle" | "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; vehicles: VehicleRow[]; prices: PriceRow[] }
  >({ status: "idle" });

  const [search, setSearch] = useState("");
  const [view, setView] = useState<"table" | "cards">("table");

  const [brandFilter, setBrandFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [fuelFilter, setFuelFilter] = useState("");
  const [transmissionFilter, setTransmissionFilter] = useState("");

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

  const [syncState, setSyncState] = useState<
    | { status: "idle" }
    | { status: "syncing" }
    | { status: "error"; message: string }
    | { status: "success"; summary: unknown }
  >({ status: "idle" });

  const [hiddenDupesCount, setHiddenDupesCount] = useState(0);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyVehicle, setHistoryVehicle] = useState<{ id: string; label: string } | null>(null);
  const [historyState, setHistoryState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; opps: OpportunityHistoryRow[] }
  >({ status: "idle" });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      function pickNewerByCreatedAt(a: Record<string, unknown>, b: Record<string, unknown>) {
        const ac = getString(a, "created_at");
        const bc = getString(b, "created_at");
        // ISO strings sort lexicographically.
        if (ac && bc) return bc.localeCompare(ac) > 0 ? b : a;
        if (bc && !ac) return b;
        return a;
      }

      function dedupeById(rows: Array<Record<string, unknown>>) {
        const byId = new Map<string, Record<string, unknown>>();
        const noId: Array<Record<string, unknown>> = [];

        for (const r of rows) {
          const id = getString(r, "id");
          if (!id) {
            noId.push(r);
            continue;
          }
          const prev = byId.get(id);
          byId.set(id, prev ? pickNewerByCreatedAt(prev, r) : r);
        }

        return [...byId.values(), ...noId];
      }

      async function fetchAllPages(path: string, pageLimit: number, maxPages: number) {
        const all: Array<Record<string, unknown>> = [];
        let offset: number | null = 0;

        for (let page = 0; offset !== null; page += 1) {
          if (page >= maxPages) {
            throw new Error(
              `${path}: Sayfalama sınırına takıldı (maxPages=${maxPages}). Eksik veri göstermemek için durduruldu.`
            );
          }

          const res = await fetch(`${path}${path.includes("?") ? "&" : "?"}limit=${pageLimit}&offset=${offset}`,
            { cache: "no-store" },
          );
          const json = (await res.json().catch(() => null)) as (ApiOk & { nextOffset?: number | null }) | ApiErr | null;
          if (!json) throw new Error(`${path}: geçersiz yanıt`);
          if (json.ok === false) throw new Error(json.error);

          const chunk = json.data ?? [];
          all.push(...chunk);

          // Prefer server-provided nextOffset; fallback to "if chunk smaller than limit => done".
          if (typeof (json as { nextOffset?: unknown }).nextOffset === "number") {
            offset = (json as { nextOffset: number }).nextOffset;
          } else {
            offset = chunk.length === pageLimit ? offset + pageLimit : null;
          }
        }

        return all;
      }

      const [vehicles, prices] = await Promise.all([
        fetchAllPages("/api/vehicles", 500, 50),
        // IMPORTANT: don't silently truncate; some vehicles may have older latest prices.
        fetchAllPages("/api/vehicle-prices", 1000, 1000),
      ]);

      // De-dupe to avoid duplicate React keys if pagination overlaps.
      const vehiclesUniq = dedupeById(vehicles);
      const pricesUniq = dedupeById(prices);

      // Hide duplicate vehicles that only differ by DB id.
      // This prevents confusing repeated rows in the UI when the DB contains duplicates.
      const byComposite = new Map<string, Record<string, unknown>>();
      let hidden = 0;
      for (const v of vehiclesUniq) {
        const k = makeVehicleCompositeKey(v);
        const prev = byComposite.get(k);
        if (!prev) {
          byComposite.set(k, v);
          continue;
        }
        byComposite.set(k, pickNewerByCreatedAt(prev, v));
        hidden += 1;
      }

      setHiddenDupesCount(hidden);
      const vehiclesDeduped = [...byComposite.values()];

      setState({ status: "ready", vehicles: vehiclesDeduped, prices: pricesUniq });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openHistory = useCallback(async (vehicleId: string, label: string) => {
    if (!vehicleId) return;

    setHistoryOpen(true);
    setHistoryVehicle({ id: vehicleId, label });
    setHistoryState({ status: "loading" });

    try {
      const oppsRes = await fetch(`/api/opportunities?vehicle_id=${encodeURIComponent(vehicleId)}&all=1&limit=1000`, {
        cache: "no-store",
      });
      const oppsJson = (await oppsRes.json().catch(() => null)) as OpportunitiesApi | null;
      if (!oppsJson) throw new Error("Geçersiz yanıt (fırsatlar)");
      if (oppsJson.ok === false) throw new Error(oppsJson.error);

      const rows = (oppsJson.data ?? []).map((r) => {
        const id = getString(r, "id") || "";
        const vehicle_id = getString(r, "vehicle_id") || vehicleId;
        const deal_date = getString(r, "deal_date") || null;
        const special_price = toNumber((r as Record<string, unknown>).special_price);
        const dealer_price = toNumber((r as Record<string, unknown>).dealer_price);
        return {
          id,
          vehicle_id,
          deal_date,
          special_price,
          dealer_price,
        } satisfies OpportunityHistoryRow;
      });

      setHistoryState({ status: "success", opps: rows });
    } catch (e) {
      setHistoryState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }, []);

  const historyRows = useMemo(() => {
    if (!historyVehicle || state.status !== "ready") {
      return [] as Array<{
        key: string;
        period: string;
        dateKey: string;
        monthKey: string;
        list_price: number | null;
        special_price: number | null;
        dealer_price: number | null;
        pctChangeVsPrev: number | null;
      }>;
    }

    const priceRows = state.prices
      .filter((p) => getString(p, "vehicle_id") === historyVehicle.id)
      .map((p) => {
        const price_date = getString(p, "price_date");
        const created_at = getString(p, "created_at");
        const list_price = toNumber((p as Record<string, unknown>).list_price) ?? null;
        return { price_date, created_at, list_price };
      })
      .filter((p) => Boolean(p.price_date))
      .sort((a, b) => {
        // Chronological ASC for correct Zam numbering.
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

    // Build unique price change points per month in chronological order.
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
        // Collapse consecutive duplicates to avoid Zam spam,
        // but keep the date updated to the latest capture day.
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
    const opps = historyState.status === "success" ? historyState.opps : [];
    const oppByMonth = new Map<string, OpportunityHistoryRow>();
    for (const r of opps) {
      const dd = r.deal_date ? String(r.deal_date) : "";
      const key = dd ? dd.slice(0, 7) : "";
      if (!key) continue;
      if (!oppByMonth.has(key)) oppByMonth.set(key, r);
    }

    // Sort newest first for display.
    const sorted = [...changePoints].sort((a, b) => b.price_date.localeCompare(a.price_date));

    return sorted.map((p, i) => {
      const period = p.idxInMonth === 0 ? p.monthKey : `${p.monthKey}/Zam${p.idxInMonth}`;

      const prev = sorted[i + 1];
      const prevPrice = prev?.list_price;
      const curPrice = p.list_price;
      const pctChangeVsPrev =
        typeof prevPrice === "number" && prevPrice > 0 && typeof curPrice === "number" && curPrice !== prevPrice
          ? (curPrice - prevPrice) / prevPrice
          : null;

      const o = oppByMonth.get(p.monthKey);
      const sp = o?.special_price ?? null;
      const dp = o?.dealer_price ?? null;

      return {
        key: `${p.monthKey}|${p.price_date}|${p.idxInMonth}`,
        period,
        dateKey: p.price_date,
        monthKey: p.monthKey,
        list_price: p.list_price,
        special_price: sp,
        dealer_price: dp,
        pctChangeVsPrev,
      };
    });
  }, [historyState, historyVehicle, state]);

  useEffect(() => {
    if (state.status !== "ready") {
      setToolbarHeight(0);
      return;
    }

    const el = toolbarRef.current;
    if (!el) return;

    const update = () => setToolbarHeight(el.getBoundingClientRect().height);
    // Ensure we measure after layout.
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

  const rows = useMemo(() => {
    if (state.status !== "ready") return [] as Array<{
      vehicle: VehicleRow;
      latest: PriceRow | null;
    }>;

    const pricesByVehicleId = new Map<string, PriceRow[]>();
    for (const p of state.prices) {
      const vid = getString(p, "vehicle_id");
      if (!vid) continue;
      const list = pricesByVehicleId.get(vid) ?? [];
      list.push(p);
      pricesByVehicleId.set(vid, list);
    }

    return state.vehicles
      .map((v) => {
        const vid = getString(v, "id");
        const plist = vid ? pricesByVehicleId.get(vid) ?? [] : [];
        return { vehicle: v, latest: pickLatestPrice(plist) };
      })
      .sort((a, b) => vehicleLabel(a.vehicle).localeCompare(vehicleLabel(b.vehicle), "tr"));
  }, [state]);

  // Keep dependent filters consistent.
  useEffect(() => {
    setModelFilter("");
  }, [brandFilter]);

  const brandOptions = useMemo(() => {
    const set = new Set<string>();
    for (const { vehicle } of rows) {
      const v = decodeHtmlEntities(getString(vehicle, "brand")).trim();
      if (v) set.add(v);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [rows]);

  const modelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const { vehicle } of rows) {
      const brand = decodeHtmlEntities(getString(vehicle, "brand")).trim();
      if (brandFilter && brand !== brandFilter) continue;
      const model = decodeHtmlEntities(getString(vehicle, "model")).trim();
      if (model) set.add(model);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [rows, brandFilter]);

  const fuelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const { vehicle } of rows) {
      const brand = decodeHtmlEntities(getString(vehicle, "brand")).trim();
      const model = decodeHtmlEntities(getString(vehicle, "model")).trim();
      if (brandFilter && brand !== brandFilter) continue;
      if (modelFilter && model !== modelFilter) continue;
      const fuel = getEffectiveFuelType(vehicle);
      if (fuel && fuel !== "-") set.add(fuel);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [rows, brandFilter, modelFilter]);

  const transmissionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const { vehicle } of rows) {
      const brand = decodeHtmlEntities(getString(vehicle, "brand")).trim();
      const model = decodeHtmlEntities(getString(vehicle, "model")).trim();
      if (brandFilter && brand !== brandFilter) continue;
      if (modelFilter && model !== modelFilter) continue;
      const t = getEffectiveTransmission(vehicle);
      if (t && t !== "-") set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [rows, brandFilter, modelFilter]);

  const filteredRows = useMemo(() => {
    let next = rows;

    if (brandFilter) {
      next = next.filter(({ vehicle }) => decodeHtmlEntities(getString(vehicle, "brand")).trim() === brandFilter);
    }

    if (modelFilter) {
      next = next.filter(({ vehicle }) => decodeHtmlEntities(getString(vehicle, "model")).trim() === modelFilter);
    }

    if (fuelFilter) {
      next = next.filter(({ vehicle }) => getEffectiveFuelType(vehicle) === fuelFilter);
    }

    if (transmissionFilter) {
      next = next.filter(({ vehicle }) => getEffectiveTransmission(vehicle) === transmissionFilter);
    }

    const q = search.trim();
    if (!q) return next;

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
    return next.filter(({ vehicle, latest }) => {
      const pkg = getEffectivePackageName(vehicle);
      const transmission = getEffectiveTransmission(vehicle);
      const fuelType = getEffectiveFuelType(vehicle);
      const haystack = normalize(
        [
          vehicleLabel(vehicle),
          getString(vehicle, "brand"),
          getString(vehicle, "model"),
          pkg,
          getString(vehicle, "engine_volume"),
          transmission,
          fuelType,
          latest ? String(getNumber(latest, "list_price") ?? "") : "",
        ].join(" ")
      );
      return haystack.includes(nq);
    });
  }, [
    rows,
    search,
    brandFilter,
    modelFilter,
    fuelFilter,
    transmissionFilter,
  ]);

  const missingPriceCount = useMemo(() => {
    return rows.reduce((acc, r) => acc + (r.latest ? 0 : 1), 0);
  }, [rows]);

  async function onSync() {
    setSyncState({ status: "syncing" });
    try {
      const res = await fetch("/api/vehicle-prices/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; summary?: unknown }
        | { ok: false; error: string }
        | null;

      if (!json) throw new Error("Sync: geçersiz yanıt");
      if (json.ok === false) throw new Error(json.error);

      setSyncState({ status: "success", summary: json.summary ?? null });
      await load();
    } catch (e) {
      setSyncState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
    }
  }

  return (
    <section style={{ marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16, letterSpacing: "-0.01em" }}>Araçlar & Liste Fiyatları</h2>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            onClick={() => void load()}
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: "#fff",
              borderRadius: 10,
              padding: "8px 10px",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            Yenile
          </button>
          <button
            type="button"
            onClick={() => void onSync()}
            disabled={syncState.status === "syncing"}
            style={{
              border: "1px solid rgba(0,0,0,0.15)",
              background: syncState.status === "syncing" ? "#e5e7eb" : "#111827",
              color: syncState.status === "syncing" ? "#111827" : "#fff",
              borderRadius: 10,
              padding: "8px 10px",
              cursor: syncState.status === "syncing" ? "not-allowed" : "pointer",
              font: "inherit",
            }}
            title="Bu buton, endpoint kilitliyse (VEHICLE_PRICE_SYNC_KEY) çalışmayabilir."
          >
            Fiyatları Güncelle
          </button>
        </div>
      </div>

      {state.status === "ready" && missingPriceCount > 0 ? (
        <p style={{ marginTop: 10, color: "#b45309" }}>
          Uyarı: {missingPriceCount} araçta fiyat yok. (DB’de fiyat kaydı yoksa listede “-” görünür.)
        </p>
      ) : null}

      {state.status === "ready" && hiddenDupesCount > 0 ? (
        <p style={{ marginTop: 6, color: "#6b7280" }}>
          Not: {hiddenDupesCount} mükerrer araç kaydı listede gizlendi.
        </p>
      ) : null}

      {state.status === "loading" && <p style={{ marginTop: 10 }}>Yükleniyor…</p>}
      {state.status === "error" && (
        <p style={{ marginTop: 10, color: "#b91c1c" }}>
          {state.message}
          {" "}
          <span style={{ color: "#6b7280" }}>
            (Not: 3000 portunda doğru Next.js instance’ı çalışmıyorsa veri göremezsiniz.)
          </span>
        </p>
      )}

      {syncState.status === "error" && (
        <p style={{ marginTop: 10, color: "#b91c1c" }}>Sync hata: {syncState.message}</p>
      )}
      {syncState.status === "success" && (
        <p style={{ marginTop: 10, color: "#065f46" }}>
          Sync OK.{syncState.summary ? ` ${formatSyncSummary(syncState.summary)}` : ""}
        </p>
      )}

      {state.status === "ready" && (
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
              <select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                aria-label="Marka filtresi"
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                  background: "#fff",
                }}
              >
                <option value="">Tüm Markalar</option>
                {brandOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <select
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                aria-label="Model filtresi"
                disabled={modelOptions.length === 0}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                  background: modelOptions.length === 0 ? "#f3f4f6" : "#fff",
                  color: modelOptions.length === 0 ? "#6b7280" : "#111827",
                }}
              >
                <option value="">Tüm Modeller</option>
                {modelOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ara: marka / model / paket / vites / yakıt"
                aria-label="Araç arama"
                style={{
                  width: "min(680px, 100%)",
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                }}
              />

              <select
                value={transmissionFilter}
                onChange={(e) => setTransmissionFilter(e.target.value)}
                aria-label="Vites filtresi"
                disabled={transmissionOptions.length === 0}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                  background: transmissionOptions.length === 0 ? "#f3f4f6" : "#fff",
                  color: transmissionOptions.length === 0 ? "#6b7280" : "#111827",
                }}
              >
                <option value="">Tüm Vitesler</option>
                {transmissionOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={fuelFilter}
                onChange={(e) => setFuelFilter(e.target.value)}
                aria-label="Yakıt filtresi"
                disabled={fuelOptions.length === 0}
                style={{
                  border: "1px solid rgba(0,0,0,0.15)",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13.5,
                  background: fuelOptions.length === 0 ? "#f3f4f6" : "#fff",
                  color: fuelOptions.length === 0 ? "#6b7280" : "#111827",
                }}
              >
                <option value="">Tüm Yakıtlar</option>
                {fuelOptions.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>

              {search.trim() || brandFilter || modelFilter || fuelFilter || transmissionFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setBrandFilter("");
                    setModelFilter("");
                    setFuelFilter("");
                    setTransmissionFilter("");
                  }}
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
                {filteredRows.length} / {rows.length}
              </span>

              <span style={{ flex: "1 1 auto" }} />

              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setView("table")}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: view === "table" ? "#111827" : "#fff",
                    color: view === "table" ? "#fff" : "#111827",
                    borderRadius: 10,
                    padding: "7px 10px",
                    cursor: "pointer",
                    fontSize: 13.5,
                  }}
                >
                  Tablo
                </button>
                <button
                  type="button"
                  onClick={() => setView("cards")}
                  style={{
                    border: "1px solid rgba(0,0,0,0.15)",
                    background: view === "cards" ? "#111827" : "#fff",
                    color: view === "cards" ? "#fff" : "#111827",
                    borderRadius: 10,
                    padding: "7px 10px",
                    cursor: "pointer",
                    fontSize: 13.5,
                  }}
                >
                  Kart
                </button>
              </div>
            </div>
          </div>

          {view === "cards" ? (
            <div style={{ padding: 12 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: 12,
                  alignItems: "stretch",
                }}
              >
                {filteredRows.map(({ vehicle, latest }, index) => {
                  const vehicleId = getString(vehicle, "id");
                  const key = vehicleId || String(index);
                  const label = vehicleLabel(vehicle);
                  const engineCc = formatEngineCc(vehicle);
                  const transmission = getEffectiveTransmission(vehicle);
                  const fuelType = getEffectiveFuelType(vehicle);
                  const price = latest ? getNumber(latest, "list_price") : null;
                  const date = latest ? formatDate(getString(latest, "price_date")) : "-";

                  return (
                    <div
                      key={key}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void openHistory(vehicleId, label);
                        }
                      }}
                      onClick={() => void openHistory(vehicleId, label)}
                      style={{
                        border: "1px solid rgba(0,0,0,0.12)",
                        borderRadius: 12,
                        background: "#fff",
                        padding: 12,
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                        minHeight: 240,
                        cursor: vehicleId ? "pointer" : "default",
                      }}
                    >
                      <VehicleImage vehicle={vehicle} size="card" />
                      <div style={{ fontSize: 13.5, fontWeight: 600 }} title={label}>
                        {label}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, color: "rgba(17,24,39,0.75)" }}>
                        <span>{engineCc}</span>
                        <span>•</span>
                        <span>{transmission}</span>
                        <span>•</span>
                        <span>{fuelType}</span>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                          gap: 10,
                          marginTop: "auto",
                        }}
                      >
                        <div style={{ fontSize: 14, fontWeight: 700 }}>{formatMoney(price)}</div>
                        <div style={{ fontSize: 12.5, color: "rgba(17,24,39,0.65)" }}>{date}</div>
                      </div>
                    </div>
                  );
                })}

                {rows.length === 0 ? (
                  <div style={{ padding: "12px", color: "#6b7280" }}>
                    Kayıt yok. (Önce `vehicles` tablosunda araç olmalı, sonra sync çalışmalı.)
                  </div>
                ) : filteredRows.length === 0 ? (
                  <div style={{ padding: "12px", color: "#6b7280" }}>Arama sonucu bulunamadı.</div>
                ) : null}
              </div>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 1260 }}>
              <thead>
                <tr>
                  <th
                    style={{
                      position: "sticky",
                      top: toolbarHeight,
                      zIndex: 4,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Görsel
                  </th>
                  <th
                    style={{
                      position: "sticky",
                      top: toolbarHeight,
                      zIndex: 4,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: "left",
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    Araç
                  </th>
                <th
                  style={{
                    position: "sticky",
                    top: toolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Motor Hacmi (cc)
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: toolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Vites Tipi
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: toolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Yakıt Tipi
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: toolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "right",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Liste Fiyatı
                </th>
                <th
                  style={{
                    position: "sticky",
                    top: toolbarHeight,
                    zIndex: 4,
                    background: "#f3f4f6",
                    boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                    textAlign: "left",
                    padding: "10px 12px",
                    whiteSpace: "nowrap",
                    fontSize: 12.5,
                  }}
                >
                  Güncelleme Tarihi
                </th>
              </tr>
              </thead>
              <tbody>
                {filteredRows.map(({ vehicle, latest }, index) => {
                  const vehicleId = getString(vehicle, "id");
                  const key = vehicleId || String(index);
                  const label = vehicleLabel(vehicle);
                  const engineCc = formatEngineCc(vehicle);
                  const transmission = getEffectiveTransmission(vehicle);
                  const fuelType = getEffectiveFuelType(vehicle);
                  const price = latest ? getNumber(latest, "list_price") : null;
                  const date = latest ? formatDate(getString(latest, "price_date")) : "-";

                  return (
                    <tr
                      key={key}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void openHistory(vehicleId, label);
                        }
                      }}
                      onClick={() => void openHistory(vehicleId, label)}
                      style={{
                        borderTop: index === 0 ? "none" : "1px solid rgba(0,0,0,0.08)",
                        cursor: vehicleId ? "pointer" : "default",
                      }}
                    >
                      <td style={{ padding: "10px 12px", width: 92 }}>
                        <VehicleImage vehicle={vehicle} size="thumb" />
                      </td>
                      <td style={{ padding: "10px 12px", fontSize: 13.5, minWidth: 360 }} title={label}>
                        {label}
                      </td>
                      <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{engineCc}</td>
                      <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{transmission}</td>
                      <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{fuelType}</td>
                      <td
                        style={{ padding: "10px 12px", fontSize: 13.5, textAlign: "right", whiteSpace: "nowrap" }}
                      >
                        {formatMoney(price)}
                      </td>
                      <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{date}</td>
                    </tr>
                  );
                })}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "12px", color: "#6b7280" }}>
                      Kayıt yok. (Önce `vehicles` tablosunda araç olmalı, sonra sync çalışmalı.)
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "12px", color: "#6b7280" }}>
                      Arama sonucu bulunamadı.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          )}
        </div>
      )}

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
              maxHeight: "min(85vh, 760px)",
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
                  font: "inherit",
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

            {state.status !== "ready" ? <p style={{ marginTop: 12 }}>Araç fiyatları yükleniyor…</p> : null}

            {state.status === "ready" && historyState.status !== "loading" ? (
              <div style={{ marginTop: 12 }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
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
                        const advantage =
                          typeof x.dealer_price === "number" && typeof x.special_price === "number"
                            ? x.dealer_price - x.special_price
                            : null;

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
                                  {x.dateKey}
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
                                    <span style={{ color: "rgba(17,24,39,0.55)" }}>{isUp ? "artış" : isDown ? "azalış" : ""}</span>
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(x.dealer_price)}</td>
                            <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(x.special_price)}</td>
                            <td style={{ padding: "10px 12px", borderBottom: "1px solid rgba(0,0,0,0.06)", textAlign: "right" }}>{formatTry(advantage)}</td>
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
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
