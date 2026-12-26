import { useState } from "react";
import { brandDisplayName, logoForBrand } from "@/lib/brand-logos";

export const hasBrandLogo = (brand: string) => Boolean(logoForBrand(brand));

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
    return (
      <span className={`buy-brand-wordmark ${className}`} aria-hidden="true">
        {brandDisplayName(brand)}
      </span>
    );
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
