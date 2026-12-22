"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import CustomerPicker, { customerDisplayLabel } from "@/app/_components/CustomerPicker";
import ui from "@/app/_components/panelUi.module.css";
import { formatTryCurrencyInput, parseTryCurrencyInput } from "@/lib/format/try";
import {
  formatDay,
  JOB_KIND_LABEL,
  resolveSteps,
  type JobKind,
  type LinkedOfferFacts,
} from "@/lib/jobs/steps";

import s from "./jobs.module.css";
import { jobOfferKey, offerStatusLabel, type CustomerRecord, type Job, type OfferOption } from "./jobTypes";

type Props = {
  /** Düzenlenen iş; yoksa yeni iş. */
  job: Job | null;
  /** Yeni iş bir tekliften açıldıysa o teklif. */
  presetOfferKey?: string;
  offers: OfferOption[];
  offersState: "loading" | "ready" | "error";
  /** Başka işlere bağlı teklifler: listede gösterilmez. */
  takenOfferKeys: Set<string>;
  today: string;
  onClose: () => void;
  onSaved: (job: Job) => void;
  onDeleted: (id: string) => void;
};

function moneyText(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? formatTryCurrencyInput(String(Math.trunc(value))) : "";
}

export default function JobSheet(props: Props) {
  const { job, presetOfferKey, offers, offersState, takenOfferKeys, today, onClose, onSaved, onDeleted } = props;
  const titleId = useId();
  const isNew = !job;

  const preset = presetOfferKey ? offers.find((o) => o.key === presetOfferKey) ?? null : null;

  const [kind, setKind] = useState<JobKind>(job?.kind ?? preset?.type ?? "purchase");
  const [linkKey, setLinkKey] = useState<string>(job ? jobOfferKey(job) : preset?.key ?? "");
  const [title, setTitle] = useState(job?.title ?? preset?.title ?? "");
  const [customer, setCustomer] = useState<CustomerRecord | null>(job?.customer ?? preset?.customer ?? null);
  // Boş ücret "teklifteki ücret geçerli" demektir; teklif sonradan değişirse kart da değişir.
  const [fee, setFee] = useState(moneyText(job?.fee_amount));
  const [steps, setSteps] = useState<Record<string, string>>(job?.steps ?? {});
  const [nextAction, setNextAction] = useState(job?.next_action ?? "");
  const [nextActionDate, setNextActionDate] = useState(job?.next_action_date ?? "");
  const [note, setNote] = useState(job?.note ?? "");
  const [closed, setClosed] = useState(Boolean(job?.cancelled_at));
  const [cancelReason, setCancelReason] = useState(job?.cancel_reason ?? "");

  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState<"idle" | "saving" | "deleting">("idle");
  const [error, setError] = useState<string | null>(null);

  // Teklif seçilince doldurulan ad: kullanıcı elle değiştirmediyse bir sonraki
  // seçimde yenisiyle değişir, değiştirdiyse dokunulmaz.
  const autoTitle = useRef(preset?.title ?? "");
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isNew && !preset) titleRef.current?.focus();
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !pickerOpen) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, pickerOpen]);

  const ownKey = job ? jobOfferKey(job) : "";
  const kindOffers = useMemo(() => {
    const list = offers.filter(
      (o) =>
        o.type === kind &&
        (o.key === ownKey || o.key === linkKey || (!takenOfferKeys.has(o.key) && o.status !== "rejected")),
    );
    // İşin kendi teklifi liste yüklenmeden ya da listenin dışında kalsa da seçili görünsün.
    const own = job?.linked_offer;
    if (own && own.type === kind && !list.some((o) => o.key === ownKey)) {
      list.unshift({
        key: ownKey,
        type: own.type,
        id: own.id,
        offer_no: own.offer_no,
        status: own.status,
        customer: job.customer,
        customerLabel: job.customer ? customerDisplayLabel(job.customer) : "",
        title: own.vehicle_label,
        fee: own.fee,
        facts: own,
        created_day: own.sent_date,
      });
    }
    return list;
  }, [offers, kind, ownKey, linkKey, takenOfferKeys, job]);

  const selectedOffer = linkKey ? kindOffers.find((o) => o.key === linkKey) ?? null : null;
  const facts: LinkedOfferFacts | null = selectedOffer?.facts ?? null;
  const states = resolveSteps(kind, steps, facts);

  function chooseKind(next: JobKind) {
    if (next === kind) return;
    setKind(next);
    setLinkKey("");
  }

  function chooseOffer(key: string) {
    setLinkKey(key);
    const option = offers.find((o) => o.key === key);
    if (!option) return;
    if (!title.trim() || title === autoTitle.current) setTitle(option.title);
    autoTitle.current = option.title;
    if (option.customer) setCustomer(option.customer);
  }

  function setStep(key: string, value: string | null) {
    setSteps((prev) => {
      const next = { ...prev };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
  }

  async function save() {
    if (!title.trim()) {
      setError("İşin adını yazın (ör. Opel Vivaro).");
      titleRef.current?.focus();
      return;
    }
    const [linkType, linkId] = linkKey ? linkKey.split(":") : ["", ""];
    const payload = {
      kind,
      title: title.trim(),
      customer_id: customer?.id ?? null,
      offer_id: linkType === "purchase" ? linkId : null,
      rental_offer_id: linkType === "rental" ? linkId : null,
      fee_amount: parseTryCurrencyInput(fee),
      steps,
      next_action: nextAction,
      next_action_date: nextActionDate || null,
      note,
      cancelled_at: closed ? job?.cancelled_at ?? today : null,
      cancel_reason: closed ? cancelReason : null,
    };

    setBusy("saving");
    setError(null);
    try {
      const res = await fetch(job ? `/api/jobs/${job.id}` : "/api/jobs", {
        method: job ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as { ok: boolean; data?: Job; error?: string } | null;
      if (!json?.ok || !json.data) throw new Error(json?.error ?? `HTTP ${res.status}`);
      onSaved(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kaydedilemedi");
      setBusy("idle");
    }
  }

  async function remove() {
    if (!job) return;
    if (!window.confirm(`"${job.title}" işi takipten silinsin mi? Bağlı teklif silinmez.`)) return;
    setBusy("deleting");
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${job.id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!json?.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      onDeleted(job.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Silinemedi");
      setBusy("idle");
    }
  }

  const feeLabel = kind === "rental" ? "Komisyon (beklenen)" : "Danışmanlık ücreti (beklenen)";
  const offerFee = selectedOffer?.fee ?? null;
  // Boş bırakılırsa kartta teklifteki ücret gösterilir; yazılan tutar ondan önce gelir.
  const feeHint =
    offerFee === null
      ? null
      : fee
        ? parseTryCurrencyInput(fee) !== offerFee
          ? `Teklifteki ücret ${moneyText(offerFee)}`
          : null
        : "Boş bırakırsanız teklifteki ücret geçerli olur.";

  return (
    <>
      <div className={ui.backdrop} onClick={onClose}>
        <section
          className={`${ui.sheet} ${s.sheet}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => e.stopPropagation()}
        >
          <span className={ui.grabber} aria-hidden="true" />
          <div className={ui.sheetHead}>
            <h2 id={titleId} className={ui.h2}>
              {isNew ? "Yeni iş" : "İşi düzenle"}
            </h2>
            <button type="button" className={ui.closeBtn} onClick={onClose}>
              Kapat
            </button>
          </div>

          <div className={s.sheetSection}>
            <div className={ui.chips} role="group" aria-label="İşin türü">
              {(Object.keys(JOB_KIND_LABEL) as JobKind[]).map((k) => (
                <button key={k} type="button" className={ui.chip} aria-pressed={kind === k} onClick={() => chooseKind(k)}>
                  {JOB_KIND_LABEL[k]}
                </button>
              ))}
            </div>

            <label className={ui.fieldLabel}>
              Bağlı teklif
              <select
                className={`${ui.input} ${s.select}`}
                value={linkKey}
                onChange={(e) => (e.target.value ? chooseOffer(e.target.value) : setLinkKey(""))}
              >
                <option value="">Teklif yok (elle takip)</option>
                {kindOffers.map((o) => (
                  <option key={o.key} value={o.key}>
                    {[o.offer_no, o.customerLabel, o.title, offerStatusLabel(o.status)].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </select>
              <span className={s.hint}>
                {offersState === "loading"
                  ? "Teklifler yükleniyor…"
                  : offersState === "error"
                    ? "Teklif listesi alınamadı; iş yine de kaydedilebilir."
                    : "Teklife bağlı işte “gönderildi” ve “onaylandı” adımları teklifin durumundan da okunur."}
              </span>
            </label>

            <div className={ui.form}>
              <label className={ui.fieldLabel}>
                İşin adı
                <input
                  ref={titleRef}
                  className={ui.input}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="ör. Opel Vivaro (2 adet)"
                  maxLength={160}
                />
              </label>

              <div className={ui.fieldLabel}>
                Müşteri
                <div className={s.customerRow}>
                  <button type="button" className={`${ui.btn} ${ui.btnSecondary} ${s.customerBtn}`} onClick={() => setPickerOpen(true)}>
                    <span className={s.clip}>{customer ? customerDisplayLabel(customer) : "Müşteri seç"}</span>
                  </button>
                  {customer ? (
                    <button type="button" className={ui.linkBtn} onClick={() => setCustomer(null)}>
                      Kaldır
                    </button>
                  ) : null}
                </div>
              </div>

              <label className={ui.fieldLabel}>
                {feeLabel}
                <input
                  className={ui.input}
                  inputMode="numeric"
                  value={fee}
                  onChange={(e) => setFee(formatTryCurrencyInput(e.target.value))}
                  placeholder={offerFee !== null ? moneyText(offerFee) : "0 ₺"}
                />
                {feeHint ? <span className={s.hint}>{feeHint}</span> : null}
              </label>
            </div>
          </div>

          <div className={s.sheetSection}>
            <h3 className={ui.h3}>Adımlar</h3>
            <ul className={s.stepRows}>
              {states.map((st) => {
                const own = steps[st.key] ?? "";
                const fromOffer = st.source === "offer";
                return (
                  <li key={st.key} className={s.stepRow}>
                    <label className={s.stepCheck}>
                      <input
                        type="checkbox"
                        checked={st.done}
                        disabled={fromOffer}
                        onChange={(e) => setStep(st.key, e.target.checked ? today : null)}
                      />
                      <span>{st.label}</span>
                    </label>
                    {fromOffer ? (
                      <span className={s.hint}>Tekliften · {st.date ? formatDay(st.date) : "tarih yok"}</span>
                    ) : own ? (
                      <input
                        type="date"
                        className={`${ui.input} ${s.dateInput}`}
                        value={own}
                        max="2100-12-31"
                        onChange={(e) => setStep(st.key, e.target.value || null)}
                        aria-label={`${st.label} tarihi`}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {states.some((st) => st.source === "offer") ? (
              <span className={s.hint}>
                Tekliften gelen adımı değiştirmek için teklifin durumunu Teklifler ekranında değiştirin.
              </span>
            ) : null}
          </div>

          <div className={s.sheetSection}>
            <div className={ui.form}>
              <label className={ui.fieldLabel}>
                Yapılacak
                <input
                  className={ui.input}
                  value={nextAction}
                  onChange={(e) => setNextAction(e.target.value)}
                  placeholder="ör. Müşteriyi ara, kapora dekontunu iste"
                  maxLength={300}
                />
              </label>
              <label className={ui.fieldLabel}>
                Ne zaman
                <input
                  type="date"
                  className={ui.input}
                  value={nextActionDate}
                  max="2100-12-31"
                  onChange={(e) => setNextActionDate(e.target.value)}
                />
              </label>
              <label className={`${ui.fieldLabel} ${ui.formWide}`}>
                Not
                <textarea
                  className={ui.textarea}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Fatura no, bayi, renk, kapora tutarı…"
                  maxLength={4000}
                />
              </label>
            </div>
          </div>

          <div className={s.sheetSection}>
            <label className={s.stepCheck}>
              <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
              <span>Bu iş yürümedi, kapat</span>
            </label>
            {closed ? (
              <input
                className={ui.input}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Sebep (ör. müşteri vazgeçti, başka yerden aldı)"
                maxLength={300}
                aria-label="Kapatma sebebi"
              />
            ) : null}
          </div>

          {error ? (
            <p className={ui.errorText} role="alert">
              {error}
            </p>
          ) : null}

          <div className={s.sheetFoot}>
            {job ? (
              <button
                type="button"
                className={`${ui.btn} ${ui.btnSecondary} ${ui.btnDanger}`}
                onClick={() => void remove()}
                disabled={busy !== "idle"}
              >
                {busy === "deleting" ? "Siliniyor…" : "Sil"}
              </button>
            ) : (
              <span />
            )}
            <div className={s.footActions}>
              <button type="button" className={`${ui.btn} ${ui.btnSecondary}`} onClick={onClose} disabled={busy !== "idle"}>
                Vazgeç
              </button>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnPrimary}`}
                onClick={() => void save()}
                disabled={busy !== "idle"}
              >
                {busy === "saving" ? "Kaydediliyor…" : isNew ? "Takibe al" : "Kaydet"}
              </button>
            </div>
          </div>
        </section>
      </div>

      <CustomerPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(c) => {
          setCustomer(c);
          setPickerOpen(false);
        }}
      />
    </>
  );
}
