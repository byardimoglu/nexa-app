import type { CSSProperties } from "react";

import PlakasizLogo from "./PlakasizLogo";

type ThemeLogoProps = {
  /** Erişilebilir ad. Eski "Nexa" değeri marka adına çevrilir. */
  alt: string;
  /** İşaretin sığacağı kutu; logo bu kutuya göre ölçeklenir. */
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
  /**
   * auto: ekranda temaya uyar (koyu temada açık renk), baskıda her zaman koyu.
   * onLight: her yerde koyu (beyaz kâğıt üzerindeki belgeler, e-posta PDF'i).
   * onDark: koyu zemin için beyaz.
   */
  tone?: "auto" | "onLight" | "onDark";
};

/** Yazı ile birlikte işaretin genişliği, işaret yüksekliğinin yaklaşık 5,8 katı. */
const WORDMARK_ASPECT = 5.8;

/*
 * Baskıda temadan bağımsız olarak koyu mürekkep. PlakasizLogo "auto" tonda
 * --foreground ve --accent değişkenlerini okur; sarmalayıcıda bu ikisini baskı
 * için sabitlemek yeterli. React 19 bu <style> öğesini <head>'e taşır ve
 * href'e göre tekilleştirir; sunucu ve istemci aynı işaretlemeyi üretir.
 */
const PRINT_CSS =
  "@media print{.plakasiz-theme-logo{--foreground:#0b1324;--accent:#1d47c9;color:#0b1324}}";

/**
 * Belgelerdeki marka işareti (satın alma ve kiralama teklif belgeleri).
 *
 * Eskiden temaya göre iki SVG arasında seçim yapıyordu ve temayı ilk çizimde
 * okuduğu için sunucu/istemci çıktısı farklı olabiliyordu (hydration uyarısı).
 * Artık durumsuz: her iki tarafta aynı işaretleme, renkler CSS'ten.
 */
export default function ThemeLogo({ alt, width, height, className, style, tone = "auto" }: ThemeLogoProps) {
  const size = Math.max(14, Math.round(Math.min(height, width / WORDMARK_ASPECT)));
  const name = alt && !/nexa/i.test(alt) ? alt : "Plakasız";

  return (
    <span
      className={["plakasiz-theme-logo", className].filter(Boolean).join(" ")}
      role="img"
      aria-label={name}
      style={{ display: "inline-flex", alignItems: "center", ...style }}
    >
      <style href="plakasiz-theme-logo" precedence="default">
        {PRINT_CSS}
      </style>
      <PlakasizLogo size={size} tone={tone} />
    </span>
  );
}
