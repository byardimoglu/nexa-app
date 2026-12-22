"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import PlakasizLogo from "./PlakasizLogo";

/*
 * Plakasız yönetim paneli kabuğu.
 * Taslak: eserdeki "Yönetim paneli: tüm ekranlar" sayfası (koyu sol menü, gruplu bağlantılar,
 * beyaz üst çubuk). Masaüstünde menü sabit durur; mobil modda soldan açılan çekmeceye döner.
 */

type NavItem = readonly [href: string, label: string];

const NAV_GROUPS: ReadonlyArray<{ label: string; items: ReadonlyArray<NavItem> }> = [
  {
    label: "Satış",
    items: [
      ["/dashboard", "Özet"],
      ["/jobs", "İş takibi"],
      ["/price-researches", "Taslaklar"],
      ["/offers", "Teklifler"],
      ["/opportunities", "Fırsatlar"],
      ["/customers", "Müşteriler"],
    ],
  },
  {
    label: "Kiralama",
    items: [
      ["/rental-researches", "Kiralama taslakları"],
      ["/rental-offers", "Kiralama teklifleri"],
      ["/lease-buy", "Kirala mı, al mı?"],
    ],
  },
  {
    label: "Veri",
    items: [
      ["/vehicles", "Liste fiyatları"],
      ["/fleet-prices", "Filo fiyatları"],
      ["/otv-matrahlari", "ÖTV dilimleri"],
      ["/dealers", "Bayiler"],
    ],
  },
  {
    label: "Raporlar",
    items: [
      ["/reports", "Yönetim raporları"],
      ["/tr-sales-reports", "Türkiye satışları"],
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

// Menüde yer almayan ama üst çubukta adı görünmesi gereken sayfalar.
const EXTRA_PAGE_LABELS: ReadonlyArray<NavItem> = [["/vehicles-copy", "Resmî marka listeleri"]];

const DESKTOP_BASE_WIDTH = 1280;

type ViewMode = "mobile" | "desktop";
type ThemeMode = "light" | "dark";

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 2.75v2.5M12 18.75v2.5M21.25 12h-2.5M5.25 12h-2.5M18.54 5.46l-1.77 1.77M7.23 16.77l-1.77 1.77M18.54 18.54l-1.77-1.77M7.23 7.23L5.46 5.46" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <path d="M15.46 3.86a8.75 8.75 0 1 0 4.68 15.22A9.5 9.5 0 0 1 15.46 3.86Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function MobileIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <rect x="7" y="2.75" width="10" height="18.5" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M10 5.75h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="12" cy="18.1" r="0.95" fill="currentColor" />
    </svg>
  );
}

function DesktopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <rect x="3" y="4.5" width="18" height="11.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M9.25 19.5h5.5M12 16v3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="pl-icon">
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AppShell(props: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoginPage = pathname === "/login";
  const [logoutState, setLogoutState] = useState<"idle" | "loading" | "error">("idle");
  const [viewMode, setViewMode] = useState<ViewMode>("desktop");
  const [now, setNow] = useState<Date | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>("light");
  const [mobileNav, setMobileNav] = useState<{ open: boolean; path: string }>({ open: false, path: "" });
  const [viewportWidth, setViewportWidth] = useState<number>(DESKTOP_BASE_WIDTH);

  // Menü, açıldığı sayfadan başka bir sayfaya geçilince kendiliğinden kapanmış sayılır.
  const mobileNavOpen = mobileNav.open && mobileNav.path === pathname;
  const setMobileNavOpen = (open: boolean) => setMobileNav({ open, path: pathname });

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 920px)");
    const savedMode = window.localStorage.getItem("nexa-view-mode");
    const savedTheme = window.localStorage.getItem("nexa-theme-mode");
    const nextMode: ViewMode =
      savedMode === "mobile" || savedMode === "desktop" ? savedMode : mediaQuery.matches ? "mobile" : "desktop";
    const nextTheme: ThemeMode =
      savedTheme === "light" || savedTheme === "dark"
        ? savedTheme
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";

    const updateViewportWidth = () => setViewportWidth(window.innerWidth || DESKTOP_BASE_WIDTH);
    const tick = () => setNow(new Date());

    // Kayıtlı tercihler ve saat yalnızca tarayıcıda okunabilir; sunucu çıktısıyla
    // çakışmaması için ilk çizimden sonra uygulanır.
    const frame = window.requestAnimationFrame(() => {
      setViewMode(nextMode);
      setThemeMode(nextTheme);
      updateViewportWidth();
      tick();
    });
    const timer = window.setInterval(tick, 10_000);
    window.addEventListener("resize", updateViewportWidth);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
      window.removeEventListener("resize", updateViewportWidth);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem("nexa-view-mode", viewMode);
  }, [viewMode]);

  useEffect(() => {
    window.localStorage.setItem("nexa-theme-mode", themeMode);
    document.documentElement.dataset.theme = themeMode;
  }, [themeMode]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNav((current) => ({ ...current, open: false }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);

  const desktopScale = useMemo(() => {
    if (viewMode !== "desktop") return 1;
    return Math.min(1, viewportWidth / DESKTOP_BASE_WIDTH);
  }, [viewMode, viewportWidth]);

  if (isLoginPage) {
    return <>{props.children}</>;
  }

  const isMobileMode = viewMode === "mobile";

  const scaledShellStyle: CSSProperties | undefined =
    !isMobileMode && desktopScale < 1
      ? {
          width: `${(100 / desktopScale).toFixed(3)}%`,
          minHeight: `calc(100vh / ${desktopScale})`,
          transform: `scale(${desktopScale})`,
          transformOrigin: "top left",
        }
      : undefined;

  const shellVars = { "--shell-scale": String(desktopScale) } as CSSProperties;

  async function onLogout() {
    try {
      setLogoutState("loading");
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
      window.location.replace("/login");
    } catch {
      setLogoutState("error");
    }
  }

  function isActivePath(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const dateLabel = now
    ? new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now)
    : "";
  const timeLabel = now ? new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(now) : "";

  const activeNavLabel =
    [...ALL_NAV_ITEMS, ...EXTRA_PAGE_LABELS].find(([href]) => isActivePath(href))?.[1] ?? "";
  const nextViewMode: ViewMode = viewMode === "desktop" ? "mobile" : "desktop";
  const nextThemeMode: ThemeMode = themeMode === "light" ? "dark" : "light";
  const viewToggleTitle = nextViewMode === "mobile" ? "Mobil görünüme geç" : "Masaüstü görünüme geç";
  const themeToggleTitle = nextThemeMode === "dark" ? "Koyu temaya geç" : "Açık temaya geç";

  return (
    <div className={`nexa-shell-stage${isMobileMode ? " is-mobile" : " is-desktop"}`}>
      {isMobileMode && mobileNavOpen ? (
        <button
          type="button"
          className="nexa-sidebar-backdrop"
          aria-label="Menüyü kapat"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <div className="nexa-shell-scale" style={scaledShellStyle}>
        <div className={`nexa-shell${isMobileMode ? " is-mobile" : " is-desktop"}`} style={shellVars}>
          <aside
            id="nexa-primary-sidebar"
            className={`nexa-shell-sidebar${mobileNavOpen ? " is-open" : ""}`}
            aria-label="Panel menüsü"
          >
            <div className="pl-side-brand">
              <Link href="/dashboard" className="pl-side-home" aria-label="Plakasız, özet sayfası">
                <PlakasizLogo tone="onDark" size={22} />
              </Link>
              {isMobileMode ? (
                <button
                  type="button"
                  className="pl-side-close"
                  aria-label="Menüyü kapat"
                  onClick={() => setMobileNavOpen(false)}
                >
                  <CloseIcon />
                </button>
              ) : null}
            </div>

            <nav className="nexa-sidebar-nav pl-side-nav" aria-label="Ana menü">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="pl-side-group">
                  <span className="pl-side-label">{group.label}</span>
                  {group.items.map(([href, label]) => {
                    const active = isActivePath(href);
                    return (
                      <Link
                        key={href}
                        href={href}
                        className={`pl-side-link${active ? " is-active" : ""}`}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setMobileNavOpen(false)}
                      >
                        {label}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="pl-side-foot">
              <button
                type="button"
                onClick={onLogout}
                className="pl-side-link pl-side-logout"
                disabled={logoutState === "loading"}
              >
                <LogoutIcon />
                {logoutState === "loading" ? "Çıkış yapılıyor…" : "Çıkış yap"}
              </button>
              {logoutState === "error" ? (
                <span className="pl-side-error" role="alert">
                  Çıkış yapılamadı. Tekrar deneyin.
                </span>
              ) : null}
            </div>
          </aside>

          <div className="nexa-shell-content">
            <header className="nexa-app-header pl-topbar">
              {isMobileMode ? (
                <>
                  <button
                    type="button"
                    className="pl-icon-btn"
                    onClick={() => setMobileNavOpen(!mobileNavOpen)}
                    aria-expanded={mobileNavOpen}
                    aria-controls="nexa-primary-sidebar"
                    aria-label="Menüyü aç"
                  >
                    <MenuIcon />
                  </button>
                  <Link href="/dashboard" className="pl-topbar-home" aria-label="Plakasız, özet sayfası">
                    <PlakasizLogo size={18} />
                  </Link>
                </>
              ) : (
                <div className="pl-topbar-where">
                  <span className="pl-topbar-page">{activeNavLabel}</span>
                  {dateLabel ? (
                    <span className="pl-topbar-date">
                      {dateLabel} · <span className="pl-num">{timeLabel}</span>
                    </span>
                  ) : null}
                </div>
              )}

              <div className="pl-topbar-tools">
                <button
                  type="button"
                  className="pl-icon-btn"
                  onClick={() => setViewMode(nextViewMode)}
                  aria-label={viewToggleTitle}
                  title={viewToggleTitle}
                >
                  {viewMode === "desktop" ? <DesktopIcon /> : <MobileIcon />}
                </button>
                <button
                  type="button"
                  className="pl-icon-btn"
                  onClick={() => setThemeMode(nextThemeMode)}
                  aria-label={themeToggleTitle}
                  aria-pressed={themeMode === "dark"}
                  title={themeToggleTitle}
                >
                  {themeMode === "dark" ? <MoonIcon /> : <SunIcon />}
                </button>
              </div>
            </header>

            <div className="nexa-shell-page">{props.children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
