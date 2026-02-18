import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

export async function GET() {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const { data, error } = await supabase
    .from("offer_dealer_prices")
    .select("*")
    .limit(10);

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
