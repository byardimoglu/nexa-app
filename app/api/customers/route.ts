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

export async function GET(request: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const url = new URL(request.url);
  const qRaw = url.searchParams.get("q");
  const q = getString(qRaw);
  const limitRaw = url.searchParams.get("limit");
  const limit = Math.max(
    1,
    Math.min(1000, Number.isFinite(Number(limitRaw)) ? Number(limitRaw) : 200),
  );

  const baseQuery = supabase.from("customers").select("*");

  // If q is present, filter by name/company + TCKN + tax number.
  // PostgREST filter syntax is sensitive to ',' and '%' so keep input conservative.
  const qSafe = q.replace(/[%,]/g, " ").trim();
  const qDigits = digitsOnly(qSafe);
  const tokens = qSafe
    .split(/\s+/g)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3);

  const shouldSearch = qSafe.length >= 2;

  let query = baseQuery;
  if (shouldSearch) {
    const clauses: string[] = [];

    // Single-term text search
    if (qSafe) {
      clauses.push(
        `first_name.ilike.%${qSafe}%`,
        `last_name.ilike.%${qSafe}%`,
        `company_name.ilike.%${qSafe}%`,
      );
    }

    // Tokenized AND for common cases like "ad soyad"
    if (tokens.length >= 2) {
      const [a, b] = tokens;
      clauses.push(
        `and(first_name.ilike.%${a}%,last_name.ilike.%${b}%)`,
        `and(first_name.ilike.%${b}%,last_name.ilike.%${a}%)`,
        `and(company_name.ilike.%${a}%,company_name.ilike.%${b}%)`,
      );
    }

    // Digits search (TCKN / Vergi No)
    if (qDigits.length >= 3) {
      clauses.push(`tckn.ilike.%${qDigits}%`, `tax_number.ilike.%${qDigits}%`);
    }

    if (clauses.length > 0) {
      query = query.or(clauses.join(","));
    }
  }

  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);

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
    data,
    latencyMs: Date.now() - startedAt,
  });
}

type CustomerType = "individual" | "corporate";

type CreateCustomerBody = {
  type: CustomerType;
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

export async function POST(request: Request) {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const body = (await request.json().catch(() => null)) as CreateCustomerBody | null;
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  const type = body.type;
  if (type !== "individual" && type !== "corporate") {
    return NextResponse.json(
      { ok: false, error: "Invalid customer type", latencyMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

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
        {
          ok: false,
          error: "TCKN 11 haneli olmalıdır",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    const { data: existing, error: existsError } = await supabase
      .from("customers")
      .select("id")
      .eq("tckn", tckn)
      .limit(1);

    if (existsError) {
      return NextResponse.json(
        { ok: false, error: existsError.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    if ((existing?.length ?? 0) > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "Bu TCKN ile kayıtlı müşteri mevcut",
          latencyMs: Date.now() - startedAt,
        },
        { status: 409 },
      );
    }
  }

  if (type === "corporate") {
    if (!company_name) {
      return NextResponse.json(
        {
          ok: false,
          error: "Firma ünvanı zorunludur",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }
    if (!first_name || !last_name) {
      return NextResponse.json(
        {
          ok: false,
          error: "Yetkili Ad Soyad zorunludur",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }
    if (!tax_office) {
      return NextResponse.json(
        {
          ok: false,
          error: "Vergi dairesi zorunludur",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }
    if (!isValidTaxNumber(tax_number)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Vergi numarası zorunludur",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    const { data: existing, error: existsError } = await supabase
      .from("customers")
      .select("id")
      .eq("tax_number", tax_number)
      .limit(1);

    if (existsError) {
      return NextResponse.json(
        { ok: false, error: existsError.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    if ((existing?.length ?? 0) > 0) {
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
    type,
    first_name: first_name || null,
    last_name: last_name || null,
    company_name: company_name || null,
    tckn: type === "individual" ? tckn : null,
    tax_office: type === "corporate" ? tax_office : null,
    tax_number: type === "corporate" ? tax_number : null,
    phone,
    email,
    address,
    is_active: true,
  } as const;

  const { data, error } = await supabase
    .from("customers")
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
