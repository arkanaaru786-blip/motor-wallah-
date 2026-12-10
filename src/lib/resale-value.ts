/**
 * Resale value calculator (/resale-value).
 *
 * Formula (simple, documented on the page):
 *
 *   value = anchor × 0.85^age × condition × kmFactor
 *
 * - `anchor` is the highest price currently listed on Motor Wallah for the
 *   chosen brand in the chosen category. It is real inventory data, not an
 *   invented showroom price. When the brand has no listing, the median price of
 *   the category is used, and the page says so.
 * - `age` is the years between the chosen year and this year.
 * - condition: Good 1.00, Average 0.90, Poor 0.78.
 * - kmFactor trims up to 25% for kilometres above the average for that age.
 *
 * The result is an estimate for guidance only, and the page says that too.
 */
import {
  brandTilesFor,
  catalogModelsFor,
  listingsInCategory,
  type BuyCategoryId,
} from "@/lib/buy-catalog";

export type ResaleVehicleType = "cars" | "bikes";
export type ResaleCondition = "good" | "average" | "poor";

export const RESALE_YEAR_MIN = 1992;
export const RESALE_YEAR_MAX = 2026;
/** 15% a year — the rate in the task. */
export const DEPRECIATION_RATE = 0.15;
export const CURRENT_YEAR = RESALE_YEAR_MAX;

export const CONDITION_FACTOR: Record<ResaleCondition, number> = {
  good: 1,
  average: 0.9,
  poor: 0.78,
};

export const CONDITION_LABEL: Record<ResaleCondition, string> = {
  good: "Good",
  average: "Average",
  poor: "Poor",
};

export const resaleBrands = (type: ResaleVehicleType): string[] =>
  brandTilesFor(type).map((tile) => tile.brand);

export const resaleModels = (type: ResaleVehicleType, brand: string): string[] =>
  catalogModelsFor(type, brand);

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
};

export type PriceAnchor = {
  amount: number;
  /** True when the number came from a listing of this brand. */
  brandListing: boolean;
  /** "brand" | "category" | "fallback" — shown in the result card. */
  source: "brand" | "category" | "fallback";
};

/** Price anchor for a brand, from real catalogue prices. */
export function priceAnchor(type: BuyCategoryId, brand: string): PriceAnchor {
  const listings = listingsInCategory(type);
  if (brand) {
    const own = listings
      .filter((listing) => listing.brand.toLowerCase() === brand.toLowerCase())
      .map((listing) => Math.round(listing.priceLakh * 100000))
      .filter((value) => value > 0);
    if (own.length > 0) {
      return { amount: Math.max(...own), brandListing: true, source: "brand" };
    }
  }
  const all = listings.map((listing) => Math.round(listing.priceLakh * 100000)).filter((v) => v > 0);
  const fromCategory = median(all);
  if (fromCategory > 0) {
    return { amount: Math.round(fromCategory), brandListing: false, source: "category" };
  }
  return {
    amount: type === "cars" ? 800000 : 150000,
    brandListing: false,
    source: "fallback",
  };
}

export type ResaleEstimate = {
  value: number;
  low: number;
  high: number;
  anchor: PriceAnchor;
  age: number;
  depreciation: number;
  conditionFactor: number;
  kmFactor: number;
};

/** Round to a friendly ₹500 near the estimate. */
const roundValue = (value: number) => Math.max(2500, Math.round(value / 500) * 500);

export function estimateResale(input: {
  type: ResaleVehicleType;
  brand: string;
  model: string;
  year: number;
  km: number;
  condition: ResaleCondition;
}): ResaleEstimate {
  const anchor = priceAnchor(input.type, input.brand);
  const year = Math.min(RESALE_YEAR_MAX, Math.max(RESALE_YEAR_MIN, Math.round(input.year)));
  const age = Math.max(0, CURRENT_YEAR - year);
  const depreciation = Math.pow(1 - DEPRECIATION_RATE, age);
  const conditionFactor = CONDITION_FACTOR[input.condition];

  // 10,000 km a year is treated as normal; extra kilometres cost at most 25%.
  const normalKm = Math.max(10000, age * 10000);
  const km = Math.max(0, Math.round(input.km));
  const excessRatio = km > normalKm ? (km - normalKm) / 300000 : 0;
  const kmFactor = Math.max(0.75, 1 - excessRatio);

  const raw = anchor.amount * depreciation * conditionFactor * kmFactor;
  const value = roundValue(raw);

  return {
    value,
    low: roundValue(raw * 0.92),
    high: roundValue(raw * 1.08),
    anchor,
    age,
    depreciation,
    conditionFactor,
    kmFactor,
  };
}

export const resaleInr = (amount: number): string =>
  `₹${Math.round(amount).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
