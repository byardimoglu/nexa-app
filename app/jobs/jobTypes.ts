import { customerDisplayLabel } from "@/app/_components/CustomerPicker";
import { rentalOfferStatus } from "@/app/rental-researches/rentalStatus";
import { istanbulDay, type JobKind, type LinkedOfferFacts } from "@/lib/jobs/steps";

export type CustomerRecord = { id: string } & Record<string, unknown>;

export type LinkedOffer = LinkedOfferFacts & {
  type: JobKind;
  id: string;
  offer_no: string;
  fee: number | null;
  vehicle_label: string;
  customer_id: string;
};

export type Job = {
  id: string;
  created_at: string;
  kind: JobKind;
  title: string;
  customer_id: string | null;
  offer_id: string | null;
  rental_offer_id: string | null;
  fee_amount: number | null;
  steps: Record<string, string>;
  next_action: string | null;
  next_action_date: string | null;
  note: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  customer: CustomerRecord | null;
  linked_offer: LinkedOffer | null;
};

/** Takibe alınabilecek bir teklif (satın alma ya da kiralama). */
export type OfferOption = {
  key: string;
  type: JobKind;
  id: string;
  offer_no: string;
  status: string;
  customer: CustomerRecord | null;
  customerLabel: string;
  /** "NISSAN Qashqai", birden çok araçta "OPEL Combo, PEUGEOT Partner +1". */
  title: string;
  fee: number | null;
  facts: LinkedOfferFacts;
  created_day: string | null;
};

export function offerKey(type: JobKind, id: string): string {
  return `${type}:${id}`;
}

export function jobOfferKey(job: Pick<Job, "offer_id" | "rental_offer_id">): string {
  if (job.offer_id) return offerKey("purchase", job.offer_id);
  if (job.rental_offer_id) return offerKey("rental", job.rental_offer_id);
  return "";
}

export function offerStatusLabel(status: string): string {
  return rentalOfferStatus(status).label;
}

export function offerHref(type: JobKind, id: string): string {
  return type === "rental" ? `/rental-offers/${id}` : `/offers/${id}`;
}

function str(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

function num(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const v = (row as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function brandModel(vehicle: unknown): string {
  return [str(vehicle, "brand"), str(vehicle, "model")].filter(Boolean).join(" ");
}

function summarize(labels: string[]): string {
  const unique = [...new Set(labels.filter(Boolean))];
  if (unique.length <= 2) return unique.join(", ");
  return `${unique.slice(0, 2).join(", ")} +${unique.length - 2}`;
}

function asCustomer(value: unknown): CustomerRecord | null {
  return value && typeof value === "object" && str(value, "id") ? (value as CustomerRecord) : null;
}

/** /api/offers satırı → seçenek. */
export function purchaseOfferOption(row: Record<string, unknown>): OfferOption {
  const status = str(row, "status");
  const vehicles = Array.isArray(row.vehicles) ? row.vehicles : [];
  const labels = (vehicles.length ? vehicles : [row.vehicle]).map(brandModel);
  const approvedFee = status === "approved" ? num(row, "approved_consultancy_total") : null;
  const customer = asCustomer(row.customer);
  return {
    key: offerKey("purchase", str(row, "id")),
    type: "purchase",
    id: str(row, "id"),
    offer_no: str(row, "offer_no"),
    status,
    customer,
    customerLabel: customerDisplayLabel(customer, ""),
    title: summarize(labels),
    fee: approvedFee ?? num(row, "consultancy_total"),
    facts: {
      status,
      sent_date: istanbulDay(str(row, "offer_date") || str(row, "created_at")),
      approved_date: istanbulDay(str(row, "approved_date")),
    },
    created_day: istanbulDay(str(row, "created_at")),
  };
}

/** /api/rental-offers satırı → seçenek. Kiralamada müşteriden ücret alınmaz. */
export function rentalOfferOption(row: Record<string, unknown>): OfferOption {
  const status = str(row, "status");
  const prices = Array.isArray(row.company_prices) ? (row.company_prices as Array<Record<string, unknown>>) : [];
  const customer = asCustomer(row.customer);
  return {
    key: offerKey("rental", str(row, "id")),
    type: "rental",
    id: str(row, "id"),
    offer_no: str(row, "offer_no"),
    status,
    customer,
    customerLabel: customerDisplayLabel(customer, ""),
    title: summarize(prices.map((p) => brandModel(p.vehicle))),
    fee: null,
    facts: {
      status,
      sent_date: istanbulDay(str(row, "offer_date") || str(row, "created_at")),
      approved_date: istanbulDay(str(row, "approved_date")),
    },
    created_day: istanbulDay(str(row, "created_at")),
  };
}
