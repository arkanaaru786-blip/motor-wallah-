/**
 * Canonical catalogue prices (shared by the browser storefront and the server).
 *
 * The parts and decor shelves are generated deterministically. The product id
 * now carries the selection (brand/model for parts, vehicle for decor), so the
 * server can rebuild the exact price from the same code the UI used. The client
 * price is never trusted by /api/orders or the Razorpay server function.
 */

export const PARTS_BANDS: Record<string, { min: number; max: number }> = {
  engine: { min: 249, max: 6499 },
  brakes: { min: 399, max: 7999 },
  suspension: { min: 699, max: 9999 },
  electricals: { min: 599, max: 12999 },
  body: { min: 349, max: 8999 },
  lights: { min: 299, max: 6999 },
  tyres: { min: 2499, max: 14999 },
  accessories: { min: 199, max: 4999 },
};

export const DECOR_BANDS: Record<string, { min: number; max: number }> = {
  interior: { min: 349, max: 8999 },
  exterior: { min: 899, max: 24999 },
  lighting: { min: 449, max: 12999 },
  audio: { min: 1299, max: 34999 },
  utility: { min: 249, max: 5999 },
  "bike-styling": { min: 299, max: 6999 },
  "rider-gear": { min: 699, max: 9999 },
  performance: { min: 1499, max: 24999 },
};

const hashParts = (seed: string) => {
  let h = 5381;
  for (let i = 0; i < seed.length; i += 1) h = ((h << 5) + h + seed.charCodeAt(i)) >>> 0;
  return h;
};

const hashDecor = (seed: string) => {
  let h = 5381;
  for (let i = 0; i < seed.length; i += 1) h = ((h << 5) + h + seed.charCodeAt(i)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
};

export const makePartsProductId = (partId: string, brand: string, model: string, index: number) =>
  `${partId}|${encodeURIComponent(brand)}|${encodeURIComponent(model)}|${index}`;

export const makeDecorProductId = (categoryId: string, vehicleId: string, index: number) =>
  `${categoryId}|${encodeURIComponent(vehicleId)}|${index}`;

export type ProductPricing = {
  seed: number;
  price: number;
  discount: number;
  mrp: number;
};

const priceFrom = (band: { min: number; max: number }, seed: number) => {
  const span = band.max - band.min;
  return Math.round((band.min + (span * (seed % 1000)) / 1000) / 10) * 10 - 1;
};

export function partsProductPricing(
  partId: string,
  brand: string,
  model: string,
  index: number,
): ProductPricing | null {
  const band = PARTS_BANDS[partId];
  if (!band) return null;
  const seed = hashParts(`${partId}|${brand}|${model}|${index}`);
  const price = priceFrom(band, seed);
  const discount = 5 + (seed % 36);
  const mrp = Math.round(price / (1 - discount / 100) / 10) * 10;
  return { seed, price, discount, mrp };
}

export function decorProductPricing(
  categoryId: string,
  vehicleId: string,
  index: number,
): ProductPricing | null {
  const band = DECOR_BANDS[categoryId];
  if (!band) return null;
  const seed = hashDecor(`${categoryId}|${vehicleId}|${index}`);
  const price = priceFrom(band, seed);
  const discount = 5 + (seed % 41);
  const mrp = Math.round(price / (1 - discount / 100) / 10) * 10;
  return { seed, price, discount, mrp };
}

/**
 * Rebuild the price for a catalogue product id, or null when the id is not a
 * catalogue product (for example a partner listing).
 */
export function cataloguePriceFor(itemType: "parts" | "decor", productId: string): number | null {
  const parts = productId.split("|");
  try {
    if (itemType === "parts" && parts.length === 4) {
      const [partId, brand, model, indexRaw] = parts;
      const index = Number(indexRaw);
      if (!partId || !Number.isInteger(index) || index < 0) return null;
      return (
        partsProductPricing(
          partId,
          decodeURIComponent(brand ?? ""),
          decodeURIComponent(model ?? ""),
          index,
        )?.price ?? null
      );
    }
    if (itemType === "decor" && parts.length === 3) {
      const [categoryId, vehicleId, indexRaw] = parts;
      const index = Number(indexRaw);
      if (!categoryId || !Number.isInteger(index) || index < 0) return null;
      return (
        decorProductPricing(categoryId, decodeURIComponent(vehicleId ?? ""), index)?.price ?? null
      );
    }
  } catch {
    return null;
  }
  return null;
}

/** Partner listing ids are stored in public.products by the server; not catalogue ids. */
export const isPartnerListingProductId = (id: string) =>
  id.startsWith("listing:") || id.startsWith("shop-");
