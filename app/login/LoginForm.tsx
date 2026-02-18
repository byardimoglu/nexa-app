export default function LoginForm(props: { nextUrl: string }) {
  const rawNext = (props.nextUrl || "").trim();
  const safeNext = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";
  const target = safeNext && safeNext !== "/" && safeNext !== "/login" ? safeNext : "/dashboard";

  return (
    <form
      method="post"
      action={`/api/auth/login?next=${encodeURIComponent(target)}`}
      style={{ display: "grid", gap: 10 }}
    >
      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>Kullanıcı Adı</span>
        <input
          name="username"
          autoComplete="username"
          style={{
            border: "1px solid var(--border)",
            borderRadius: 10,
            padding: "10px 12px",
            background: "var(--surface)",
          }}
        />
      </label>

      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>Şifre</span>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          style={{
            border: "1px solid var(--border)",
            borderRadius: 10,
            padding: "10px 12px",
            background: "var(--surface)",
          }}
        />
      </label>

      <button
        type="submit"
        style={{
          border: "1px solid rgba(0,0,0,0.15)",
          background: "#111827",
          color: "#fff",
          borderRadius: 10,
          padding: "10px 12px",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        Giriş Yap
      </button>
    </form>
  );
}
