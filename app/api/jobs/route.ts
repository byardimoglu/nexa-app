import { NextResponse } from "next/server";

import { enrichJobs, JOBS_TABLE, jobsErrorMessage, normalizeJobInput, type JobInput } from "@/lib/jobs/server";
import { createSupabaseClient } from "@/lib/supabase/client";

/** Takip edilen işler, en yeni önce; müşteri ve bağlı teklif özetiyle. */
export async function GET() {
  const startedAt = Date.now();
  const supabase = createSupabaseClient();

  const res = await supabase
    .from(JOBS_TABLE)
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);

  if (res.error) {
    return NextResponse.json(
      { ok: false, error: jobsErrorMessage(res.error.message), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const enriched = await enrichJobs(supabase, (res.data ?? []) as Array<Record<string, unknown>>);
  if (!enriched.ok) {
    return NextResponse.json(
      { ok: false, error: enriched.error, latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, data: enriched.data, latencyMs: Date.now() - startedAt });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const body = (await req.json().catch(() => null)) as JobInput | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "Geçersiz istek" }, { status: 400 });
  }

  const input = normalizeJobInput(body, { partial: false });
  if (!input.ok) return NextResponse.json({ ok: false, error: input.error }, { status: 400 });

  const supabase = createSupabaseClient();
  const res = await supabase.from(JOBS_TABLE).insert(input.patch).select("*").single();
  if (res.error) {
    return NextResponse.json(
      { ok: false, error: jobsErrorMessage(res.error.message), latencyMs: Date.now() - startedAt },
      { status: 500 },
    );
  }

  const enriched = await enrichJobs(supabase, [res.data as Record<string, unknown>]);
  return NextResponse.json({
    ok: true,
    data: enriched.ok ? enriched.data[0] : res.data,
    latencyMs: Date.now() - startedAt,
  });
}
