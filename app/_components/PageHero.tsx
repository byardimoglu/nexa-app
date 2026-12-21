import type { ReactNode } from "react";

/**
 * Sayfa başlığı: Space Grotesk başlık, altında kısa açıklama, sağda işlemler.
 * Taslaktaki gibi kart değil, sayfa zemininde durur.
 */
export default function PageHero(props: {
  title: string;
  eyebrow?: string;
  description?: string;
  actions?: ReactNode;
  compact?: boolean;
}) {
  const { title, eyebrow = "", description, actions, compact = false } = props;
  const eyebrowLabel = eyebrow.trim();

  return (
    <section
      className={`nexa-page-hero${compact ? " is-compact" : ""}`}
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: compact ? 10 : 16,
        flexWrap: "wrap",
      }}
    >
      <div className="nexa-page-hero-copy" style={{ display: "grid", gap: 4, minWidth: 0 }}>
        {eyebrowLabel ? <div className="nexa-page-hero-eyebrow">{eyebrowLabel}</div> : null}
        <h1 className="nexa-page-hero-title">{title}</h1>
        {description ? <p className="nexa-page-hero-description">{description}</p> : null}
      </div>

      {actions ? (
        <div className="nexa-page-hero-actions" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {actions}
        </div>
      ) : null}
    </section>
  );
}
