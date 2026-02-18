import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function getString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

export async function GET(request: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(request.url);
  const limitRaw = url.searchParams.get("limit");
  const limit = Math.max(1, Math.min(1000, Number.isFinite(Number(limitRaw)) ? Number(limitRaw) : 200));

  const { data, error, count } = await supabase
    .from("dealers")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error.message,
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    count: data?.length ?? 0,
    total: count ?? 0,
    data,
    latencyMs: Date.now() - startedAt,
  });
}

type CreateDealerBody = {
  brand?: string;
  dealer_name?: string;
  city?: string;
  contact_name?: string;
  phone?: string;
};

export async function POST(request: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const body = (await request.json().catch(() => null)) as CreateDealerBody | null;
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
    .insert(payload)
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
