"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

type ApiOk = {
  ok: true;
  data: Array<Record<string, unknown>>;
  count?: number;
  totals?: { offerCount: number; consultancyTotal: number };
  latencyMs?: number;
};

type ApiErr = { ok: false; error: string; latencyMs?: number };

type ApprovedConsultancyApi = ApiOk | ApiErr;

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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

function formatMoneyTry(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(value)
    : "-";
}

function parseDateLike(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map((x) => Number(x));
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
    const dt = new Date(y, m - 1, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function getEffectiveOfferDate(row: unknown): Date | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;

  const offerDate = r["offer_date"];
  const approvedDate = r["approved_date"];
  const createdAt = r["created_at"];

  return (
    parseDateLike(offerDate) ??
    parseDateLike(approvedDate) ??
    parseDateLike(createdAt)
  );
}

function formatEffectiveOfferDate(row: unknown): string {
  const d = getEffectiveOfferDate(row);
  if (!d) return "-";
  return d.toLocaleDateString("tr-TR");
}

function customerLabel(customer: unknown, fallbackId: string): string {
  if (customer && typeof customer === "object") {
    const c = customer as Record<string, unknown>;
    const company = typeof c.company_name === "string" ? c.company_name : "";

    const first =
      (typeof c.first_name === "string" && c.first_name) ||
      (typeof c.firstname === "string" && c.firstname) ||
      "";
    const last =
      (typeof c.last_name === "string" && c.last_name) ||
      (typeof c.lastname === "string" && c.lastname) ||
      "";
    const fullName = [first, last].filter(Boolean).join(" ").trim();
    const name =
      company ||
      (typeof c.customer_name === "string" && c.customer_name) ||
      fullName ||
      (typeof c.name === "string" && c.name) ||
      (typeof c.title === "string" && c.title) ||
      "";

    if (name) return name;
  }

  return fallbackId || "-";
}

function vehicleLabel(vehicle: unknown, fallbackId: string): string {
  if (vehicle && typeof vehicle === "object") {
    const v = vehicle as Record<string, unknown>;

    const parts = [
      typeof v.brand === "string" ? v.brand : null,
      typeof v.make === "string" ? v.make : null,
      typeof v.model === "string" ? v.model : null,
      typeof v.package_name === "string" ? v.package_name : null,
      typeof v.engine_power === "string" ? v.engine_power : null,
      typeof v.trim === "string" ? v.trim : null,
      typeof v.version === "string" ? v.version : null,
      typeof v.engine === "string" ? v.engine : null,
      typeof v.fuel === "string" ? v.fuel : null,
      typeof v.gearbox === "string" ? v.gearbox : null,
    ].filter((p): p is string => Boolean(p));

    if (parts.length > 0) return parts.join(" ");

    const name =
      (typeof v.vehicle_name === "string" && v.vehicle_name) ||
      (typeof v.name === "string" && v.name) ||
      "";

    if (name) return name;
  }

  return fallbackId || "-";
}

export function ApprovedConsultancyReport() {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
        status: "success";
        data: Array<Record<string, unknown>>;
        totals: { offerCount: number; consultancyTotal: number };
      }
  >({ status: "loading" });

  const [search, setSearch] = useState("");
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function run() {
      try {
        const res = await fetch("/api/reports/consultancy-approved?limit=5000", {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as ApprovedConsultancyApi | null;
        if (!json) throw new Error("Invalid response");
        if (json.ok === false) throw new Error(json.error);

        setState({
          status: "success",
          data: json.data ?? [],
          totals: json.totals ?? { offerCount: json.data?.length ?? 0, consultancyTotal: 0 },
        });
      } catch (error) {
        setState({ status: "error", message: error instanceof Error ? error.message : "Unknown error" });
      }
    }

    void run();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (state.status !== "success") {
      setToolbarHeight(0);
      return;
    }

    const el = toolbarRef.current;
    if (!el) return;

    const update = () => setToolbarHeight(el.getBoundingClientRect().height);
    const raf = requestAnimationFrame(() => update());

    if (typeof ResizeObserver === "undefined") return () => cancelAnimationFrame(raf);

    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [state.status]);

  const filtered = useMemo(() => {
    if (state.status !== "success") return [] as Array<Record<string, unknown>>;

    const q = search.trim();
    const base = state.data;
    const effectiveSorted = [...base].sort((a, b) => {
      const da = getEffectiveOfferDate(a)?.getTime() ?? 0;
      const db = getEffectiveOfferDate(b)?.getTime() ?? 0;
      return db - da;
    });

    if (!q) return effectiveSorted;
    const nq = normalize(q);

    return effectiveSorted.filter((row) => {
      const id = String((row as any).id ?? "");
      const offerNo = String((row as any).offer_no ?? id);
      const customerId = String((row as any).customer_id ?? "");
      const vehicleId = String((row as any).vehicle_id ?? "");
      const customer = customerLabel((row as any).customer, customerId);
      const vehicle = vehicleLabel((row as any).vehicle, vehicleId);
      const haystack = normalize([offerNo, customer, vehicle].join(" "));
      return haystack.includes(nq);
    });
  }, [search, state]);

  const filteredTotal = useMemo(() => {
    if (state.status !== "success") return 0;
    return filtered.reduce((acc, r) => acc + (getNumber(r, "consultancy_total") ?? 0), 0);
  }, [filtered, state.status]);

  return (
    <section style={{ marginTop: 12 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Danışmanlık Geliri (Onaylı Teklifler) — Detay</h2>

      {state.status === "loading" ? <p style={{ marginTop: 8 }}>Loading…</p> : null}
      {state.status === "error" ? <p style={{ marginTop: 8, color: "#b91c1c" }}>{state.message}</p> : null}

      {state.status === "success" ? (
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
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ara: teklif no / müşteri / araç"
                aria-label="Onaylı teklif arama"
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
                {filtered.length} / {state.data.length}
              </span>

              <span style={{ flex: "1 1 auto" }} />

              <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                <span style={{ color: "rgba(17,24,39,0.7)" }}>Toplam Danışmanlık:</span>
                <strong style={{ fontSize: 14 }}>{formatMoneyTry(state.totals.consultancyTotal)}</strong>
                {search.trim() ? (
                  <span style={{ color: "rgba(17,24,39,0.7)" }}>Filtreli: {formatMoneyTry(filteredTotal)}</span>
                ) : null}
              </div>
            </div>
          </div>

          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 960 }}>
            <thead>
              <tr>
                {[
                  { key: "offer_no", label: "Teklif No", align: "left" as const },
                  { key: "customer", label: "Müşteri", align: "left" as const },
                  { key: "vehicle", label: "Araç", align: "left" as const },
                  { key: "vehicle_count", label: "Adet", align: "right" as const },
                  { key: "consultancy_total", label: "Danışmanlık Ücreti", align: "right" as const },
                  { key: "created_at", label: "Teklif Tarihi", align: "left" as const },
                ].map((h) => (
                  <th
                    key={h.key}
                    style={{
                      position: "sticky",
                      top: toolbarHeight,
                      zIndex: 4,
                      background: "#f3f4f6",
                      boxShadow: "inset 0 -1px 0 rgba(0,0,0,0.08)",
                      textAlign: h.align,
                      padding: "10px 12px",
                      whiteSpace: "nowrap",
                      fontSize: 12.5,
                    }}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, index) => {
                const id = String((row as any).id ?? index);
                const offerNo = String((row as any).offer_no ?? id);
                const customerId = String((row as any).customer_id ?? "");
                const vehicleId = String((row as any).vehicle_id ?? "");

                const customer = customerLabel((row as any).customer, customerId);
                const vehicle = vehicleLabel((row as any).vehicle, vehicleId);
                const adet = typeof (row as any).vehicle_count === "number" ? (row as any).vehicle_count : "-";
                const consultancy = getNumber(row, "consultancy_total");
                const date = formatEffectiveOfferDate(row);

                return (
                  <tr key={id} style={{ borderTop: index === 0 ? "none" : "1px solid rgba(0,0,0,0.08)" }}>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>
                      <Link
                        href={`/offers/${id}`}
                        style={{ color: "#111827", textDecoration: "underline", textUnderlineOffset: 3 }}
                      >
                        {offerNo}
                      </Link>
                    </td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{customer}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, minWidth: 420 }} title={vehicle}>
                      {vehicle}
                    </td>
                    <td
                      style={{
                        padding: "10px 12px",
                        fontSize: 13.5,
                        whiteSpace: "nowrap",
                        textAlign: "right",
                        color: "rgba(17,24,39,0.7)",
                        fontWeight: 700,
                      }}
                    >
                      {adet}
                    </td>
                    <td
                      style={{
                        padding: "10px 12px",
                        fontSize: 13.5,
                        whiteSpace: "nowrap",
                        textAlign: "right",
                        fontWeight: 700,
                      }}
                    >
                      {formatMoneyTry(consultancy)}
                    </td>
                    <td style={{ padding: "10px 12px", fontSize: 13.5, whiteSpace: "nowrap" }}>{date}</td>
                  </tr>
                );
              })}

              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ padding: 14, color: "rgba(17,24,39,0.7)", fontStyle: "italic" }}
                  >
                    Henüz onaylı teklif yok.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
