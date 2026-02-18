import { NextResponse } from "next/server";

import { getSupabaseEnv } from "@/lib/supabase/env";

export async function GET() {
  const startedAt = Date.now();
  const { url, anonKey } = getSupabaseEnv();

  try {
    const res = await fetch(`${url}/auth/v1/health`, {
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${anonKey}`,
      },
      cache: "no-store",
    });

    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
