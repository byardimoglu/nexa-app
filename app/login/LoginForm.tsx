export default function LoginForm(props: { nextUrl: string }) {
  const rawNext = (props.nextUrl || "").trim();
  const safeNext = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";
  const target = safeNext && safeNext !== "/" && safeNext !== "/login" ? safeNext : "/dashboard";

  return (
    <form
      method="post"
      action={`/api/auth/login?next=${encodeURIComponent(target)}`}
      style={{ display: "grid", gap: 14 }}
    >
      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-2)" }}>Kullanıcı adı</span>
        <input name="username" autoComplete="username" required className="nexa-field" />
      </label>

      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-2)" }}>Şifre</span>
        <input type="password" name="password" autoComplete="current-password" required className="nexa-field" />
      </label>

      <button type="submit" className="nexa-btn is-primary" style={{ minHeight: 44, marginTop: 4 }}>
        Giriş yap
      </button>
    </form>
  );
}
