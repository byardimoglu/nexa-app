"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export default function AppShell(props: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [logoutState, setLogoutState] = useState<"idle" | "loading" | "error">(
    "idle"
  );

  // Full-bleed login screen (no sidebar).
  if (pathname === "/login") {
    return <>{props.children}</>;
  }

  async function onLogout() {
    try {
      setLogoutState("loading");
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
      window.location.replace("/login");
    } catch {
      setLogoutState("error");
    }
  }

  return (
    <div className="nexa-shell" style={{ display: "flex", minHeight: "100vh" }}>
      <aside
        className="nexa-shell-sidebar"
        style={{
          width: 260,
          minWidth: 260,
          maxWidth: 260,
          flex: "0 0 260px",
          padding: 16,
          borderRight: "1px solid var(--border)",
          background:
            "linear-gradient(180deg, var(--surface) 0%, var(--background) 100%)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            paddingBottom: 12,
            marginBottom: 6,
            borderBottom: "1px solid rgba(0,0,0,0.08)",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 8,
              borderRadius: 14,
              background: "rgba(255,255,255,0.92)",
              border: "1px solid var(--border)",
              boxShadow: "0 8px 20px rgba(15,23,42,0.12)",
            }}
          >
            <Image
              src="/nexa-berk-yardimoglu-logo.svg"
              alt="Nexa"
              width={180}
              height={60}
              priority
            />
          </div>
        </div>

        <nav style={{ display: "grid", gap: 8 }} aria-label="Ana navigasyon">
          {(
            [
              ["/dashboard", "Dashboard"],
              ["/customers", "Müşteriler"],
              ["/vehicles", "Araçlar"],
              ["/fleet-prices", "Filo Fiyatları"],
              ["/opportunities", "Fırsatlar"],
              ["/price-researches", "Taslaklar"],
              ["/offers", "Teklifler"],
              ["/lease-buy", "Kiralama / Satın Alma"],
              ["/dealers", "Bayiler"],
              ["/reports", "Raporlar"],
            ] as const
          ).map(([href, label]) => (
            <Link key={href} href={href} className="nexa-nav-link">
              {label}
            </Link>
          ))}
        </nav>

        <div style={{ marginTop: "auto", display: "grid", gap: 8 }}>
          <button
            type="button"
            onClick={onLogout}
            className="nexa-nav-link nexa-nav-logout"
            disabled={logoutState === "loading"}
            title={logoutState === "loading" ? "Çıkış yapılıyor…" : "Güvenli çıkış"}
          >
            {logoutState === "loading" ? "Çıkış…" : "Güvenli Çıkış"}
          </button>
          {logoutState === "error" ? (
            <div style={{ color: "#b91c1c", fontSize: 12 }}>
              Çıkış yapılamadı. Tekrar deneyin.
            </div>
          ) : null}
        </div>
      </aside>

      <div className="nexa-shell-content" style={{ flex: 1, background: "var(--background)" }}>
        {props.children}
      </div>
    </div>
  );
}
