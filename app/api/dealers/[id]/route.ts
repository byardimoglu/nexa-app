import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function getString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

type UpdateDealerBody = {
  brand?: string;
  dealer_name?: string;
  city?: string;
  contact_name?: string;
  phone?: string;
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const { data, error } = await supabase.from("dealers").select("*").eq("id", id).single();

  if (error) {
    const status = error.code === "PGRST116" ? 404 : 500;
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status },
    );
  }

  return NextResponse.json({ ok: true, data, latencyMs: Date.now() - startedAt });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  // Prevent deleting dealers that are referenced by offer_dealer_prices.
  // (Otherwise Postgres will raise FK violation: offer_dealer_prices_dealer_id_fkey)
  const { count: usedCount, error: usedCountError } = await supabase
    .from("offer_dealer_prices")
    .select("id", { count: "exact", head: true })
    .eq("dealer_id", id);

  if (usedCountError) {
    return NextResponse.json(
      { ok: false, error: usedCountError.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  if ((usedCount ?? 0) > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Bu bayi silinemez çünkü ${usedCount} teklif fiyat kaydında kullanılıyor. (Önce ilgili tekliflerden kaldırın.)`,
        usedCount,
        latencyMs: Date.now() - startedAt,
      },
      { status: 409 },
    );
  }

  const { error } = await supabase.from("dealers").delete().eq("id", id);

  if (error) {
    const status = error.code === "23503" ? 409 : 500;
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status },
    );
  }

  return NextResponse.json({ ok: true, latencyMs: Date.now() - startedAt });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const { data: existing, error: existingError } = await supabase
    .from("dealers")
    .select("id")
    .eq("id", id)
    .single();

  if (existingError) {
    const status = existingError.code === "PGRST116" ? 404 : 500;
    return NextResponse.json(
      { ok: false, error: existingError.message, latencyMs: Date.now() - startedAt },
      { status },
    );
  }

  if (!existing) {
    return NextResponse.json(
      { ok: false, error: "Not found", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  const body = (await request.json().catch(() => null)) as UpdateDealerBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const brand = getString(body.brand).toUpperCase();
  const dealer_name = getString(body.dealer_name);
  const city = getString(body.city);
  const contact_name = getString(body.contact_name);
  const phone = digitsOnly(getString(body.phone));

  if (!brand) {
    return NextResponse.json(
      { ok: false, error: "Marka zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  if (!dealer_name) {
    return NextResponse.json(
      { ok: false, error: "Bayi adı zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  if (!city) {
    return NextResponse.json(
      { ok: false, error: "Şehir zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  if (!contact_name) {
    return NextResponse.json(
      { ok: false, error: "İlgili kişi zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  if (!phone) {
    return NextResponse.json(
      { ok: false, error: "Telefon zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const payload = {
    brand,
    dealer_name,
    city,
    contact_name,
    phone,
  } as const;

  const { data, error } = await supabase
    .from("dealers")
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, data, latencyMs: Date.now() - startedAt });
}
