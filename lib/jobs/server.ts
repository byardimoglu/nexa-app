import type { createSupabaseClient } from "@/lib/supabase/client";
import { vehicleDisplayLabel } from "@/lib/vehicles/labels";

import {
  istanbulDay,
  isIsoDay,
  normalizeJobKind,
  sanitizeSteps,
  type JobKind,
  type LinkedOfferFacts,
} from "./steps";

type Supabase = ReturnType<typeof createSupabaseClient>;
type Row = Record<string, unknown>;

export const JOBS_TABLE = "tracked_jobs";

function str(row: unknown, key: string): string {
  if (!row || typeof row !== "object") return "";
  const v = (row as Row)[key];
  return typeof v === "string" ? v : "";
}

function num(row: unknown, key: string): number | null {
  if (!row || typeof row !== "object") return null;
  const v = (row as Row)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function isMissingJobsTable(message: string): boolean {
  const m = message || "";
  return /tracked_jobs/i.test(m) && /(could not find the table|does not exist|schema cache)/i.test(m);
}

export function jobsErrorMessage(message: string): string {
  if (isMissingJobsTable(message)) {
    return "Veritabanı güncellemesi gerekli: Supabase SQL Editor'da scripts/sql/tracked_jobs.sql çalıştırın ve 30-60 sn sonra sayfayı yenileyin.";
  }
  if (/row.level security/i.test(message || "")) {
    return "İş takibi tablosunda Row Level Security açık ve kaydı engelliyor. scripts/sql/tracked_jobs.sql dosyasının son satırını (disable row level security) Supabase SQL Editor'da çalıştırın.";
  }
  return message;
}

export type JobInput = {
  kind?: unknown;
  title?: unknown;
  customer_id?: unknown;
  offer_id?: unknown;
  rental_offer_id?: unknown;
  fee_amount?: unknown;
  steps?: unknown;
  next_action?: unknown;
  next_action_date?: unknown;
  note?: unknown;
  cancelled_at?: unknown;
  cancel_reason?: unknown;
};

function has(body: JobInput, key: keyof JobInput): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t ? t.slice(0, max) : null;
}

function optionalId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function optionalDay(value: unknown): string | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  return isIsoDay(value) ? value : "invalid";
}

function optionalMoney(value: unknown): number | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/\D+/g, ""));
  if (!Number.isFinite(n) || n < 0) return "invalid";
  return Math.trunc(n);
}

/**
 * Gelen gövdeyi tabloya yazılacak alanlara çevirir.
 * `partial` güncellemede yalnızca gönderilen alanlar yazılır; adımlar her zaman
 * işin türüne göre süzülür, bu yüzden tür bilinmeli (`currentKind`).
 */
export function normalizeJobInput(
  body: JobInput,
  opts: { partial: boolean; currentKind?: JobKind },
): { ok: true; patch: Row } | { ok: false; error: string } {
  const patch: Row = {};
  const kind = has(body, "kind") ? normalizeJobKind(body.kind) : opts.currentKind ?? "purchase";
  if (!opts.partial || has(body, "kind")) patch.kind = kind;

  if (!opts.partial || has(body, "title")) {
    const title = optionalText(body.title, 160);
    if (!title) return { ok: false, error: "İşin adını yazın (ör. Nissan Qashqai)." };
    patch.title = title;
  }

  for (const key of ["customer_id", "offer_id", "rental_offer_id"] as const) {
    if (!opts.partial || has(body, key)) patch[key] = optionalId(body[key]);
  }
  // Bir iş tek teklife bağlanır: türüne uymayan bağlantı temizlenir.
  if (patch.kind === "purchase") patch.rental_offer_id = null;
  if (patch.kind === "rental") patch.offer_id = null;

  if (!opts.partial || has(body, "fee_amount")) {
    const fee = optionalMoney(body.fee_amount);
    if (fee === "invalid") return { ok: false, error: "Ücret geçerli bir tutar olmalı." };
    patch.fee_amount = fee;
  }

  if (has(body, "steps")) patch.steps = sanitizeSteps(kind, body.steps);

  if (!opts.partial || has(body, "next_action")) patch.next_action = optionalText(body.next_action, 300);
  if (!opts.partial || has(body, "note")) patch.note = optionalText(body.note, 4000);
  if (!opts.partial || has(body, "cancel_reason")) patch.cancel_reason = optionalText(body.cancel_reason, 300);

  for (const key of ["next_action_date", "cancelled_at"] as const) {
    if (!opts.partial || has(body, key)) {
      const day = optionalDay(body[key]);
      if (day === "invalid") return { ok: false, error: "Tarih YYYY-AA-GG biçiminde olmalı." };
      patch[key] = day;
    }
  }

  if (!opts.partial && !patch.steps) patch.steps = {};
  return { ok: true, patch };
}

export type LinkedOffer = LinkedOfferFacts & {
  type: JobKind;
  id: string;
  offer_no: string;
  /** Teklifteki danışmanlık ücreti; kiralamada yok. */
  fee: number | null;
  vehicle_label: string;
  customer_id: string;
};

async function fetchByIds(supabase: Supabase, table: string, ids: string[], columns = "*") {
  if (!ids.length) return { data: [] as Row[], error: null as string | null };
  const res = await supabase.from(table).select(columns).in("id", ids);
  return {
    data: (res.data ?? []) as unknown as Row[],
    error: res.error ? res.error.message : null,
  };
}

/** İş kayıtlarına müşteri ve bağlı teklif özetini ekler. */
export async function enrichJobs(
  supabase: Supabase,
  jobs: Row[],
): Promise<{ ok: true; data: Row[] } | { ok: false; error: string }> {
  const offerIds = [...new Set(jobs.map((j) => str(j, "offer_id")).filter(Boolean))];
  const rentalIds = [...new Set(jobs.map((j) => str(j, "rental_offer_id")).filter(Boolean))];

  const offersRes = await fetchByIds(supabase, "offers", offerIds);
  if (offersRes.error) return { ok: false, error: offersRes.error };
  const rentalRes = await fetchByIds(supabase, "rental_offers", rentalIds);
  if (rentalRes.error) return { ok: false, error: rentalRes.error };

  let rentalRows: Row[] = [];
  if (rentalIds.length) {
    const res = await supabase
      .from("rental_offer_company_prices")
      .select("offer_id,vehicle_id,is_selected,created_at")
      .in("offer_id", rentalIds)
      .order("created_at", { ascending: true });
    if (res.error) return { ok: false, error: res.error.message };
    rentalRows = (res.data ?? []) as Row[];
  }

  const vehicleIds = [
    ...new Set(
      [...offersRes.data.map((o) => str(o, "vehicle_id")), ...rentalRows.map((r) => str(r, "vehicle_id"))].filter(
        Boolean,
      ),
    ),
  ];
  const vehiclesRes = await fetchByIds(supabase, "vehicles", vehicleIds);
  if (vehiclesRes.error) return { ok: false, error: vehiclesRes.error };
  const vehicles = new Map(vehiclesRes.data.map((v) => [str(v, "id"), v]));

  const customerIds = [
    ...new Set(
      [
        ...jobs.map((j) => str(j, "customer_id")),
        ...offersRes.data.map((o) => str(o, "customer_id")),
        ...rentalRes.data.map((o) => str(o, "customer_id")),
      ].filter(Boolean),
    ),
  ];
  const customersRes = await fetchByIds(supabase, "customers", customerIds);
  if (customersRes.error) return { ok: false, error: customersRes.error };
  const customers = new Map(customersRes.data.map((c) => [str(c, "id"), c]));

  const linked = new Map<string, LinkedOffer>();

  for (const o of offersRes.data) {
    const status = str(o, "status");
    const approvedFee = status === "approved" ? num(o, "approved_consultancy_total") : null;
    linked.set(`purchase:${str(o, "id")}`, {
      type: "purchase",
      id: str(o, "id"),
      offer_no: str(o, "offer_no"),
      status,
      sent_date: istanbulDay(str(o, "offer_date") || str(o, "created_at")),
      approved_date: istanbulDay(str(o, "approved_date")),
      fee: approvedFee ?? num(o, "consultancy_total"),
      vehicle_label: vehicleDisplayLabel(vehicles.get(str(o, "vehicle_id")), ""),
      customer_id: str(o, "customer_id"),
    });
  }

  for (const o of rentalRes.data) {
    const id = str(o, "id");
    const rows = rentalRows.filter((r) => str(r, "offer_id") === id);
    const pick = rows.find((r) => Boolean(r.is_selected)) ?? rows[0];
    linked.set(`rental:${id}`, {
      type: "rental",
      id,
      offer_no: str(o, "offer_no"),
      status: str(o, "status"),
      sent_date: istanbulDay(str(o, "offer_date") || str(o, "created_at")),
      approved_date: istanbulDay(str(o, "approved_date")),
      fee: null,
      vehicle_label: pick ? vehicleDisplayLabel(vehicles.get(str(pick, "vehicle_id")), "") : "",
      customer_id: str(o, "customer_id"),
    });
  }

  const data = jobs.map((j) => {
    const kind = normalizeJobKind(j.kind);
    const offer =
      (str(j, "offer_id") && linked.get(`purchase:${str(j, "offer_id")}`)) ||
      (str(j, "rental_offer_id") && linked.get(`rental:${str(j, "rental_offer_id")}`)) ||
      null;
    const customerId = str(j, "customer_id") || offer?.customer_id || "";
    return {
      ...j,
      kind,
      steps: sanitizeSteps(kind, j.steps),
      customer: customers.get(customerId) ?? null,
      linked_offer: offer,
    };
  });

  return { ok: true, data };
}
