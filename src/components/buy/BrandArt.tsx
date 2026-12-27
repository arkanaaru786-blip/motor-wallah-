import { useState, type CSSProperties } from "react";
import { brandFallback, logoForBrand } from "@/lib/brand-logos";

export const hasBrandLogo = (brand: string) => Boolean(logoForBrand(brand));

/**
 * Styled text fallback for brands without a logo asset. It renders as a logo
 * tile: light brand-tinted background, accent monogram mark, bold uppercase
 * name, border and subtle shadow.
 */
export function BrandFallback({
  brand,
  className = "",
}: {
  brand: string;
  className?: string;
}) {
  const { label, initials, accent } = brandFallback(brand);
  return (
    <span
      className={`brand-fallback${className ? ` ${className}` : ""}`}
      style={{ "--brand-accent": accent } as CSSProperties}
      data-brand-fallback={label}
      aria-hidden="true"
    >
      <span className="brand-fallback-mark">{initials}</span>
      <span className="brand-fallback-name">{label}</span>
    </span>
  );
}

/**
 * Brand artwork with a graceful typographic fallback — a broken image is never
 * rendered. `onError` also covers stored assets that fail to resolve.
 */
export function BrandArt({
  brand,
  className = "buy-brand-logo",
}: {
  brand: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = logoForBrand(brand);

  if (!src || failed) {
    return <BrandFallback brand={brand} className={`buy-brand-wordmark ${className}`} />;
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
