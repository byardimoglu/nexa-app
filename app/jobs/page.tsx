"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { customerDisplayLabel } from "@/app/_components/CustomerPicker";
import ui from "@/app/_components/panelUi.module.css";
import { formatTry } from "@/lib/format/try";
import {
  daysBetween,
  formatDay,
  formatDayShort,
  istanbulDay,
  JOB_KIND_LABEL,
  jobProgress,
  resolveSteps,
  todayIso,
  type StepState,
} from "@/lib/jobs/steps";

import JobSheet from "./JobSheet";
import s from "./jobs.module.css";
import {
  jobOfferKey,
  offerHref,
  offerStatusLabel,
  purchaseOfferOption,
  rentalOfferOption,
  type Job,
  type OfferOption,
} from "./jobTypes";

type Filter = "active" | "done" | "closed" | "all";

const FILTER_LABEL: Record<Filter, string> = {
  active: "Devam eden",
  done: "Tamamlanan",
  closed: "Kapatılan",
  all: "Tümü",
};

/** Son 90 günde gönderilmiş/onaylanmış ama takipte olmayan teklifler önerilir. */
const SUGGEST_DAYS = 90;

type JobView = {
  job: Job;
  states: StepState[];
  progress: ReturnType<typeof jobProgress>;
  group: Exclude<Filter, "all">;
  fee: number | null;
};

function viewOf(job: Job): JobView {
  const states = resolveSteps(job.kind, job.steps, job.linked_offer);
  const progress = jobProgress(states);
  const group = job.cancelled_at ? "closed" : progress.complete ? "done" : "active";
  return { job, states, progress, group, fee: job.fee_amount ?? job.linked_offer?.fee ?? null };
}

function sinceText(day: string | null, today: string): string {
  if (!day) return "";
  const d = daysBetween(day, today);
  if (d <= 0) return "bugün";
  return `${d} gündür`;
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function offerMismatch(view: JobView): string | null {
  const offer = view.job.linked_offer;
  if (!offer) return null;
  const label = offerStatusLabel(offer.status);
  if (offer.status === "rejected") return "Bağlı teklif sistemde “Reddedildi” olarak duruyor.";
  const byJob = (key: string) => view.states.find((st) => st.key === key)?.source === "job";
  if (byJob("approved") && offer.status !== "approved") {
    return `Teklif sistemde hâlâ “${label}”. Raporlara girmesi için teklifi de onaylayın.`;
  }
  if (byJob("sent") && offer.status === "draft") {
    return "Teklif sistemde hâlâ “Taslak”. Gönderildi olarak işaretleyebilirsiniz.";
  }
  return null;
}

function JobCard(props: {
  view: JobView;
  today: string;
  busy: boolean;
  onToggle: (job: Job, step: StepState) => void;
  onEdit: (job: Job) => void;
}) {
  const { view, today, busy, onToggle, onEdit } = props;
  const { job, states, progress, group, fee } = view;
  const offer = job.linked_offer;
  const customer = job.customer ? customerDisplayLabel(job.customer) : "";
  const mismatch = offerMismatch(view);

  let nowText: string;
  let nowSince = "";
  if (group === "closed") {
    nowText = `Kapatıldı · ${formatDay(job.cancelled_at)}`;
  } else if (progress.complete) {
    nowText = "Tamamlandı";
    nowSince = progress.last?.date ? formatDay(progress.last.date) : "";
  } else {
    nowText = progress.next?.waiting ?? "";
    nowSince = sinceText(progress.last?.date ?? istanbulDay(job.created_at), today);
  }

  const actionLate = job.next_action_date ? job.next_action_date < today : false;
  const actionToday = job.next_action_date === today;

  const paid = states.find((st) => st.key === "fee_paid")?.done ?? false;
  const invoiced = states.find((st) => st.key === "fee_invoiced")?.done ?? false;
  const feeState = paid ? "Tahsil edildi" : invoiced ? "Faturalandı, ödeme bekleniyor" : "Henüz faturalanmadı";
  const feeLabel = job.kind === "rental" ? "Komisyon" : "Danışmanlık";

  return (
    <article className={`${s.job}${group === "closed" ? ` ${s.jobClosed}` : ""}`}>
      <div className={s.jobHead}>
        <div className={s.jobTitleBox}>
          <h2 className={s.jobTitle}>{job.title}</h2>
          <div className={s.jobMeta}>
            {customer ? <span className={s.customer}>{customer}</span> : <span>Müşteri seçilmedi</span>}
            <span className={`${ui.badge} ${ui.badgeOutline}`}>{JOB_KIND_LABEL[job.kind]}</span>
            {offer ? (
              <Link href={offerHref(offer.type, offer.id)} className={s.offerLink}>
                Teklif <span className={ui.num}>{offer.offer_no}</span> · {offerStatusLabel(offer.status)}
              </Link>
            ) : (
              <span>Teklifsiz</span>
            )}
          </div>
        </div>
        <button type="button" className={`${ui.btn} ${ui.btnSecondary} ${s.editBtn}`} onClick={() => onEdit(job)}>
          Düzenle
        </button>
      </div>

      <ol className={s.steps} style={{ ["--n" as string]: states.length }} aria-label="Adımlar">
        {states.map((st) => {
          const isNext = group === "active" && progress.next?.key === st.key;
          const fromOffer = st.source === "offer";
          const title = fromOffer
            ? `${st.label}: teklifin durumundan geliyor${st.date ? ` (${formatDay(st.date)})` : ""}`
            : st.done
              ? `${st.label} · ${formatDay(st.date)} — işareti kaldırmak için tıklayın`
              : `${st.label} — bugün yapıldı olarak işaretle`;
          return (
            <li
              key={st.key}
              className={`${s.step}${st.done ? ` ${s.stepDone}` : ""}${isNext ? ` ${s.stepNext}` : ""}`}
            >
              <button
                type="button"
                className={s.dot}
                onClick={() => onToggle(job, st)}
                disabled={busy || fromOffer || group === "closed"}
                title={title}
                aria-label={title}
                aria-pressed={st.done}
              >
                {st.done ? <CheckIcon /> : null}
              </button>
              <span className={s.stepLabel}>{st.short}</span>
              <span className={s.stepDate}>{st.done ? formatDayShort(st.date, today) || "✓" : ""}</span>
            </li>
          );
        })}
      </ol>

      {mismatch ? (
        <div className={`${ui.band} ${ui.bandWarn} ${s.band}`}>
          <span>{mismatch}</span>
          {offer ? (
            <Link href={offerHref(offer.type, offer.id)} className={s.bandLink}>
              Teklifi aç
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className={s.jobFoot}>
        <div className={s.nowBox}>
          <span className={s.now}>
            {nowText}
            {nowSince ? <span className={s.since}> · {nowSince}</span> : null}
          </span>
          {group === "closed" && job.cancel_reason ? <span className={s.todo}>{job.cancel_reason}</span> : null}
          {group !== "closed" && job.next_action ? (
            <span className={s.todo}>
              Yapılacak: {job.next_action}
              {job.next_action_date ? (
                <span className={actionLate ? s.late : actionToday ? s.dueToday : s.due}>
                  {" "}
                  · {actionLate ? "gecikti, " : actionToday ? "bugün, " : ""}
                  {formatDay(job.next_action_date)}
                </span>
              ) : null}
            </span>
          ) : null}
          {job.note ? <p className={s.noteText}>{job.note}</p> : null}
        </div>
        {fee !== null ? (
          <div className={s.feeBox}>
            <span className={ui.label}>{feeLabel}</span>
            <span className={s.feeAmount}>{formatTry(fee)}</span>
            <span className={paid ? `${ui.tag} ${ui.tagOk}` : invoiced ? ui.tag : `${ui.tag} ${s.tagMuted}`}>{feeState}</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function Page() {
  const [today, setToday] = useState("");
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "success"; jobs: Job[] }
  >({ status: "loading" });
  const [offers, setOffers] = useState<OfferOption[]>([]);
  const [offersState, setOffersState] = useState<"loading" | "ready" | "error">("loading");
  const [filter, setFilter] = useState<Filter>("active");
  const [sheet, setSheet] = useState<{ job: Job | null; presetOfferKey?: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadJobs = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/jobs", { cache: "no-store", signal });
      const json = (await res.json().catch(() => null)) as { ok: boolean; data?: Job[]; error?: string } | null;
      if (!json?.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setState({ status: "success", jobs: json.data ?? [] });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setState({ status: "error", message: e instanceof Error ? e.message : "Yüklenemedi" });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const frame = window.requestAnimationFrame(() => setToday(todayIso()));
    void loadJobs(controller.signal);

    void (async () => {
      try {
        const [p, r] = await Promise.all([
          fetch("/api/offers?limit=200", { cache: "no-store", signal: controller.signal }).then((x) => x.json()),
          fetch("/api/rental-offers?limit=200", { cache: "no-store", signal: controller.signal }).then((x) => x.json()),
        ]);
        const list: OfferOption[] = [];
        if (p?.ok && Array.isArray(p.data)) list.push(...p.data.map(purchaseOfferOption));
        if (r?.ok && Array.isArray(r.data)) list.push(...r.data.map(rentalOfferOption));
        setOffers(list);
        setOffersState(p?.ok || r?.ok ? "ready" : "error");
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setOffersState("error");
      }
    })();

    return () => {
      controller.abort();
      window.cancelAnimationFrame(frame);
    };
  }, [loadJobs]);

  const jobs = useMemo(() => (state.status === "success" ? state.jobs : []), [state]);
  const views = useMemo(() => jobs.map(viewOf), [jobs]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { active: 0, done: 0, closed: 0, all: views.length };
    for (const v of views) c[v.group] += 1;
    return c;
  }, [views]);

  const shown = useMemo(() => {
    const list = filter === "all" ? views : views.filter((v) => v.group === filter);
    // Gecikmiş ya da bugünkü "yapılacak"ı olan işler başa.
    return [...list].sort((a, b) => {
      const da = a.group === "active" ? a.job.next_action_date ?? "9999" : "9999";
      const db = b.group === "active" ? b.job.next_action_date ?? "9999" : "9999";
      if (da !== db) return da < db ? -1 : 1;
      return a.job.created_at < b.job.created_at ? 1 : -1;
    });
  }, [views, filter]);

  const unpaidTotal = useMemo(
    () =>
      views
        .filter((v) => v.group === "active" && v.fee !== null && !v.states.find((st) => st.key === "fee_paid")?.done)
        .reduce((sum, v) => sum + (v.fee ?? 0), 0),
    [views],
  );

  const takenOfferKeys = useMemo(() => new Set(jobs.map(jobOfferKey).filter(Boolean)), [jobs]);

  const suggestions = useMemo(() => {
    if (!today || state.status !== "success") return [];
    return offers
      .filter(
        (o) =>
          (o.status === "sent" || o.status === "approved") &&
          !takenOfferKeys.has(o.key) &&
          o.created_day !== null &&
          daysBetween(o.created_day, today) <= SUGGEST_DAYS,
      )
      .sort((a, b) => ((a.created_day ?? "") < (b.created_day ?? "") ? 1 : -1));
  }, [offers, takenOfferKeys, today, state.status]);

  function replaceJob(next: Job) {
    setState((prev) => {
      if (prev.status !== "success") return prev;
      const exists = prev.jobs.some((j) => j.id === next.id);
      return { status: "success", jobs: exists ? prev.jobs.map((j) => (j.id === next.id ? next : j)) : [next, ...prev.jobs] };
    });
  }

  async function toggleStep(job: Job, step: StepState) {
    if (step.source === "offer" || busyId) return;
    const steps = { ...job.steps };
    if (step.done) {
      if (!window.confirm(`“${step.label}” adımının işareti kaldırılsın mı?`)) return;
      delete steps[step.key];
    } else {
      steps[step.key] = today || todayIso();
    }

    setBusyId(job.id);
    replaceJob({ ...job, steps });
    try {
      const res = await fetch(`/api/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ steps }),
      });
      const json = (await res.json().catch(() => null)) as { ok: boolean; data?: Job; error?: string } | null;
      if (!json?.ok || !json.data) throw new Error(json?.error ?? `HTTP ${res.status}`);
      replaceJob(json.data);
    } catch (e) {
      replaceJob(job);
      window.alert(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusyId(null);
    }
  }

  const emptyText =
    counts.all === 0
      ? "Henüz takip edilen iş yok. “Yeni iş” ile ekleyin; teklifi olan bir işi tekliften seçebilirsiniz."
      : `${FILTER_LABEL[filter]} iş yok.`;

  return (
    <main className={ui.page}>
      <div className={ui.head}>
        <div className={ui.titleBox}>
          <h1 className={ui.h1}>İş takibi</h1>
          <span className={ui.meta}>
            Gönderdiğiniz her işin hangi aşamada olduğunu görün: onay, sipariş, fatura, teslim ve tahsilat.
          </span>
        </div>
        <div className={ui.actions}>
          <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={() => setSheet({ job: null })}>
            Yeni iş
          </button>
        </div>
      </div>

      {state.status === "loading" ? <p className={ui.note}>İşler yükleniyor…</p> : null}
      {state.status === "error" ? (
        <p className={ui.errorText} role="alert">
          {state.message}
        </p>
      ) : null}

      {state.status === "success" ? (
        <>
          <div className={`${ui.chips} ${ui.scrollOnMobile}`} role="group" aria-label="İş filtresi">
            {(Object.keys(FILTER_LABEL) as Filter[]).map((key) => (
              <button
                key={key}
                type="button"
                className={ui.chip}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {FILTER_LABEL[key]}
                <span className={s.chipCount}>{counts[key]}</span>
              </button>
            ))}
          </div>

          {filter === "active" && unpaidTotal > 0 ? (
            <div className={ui.countLine}>
              <span>
                Devam eden işlerde tahsil edilecek ücret: <strong className={s.strongNum}>{formatTry(unpaidTotal)}</strong>
              </span>
            </div>
          ) : null}

          <div className={s.list}>
            {shown.map((v) => (
              <JobCard
                key={v.job.id}
                view={v}
                today={today}
                busy={busyId === v.job.id}
                onToggle={(job, st) => void toggleStep(job, st)}
                onEdit={(job) => setSheet({ job })}
              />
            ))}
            {shown.length === 0 ? <p className={ui.empty}>{emptyText}</p> : null}
          </div>

          {suggestions.length ? (
            <section className={s.suggest} aria-labelledby="jobs-suggest-title">
              <div className={s.suggestHead}>
                <h2 id="jobs-suggest-title" className={ui.h3}>
                  Takipte olmayan teklifler
                </h2>
                <span className={ui.sub}>Son {SUGGEST_DAYS} günde gönderilen ya da onaylanan</span>
              </div>
              <ul className={s.suggestList}>
                {suggestions.map((o) => (
                  <li key={o.key} className={s.suggestRow}>
                    <div className={s.suggestText}>
                      <span className={ui.semibold}>
                        {o.title || "Araç yok"} · {o.customerLabel || "Müşteri yok"}
                      </span>
                      <span className={ui.sub}>
                        {JOB_KIND_LABEL[o.type]} · <span className={ui.num}>{o.offer_no}</span> ·{" "}
                        {offerStatusLabel(o.status)} · {formatDay(o.created_day)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`${ui.btn} ${ui.btnSecondary} ${s.suggestBtn}`}
                      onClick={() => setSheet({ job: null, presetOfferKey: o.key })}
                    >
                      Takibe al
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      {sheet ? (
        <JobSheet
          job={sheet.job}
          presetOfferKey={sheet.presetOfferKey}
          offers={offers}
          offersState={offersState}
          takenOfferKeys={takenOfferKeys}
          today={today || todayIso()}
          onClose={() => setSheet(null)}
          onSaved={(job) => {
            replaceJob(job);
            setSheet(null);
          }}
          onDeleted={(id) => {
            setState((prev) =>
              prev.status === "success" ? { status: "success", jobs: prev.jobs.filter((j) => j.id !== id) } : prev,
            );
            setSheet(null);
          }}
        />
      ) : null}
    </main>
  );
}
