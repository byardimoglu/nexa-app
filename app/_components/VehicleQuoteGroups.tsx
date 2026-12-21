"use client";

import { useMemo, useState, type ReactNode } from "react";

import BrandLogo from "./BrandLogo";
import type { DealerCatalogRow, DealerRowDraft } from "./DealerQuoteRows";
import { dealerOptionLabel } from "./DealerQuoteRows";
import q from "./quoteRows.module.css";

import {
  buildVehicleGroups,
  rankVehicleGroupsByPrice,
  type PriceKindRank,
} from "@/lib/offers/groups";
import {
  NO_ADVANTAGE_SHORT,
  formatTry,
  hasAdvantage,
  parseTryCurrencyInput,
} from "@/lib/format/try";
import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";
import type { VehicleCatalogRow } from "@/lib/vehicles/fetchAll";
import { vehicleDisplayLabel } from "@/lib/vehicles/labels";

function getString(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

const cashPriceOf = (row: DealerRowDraft) => parseTryCurrencyInput(row.cash_price);
const creditPriceOf = (row: DealerRowDraft) => parseTryCurrencyInput(row.credit_price);

const CASH_KEY = "compare-cash";
const CREDIT_KEY = "compare-credit";

function groupKeyOf(vehicleId: string): string {
  return `vehicle-${vehicleId || "unknown"}`;
}

/**
 * Credit detail only means something next to a credit price — the save payload
 * drops it otherwise (see dealerRowDraftToApi) — so it is shown only then.
 */
function creditTermsOf(item: DealerRowDraft): string {
  if (!item.credit_price.trim()) return "";
  return [
    item.credit_amount,
    item.credit_term_months ? `${item.credit_term_months} ay` : "",
    item.credit_interest_rate,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${q.chevron} ${open ? q.chevronOpen : ""}`}
    >
      <path d="M4.5 2.5L8 6l-3.5 3.5" />
    </svg>
  );
}

/**
 * Clickable section header. The summary inside stays visible while closed, so
 * the best prices can be read without opening every vehicle.
 */
function SectionToggle(props: {
  open: boolean;
  onToggle: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { open, onToggle, className, children } = props;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={`${q.toggle} ${className ?? ""}`}
    >
      <Chevron open={open} />
      <span className={q.toggleBody}>{children}</span>
    </button>
  );
}

/**
 * Read-only preview of a draft: quotes grouped per vehicle, cheapest first,
 * plus the cross-model comparison — ranked once by cash and once by credit,
 * since the cheapest car in cash need not be the cheapest on credit.
 *
 * Every vehicle and both rankings fold open/closed. Vehicles start closed (their
 * header already carries the best prices); the rankings start open since they
 * are the answer the section exists for.
 */
export default function VehicleQuoteGroups(props: {
  rows: DealerRowDraft[];
  vehicles: VehicleCatalogRow[];
  dealers: DealerCatalogRow[];
  /** Taslağın danışmanlık oranı (yüzde). Verilmezse yeni taslak varsayılanı. */
  consultancyRate?: number;
}) {
  const { rows, vehicles, dealers, consultancyRate } = props;

  const vehiclesById = useMemo(() => {
    const map = new Map<string, VehicleCatalogRow>();
    for (const v of vehicles) map.set(String(v.id), v);
    return map;
  }, [vehicles]);

  const dealersById = useMemo(() => {
    const map = new Map<string, DealerCatalogRow>();
    for (const d of dealers) map.set(String(d.id), d);
    return map;
  }, [dealers]);

  const groups = useMemo(
    () =>
      buildVehicleGroups(
        rows
          .filter((r) => r.vehicle_id.trim() || r.dealer_id.trim())
          .map((row) => {
            const cash = parseTryCurrencyInput(row.cash_price);
            const credit = parseTryCurrencyInput(row.credit_price);
            return {
              item: row,
              vehicleId: row.vehicle_id.trim(),
              price: cash ?? credit,
              vehicleCount: Number(row.vehicle_count.replace(/\D+/g, "")) || 1,
              referencePrice: parseTryCurrencyInput(row.reference_price),
              modelYear: row.model_year,
            };
          }),
        { consultancyRate },
      ),
    [rows, consultancyRate],
  );

  const cashRanking = useMemo(() => rankVehicleGroupsByPrice(groups, cashPriceOf), [groups]);
  const creditRanking = useMemo(() => rankVehicleGroupsByPrice(groups, creditPriceOf), [groups]);

  const bestByGroup = useMemo(() => {
    const map = new Map<
      (typeof groups)[number],
      { cash: PriceKindRank<DealerRowDraft>["best"]; credit: PriceKindRank<DealerRowDraft>["best"] }
    >();
    for (const r of cashRanking) map.set(r.group, { cash: r.best, credit: null });
    for (const r of creditRanking) {
      const entry = map.get(r.group);
      if (entry) entry.credit = r.best;
    }
    return map;
  }, [cashRanking, creditRanking]);

  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set([CASH_KEY, CREDIT_KEY]));

  function toggle(key: string) {
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  if (groups.length === 0) {
    return (
      <div className={q.root}>
        <div className={q.empty}>Araç ve bayi seçtikçe marka/model bazında sıralama burada oluşur.</div>
      </div>
    );
  }

  function vehicleLabelFor(vehicleId: string): string {
    const v = vehicleId ? vehiclesById.get(vehicleId) : null;
    return v ? vehicleDisplayLabel(v, vehicleId) : "Araç seçilmedi";
  }

  function brandFor(vehicleId: string): string {
    const v = vehicleId ? vehiclesById.get(vehicleId) : null;
    return v ? getString(v, "brand") : "";
  }

  function dealerLabelFor(dealerId: string): string {
    return dealerId ? dealerOptionLabel(dealersById.get(dealerId), dealerId) : "Bayi seçilmedi";
  }

  const allKeys = [
    ...groups.map((g) => groupKeyOf(g.vehicleId)),
    ...(groups.length > 1 ? [CASH_KEY, CREDIT_KEY] : []),
  ];
  const allOpen = allKeys.every((k) => openKeys.has(k));
  const quoteCount = groups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <div className={`${q.root} ${q.groups}`}>
      <div className={q.groupsBar}>
        <span className={q.barNote}>
          {groups.length} araç · {quoteCount} bayi fiyatı
        </span>
        <button
          type="button"
          className={q.smallBtn}
          onClick={() => setOpenKeys(allOpen ? new Set() : new Set(allKeys))}
        >
          {allOpen ? "Tümünü kapat" : "Tümünü aç"}
        </button>
      </div>

      {groups.map((group) => {
        const brand = brandFor(group.vehicleId);
        const label = vehicleLabelFor(group.vehicleId);
        const best = bestByGroup.get(group);
        const bestCashKey = best?.cash?.item.key;
        const bestCreditKey = best?.credit?.item.key;
        const key = groupKeyOf(group.vehicleId);
        const open = openKeys.has(key);
        const sub = [
          `${group.vehicleCount} adet`,
          `${group.items.length} bayi`,
          group.modelYear !== null ? `model yılı ${group.modelYear}` : "",
          group.referencePrice !== null ? `referans ${formatTry(group.referencePrice)}` : "",
        ]
          .filter(Boolean)
          .join(" · ");

        return (
          <div key={key} className={q.vGroup}>
            <SectionToggle open={open} onToggle={() => toggle(key)}>
              <span className={q.vHead}>
                <span className={q.vHeadMain}>
                  {getBrandLogoSrc(brand) ? <BrandLogo brand={brand} size={26} /> : null}
                  <span className={q.vTitleBox}>
                    <span className={q.vTitle}>{label}</span>
                    <span className={q.vSub}>{sub}</span>
                  </span>
                </span>
                <span className={q.vBest}>
                  <span>
                    En uygun nakit <strong>{formatTry(best?.cash?.price ?? null)}</strong>
                  </span>
                  <span>
                    En uygun kredili <strong>{formatTry(best?.credit?.price ?? null)}</strong>
                  </span>
                  {hasAdvantage(group.calc.totalAdvantage) ? (
                    <span className={q.advPill}>
                      Avantaj&nbsp;<strong>{formatTry(group.calc.totalAdvantage)}</strong>
                      &nbsp;· Danışmanlık&nbsp;<strong>{formatTry(group.calc.consultancyTotal)}</strong>
                    </span>
                  ) : group.minPrice !== undefined ? (
                    <span className={q.noAdv}>{NO_ADVANTAGE_SHORT}</span>
                  ) : null}
                </span>
              </span>
            </SectionToggle>

            {open ? (
              <>
                <div className={`${q.tableWrap} ${q.hideOnMobile}`}>
                  <table className={q.table}>
                    <thead>
                      {/* Same order as the offer document's per-vehicle table, so the draft
                          preview reads like the printed page. Credit amount, term and rate
                          are shown together as the credit terms. */}
                      <tr>
                        <th scope="col" style={{ width: "6%" }}>Sıra</th>
                        <th scope="col" style={{ width: "25%" }}>Bayi</th>
                        <th scope="col" style={{ width: "9%" }}>Model yılı</th>
                        <th scope="col" className={q.right} style={{ width: "12%" }}>Nakit</th>
                        <th scope="col" className={q.right} style={{ width: "12%" }}>Kredili</th>
                        <th scope="col" style={{ width: "17%" }}>Kredi koşulu</th>
                        <th scope="col">Not</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.items.map(({ item, rank, isBest }) => {
                        const terms = creditTermsOf(item);
                        return (
                          <tr key={item.key} className={isBest ? q.bestRow : undefined}>
                            <td className={q.num}>{rank || "-"}</td>
                            <td>
                              <span className={q.dealerCell}>
                                {dealerLabelFor(item.dealer_id)}
                                {isBest ? <span className={q.bestPill}>En uygun</span> : null}
                              </span>
                            </td>
                            <td className={q.num}>{item.model_year || "-"}</td>
                            <td
                              className={`${q.right} ${q.num} ${item.key === bestCashKey ? q.bestPrice : ""}`}
                              title={item.key === bestCashKey ? "En uygun nakit fiyat" : undefined}
                            >
                              {item.cash_price || "-"}
                            </td>
                            <td
                              className={`${q.right} ${q.num} ${item.key === bestCreditKey ? q.bestPrice : ""}`}
                              title={item.key === bestCreditKey ? "En uygun kredili fiyat" : undefined}
                            >
                              {item.credit_price || "-"}
                            </td>
                            <td className={`${q.num} ${terms ? q.text2 : q.muted}`}>{terms || "-"}</td>
                            <td className={item.note ? q.noteCell : q.muted} title={item.note || undefined}>
                              {item.note || "-"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <ul className={q.mList}>
                  {group.items.map(({ item, rank, isBest }) => {
                    const terms = creditTermsOf(item);
                    return (
                      <li key={item.key} className={`${q.mItem} ${isBest ? q.mBest : ""}`}>
                        <div className={q.mItemTop}>
                          <span className={q.mRank}>{rank || "-"}</span>
                          {dealerLabelFor(item.dealer_id)}
                          {isBest ? <span className={q.bestPill}>En uygun</span> : null}
                        </div>
                        <div className={q.mPrices}>
                          <div>
                            <span className={q.mLabel}>Nakit</span>
                            <span className={item.key === bestCashKey ? q.bestPrice : undefined}>
                              {item.cash_price || "-"}
                            </span>
                          </div>
                          <div>
                            <span className={q.mLabel}>Kredili</span>
                            <span className={item.key === bestCreditKey ? q.bestPrice : undefined}>
                              {item.credit_price || "-"}
                            </span>
                          </div>
                          <div>
                            <span className={q.mLabel}>Model yılı</span>
                            <span>{item.model_year || "-"}</span>
                          </div>
                        </div>
                        {terms ? <span className={q.mSub}>Kredi: {terms}</span> : null}
                        {item.note ? <span className={q.mSub}>{item.note}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : null}
          </div>
        );
      })}

      {groups.length > 1 ? (
        <div className={q.compare}>
          <div className={q.compareHead}>
            <span className={q.compareTitle}>Marka / model karşılaştırması</span>
            <span className={q.compareSub}>Nakit ve kredili fiyatlar ayrı sıralanır, ucuzdan pahalıya</span>
          </div>
          <PriceKindComparison
            title="Nakit fiyata göre"
            missingLabel="Nakit fiyat yok"
            ranking={cashRanking}
            vehicleLabelFor={vehicleLabelFor}
            dealersById={dealersById}
            open={openKeys.has(CASH_KEY)}
            onToggle={() => toggle(CASH_KEY)}
          />
          <PriceKindComparison
            title="Kredili fiyata göre"
            missingLabel="Kredili fiyat yok"
            ranking={creditRanking}
            vehicleLabelFor={vehicleLabelFor}
            dealersById={dealersById}
            open={openKeys.has(CREDIT_KEY)}
            onToggle={() => toggle(CREDIT_KEY)}
          />
          <p className={q.compareNote}>
            Avantaj ve danışmanlık her tabloda o fiyat türüne göre hesaplanır. Teklife yazılan
            danışmanlık ücreti araç başlığındaki tutardır (nakit fiyat, yoksa kredili fiyat esas
            alınır).
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PriceKindComparison(props: {
  title: string;
  missingLabel: string;
  ranking: Array<PriceKindRank<DealerRowDraft>>;
  vehicleLabelFor: (vehicleId: string) => string;
  dealersById: Map<string, DealerCatalogRow>;
  open: boolean;
  onToggle: () => void;
}) {
  const { title, missingLabel, ranking, vehicleLabelFor, dealersById, open, onToggle } = props;
  const leader = ranking[0]?.best ? ranking[0] : undefined;
  const cheapest = leader?.best?.price;

  return (
    <div className={q.kind}>
      <SectionToggle open={open} onToggle={onToggle} className={q.kindToggle}>
        <span className={q.kindTitle}>{title}</span>
        <span className={q.kindLead}>
          {leader?.best
            ? `En uygun: ${vehicleLabelFor(leader.group.vehicleId)} — ${formatTry(leader.best.price)}`
            : missingLabel}
        </span>
      </SectionToggle>
      {open ? (
        <div className={q.tableWrap}>
          <table className={`${q.table} ${q.compareTable}`}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "5%" }}>Sıra</th>
                <th scope="col" style={{ width: "26%" }}>Araç</th>
                <th scope="col" style={{ width: "8%" }}>Model yılı</th>
                <th scope="col" className={q.right} style={{ width: "5%" }}>Adet</th>
                <th scope="col" style={{ width: "17%" }}>Bayi</th>
                <th scope="col" className={q.right} style={{ width: "11%" }}>En uygun fiyat</th>
                <th scope="col" className={q.right} style={{ width: "9%" }}>Fark</th>
                <th scope="col" className={q.right} style={{ width: "10%" }}>Toplam avantaj</th>
                <th scope="col" className={q.right} style={{ width: "9%" }}>Danışmanlık</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map(({ group, best, rank, calc }, index) => (
                <tr
                  key={group.vehicleId || `unknown-${index}`}
                  className={rank === 1 ? q.bestRow : undefined}
                >
                  <td className={q.num}>{rank || "-"}</td>
                  <td>{vehicleLabelFor(group.vehicleId)}</td>
                  <td className={q.num}>{group.modelYear ?? "-"}</td>
                  <td className={`${q.right} ${q.num}`}>{group.vehicleCount}</td>
                  <td>
                    {best?.item.dealer_id
                      ? dealerOptionLabel(dealersById.get(best.item.dealer_id), best.item.dealer_id)
                      : "-"}
                  </td>
                  <td className={`${q.right} ${q.num}`}>
                    {best ? (
                      <strong>{formatTry(best.price)}</strong>
                    ) : (
                      <span className={q.muted}>{missingLabel}</span>
                    )}
                  </td>
                  <td className={`${q.right} ${q.num}`}>
                    {!best || cheapest === undefined
                      ? "-"
                      : rank === 1
                        ? <span className={q.bestPrice}>En uygun</span>
                        : `+${formatTry(best.price - cheapest)}`}
                  </td>
                  <td className={`${q.right} ${q.num}`}>
                    {!best ? (
                      "-"
                    ) : hasAdvantage(calc.totalAdvantage) ? (
                      formatTry(calc.totalAdvantage)
                    ) : (
                      <span className={q.muted}>{NO_ADVANTAGE_SHORT}</span>
                    )}
                  </td>
                  <td className={`${q.right} ${q.num}`}>
                    {best && hasAdvantage(calc.totalAdvantage) ? formatTry(calc.consultancyTotal) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
