import Image from "next/image";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LoginForm from "./LoginForm";

export default async function Page(props: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const sp = props.searchParams ?? {};
  const next = typeof sp.next === "string" ? sp.next : "/dashboard";
  const hasError = sp.error === "1";

  // Dev / Simple Browser support: allow bypassing the login gate.
  if (process.env.NEXA_AUTH_DISABLED === "1") {
    redirect(next);
  }

  const expected = process.env.NEXA_AUTH_TOKEN;
  const isDev = process.env.NODE_ENV !== "production";
  if (isDev && !expected) {
    redirect(next);
  }
  const cookieStore = await cookies();
  const got = cookieStore.get("nexa_auth")?.value;
  if (expected && got === expected) {
    redirect(next);
  }

  return (
    <main
      className="nexa-login"
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <div style={{ width: "min(520px, 100%)", display: "grid", gap: 14 }}>
        <div style={{ display: "grid", placeItems: "center" }}>
          <Image
            src="/nexa-berk-yardimoglu-logo.svg"
            alt="Nexa"
            width={900}
            height={320}
            priority
            style={{ width: "min(520px, 96%)", height: "auto", objectFit: "contain" }}
          />
        </div>

        <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 18, letterSpacing: "-0.01em" }}>Giriş</div>
          <div style={{ color: "var(--muted)", fontSize: 13.5 }}>
            Devam etmek için kullanıcı adı ve şifrenizi girin.
          </div>
        </div>

        {hasError ? (
          <div
            style={{
              color: "#b91c1c",
              fontSize: 13,
              marginTop: -6,
              marginBottom: 6,
              border: "1px solid color-mix(in srgb, #b91c1c 25%, transparent)",
              background: "color-mix(in srgb, #b91c1c 8%, transparent)",
              borderRadius: 10,
              padding: "8px 10px",
            }}
          >
            Kullanıcı adı veya şifre hatalı.
          </div>
        ) : null}

        <LoginForm nextUrl={next} />

        <div style={{ marginTop: 10, color: "var(--muted)", fontSize: 12 }}>
          Not: Kullanıcı adı/şifre bilgileri kodda tutulmaz; sunucu env üzerinden doğrulanır.
        </div>
      </div>
    </main>
  );
}
