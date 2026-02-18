import { NextResponse } from "next/server";

import { EXTERNAL_PRICE_SOURCES } from "@/lib/externalPriceLists/sources";

export async function GET() {
  const startedAt = Date.now();
  return NextResponse.json({
    ok: true,
    sources: EXTERNAL_PRICE_SOURCES,
    latencyMs: Date.now() - startedAt,
  });
}
