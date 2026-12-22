"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import { DEFAULT_SCENARIO, scenarioFlags, type OtvScenario } from "@/lib/otv/calc";
import {
  formatDateTr,
  formatPct,
  formatRate,
  formatTry,
  lowerOpportunityText,
  nextBracketStartTotal,
  shortUnknownReason,
  upperRiskText,
} from "@/lib/otv/format";
import { getVehicleImageUrl, VEHICLE_PHOTO_PLACEHOLDER } from "@/lib/vehicles/images";
import { fetchAllPages, getString, toNumber, type RawRow, type VehicleRow } from "@/lib/vehicles/vehicleRows";

type OpportunityRow = {
  deal_date: string | null;
  special_price: number | null;
  dealer_price: number | null;
};

type HistoryState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; opps: OpportunityRow[]; prices: RawRow[] };

type HistoryRow = {
  key: string;
  monthKey: string;
  idxInMonth: number;
  dateKey: string;
  listPrice: number | null;
  delta: number | null;
  pct: number | null;
  dealerPrice: number | null;
  specialPrice: number | null;
};

const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" });

function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  const s = MONTH.format(new Date(y, m - 1, 1));
  return s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
}

type UploadState = { status: "idle" | "busy" | "done" } | { status: "error"; message: string };

/**
 * Modelin fotoğrafı (yoksa yer tutucu) ve altında "Fotoğraf yükle". Fotoğraf marka + model
 * başına tutulur: yüklenen, modelin bütün paket ve yıllarında görünür. Araç değişince `key`
 * ile yeniden kurulur.
 */
function VehicleImage({ vehicle }: { vehicle: RawRow }) {
  const brand = getString(vehicle, "brand").trim();
  const model = getString(vehicle, "model").trim();
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [missing, setMissing] = useState(false);
  const [upload, setUpload] = useState<UploadState>({ status: "idle" });
  const inputRef = useRef<HTMLInputElement | null>(null);

  const src = missing ? VEHICLE_PHOTO_PLACEHOLDER : getVehicleImageUrl(vehicle, version);
  const busy = upload.status === "busy";

  async function send(file: File) {
    setUpload({ status: "busy" });
    try {
      const form = new FormData();
      form.set("brand", brand);
      form.set("model", model);
      form.set("file", file);
      const res = await fetch("/api/vehicle-images/upload", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Yüklenemedi (${res.status})`);
      setMissing(false);
      setVersion(Date.now());
      setUpload({ status: "done" });
    } catch (e) {
      setUpload({ status: "error", message: e instanceof Error ? e.message : "Yüklenemedi" });
    }
  }

  return (
    <div className={ui.thumbCol}>
      <img
        className={ui.thumb}
        src={src}
        alt=""
        loading="lazy"
        width={120}
        height={72}
        onError={() => {
          if (!missing) setMissing(true);
        }}
      />
      {brand && model ? (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void send(file);
            }}
          />
          <button
            type="button"
            className={ui.linkBtn}
            disabled={busy}
            title={`Fotoğraf ${brand} ${model} modelinin tüm paketlerinde görünür.`}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? "Yükleniyor…" : missing ? "Fotoğraf yükle" : "Fotoğrafı değiştir"}
          </button>
          {upload.status === "done" ? <span className={ui.note}>Tüm {model} paketlerinde görünür.</span> : null}
          {upload.status === "error" ? <span className={ui.errorText}>{upload.message}</span> : null}
        </>
      ) : null}
    </div>
  );
}

/** Ay içinde ardışık aynı fiyatları birleştirir; her değişim bir satır (ay içi ikinci değişim "zam"). */
function buildHistory(prices: RawRow[], opps: OpportunityRow[]): HistoryRow[] {
  const priceRows = prices
    .map((p) => ({
      price_date: getString(p, "price_date"),
      created_at: getString(p, "created_at"),
      list_price: toNumber(p.list_price),
    }))
    .filter((p) => Boolean(p.price_date))
    .sort((a, b) =>
      a.price_date !== b.price_date ? a.price_date.localeCompare(b.price_date) : a.created_at.localeCompare(b.created_at),
    );

  const byMonth = new Map<string, typeof priceRows>();
  for (const r of priceRows) {
    const k = r.price_date.slice(0, 7);
    const list = byMonth.get(k) ?? [];
    list.push(r);
    byMonth.set(k, list);
  }

  const points: Array<{ monthKey: string; idxInMonth: number; price_date: string; list_price: number | null }> = [];
  for (const [monthKey, list] of byMonth.entries()) {
    const monthPoints: Array<{ price_date: string; list_price: number | null }> = [];
    for (const r of list) {
      const prev = monthPoints[monthPoints.length - 1];
      if (prev && prev.list_price === r.list_price) {
        prev.price_date = r.price_date;
        continue;
      }
      monthPoints.push({ price_date: r.price_date, list_price: r.list_price });
    }
    monthPoints.forEach((p, i) => points.push({ monthKey, idxInMonth: i, ...p }));
  }

  // Fırsat kayıtları aylıktır; aynı ayın tüm satırlarına uygulanır.
  const oppByMonth = new Map<string, OpportunityRow>();
  for (const o of opps) {
    const k = o.deal_date ? String(o.deal_date).slice(0, 7) : "";
    if (k && !oppByMonth.has(k)) oppByMonth.set(k, o);
  }

  const sorted = [...points].sort((a, b) => b.price_date.localeCompare(a.price_date));
  return sorted.map((p, i) => {
    const prevPrice = sorted[i + 1]?.list_price;
    const cur = p.list_price;
    const hasPrev = typeof prevPrice === "number" && prevPrice > 0 && typeof cur === "number";
    const o = oppByMonth.get(p.monthKey);
    return {
      key: `${p.monthKey}|${p.price_date}|${p.idxInMonth}`,
      monthKey: p.monthKey,
      idxInMonth: p.idxInMonth,
      dateKey: p.price_date,
      listPrice: cur,
      delta: hasPrev && cur !== prevPrice ? cur - prevPrice : null,
      pct: hasPrev && cur !== prevPrice ? (cur - prevPrice) / prevPrice : null,
      dealerPrice: o?.dealer_price ?? null,
      specialPrice: o?.special_price ?? null,
    };
  });
}

const PCT = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });

function OtvExplanation({ row, scenario }: { row: VehicleRow; scenario: OtvScenario }) {
  const r = row.otv;
  if (!r) return <div className={ui.warnBox}>Liste fiyatı yok; ÖTV hesaplanamadı.</div>;
  if (r.status !== "OK") {
    return (
      <div className={ui.warnBox}>
        <strong>Belirsiz.</strong> {shortUnknownReason(r.unknownReason)} Eksik bilgi tamamlanınca oran hesaplanır; tahmin
        edilmez.
      </div>
    );
  }

  const nextStart = nextBracketStartTotal(r);
  const flags = scenarioFlags(r, scenario);
  const notes: string[] = [];
  if (r.inGap) {
    notes.push(
      `Fiyat ${formatRate(r.detectedOtvRate)} diliminin tavanını ${formatTry(r.extraOverCap)} aşıyor; bu fark vergisiz ek kalem olabilir.`,
    );
  } else if (flags.upper) {
    const text = upperRiskText(r);
    if (text) notes.push(text);
  }
  // Alt dilim fırsatı her zaman yazılır; senaryodaki indirim payına giriyorsa vurgulanır.
  const lowerText = lowerOpportunityText(r);

  return (
    <>
      <div className={ui.kv}>
        <div className={ui.kvRow}>
          <span>Kural</span>
          <span>{r.groupLabel}</span>
        </div>
        <div className={ui.kvRow}>
          <span>Matrah</span>
          <span>
            {formatTry(r.calculatedMatrah)}
            {r.inGap ? " (dilim tavanı)" : ""}
          </span>
        </div>
        <div className={ui.kvRow}>
          <span>Alt dilim{r.previousOtvRate != null ? ` (${formatRate(r.previousOtvRate)})` : ""}</span>
          <span>
            {r.differenceToPreviousBracket != null
              ? `Matrahta ${formatTry(r.differenceToPreviousBracket)} (${formatPct(r.discountToPreviousPct)}) indirim → ${formatTry(r.totalAtPrevious)}`
              : "En alt dilimde"}
          </span>
        </div>
        <div className={ui.kvRow}>
          <span>Üst dilim{r.nextOtvRate != null ? ` (${formatRate(r.nextOtvRate)})` : ""}</span>
          <span>
            {r.nextOtvRate == null
              ? "En üst dilimde"
              : nextStart != null
                ? `${formatTry(nextStart)} ve üstü · ${formatPct(r.increaseToNextPct)} zamla`
                : "—"}
          </span>
        </div>
      </div>
      {lowerText ? (
        <div className={`${ui.band} ${flags.lower ? ui.bandInfo : ui.bandPlain}`}>
          {lowerText} İndirim faturada satış fiyatından düşülmelidir; satış sonrası iade matrahı düşürmez.
        </div>
      ) : null}
      {notes.length || r.assumptions.length ? (
        <div className={ui.warnBox}>
          {r.inGap ? <strong>Dilim sınırında. </strong> : null}
          {notes.join(" ")}
          {r.assumptions.length ? (
            <>
              {notes.length ? " " : ""}
              <strong>Varsayım:</strong> {r.assumptions.join(" ")}
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function VehicleDetailSheet({
  row,
  scenario = DEFAULT_SCENARIO,
  onClose,
}: {
  row: VehicleRow;
  /** Listede seçili zam ve indirim oranları. */
  scenario?: OtvScenario;
  onClose: () => void;
}) {
  const [state, setState] = useState<HistoryState>({ status: "loading" });
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!row.id) throw new Error("Aracın kimliği yok; geçmiş yüklenemedi.");
        const [oppsJson, prices] = await Promise.all([
          fetch(`/api/opportunities?vehicle_id=${encodeURIComponent(row.id)}&all=1&limit=1000`, { cache: "no-store" }).then(
            (r) => r.json().catch(() => null) as Promise<{ ok: boolean; data?: RawRow[]; error?: string } | null>,
          ),
          fetchAllPages(`/api/vehicle-prices?vehicle_id=${encodeURIComponent(row.id)}`, 1000, 50),
        ]);
        if (!oppsJson) throw new Error("Geçersiz yanıt (fırsatlar)");
        if (!oppsJson.ok) throw new Error(oppsJson.error || "Fırsatlar yüklenemedi");
        const opps = (oppsJson.data ?? []).map((o) => ({
          deal_date: getString(o, "deal_date") || null,
          special_price: toNumber(o.special_price),
          dealer_price: toNumber(o.dealer_price),
        }));
        if (alive) setState({ status: "ready", opps, prices });
      } catch (e) {
        if (alive) setState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [row.id]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const history = useMemo(
    () => (state.status === "ready" ? buildHistory(state.prices, state.opps) : []),
    [state],
  );

  const otvLabel = row.otv ? (row.otv.status === "OK" ? formatRate(row.otv.detectedOtvRate) : "Belirsiz") : "—";

  return (
    <div className={ui.backdrop} onClick={onClose}>
      <section
        className={ui.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vehicle-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className={ui.grabber} aria-hidden="true" />
        <div className={ui.sheetHead}>
          <div className={ui.vTop}>
            <VehicleImage key={row.key} vehicle={row.raw} />
            <div className={ui.cellStack}>
              <h2 id="vehicle-sheet-title" className={ui.h2}>
                {row.name}
              </h2>
              <span className={ui.vehPkg}>{row.pkg}</span>
              <span className={`${ui.sub} ${ui.num}`}>
                {[row.fuel, row.transmission, row.spec].filter(Boolean).join(" · ")}
              </span>
            </div>
          </div>
          <button ref={closeRef} type="button" className={ui.closeBtn} onClick={onClose}>
            Kapat
          </button>
        </div>

        <div className={ui.vPriceRow}>
          <div className={ui.cellStack}>
            <span className={ui.label}>Liste fiyatı · {formatDateTr(row.priceDate)}</span>
            <span className={ui.big} style={{ fontSize: 22 }}>
              {formatTry(row.price)}
            </span>
          </div>
          <div className={ui.cellStackRight}>
            <span className={ui.label}>ÖTV</span>
            <span className={`${ui.big} ${row.flags.otvUnknown ? ui.warnStrong : ""}`} style={{ fontSize: 22 }}>
              {otvLabel}
            </span>
          </div>
        </div>

        <OtvExplanation row={row} scenario={scenario} />

        <h3 className={ui.h3}>Fiyat geçmişi</h3>
        {state.status === "loading" ? <p className={ui.note}>Yükleniyor…</p> : null}
        {state.status === "error" ? <p className={ui.errorText}>{state.message}</p> : null}
        {state.status === "ready" ? (
          history.length ? (
            <div className={ui.histList}>
              {history.map((h, i) => {
                const advantage =
                  h.dealerPrice != null && h.specialPrice != null ? h.dealerPrice - h.specialPrice : null;
                const isLast = i === history.length - 1;
                return (
                  <div key={h.key} className={ui.histRow}>
                    <div className={ui.cellStack}>
                      <span className={ui.semibold}>
                        {monthLabel(h.monthKey)}
                        {h.idxInMonth > 0 ? ` · ${h.idxInMonth + 1}. fiyat` : ""}
                      </span>
                      <span className={ui.sub}>{formatDateTr(h.dateKey)}</span>
                      {h.dealerPrice != null || h.specialPrice != null ? (
                        <span className={ui.sub}>
                          Bayi {formatTry(h.dealerPrice)} · Özel {formatTry(h.specialPrice)}
                          {advantage != null ? ` · Avantaj ${formatTry(advantage)}` : ""}
                        </span>
                      ) : null}
                    </div>
                    <div className={ui.cellStackRight}>
                      <span className={ui.strong}>{formatTry(h.listPrice)}</span>
                      {h.delta != null ? (
                        <span className={h.delta > 0 ? ui.up : ui.down}>
                          {h.delta > 0 ? "▲" : "▼"} {formatTry(Math.abs(h.delta))}
                          {h.pct != null && Math.abs(h.pct) >= 0.001 ? ` (${PCT.format(Math.abs(h.pct))})` : ""}
                        </span>
                      ) : isLast ? (
                        <span className={ui.sub}>ilk kayıt</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className={ui.note}>Bu araç için fiyat geçmişi bulunamadı.</p>
          )
        ) : null}
        {state.status === "ready" && history.length && !state.opps.length ? (
          <p className={ui.note}>Bu araç için fırsat kaydı yok; bayi ve özel fiyat, kaydı olan aylarda görünür.</p>
        ) : null}
      </section>
    </div>
  );
}
