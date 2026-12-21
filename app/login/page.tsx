import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LoginForm from "./LoginForm";
import PlakasizLogo from "../_components/PlakasizLogo";

export default async function Page(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await props.searchParams) ?? {};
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
      <div style={{ width: "min(420px, 100%)", display: "grid", gap: 20 }}>
        <div style={{ display: "grid", justifyItems: "center", gap: 10 }}>
          <PlakasizLogo size={34} />
          <span style={{ color: "var(--muted)", fontSize: 14 }}>Sıfır araç alım ve filo danışmanlığı paneli</span>
        </div>

        <div className="pl-login-card" style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "grid", gap: 4 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Giriş</h1>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 14 }}>
              Devam etmek için kullanıcı adınızı ve şifrenizi girin.
            </p>
          </div>

          {hasError ? (
            <div className="nexa-alert is-error" role="alert" style={{ display: "flex" }}>
              Kullanıcı adı veya şifre hatalı.
            </div>
          ) : null}

          <LoginForm nextUrl={next} />
        </div>
      </div>
    </main>
  );
}
