import type { CSSProperties } from "react";

/**
 * Plakasız marka işareti: sol kenarında mavi şerit olan plaka çerçevesi ve yazı.
 * Görsel dosya değil; giriş sayfası gibi oturum açılmadan görülen yerlerde de
 * ayrı bir statik dosyaya izin vermeden çalışır.
 *
 * tone="onDark": koyu zemin (yan menü) için beyaz çerçeve ve yazı.
 * tone="onLight": açık zemin için koyu çerçeve ve yazı.
 * tone="auto": temaya göre (--foreground rengi).
 */
export default function PlakasizLogo(props: {
  size?: number;
  tone?: "onDark" | "onLight" | "auto";
  wordmark?: boolean;
  label?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const { size = 24, tone = "auto", wordmark = true, label = "Plakasız", className, style } = props;
  const ink = tone === "onDark" ? "#ffffff" : tone === "onLight" ? "#0b1324" : "var(--foreground)";
  const band = tone === "onDark" ? "#4d74f0" : "var(--accent, #1d47c9)";
  const plateW = Math.round(size * 1.5);
  const border = Math.max(2, Math.round(size / 12));

  return (
    <span
      className={className}
      role="img"
      aria-label={label}
      style={{ display: "inline-flex", alignItems: "center", gap: Math.round(size * 0.42), color: ink, ...style }}
    >
      <span
        aria-hidden="true"
        style={{
          display: "flex",
          width: plateW,
          height: size,
          border: `${border}px solid ${ink}`,
          borderRadius: Math.max(4, Math.round(size / 4)),
          overflow: "hidden",
          boxSizing: "border-box",
          flex: "none",
        }}
      >
        {/* Şerit arka plan rengiyle çizildiği için tarayıcı baskıda (PDF) onu
            atlıyordu; exact ile mavi şerit PDF'te de kalır. */}
        <span
          style={{
            width: Math.round(plateW * 0.25),
            background: band,
            WebkitPrintColorAdjust: "exact",
            printColorAdjust: "exact",
          }}
        />
      </span>
      {wordmark ? (
        <span
          aria-hidden="true"
          style={{
            fontFamily: "var(--font-space-grotesk), system-ui, sans-serif",
            fontWeight: 700,
            fontSize: Math.round(size * 0.8),
            letterSpacing: "-0.02em",
            lineHeight: 1,
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </span>
      ) : null}
    </span>
  );
}
