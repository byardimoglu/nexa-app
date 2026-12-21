"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";

import css from "./reports.module.css";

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

function getNumber(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatMoneyTry(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value)} ₺`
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

  return parseDateLike(offerDate) ?? parseDateLike(approvedDate) ?? parseDateLike(createdAt);
}

function formatEffectiveOfferDate(row: unknown): string {
  const d = getEffectiveOfferDate(row);
  if (!d) return "-";
  return d.toLocaleDateString("tr-TR");
}

function formatApprovedDate(row: unknown): string {
  if (!row || typeof row !== "object") return "-";
  const d = parseDateLike((row as Record<string, unknown>)["approved_date"]);
  return d ? d.toLocaleDateString("tr-TR") : "-";
}

function customerLabel(customer: unknown, fallbackId: string): string {
  if (customer && typeof customer === "object") {
    const c = customer as Record<string, unknown>;
    const company = typeof c.company_name === "string" ? c.company_name : "";

    const first =
      (typeof c.first_name === "string" && c.first_name) || (typeof c.firstname === "string" && c.firstname) || "";
    const last =
      (typeof c.last_name === "string" && c.last_name) || (typeof c.lastname === "string" && c.lastname) || "";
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

/** Araç adı iki satır: marka ve model kalın, paket ve motor altında. */
function vehicleParts(vehicle: unknown, fallbackId: string): { title: string; sub: string } {
  if (vehicle && typeof vehicle === "object") {
    const v = vehicle as Record<string, unknown>;
    const str = (key: string) => (typeof v[key] === "string" && v[key] ? (v[key] as string) : null);

    const head = [str("brand"), str("make"), str("model")].filter((p): p is string => Boolean(p));
    const rest = [
      str("package_name"),
      str("engine_power"),
      str("trim"),
      str("version"),
      str("engine"),
      str("fuel"),
      str("gearbox"),
    ].filter((p): p is string => Boolean(p));

    if (head.length > 0) return { title: head.join(" "), sub: rest.join(" ") };
    if (rest.length > 0) return { title: rest.join(" "), sub: "" };

    const name = str("vehicle_name") || str("name") || "";
    if (name) return { title: name, sub: "" };
  }

  return { title: fallbackId || "-", sub: "" };
}

function vehicleLabel(vehicle: unknown, fallbackId: string): string {
  const { title, sub } = vehicleParts(vehicle, fallbackId);
  return sub ? `${title} ${sub}` : title;
}

type ApprovedVehicleRow = { vehicle_id: string; count: number; vehicle: unknown };

type ViewRow = {
  id: string;
  offerNo: string;
  customer: string;
  vehicles: Array<{ key: string; title: string; sub: string; count: number }>;
  vehicleText: string;
  adet: number | string;
  offeredCount: number | null;
  effectiveCount: number | null;
  isPartial: boolean;
  consultancy: number | null;
  date: string;
  approvedDate: string;
};

function toViewRow(row: Record<string, unknown>, index: number): ViewRow {
  const id = String(row.id ?? index);
  const offerNo = String(row.offer_no ?? id);
  const customerId = String(row.customer_id ?? "");
  const vehicleId = String(row.vehicle_id ?? "");

  const customer = customerLabel(row.customer, customerId);

  // Teklifin başlık aracı en ucuz gruptur, müşterinin aldığı araç
  // değil. Onay seçimi varsa gerçekten alınan araçları gösteririz.
  const approvedVehicleRows = row.approved_vehicle_rows as ApprovedVehicleRow[] | null | undefined;
  const vehicles = approvedVehicleRows?.length
    ? approvedVehicleRows.map((entry, i) => ({
        key: `${entry.vehicle_id}-${i}`,
        ...vehicleParts(entry.vehicle, entry.vehicle_id),
        count: entry.count,
      }))
    : approvedVehicleRows
      ? []
      : [{ key: vehicleId || "v", ...vehicleParts(row.vehicle, vehicleId), count: 1 }];
  const vehicleText = vehicles.length
    ? vehicles
        .map((v) => {
          const label = v.sub ? `${v.title} ${v.sub}` : v.title;
          return v.count > 1 ? `${label} × ${v.count}` : label;
        })
        .join(" · ")
    : "-";

  const effectiveCount = getNumber(row, "effective_vehicle_count");
  const offeredCount = getNumber(row, "vehicle_count");
  const adet = typeof effectiveCount === "number" ? effectiveCount : (offeredCount ?? "-");

  return {
    id,
    offerNo,
    customer,
    vehicles,
    vehicleText,
    adet,
    offeredCount,
    effectiveCount,
    isPartial: Boolean(row.is_partially_approved),
    consultancy: getNumber(row, "effective_consultancy_total"),
    date: formatEffectiveOfferDate(row),
    approvedDate: formatApprovedDate(row),
  };
}

function VehicleCell({ row }: { row: ViewRow }) {
  if (!row.vehicles.length) return <span className={ui.muted}>-</span>;
  return (
    <div className={css.vehList} title={row.vehicleText}>
      {row.vehicles.map((v) => (
        <div key={v.key} className={ui.cellStack}>
          <span className={ui.semibold}>
            {v.title}
            {v.count > 1 ? <span className={ui.muted}> × {v.count}</span> : null}
          </span>
          {v.sub ? <span className={ui.sub}>{v.sub}</span> : null}
        </div>
      ))}
    </div>
  );
}

function QtyCell({ row }: { row: ViewRow }) {
  return (
    <>
      <span className={css.qty}>{row.adet}</span>
      {row.isPartial ? (
        <span
          className={css.qtyOf}
          title={`Teklifteki ${row.offeredCount} araçtan ${row.effectiveCount} tanesi alındı`}
        >
          /{row.offeredCount}
        </span>
      ) : null}
    </>
  );
}

/** Onaylı tekliflerin danışmanlık detayı. year verilirse yalnızca o yılın teklifleri (teklif tarihine göre). */
export function ApprovedConsultancyReport({ year = null }: { year?: number | null }) {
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

  const filtered = useMemo(() => {
    if (state.status !== "success") return [] as Array<Record<string, unknown>>;

    const q = search.trim();
    const base =
      year == null ? state.data : state.data.filter((row) => getEffectiveOfferDate(row)?.getFullYear() === year);
    const effectiveSorted = [...base].sort((a, b) => {
      const da = getEffectiveOfferDate(a)?.getTime() ?? 0;
      const db = getEffectiveOfferDate(b)?.getTime() ?? 0;
      return db - da;
    });

    if (!q) return effectiveSorted;
    const nq = normalize(q);

    return effectiveSorted.filter((row) => {
      const r = row as Record<string, unknown>;
      const id = String(r.id ?? "");
      const offerNo = String(r.offer_no ?? id);
      const customerId = String(r.customer_id ?? "");
      const vehicleId = String(r.vehicle_id ?? "");
      const customer = customerLabel(r.customer, customerId);
      // Arama, tabloda görünen araçla eşleşmeli: onay seçimi varsa alınan araçlar.
      const approvedVehicleRows = r.approved_vehicle_rows as
        Array<{ vehicle_id: string; vehicle: unknown }> | null | undefined;
      const vehicle = approvedVehicleRows?.length
        ? approvedVehicleRows.map((entry) => vehicleLabel(entry.vehicle, entry.vehicle_id)).join(" ")
        : vehicleLabel(r.vehicle, vehicleId);
      const haystack = normalize([offerNo, customer, vehicle].join(" "));
      return haystack.includes(nq);
    });
  }, [search, state, year]);

  const filteredTotal = useMemo(() => {
    if (state.status !== "success") return 0;
    // Gerçekleşen tutar: kısmen onaylanan teklifte yalnızca alınan araçların ücreti.
    return filtered.reduce((acc, r) => acc + (getNumber(r, "effective_consultancy_total") ?? 0), 0);
  }, [filtered, state.status]);

  const rows = useMemo(() => filtered.map((row, i) => toViewRow(row, i)), [filtered]);
  const isFiltered = Boolean(search.trim()) || year != null;

  return (
    <section className={`${ui.section} ${css.flush}`} aria-labelledby="rep-approved">
      <div className={css.flushHead}>
        <div className={css.titleStack}>
          <h2 id="rep-approved" className={ui.h2}>
            Onaylı teklifler
          </h2>
          <span className={ui.sectionSub}>
            Danışmanlık geliri, teklif bazında{year != null ? ` · ${year}` : ""} · kısmi onaylarda yalnızca alınan
            araçlar
          </span>
        </div>
        {state.status === "success" ? (
          <span className={css.totalLine}>
            Toplam danışmanlık: <strong>{formatMoneyTry(state.totals.consultancyTotal)}</strong>
            {isFiltered ? (
              <>
                {" "}
                · filtreli: <strong>{formatMoneyTry(filteredTotal)}</strong>
              </>
            ) : null}
          </span>
        ) : null}
      </div>

      {state.status === "loading" ? <p className={`${ui.note} ${css.emptyPad}`}>Yükleniyor…</p> : null}
      {state.status === "error" ? <p className={`${ui.errorText} ${css.emptyPad}`}>{state.message}</p> : null}

      {state.status === "success" ? (
        <>
          <div className={css.flushBar}>
            <label className={`${ui.search} ${css.searchBox}`}>
              <svg
                aria-hidden="true"
                className={css.searchIcon}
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
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Teklif no, müşteri ya da araç ara"
                aria-label="Onaylı teklif arama"
              />
            </label>
            {search.trim() ? (
              <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={() => setSearch("")}>
                Temizle
              </button>
            ) : null}
            <span className={css.totalLine}>
              {filtered.length} / {state.data.length} teklif
            </span>
          </div>

          {rows.length === 0 ? (
            <div className={css.emptyPad}>
              <div className={ui.empty}>
                {state.data.length === 0 ? "Henüz onaylı teklif yok." : "Sonuç bulunamadı."}
              </div>
            </div>
          ) : (
            <>
              <div className={`${css.scroll} ${css.scrollTall} ${css.hideOnMobile}`}>
                <table className={`${ui.tableFluid} ${css.table} ${css.wideTable}`}>
                  <thead>
                    <tr>
                      <th scope="col">Teklif no</th>
                      <th scope="col">Teklif tarihi</th>
                      <th scope="col">Onay tarihi</th>
                      <th scope="col">Müşteri</th>
                      <th scope="col">Alınan araç</th>
                      <th scope="col" className={ui.right}>
                        Adet
                      </th>
                      <th scope="col" className={ui.right}>
                        Danışmanlık
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td className={css.nowrap}>
                          <Link href={`/offers/${row.id}`} className={css.offerLink}>
                            {row.offerNo}
                          </Link>
                        </td>
                        <td className={`${css.nowrap} ${ui.num} ${ui.text2}`}>{row.date}</td>
                        <td className={`${css.nowrap} ${ui.num} ${ui.text2}`}>{row.approvedDate}</td>
                        <td className={css.custCol}>{row.customer}</td>
                        <td className={css.vehCol}>
                          <VehicleCell row={row} />
                        </td>
                        <td className={`${ui.right} ${ui.num} ${css.nowrap}`}>
                          <QtyCell row={row} />
                        </td>
                        <td className={`${ui.right} ${ui.num} ${css.fee}`}>{formatMoneyTry(row.consultancy)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={css.cards}>
                {rows.map((row) => (
                  <article key={row.id} className={css.card}>
                    <div className={css.cardTop}>
                      <Link href={`/offers/${row.id}`} className={css.offerLink}>
                        {row.offerNo}
                      </Link>
                      <span className={`${ui.num} ${css.fee}`}>{formatMoneyTry(row.consultancy)}</span>
                    </div>
                    <VehicleCell row={row} />
                    <div className={css.cardMeta}>
                      <span>{row.customer}</span>
                      <span>
                        Adet <QtyCell row={row} />
                      </span>
                      <span>Teklif {row.date}</span>
                      <span>Onay {row.approvedDate}</span>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </>
      ) : null}
    </section>
  );
}
