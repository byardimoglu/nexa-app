"use client";

import { getBrandLogoSrc } from "@/lib/vehicles/brandLogos";

type BrandLogoProps = {
  brand: string | null | undefined;
  alt?: string;
  size?: number;
  title?: string;
  background?: string;
  borderColor?: string;
  borderRadius?: number;
};

export default function BrandLogo({
  brand,
  alt,
  size = 18,
  title,
  background = "var(--brand-logo-bg)",
  borderColor = "var(--brand-logo-border)",
  borderRadius = 8,
}: BrandLogoProps) {
  const src = getBrandLogoSrc(brand);
  if (!src) return null;

  const label = (brand ?? "").trim();

  return (
    <span
      aria-hidden="true"
      title={title ?? (label || undefined)}
      style={{
        width: size,
        height: size,
        minWidth: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius,
        background,
        border: `1px solid ${borderColor}`,
        boxShadow: "var(--brand-logo-shadow)",
        flexShrink: 0,
        padding: Math.max(1, Math.round(size * 0.12)),
        boxSizing: "border-box",
      }}
    >
      <img
        src={src}
        alt={alt ?? (label ? `${label} logo` : "Marka logo")}
        width={size}
        height={size}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
        }}
      />
    </span>
  );
}