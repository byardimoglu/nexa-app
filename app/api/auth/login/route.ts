import { NextResponse } from "next/server";

function readEnvOrThrow(key: string): string {
  const v = process.env[key];
  if (!v) throw new Error(`Missing env: ${key}`);
  return v;
}

function safeEqual(a: string, b: string): boolean {
  // Constant-time compare where possible; fall back to strict equality.
  try {
    const { timingSafeEqual } = require("crypto") as typeof import("crypto");
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  } catch {
    return a === b;
  }
}

export async function POST(request: Request) {
  const t0 = Date.now();
  try {
    const adminUser = readEnvOrThrow("NEXA_ADMIN_USER").trim();
    const adminPassRaw = readEnvOrThrow("NEXA_ADMIN_PASS");
    const authToken = readEnvOrThrow("NEXA_AUTH_TOKEN");

    const adminPass = adminPassRaw.trim();
    if (!adminPass || adminPass === "__SET_ME__") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Sunucu giriş şifresi tanımlı değil. .env.local içinde NEXA_ADMIN_PASS değerini doldurun ve dev server'ı yeniden başlatın.",
          latencyMs: Date.now() - t0,
        },
        { status: 500 }
      );
    }

    let username = "";
    let password = "";

    const url = new URL(request.url);
    const nextParam = url.searchParams.get("next") || "/dashboard";
    const nextSafe = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";

    const contentType = request.headers.get("content-type") || "";
    const acceptsJson = (request.headers.get("accept") || "").includes("application/json");
    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => null)) as
        | { username?: unknown; password?: unknown }
        | null;
      username = typeof body?.username === "string" ? body.username : "";
      password = typeof body?.password === "string" ? body.password : "";
    } else {
      const fd = await request.formData();
      username = String(fd.get("username") ?? "");
      password = String(fd.get("password") ?? "");
    }

    const u = username.trim();
    const p = password.trim();
    const ok =
      safeEqual(u.toLowerCase(), adminUser.toLowerCase()) && safeEqual(p, adminPass);
    if (!ok) {
      const isDev = process.env.NODE_ENV !== "production";

      // If this is a browser form POST, redirect back to /login with an error flag.
      if (!contentType.includes("application/json") && !acceptsJson) {
        const back = new URL("/login", request.url);
        back.searchParams.set("next", nextSafe);
        back.searchParams.set("error", "1");
        return NextResponse.redirect(back, { status: 303 });
      }

      return NextResponse.json(
        {
          ok: false,
          error: "Kullanıcı adı veya şifre hatalı",
          ...(isDev
            ? {
                debug: {
                  receivedUser: u,
                  receivedUserLower: u.toLowerCase(),
                  adminUserLower: adminUser.toLowerCase(),
                  receivedPassLen: p.length,
                  adminPassLen: adminPass.length,
                },
              }
            : null),
          latencyMs: Date.now() - t0,
        },
        { status: 401 }
      );
    }

    // Browser form flow: set cookie and redirect to nextSafe.
    if (!contentType.includes("application/json") && !acceptsJson) {
      const res = NextResponse.redirect(new URL(nextSafe, request.url), { status: 303 });
      res.cookies.set({
        name: "nexa_auth",
        value: authToken,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 30, // 30 days
      });
      return res;
    }

    const res = NextResponse.json({ ok: true, latencyMs: Date.now() - t0 });
    res.cookies.set({
      name: "nexa_auth",
      value: authToken,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30, // 30 days
    });

    return res;
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
        latencyMs: Date.now() - t0,
      },
      { status: 500 }
    );
  }
}
