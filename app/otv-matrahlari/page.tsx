"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import ui from "@/app/_components/panelUi.module.css";
import {
  calculateFromTotalPrice,
  type EngineType,
  type OtvRuleGroup,
  type OtvVehicleClass,
} from "@/lib/otv/calc";
import {
  bracketRows,
  formatDateTr,
  formatPct,
  formatRate,
  formatTry,
  lowerOpportunityText,
  nextBracketStartTotal,
  shortUnknownReason,
  upperRiskText,
} from "@/lib/otv/format";
import { OTV_RULES, computeStats, loadVehicleData, type DataStats } from "@/lib/vehicles/vehicleRows";

const RULES = OTV_RULES;

const CLASSES: Array<[OtvVehicleClass, string]> = [
  ["PASSENGER", "Binek"],
  ["MULTIPURPOSE", "Kombi (binek, ayrı satır)"],
  ["NINE_SEATER", "8+1 (binek, ayrı satır)"],
  ["MINIBUS", "Minibüs"],
  ["MIDIBUS", "Midibüs"],
  ["BUS", "Otobüs"],
  ["CREW_VAN", "Camlı / çift kabin van"],
  ["PANEL_VAN", "Panel van"],
  ["OFFROAD_GOODS", "4x4 pick-up"],
  ["GOODS_OTHER", "Kamyonet, 4x2 pick-up"],
];

/** Binek dilimleri dışındaki sınıflar 10115 sayılı Karar'da değil, (II) sayılı listenin kendisinde düzenlenir. */
const COMMERCIAL_SOURCE =
  "Bu oranlar 10115 sayılı Karar'ın matrah dilimlerinden değil, 4760 sayılı Kanun'a ekli (II) sayılı listenin 87.02, 87.03 ve 87.04 satırlarından alındı. 8+1 ve kombi araçlar listede binek pozisyonundadır (87.03) ve ruhsatta otomobil olarak geçebilir; ancak ÖTV'leri bu kendi satırlarına göre hesaplanır, matrah dilimleri uygulanmaz. Sınıf, ruhsat bilgisi veride olmadığı için paket adından çıkarılır.";

/** Binek gruplarının ekrandaki sırası ve kısa adları (Karar'daki uzun ad, seçilince altta yazar). */
const PASSENGER_TABS: Array<[string, string]> = [
  ["ice-1400", "≤1400 cc"],
  ["ice-1600", "1401–1600 cc"],
  ["hybrid-1800", "Hibrit 1601–1800 cc"],
  ["ice-2000", "1601–2000 cc"],
  ["hybrid-2500", "Hibrit 2001–2500 cc"],
  ["ice-2000-plus", "2000 cc üstü"],
  ["phev-1600", "Plug-in ≤1600 cc"],
  ["phev-1800", "Plug-in 1601–1800 cc"],
  ["ev-160", "Elektrik ≤160 kW"],
  ["ev-160-plus", "Elektrik 160 kW üstü"],
];

const ENGINE_OPTIONS: Array<[EngineType, string]> = [
  ["ICE", "Benzin / dizel"],
  ["HYBRID", "Hibrit"],
  ["PLUG_IN", "Plug-in hibrit"],
  ["EV", "Elektrik"],
];

const FUEL_ADJ: Record<string, string> = { Benzin: "benzinli", Dizel: "dizel", Elektrik: "elektrikli" };

/** "2.390.100", "2390100", "1,5" → sayı; boş ya da geçersizse null. */
function parseInput(value: string): number | null {
  const t = value.trim().replace(/\s|₺/g, "");
  if (!t) return null;
  const normalized = /,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/[.,]/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function joinCounts(parts: Array<[number, string]>): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n.toLocaleString("tr-TR")} ${label}`)
    .join(", ");
}

function DocIcon() {
  return (
    <svg className={ui.decreeIcon} aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </svg>
  );
}

function BracketView({ group }: { group: OtvRuleGroup }) {
  const rows = useMemo(() => bracketRows(group, RULES.kdvRate), [group]);
  const remarks = [group.note, group.assumption, group.assumptionIfUnknown].filter(
    (x): x is string => typeof x === "string" && x.trim().length > 0,
  );

  return (
    <>
      <div className={ui.innerTable}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th scope="col" className={ui.right} style={{ width: "14%" }}>
                ÖTV
              </th>
              <th scope="col" className={ui.right} style={{ width: "38%" }}>
                Matrah
              </th>
              <th scope="col" className={ui.right} style={{ width: "48%" }}>
                ≈ Liste fiyatı (KDV ve ÖTV dahil)
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className={`${ui.right} ${ui.num} ${ui.strong}`}>{formatRate(r.rate)}</td>
                <td className={`${ui.right} ${ui.num}`}>{r.matrah}</td>
                <td className={`${ui.right} ${ui.num}`}>{r.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={ui.bracketList}>
        {rows.map((r, i) => (
          <div key={i} className={ui.bracketRow}>
            <span className={ui.bracketRate}>{formatRate(r.rate)}</span>
            <div className={ui.cellStack}>
              <span className={`${ui.num} ${ui.text2}`} style={{ fontSize: 13 }}>
                <span className={ui.muted}>Matrah</span> {r.matrah}
              </span>
              <span className={`${ui.num} ${ui.semibold}`} style={{ fontSize: 13.5 }}>
                ≈ {r.total}
              </span>
            </div>
          </div>
        ))}
      </div>

      {remarks.map((r) => (
        <p key={r} className={ui.note}>
          {r}
        </p>
      ))}
    </>
  );
}

/** Ticari sınıflar: her satır tek oranlıdır; sınıfın bütün satırları koşuluyla birlikte listelenir. */
function FlatRateView({ groups }: { groups: OtvRuleGroup[] }) {
  const remarks = [...new Set(groups.flatMap((g) => [g.assumption, g.note]).filter((x): x is string => Boolean(x?.trim())))];
  return (
    <>
      <div className={ui.bracketList} style={{ display: "flex" }}>
        {groups.map((g) => (
          <div key={g.id} className={ui.bracketRow}>
            <span className={ui.bracketRate}>{formatRate(g.brackets[0]?.rate)}</span>
            <span className={ui.text2} style={{ fontSize: 13.5 }}>
              {g.label}
            </span>
          </div>
        ))}
      </div>
      {remarks.map((r) => (
        <p key={r} className={ui.note}>
          {r}
        </p>
      ))}
    </>
  );
}

function RuleTester() {
  const [price, setPrice] = useState("2390100");
  const [cc, setCc] = useState("1498");
  const [kw, setKw] = useState("");
  const [engine, setEngine] = useState<EngineType>("ICE");
  const [vehicleClass, setVehicleClass] = useState<OtvVehicleClass>("PASSENGER");

  const total = parseInput(price);
  const result = useMemo(() => {
    if (total == null) return null;
    return calculateFromTotalPrice(
      {
        engineType: engine,
        vehicleClass,
        engineCc: engine === "EV" ? null : parseInput(cc),
        electricPower: parseInput(kw),
        totalPrice: total,
      },
      RULES,
    );
  }, [total, cc, kw, engine, vehicleClass]);

  let warn = "";
  let lowerText: string | null = null;
  if (result?.status === "OK") {
    if (result.inGap) {
      warn = `Dilim sınırında: fiyat ${formatRate(result.detectedOtvRate)} diliminin tavanını ${formatTry(result.extraOverCap)} aşıyor; fark vergisiz ek kalem olabilir.`;
    } else if (result.upperRisk) {
      warn = upperRiskText(result) ?? "";
    }
    if (result.assumptions.length) warn = `${warn ? `${warn} ` : ""}Varsayım: ${result.assumptions.join(" ")}`;
    lowerText = lowerOpportunityText(result);
  }

  const nextStart = result?.status === "OK" ? nextBracketStartTotal(result) : null;

  return (
    <section className={`${ui.section} ${ui.splitSide}`} aria-labelledby="otv-test-title">
      <div className={ui.cellStack}>
        <h2 id="otv-test-title" className={ui.h2}>
          Kural testi
        </h2>
        <span className={ui.note}>Bir aracın hangi dilime düştüğünü kaydetmeden deneyin</span>
      </div>
      <label className={ui.field}>
        Liste fiyatı (₺)
        <input className={ui.input} type="text" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      <div className={ui.grid2}>
        <label className={ui.field}>
          Motor hacmi (cc)
          <input
            className={ui.input}
            type="text"
            inputMode="numeric"
            value={engine === "EV" ? "" : cc}
            placeholder={engine === "EV" ? "Elektrikli" : ""}
            disabled={engine === "EV"}
            onChange={(e) => setCc(e.target.value)}
          />
        </label>
        <label className={ui.field}>
          Elektrik motoru (kW)
          <input
            className={ui.input}
            type="text"
            inputMode="numeric"
            value={kw}
            placeholder="Yok"
            onChange={(e) => setKw(e.target.value)}
          />
        </label>
      </div>
      <div className={ui.grid2}>
        <label className={ui.field}>
          Motor tipi
          <select className={ui.select} style={{ maxWidth: "none" }} value={engine} onChange={(e) => setEngine(e.target.value as EngineType)}>
            {ENGINE_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.field}>
          Araç sınıfı
          <select
            className={ui.select}
            style={{ maxWidth: "none" }}
            value={vehicleClass}
            onChange={(e) => setVehicleClass(e.target.value as OtvVehicleClass)}
          >
            {CLASSES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>

      {total == null ? <p className={ui.note}>Liste fiyatını girin.</p> : null}

      {result?.status === "OK" ? (
        <>
          <div className={ui.outList}>
            <div className={ui.outRow}>
              <span>ÖTV oranı</span>
              <span className={ui.outRate}>{formatRate(result.detectedOtvRate)}</span>
            </div>
            <div className={ui.outRow}>
              <span>Matrah</span>
              <span>
                {formatTry(result.calculatedMatrah)}
                {result.inGap ? " (tavan)" : ""}
              </span>
            </div>
            <div className={ui.outRow}>
              <span>Üst dilime kalan</span>
              <span>
                {result.inGap
                  ? "Dilim sınırında"
                  : result.differenceToNextTotal != null
                    ? `${formatTry(result.differenceToNextTotal)} · ${formatPct(result.increaseToNextPct)} zamla ${formatRate(result.nextOtvRate)}`
                    : "En üst dilimde"}
              </span>
            </div>
            <div className={ui.outRow}>
              <span>Alt dilime inmek için</span>
              <span>
                {result.differenceToPreviousBracket != null
                  ? `Matrahta ${formatTry(result.differenceToPreviousBracket)} (${formatPct(result.discountToPreviousPct)}) indirim → ${formatRate(result.previousOtvRate)}`
                  : "En alt dilimde"}
              </span>
            </div>
            {result.totalAtPrevious != null ? (
              <div className={ui.outRow}>
                <span>Alt dilimde fiyat</span>
                <span>
                  {formatTry(result.totalAtPrevious)} (müşteri {formatTry(result.differenceToPreviousTotal)} az öder)
                </span>
              </div>
            ) : null}
            {nextStart != null ? (
              <div className={ui.outRow}>
                <span>Üst dilim başlangıcı</span>
                <span>{formatTry(nextStart)}</span>
              </div>
            ) : null}
          </div>
          <p className={ui.note}>Kural: {result.groupLabel}</p>
          {warn ? <div className={ui.warnBox}>{warn}</div> : null}
          {lowerText ? <div className={`${ui.band} ${ui.bandInfo}`}>{lowerText}</div> : null}
        </>
      ) : null}

      {result && result.status !== "OK" ? (
        <div className={ui.warnBox}>
          <strong>Belirsiz.</strong> {shortUnknownReason(result.unknownReason)} Listede bu araç &quot;ÖTV belirsiz&quot;
          olarak görünür; oran tahmin edilmez.
        </div>
      ) : null}
    </section>
  );
}

function DataGaps() {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; stats: DataStats }
  >({ status: "loading" });

  useEffect(() => {
    let alive = true;
    loadVehicleData()
      .then((data) => alive && setState({ status: "ready", stats: computeStats(data.rows) }))
      .catch((e) => alive && setState({ status: "error", message: e instanceof Error ? e.message : "Bilinmeyen hata" }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section className={ui.section} aria-labelledby="otv-gaps-title">
      <div className={ui.cardHead}>
        <h2 id="otv-gaps-title" className={ui.h2}>
          Veri eksikleri
        </h2>
        <Link href="/vehicles?durum=otvq" className={ui.link}>
          Eksikleri listede gör
        </Link>
      </div>

      {state.status === "loading" ? <p className={ui.note}>Araç verisi yükleniyor…</p> : null}
      {state.status === "error" ? <p className={ui.errorText}>Araç verisi yüklenemedi: {state.message}</p> : null}

      {state.status === "ready"
        ? (() => {
            const s = state.stats;
            const u = s.unknownByReason;
            const reasons = joinCounts([
              [u.cc, "motor hacmi yok"],
              [u.class, "ticari araç tipi belirsiz (çekiş ya da koltuk sayısı yok)"],
              [u.evKw, "elektrikli kW yok"],
              [u.hybridKw, "hibrit kW yok"],
              [u.other, "diğer"],
            ]);
            const volumeByFuel = joinCounts(s.noVolumeByFuel.map(([f, n]) => [n, FUEL_ADJ[f] ?? f.toLocaleLowerCase("tr-TR")]));
            const hasHybridField = s.fuelTypes.some((f) => /hibrit|hybrid|plug/i.test(f));
            return (
              <div className={ui.stats}>
                <div className={ui.stat}>
                  <span className={ui.statNum}>{s.otvUnknown.toLocaleString("tr-TR")}</span>
                  <span className={ui.statText}>araçta ÖTV belirsiz{reasons ? `: ${reasons}` : ""}</span>
                </div>
                <div className={ui.stat}>
                  <span className={ui.statNum}>{s.noVolume.toLocaleString("tr-TR")}</span>
                  <span className={ui.statText}>
                    araçta motor hacmi alanı boş{volumeByFuel ? ` (${volumeByFuel})` : ""}
                  </span>
                </div>
                <div className={ui.stat}>
                  <span className={ui.statNum}>{s.noPower.toLocaleString("tr-TR")}</span>
                  <span className={ui.statText}>araçta motor gücü alanı boş</span>
                </div>
                {!hasHybridField ? (
                  <div className={ui.stat}>
                    <span className={ui.statWord}>Hibrit ayrımı yok</span>
                    <span className={ui.statText}>
                      Yakıt alanı yalnızca {s.fuelTypes.join(", ")}; hibrit ve plug-in, paket adından çıkarılıyor
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })()
        : null}

      <p className={ui.note}>
        Eksik bilgili araçta oran tahmin edilmez; motor hacmi ya da gücü kayda girilince oran kendiliğinden hesaplanır.
      </p>
    </section>
  );
}

export default function Page() {
  const { source, groups } = RULES;
  const [cls, setCls] = useState<OtvVehicleClass>("PASSENGER");
  const [tab, setTab] = useState(PASSENGER_TABS[0][0]);
  const [pdfOpen, setPdfOpen] = useState(false);

  useEffect(() => {
    if (!pdfOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPdfOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pdfOpen]);

  const group = cls === "PASSENGER" ? groups.find((g) => g.id === tab) ?? null : null;
  const classGroups = cls === "PASSENGER" ? [] : groups.filter((g) => g.vehicleClass === cls);
  const clsLabel = CLASSES.find(([k]) => k === cls)?.[1] ?? "";

  const openDecree = () => {
    // Telefonda PDF çerçeve içinde iyi görünmez; yeni sekmede açılır.
    if (window.innerWidth < 700) window.open(source.pdf, "_blank", "noopener");
    else setPdfOpen(true);
  };

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>ÖTV dilimleri</h1>
          <span className={ui.meta}>Fiyat listesindeki ÖTV oranları ve dilim uyarıları bu kurallardan hesaplanır</span>
        </div>
      </div>

      <div className={ui.decree}>
        <DocIcon />
        <div className={ui.decreeText}>
          <span className={ui.cardTitle}>Yürürlükteki karar: {source.decreeNo} sayılı Cumhurbaşkanı Kararı</span>
          <span className={ui.cardText}>
            Resmî Gazete {formatDateTr(source.gazetteDate)}, sayı {source.gazetteNo} · yürürlük{" "}
            {formatDateTr(source.effectiveFrom)} · {source.tariff}
          </span>
        </div>
        <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={openDecree}>
          Resmî metni aç
        </button>
      </div>

      <div className={ui.labelRow}>
        <span className={ui.labelText}>Araç sınıfı</span>
        <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Araç sınıfı">
          {CLASSES.map(([k, label]) => (
            <button key={k} type="button" className={ui.chip} aria-pressed={cls === k} onClick={() => setCls(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className={ui.split}>
        <section className={`${ui.section} ${ui.splitMain}`} aria-labelledby="otv-bands-title">
          <h2 id="otv-bands-title" className={ui.h2}>
            {cls === "PASSENGER" ? "Binek otomobil dilimleri" : `${clsLabel}: ÖTV oranları`}
          </h2>
          {cls === "PASSENGER" ? (
            <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="Motor sınıfı">
              {PASSENGER_TABS.map(([id, label]) => (
                <button key={id} type="button" className={ui.chip} aria-pressed={tab === id} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          {group ? (
            <>
              <p className={ui.cardText} style={{ margin: 0 }}>
                {group.label}
              </p>
              <BracketView group={group} />
            </>
          ) : classGroups.length ? (
            <>
              <FlatRateView groups={classGroups} />
              <p className={ui.note}>{COMMERCIAL_SOURCE}</p>
            </>
          ) : (
            <div className={ui.warnBox}>Bu sınıf için kural tanımlı değil; bu sınıftaki araçlar listede &quot;ÖTV belirsiz&quot; görünür.</div>
          )}
          {cls === "PASSENGER" ? (
            <p className={ui.note}>
              ≈ Liste fiyatı = matrah × (1 + ÖTV) × {(1 + RULES.kdvRate).toLocaleString("tr-TR")} (KDV). İki aralık
              arasındaki boşluk, matrah dilim atladığında fiyatın sıçradığı yerdir; bu boşluğa düşen fiyatlar alt
              dilimden hesaplanır ve listede &quot;Dilim sınırında&quot; yazar. Matrah sınırları dahildir.
            </p>
          ) : null}
        </section>

        <RuleTester />
      </div>

      <DataGaps />

      {pdfOpen ? (
        <div className={ui.backdrop} onClick={() => setPdfOpen(false)}>
          <section
            className={`${ui.sheet} ${ui.sheetWide}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="otv-pdf-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={ui.sheetBar}>
              <strong id="otv-pdf-title">{source.decreeNo} sayılı Cumhurbaşkanı Kararı</strong>
              <div className={ui.actions}>
                <a className={ui.link} href={source.pdf} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13 }}>
                  Yeni sekmede aç
                </a>
                <button type="button" className={ui.closeBtn} onClick={() => setPdfOpen(false)}>
                  Kapat
                </button>
              </div>
            </div>
            <iframe
              src={source.pdf}
              title={`${source.decreeNo} sayılı Cumhurbaşkanı Kararı`}
              style={{ flex: 1, minHeight: 0, width: "100%", border: 0 }}
            />
          </section>
        </div>
      ) : null}
    </main>
  );
}
