import type { Metadata } from "next";
import {
  Montserrat,
  Geist_Mono,
  IBM_Plex_Mono,
  IBM_Plex_Sans,
  IBM_Plex_Serif,
  Inter,
  Space_Grotesk,
} from "next/font/google";
import "./globals.css";
import AppShell from "./_components/AppShell";
import MoneyInputCaret from "./_components/MoneyInputCaret";

// latin-ext, Türkçe'ye özgü ğ/ş/ı/İ harflerini taşır; onsuz bu harfler
// yedek fonta düşüyor.
const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Teklif belgesine özel aile: gövde, başlık ve referans numaraları.
const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
});

const plexSerif = IBM_Plex_Serif({
  variable: "--font-plex-serif",
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
});

// Plakasız tasarımı: gövde (Inter) ve başlık / büyük rakam (Space Grotesk) aileleri.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Plakasız",
  description: "Plakasız · sıfır araç alım ve filo danışmanlığı paneli",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" data-theme="light" suppressHydrationWarning>
      <body
        className={`${montserrat.variable} ${geistMono.variable} ${plexSans.variable} ${plexSerif.variable} ${plexMono.variable} ${inter.variable} ${spaceGrotesk.variable} antialiased`}
      >
        <script
          dangerouslySetInnerHTML={{
            __html: `(() => {
  try {
    const savedTheme = window.localStorage.getItem("nexa-theme-mode");
    const preferredTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const themeMode = savedTheme === "dark" || savedTheme === "light" ? savedTheme : preferredTheme;
    document.documentElement.dataset.theme = themeMode;
  } catch {
    document.documentElement.dataset.theme = "light";
  }
})();`,
          }}
        />
        <MoneyInputCaret />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
