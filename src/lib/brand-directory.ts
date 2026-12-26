/**
 * One brand directory for the homepage strip and the /all-brands page.
 *
 * Built from the shared category-wise list in brand-list.ts. A brand without
 * a local logo file has `logo: undefined`; pages show a text placeholder.
 */
import type { BuyCategoryId } from "@/lib/buy-catalog";
import {
  BRAND_CATEGORIES,
  canonicalBrandsFor,
  type BrandCategoryId,
} from "@/lib/brand-list";
import { logoForBrand } from "@/lib/brand-logos";

export type BrandGroupId = BrandCategoryId;

export type BrandEntry = {
  name: string;
  /** undefined when no local logo file exists — show the brand name as text. */
  logo?: string;
  group: BrandGroupId;
  category: BuyCategoryId;
};

export const BRAND_GROUPS: { id: BrandGroupId; label: string; blurb: string }[] =
  BRAND_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    blurb: category.blurb,
  }));

export const BRANDS: BrandEntry[] = BRAND_CATEGORIES.flatMap((category) =>
  canonicalBrandsFor(category.id).map((name) => {
    const logo = logoForBrand(name);
    return {
      name,
      ...(logo ? { logo } : {}),
      group: category.id,
      category: category.buyCategory as BuyCategoryId,
    };
  }),
);

/** A mixed set used where a compact strip is needed. */
export const FEATURED_BRANDS: BrandEntry[] = [
  "Maruti Suzuki",
  "Honda",
  "Tata Motors",
  "Royal Enfield",
  "Eicher Trucks",
  "Mahindra",
  "Swaraj",
  "Bajaj",
].flatMap((name) => {
  const entry = BRANDS.find((brand) => brand.name === name);
  return entry ? [entry] : [];
});
