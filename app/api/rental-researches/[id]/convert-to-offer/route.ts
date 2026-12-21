import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";
import {
  getNumber,
  getString,
  isConvertedStatus,
  nextRentalOfferNo,
  rentalErrorMessage,
  todayInIstanbulYYYYMMDD,
} from "@/lib/rental/server";

const ROW_FIELDS = [
  "company_id",
  "vehicle_id",
  "model_year",
  "vehicle_count",
  "term_months",
  "annual_km",
  "vehicle_condition",
  "vehicle_km",
  "monthly_price",
  "note",
  "is_selected",
] as const;

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id: researchId } = await params;
  const supabase = createSupabaseClient();

  try {
    const researchRes = await supabase
      .from("rental_researches")
      .select("*")
      .eq("id", researchId)
      .maybeSingle();

    if (researchRes.error) {
      return NextResponse.json(
        {
          ok: false,
          error: rentalErrorMessage(researchRes.error.message),
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }
    if (!researchRes.data) {
      return NextResponse.json(
        { ok: false, error: "Taslak bulunamadı", latencyMs: Date.now() - startedAt },
        { status: 404 },
      );
    }

    const research = researchRes.data as Record<string, unknown>;

    if (isConvertedStatus(getString(research, "status"))) {
      return NextResponse.json(
        { ok: false, error: "Taslak zaten teklife çevrilmiş", latencyMs: Date.now() - startedAt },
        { status: 409 },
      );
    }

    const quotesRes = await supabase
      .from("rental_research_company_quotes")
      .select("*")
      .eq("research_id", researchId)
      .order("created_at", { ascending: true });

    if (quotesRes.error) {
      return NextResponse.json(
        {
          ok: false,
          error: rentalErrorMessage(quotesRes.error.message),
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }

    const quotes = (quotesRes.data ?? []) as Array<Record<string, unknown>>;

    if (!quotes.some((q) => typeof getNumber(q, "monthly_price") === "number")) {
      return NextResponse.json(
        {
          ok: false,
          error: "Teklife çevirmek için en az 1 satıra aylık kira bedeli girin",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    const selectedRow = quotes.find((q) => Boolean(q.is_selected));
    const selectedMonthlyPrice = selectedRow ? getNumber(selectedRow, "monthly_price") : null;

    const offer_no = await nextRentalOfferNo(supabase);

    const offerInsertRes = await supabase
      .from("rental_offers")
      .insert({
        offer_no,
        customer_id: getString(research, "customer_id"),
        status: "sent",
        offer_date: todayInIstanbulYYYYMMDD(),
        note: getString(research, "note") || null,
        selected_monthly_price: selectedMonthlyPrice,
        source_research_id: researchId,
      })
      .select("*")
      .single();

    if (offerInsertRes.error) {
      return NextResponse.json(
        {
          ok: false,
          error: rentalErrorMessage(offerInsertRes.error.message),
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }

    const offer = offerInsertRes.data as Record<string, unknown>;
    const offerId = getString(offer, "id");
    if (!offerId) throw new Error("Teklif oluşturuldu ama id dönmedi");

    const pricesPayload = quotes.map((q) => {
      const row: Record<string, unknown> = { offer_id: offerId };
      for (const field of ROW_FIELDS) row[field] = q[field] ?? null;
      row.vehicle_count = getNumber(q, "vehicle_count") ?? 1;
      row.is_selected = Boolean(q.is_selected);
      return row;
    });

    if (pricesPayload.length > 0) {
      const pricesInsertRes = await supabase
        .from("rental_offer_company_prices")
        .insert(pricesPayload);

      if (pricesInsertRes.error) {
        await supabase.from("rental_offer_company_prices").delete().eq("offer_id", offerId);
        await supabase.from("rental_offers").delete().eq("id", offerId);

        return NextResponse.json(
          {
            ok: false,
            error: rentalErrorMessage(pricesInsertRes.error.message),
            latencyMs: Date.now() - startedAt,
          },
          { status: 500 },
        );
      }
    }

    const researchUpdateRes = await supabase
      .from("rental_researches")
      .update({ status: "converted" })
      .eq("id", researchId);

    return NextResponse.json({
      ok: true,
      offer,
      offerId,
      offerNo: offer_no,
      warning: researchUpdateRes.error?.message,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
