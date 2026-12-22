import { NextResponse } from "next/server";

import { enrichJobs, JOBS_TABLE, jobsErrorMessage, normalizeJobInput, type JobInput } from "@/lib/jobs/server";
import { normalizeJobKind } from "@/lib/jobs/steps";
import { createSupabaseClient } from "@/lib/supabase/client";

type Ctx = { params: Promise<{ id: string }> };

/** Yalnızca gönderilen alanları günceller (ör. kartta tek adımı işaretlemek için `steps`). */
export async function PATCH(req: Request, { params }: Ctx) {
  const startedAt = Date.now();
  const { id } = await params;
  if (!id) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as JobInput | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "Geçersiz istek" }, { status: 400 });
  }

  const supabase = createSupabaseClient();
  const current = await supabase.from(JOBS_TABLE).select("id,kind").eq("id", id).maybeSingle();
  if (current.error) {
    return NextResponse.json({ ok: false, error: jobsErrorMessage(current.error.message) }, { status: 500 });
  }
  if (!current.data) return NextResponse.json({ ok: false, error: "İş bulunamadı" }, { status: 404 });

  const input = normalizeJobInput(body, {
    partial: true,
    currentKind: normalizeJobKind((current.data as Record<string, unknown>).kind),
  });
  if (!input.ok) return NextResponse.json({ ok: false, error: input.error }, { status: 400 });

  const res = await supabase
    .from(JOBS_TABLE)
    .update({ ...input.patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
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

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!id) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });

  const supabase = createSupabaseClient();
  const res = await supabase.from(JOBS_TABLE).delete().eq("id", id);
  if (res.error) {
    return NextResponse.json({ ok: false, error: jobsErrorMessage(res.error.message) }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
