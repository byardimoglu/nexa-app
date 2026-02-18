import { NextResponse } from "next/server";

export async function POST() {
  const t0 = Date.now();
  const res = NextResponse.json({ ok: true, latencyMs: Date.now() - t0 });
  res.cookies.set({
    name: "nexa_auth",
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
