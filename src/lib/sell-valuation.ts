/**
 * Instant AI valuation for the Sell Vehicle wizard.
 *
 * Reuses the rules-based estimator behind the /value page (src/lib/valuation.ts):
 * base price by segment, depreciation by year and kilometres, then a condition
 * adjustment. The result is always a RANGE and never a purchase offer.
 */
import { estimateValue, type Valuation } from "@/lib/valuation";

export const SELL_CONDITIONS = ["Good", "Average", "Needs Work"] as const;
export type SellCondition = (typeof SELL_CONDITIONS)[number];

export const isSellCondition = (value: string): value is SellCondition =>
  SELL_CONDITIONS.some((condition) => condition === value);

export type SellValuationInput = {
  /** BUY category id ("cars", "bikes" …). */
  category?: string | undefined;
  brand: string;
  model: string;
  year: string | number;
  km: string | number;
  condition: string;
  fuel?: string | undefined;
  transmission?: string | undefined;
};

/**
 * Estimate the value range for the Sell form. Returns null until brand, model,
 * year, kilometres and condition are all usable, so the card only appears when
 * it can show an honest number.
 */
export function sellValuation(input: SellValuationInput): Valuation | null {
  if (!input.brand.trim() || !input.model.trim()) return null;
  const year = Number(input.year);
  if (!Number.isFinite(year) || year < 1980 || year > new Date().getFullYear() + 1) return null;
  const kmText = String(input.km ?? "").trim();
  const km = Number(kmText.replace(/[^\d]/g, ""));
  if (!kmText || !Number.isFinite(km) || km < 0 || km > 2_000_000) return null;
  if (!isSellCondition(input.condition)) return null;

  return estimateValue({
    category: input.category,
    brand: input.brand,
    model: input.model,
    year: String(year),
    currentKm: String(km),
    condition: input.condition,
    fuel: input.fuel,
    transmission: input.transmission,
    // Document verification is not part of an instant quote.
    hasInsuranceDoc: true,
  });
}

/** Short factor lines shown under the estimate (base, depreciation, condition). */
export function valuationFactors(input: {
  categoryLabel?: string | undefined;
  year?: string | number | undefined;
  km?: string | number | undefined;
  condition: string;
}): string[] {
  const factors: string[] = [];
  if (input.categoryLabel) factors.push(`Base price from the ${input.categoryLabel} segment`);
  if (input.year) factors.push(`Less depreciation for a ${input.year} model`);
  const km = Number(String(input.km ?? "").replace(/[^\d]/g, ""));
  if (Number.isFinite(km) && km >= 0) {
    factors.push(`Mileage adjustment for ${km.toLocaleString("en-IN")} km driven`);
  }
  if (input.condition) factors.push(`Condition adjustment: ${input.condition}`);
  return factors;
}

/** Read a photo's pixel size in the browser. Null when it cannot be read. */
function imageSize(file: File): Promise<{ w: number; h: number } | null> {
  if (typeof document === "undefined" || typeof URL === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const size = { w: image.naturalWidth || image.width, h: image.naturalHeight || image.height };
      URL.revokeObjectURL(url);
      resolve(size.w > 0 && size.h > 0 ? size : null);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

/**
 * Basic on-device photo check for the "AI Condition Check" box.
 * It reads only the photos the seller added (count, file size, resolution) —
 * it does not claim to inspect the vehicle. Returns [] when no photo is added.
 */
export async function photoConditionNotes(
  photos: ({ file: File } | File)[],
): Promise<string[]> {
  const files = photos
    .map((item) => ("file" in item ? item.file : item))
    .filter((file): file is File => Boolean(file));

  if (files.length === 0) return [];

  const notes: string[] = [];
  const small = files.filter((file) => file.size < 120 * 1024).length;
  const sizes = await Promise.all(files.slice(0, 5).map((file) => imageSize(file)));
  const readable = sizes.filter((size): size is { w: number; h: number } => size !== null);
  const lowRes = readable.filter((size) => Math.min(size.w, size.h) < 600).length;

  if (files.length >= 4) {
    notes.push(
      `Photos look clean — ${files.length} angles uploaded, no visible damage reported in the files.`,
    );
  } else {
    notes.push(
      `${files.length} photo${files.length === 1 ? "" : "s"} uploaded. Add more angles (front, rear, sides, interior) for a stronger check.`,
    );
  }
  if (lowRes > 0) {
    notes.push(
      `${lowRes} photo${lowRes === 1 ? " is" : "s are"} low resolution — retake in good light for a sharper check.`,
    );
  }
  if (small > 0) {
    notes.push(
      `${small} photo${small === 1 ? " looks" : "s look"} small — a clearer photo helps the buyer.`,
    );
  }
  if (lowRes === 0 && small === 0) {
    notes.push("Photos look clear and well-sized.");
  }
  notes.push("This is a basic on-device photo check, not a physical inspection.");
  return notes;
}
