import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

function getString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function isValidTckn(value: string): boolean {
  const s = digitsOnly(value);
  return s.length === 11;
}

function isValidTaxNumber(value: string): boolean {
  const s = digitsOnly(value);
  return s.length >= 10;
}

type UpdateCustomerBody = {
  first_name?: string;
  last_name?: string;
  company_name?: string;
  tckn?: string;
  tax_office?: string;
  tax_number?: string;
  phone?: string;
  email?: string;
  address?: string;
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = Date.now();
  const { id } = await params;
  const supabase = createSupabaseClient();

  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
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

  const { error } = await supabase.from("customers").delete().eq("id", id);

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message, latencyMs: Date.now() - startedAt },
      { status: 500 },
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
    .from("customers")
    .select("id,type")
    .eq("id", id)
    .single();

  if (existingError) {
    const status = existingError.code === "PGRST116" ? 404 : 500;
    return NextResponse.json(
      { ok: false, error: existingError.message, latencyMs: Date.now() - startedAt },
      { status },
    );
  }

  const body = (await request.json().catch(() => null)) as UpdateCustomerBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const type = existing.type as "individual" | "corporate";

  const first_name = getString(body.first_name);
  const last_name = getString(body.last_name);
  const company_name = getString(body.company_name);
  const phone = getString(body.phone);
  const email = getString(body.email);
  const address = getString(body.address);
  const tax_office = getString(body.tax_office);
  const tckn = digitsOnly(getString(body.tckn));
  const tax_number = digitsOnly(getString(body.tax_number));

  if (!phone) {
    return NextResponse.json(
      { ok: false, error: "Telefon zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  if (!email) {
    return NextResponse.json(
      { ok: false, error: "E-posta zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }
  if (!address) {
    return NextResponse.json(
      { ok: false, error: "Adres zorunludur", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  if (type === "individual") {
    if (!first_name || !last_name) {
      return NextResponse.json(
        { ok: false, error: "Ad Soyad zorunludur", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    if (!isValidTckn(tckn)) {
      return NextResponse.json(
        { ok: false, error: "TCKN 11 haneli olmalıdır", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const { data: dup, error: dupError } = await supabase
      .from("customers")
      .select("id")
      .eq("tckn", tckn)
      .neq("id", id)
      .limit(1);

    if (dupError) {
      return NextResponse.json(
        { ok: false, error: dupError.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    if ((dup?.length ?? 0) > 0) {
      return NextResponse.json(
        { ok: false, error: "Bu TCKN ile kayıtlı müşteri mevcut", latencyMs: Date.now() - startedAt },
        { status: 409 },
      );
    }
  }

  if (type === "corporate") {
    if (!company_name) {
      return NextResponse.json(
        { ok: false, error: "Firma ünvanı zorunludur", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    if (!first_name || !last_name) {
      return NextResponse.json(
        { ok: false, error: "Yetkili Ad Soyad zorunludur", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    if (!tax_office) {
      return NextResponse.json(
        { ok: false, error: "Vergi dairesi zorunludur", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    if (!isValidTaxNumber(tax_number)) {
      return NextResponse.json(
        { ok: false, error: "Vergi numarası zorunludur", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const { data: dup, error: dupError } = await supabase
      .from("customers")
      .select("id")
      .eq("tax_number", tax_number)
      .neq("id", id)
      .limit(1);

    if (dupError) {
      return NextResponse.json(
        { ok: false, error: dupError.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    if ((dup?.length ?? 0) > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "Bu vergi numarası ile kayıtlı müşteri mevcut",
          latencyMs: Date.now() - startedAt,
        },
        { status: 409 },
      );
    }
  }

  const payload = {
    first_name: first_name || null,
    last_name: last_name || null,
    company_name: type === "corporate" ? company_name || null : null,
    tckn: type === "individual" ? tckn : null,
    tax_office: type === "corporate" ? tax_office || null : null,
    tax_number: type === "corporate" ? tax_number : null,
    phone,
    email,
    address,
  } as const;

  const { data, error } = await supabase
    .from("customers")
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
