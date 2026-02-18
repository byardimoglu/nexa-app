import { NextResponse } from "next/server";

export async function GET() {
  // Safety: only allow this endpoint in non-production.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ ok: false, error: "Not found", latencyMs: 0 }, { status: 404 });
  }

  const t0 = Date.now();
  const user = process.env.NEXA_ADMIN_USER ?? "";
  const pass = process.env.NEXA_ADMIN_PASS ?? "";
  const token = process.env.NEXA_AUTH_TOKEN ?? "";

  const info = {
    hasUser: !!user.trim(),
    userLower: user.trim().toLowerCase(),
    hasPass: !!pass.trim() && pass.trim() !== "__SET_ME__",
    passLen: pass.trim().length,
    passIsPlaceholder: pass.trim() === "__SET_ME__",
    hasToken: !!token.trim(),
    tokenLen: token.trim().length,
  };

  return NextResponse.json({ ok: true, info, latencyMs: Date.now() - t0 });
}
