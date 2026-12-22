/**
 * İş takibi adımları. Sunucu ve tarayıcı ortak kullanır; içinde veritabanı yok.
 *
 * Bir işin her adımı ya yapılmamıştır ya da yapıldığı günü taşır. İş bir teklife
 * bağlıysa "gönderildi" ve "onaylandı" adımları teklifin kendi durumundan da
 * okunur: teklif Teklifler ekranında onaylanınca iş kartı da kendiliğinden ilerler.
 */

export type JobKind = "purchase" | "rental";

export type JobStepDef = {
  key: string;
  /** Düzenleme penceresinde yazan tam ad. */
  label: string;
  /** Kart üzerindeki adım çubuğunda yazan kısa ad. */
  short: string;
  /** Kartta "şu an" satırında: "Müşteri onayı bekleniyor". */
  waiting: string;
};

export const JOB_KIND_LABEL: Record<JobKind, string> = {
  purchase: "Satın alma",
  rental: "Kiralama",
};

const PURCHASE_STEPS: JobStepDef[] = [
  { key: "sent", label: "Teklif müşteriye gönderildi", short: "Teklif", waiting: "Teklif gönderilecek" },
  { key: "approved", label: "Müşteri onayladı", short: "Onay", waiting: "Müşteri onayı bekleniyor" },
  { key: "ordered", label: "Bayiye sipariş verildi / kapora", short: "Sipariş", waiting: "Bayiye sipariş verilecek" },
  { key: "vehicle_invoiced", label: "Araç faturası kesildi", short: "Araç faturası", waiting: "Araç faturası bekleniyor" },
  { key: "delivered", label: "Araç teslim edildi", short: "Teslim", waiting: "Araç teslimi bekleniyor" },
  { key: "fee_invoiced", label: "Danışmanlık faturası kesildi", short: "Ücret faturası", waiting: "Danışmanlık faturası kesilecek" },
  { key: "fee_paid", label: "Danışmanlık ücreti tahsil edildi", short: "Tahsilat", waiting: "Ödeme bekleniyor" },
];

// Kiralamada ücreti müşteri değil kiralama firması öder (komisyon).
const RENTAL_STEPS: JobStepDef[] = [
  { key: "sent", label: "Teklif müşteriye gönderildi", short: "Teklif", waiting: "Teklif gönderilecek" },
  { key: "approved", label: "Müşteri onayladı", short: "Onay", waiting: "Müşteri onayı bekleniyor" },
  { key: "contract", label: "Kiralama sözleşmesi imzalandı", short: "Sözleşme", waiting: "Sözleşme imzası bekleniyor" },
  { key: "delivered", label: "Araç teslim edildi", short: "Teslim", waiting: "Araç teslimi bekleniyor" },
  { key: "fee_invoiced", label: "Komisyon faturası kesildi", short: "Komisyon faturası", waiting: "Komisyon faturası kesilecek" },
  { key: "fee_paid", label: "Komisyon tahsil edildi", short: "Tahsilat", waiting: "Firmanın ödemesi bekleniyor" },
];

export function jobSteps(kind: JobKind): JobStepDef[] {
  return kind === "rental" ? RENTAL_STEPS : PURCHASE_STEPS;
}

export function normalizeJobKind(value: unknown): JobKind {
  return value === "rental" ? "rental" : "purchase";
}

export function isIsoDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Yalnızca işin türüne ait, geçerli tarihli adımları bırakır. */
export function sanitizeSteps(kind: JobKind, raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  const source = raw as Record<string, unknown>;
  for (const def of jobSteps(kind)) {
    const value = source[def.key];
    if (isIsoDay(value)) out[def.key] = value;
  }
  return out;
}

/** Bugünün tarihi, İstanbul saatine göre: "2026-12-22". */
export function todayIso(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Bir zaman damgasının İstanbul'daki günü. */
export function istanbulDay(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (isIsoDay(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return todayIso(d);
}

/** "2026-12-16" → "16.12.2026" */
export function formatDay(value: string | null | undefined): string {
  if (!isIsoDay(value)) return "—";
  const [y, m, d] = value.split("-");
  return `${d}.${m}.${y}`;
}

/** "2026-12-16" → "16.12"; başka yıldaysa "16.12.25". */
export function formatDayShort(value: string | null | undefined, today = todayIso()): string {
  if (!isIsoDay(value)) return "";
  const [y, m, d] = value.split("-");
  return y === today.slice(0, 4) ? `${d}.${m}` : `${d}.${m}.${y.slice(2)}`;
}

/** İki gün arasındaki tam gün farkı (b - a). */
export function daysBetween(a: string, b: string): number {
  const ta = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const tb = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round((tb - ta) / 86_400_000);
}

/** İşin bağlı olduğu teklifin, adımları etkileyen bilgileri. */
export type LinkedOfferFacts = {
  status: string;
  /** Teklif tarihi; yoksa oluşturulduğu gün. */
  sent_date: string | null;
  approved_date: string | null;
};

export type StepState = JobStepDef & {
  done: boolean;
  date: string | null;
  /** "job": işte elle işaretlendi; "offer": teklifin durumundan geliyor. */
  source: "job" | "offer" | null;
};

function offerStepDate(key: string, offer: LinkedOfferFacts | null): { done: boolean; date: string | null } {
  if (!offer) return { done: false, date: null };
  const status = offer.status.trim().toLowerCase();
  if (key === "sent" && (status === "sent" || status === "approved")) {
    return { done: true, date: offer.sent_date };
  }
  if (key === "approved" && status === "approved") {
    return { done: true, date: offer.approved_date };
  }
  return { done: false, date: null };
}

export function resolveSteps(
  kind: JobKind,
  steps: Record<string, string>,
  offer: LinkedOfferFacts | null,
): StepState[] {
  return jobSteps(kind).map((def) => {
    const own = steps[def.key];
    if (isIsoDay(own)) return { ...def, done: true, date: own, source: "job" as const };
    const fromOffer = offerStepDate(def.key, offer);
    if (fromOffer.done) return { ...def, done: true, date: fromOffer.date, source: "offer" as const };
    return { ...def, done: false, date: null, source: null };
  });
}

export type JobProgress = {
  /** Tamamlanmış en ileri adım (atlanan adımlar olsa da). */
  last: StepState | null;
  /** En ileri tamamlanmış adımdan sonraki adım; iş bittiyse null. */
  next: StepState | null;
  complete: boolean;
  doneCount: number;
};

export function jobProgress(states: StepState[]): JobProgress {
  let lastIndex = -1;
  states.forEach((s, i) => {
    if (s.done) lastIndex = i;
  });
  const complete = states.length > 0 && states[states.length - 1].done;
  return {
    last: lastIndex >= 0 ? states[lastIndex] : null,
    next: complete ? null : states[lastIndex + 1] ?? null,
    complete,
    doneCount: states.filter((s) => s.done).length,
  };
}
