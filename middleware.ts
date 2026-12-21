import { NextResponse, type NextRequest } from "next/server";

const AUTH_COOKIE = "nexa_auth";

function isPublicPath(pathname: string): boolean {
  if (pathname === "/login") return true;
  if (pathname.startsWith("/api/auth")) return true;
  if (pathname.startsWith("/api/health")) return true;
  if (pathname.startsWith("/_next")) return true;
  if (pathname === "/favicon.ico") return true;
  if (pathname === "/nexa-berk-yardimoglu-logo.svg") return true;
  return false;
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Dev / local kullanım: NEXA_AUTH_DISABLED=1 ise auth kapatılır.
  if (process.env.NEXA_AUTH_DISABLED === "1") {
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const expected = process.env.NEXA_AUTH_TOKEN;

  const got = request.cookies.get(AUTH_COOKIE)?.value;

  if (!expected || !got || got !== expected) {
    // For API calls, return a JSON 401 instead of redirecting to /login.
    if (pathname.startsWith("/api/") && !pathname.startsWith("/api/auth") && !pathname.startsWith("/api/health")) {
      return NextResponse.json({ ok: false, error: "Unauthorized", latencyMs: 0 }, { status: 401 });
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname + (search || ""));
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Everything except static Next assets.
    "/((?!_next/static|_next/image).*)",
  ],
};
