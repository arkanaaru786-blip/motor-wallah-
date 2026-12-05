import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { PART_CATEGORY_LIST } from "@/lib/parts-store";

/**
 * Quick listings — the photo-optional parts desk for vendor shops.
 *
 * Most second-hand parts vendors cannot photograph every part before they list
 * it, so a listing here needs only four things: name, price, condition and
 * category. The photo is optional; the storefront shows a generic part icon and
 * a "Photo not available" label when there is none, instead of hiding the part.
 *
 * New parts carry a stock quantity that goes down on every sale; a used part is
 * a single unique unit, so it shows "1 Available" and becomes "Sold Out" once
 * it is sold. Everything lives in the on-device replica (and the Supabase
 * `app_records` copy behind it), which is the same store the partner portals and
 * the public storefront already read.
 */

const LISTINGS_KEY = "mw_partner_listings_v1";

export type ListingCondition = "New" | "Good" | "Average";

export const LISTING_CONDITIONS: ListingCondition[] = ["New", "Good", "Average"];

/** New stock is sold by count; a used part is one unique unit. */
export const isNewCondition = (condition: ListingCondition) => condition === "New";

export type PartnerListing = {
  id: string;
  name: string;
  /** PART_CATEGORY_LIST id, e.g. "brakes". */
  categoryId: string;
  condition: ListingCondition;
  price: number;
  mrp: number | null;
  /** Data URL or remote URL. Empty when the vendor had no photo. */
  photoUrl: string;
  stock: number;
  soldOut: boolean;
  partnerId: string;
  shopName: string;
  /** Optional fitment note, e.g. "Hyundai i20 (2015-2019)". */
  fits: string;
  createdAt: string;
  updatedAt: string;
};

export type ListingInput = {
  name: string;
  categoryId: string;
  condition: ListingCondition;
  price: number;
  mrp?: number | null;
  photoUrl?: string;
  stock?: number;
  partnerId: string;
  shopName?: string;
  fits?: string;
};

export type ListingResult = { ok: true } | { ok: false; error: string };

export const MAX_LISTING_PHOTO_BYTES = 6 * 1024 * 1024;

const isListing = (value: unknown): value is PartnerListing => {
  const listing = value as PartnerListing | null;
  return Boolean(
    listing &&
    typeof listing.id === "string" &&
    typeof listing.name === "string" &&
    typeof listing.categoryId === "string" &&
    typeof listing.price === "number",
  );
};

/** Every quick listing, newest first. */
export function readPartnerListings(): PartnerListing[] {
  const raw = replicaRead<unknown>(LISTINGS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter(isListing)
    .map((listing) => ({
      ...listing,
      condition: LISTING_CONDITIONS.includes(listing.condition) ? listing.condition : "Good",
      soldOut: Boolean(listing.soldOut) || listing.stock <= 0,
      stock: Math.max(0, Math.round(listing.stock ?? 0)),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const write = (listings: PartnerListing[]): boolean =>
  replicaWrite(LISTINGS_KEY, listings.slice(0, 400));

/** Listings a shopper should see for one category + New/Used filter. */
export function visiblePartnerListings(
  listings: PartnerListing[],
  categoryId: string | undefined,
  condition: "all" | "New" | "Used",
): PartnerListing[] {
  if (!categoryId) return [];
  return listings
    .filter((listing) => listing.categoryId === categoryId)
    .filter((listing) => {
      if (condition === "all") return true;
      const used = !isNewCondition(listing.condition);
      return condition === "Used" ? used : !used;
    })
    .sort((a, b) => a.price - b.price);
}

/** "10 in stock" / "1 Available" / "Sold Out" */
export function stockLabel(listing: PartnerListing): string {
  if (listing.soldOut || listing.stock <= 0) return "Sold Out";
  if (!isNewCondition(listing.condition)) return "1 Available";
  return `${listing.stock} in stock`;
}

/** "New" / "Used · Good" / "Used · Average", as the shop tags a part. */
export function conditionLabel(listing: PartnerListing): string {
  if (isNewCondition(listing.condition)) return "New";
  return listing.condition === "Average" ? "Used · Average" : "Used · Good";
}

const conditionFor = (value: unknown): ListingCondition =>
  LISTING_CONDITIONS.includes(value as ListingCondition) ? (value as ListingCondition) : "Good";

function validate(input: ListingInput): string | null {
  const name = input.name.trim();
  if (name.length < 2) return "Enter the part name, e.g. “Swift Headlight Assembly”.";
  if (!PART_CATEGORY_LIST.some((category) => category.id === input.categoryId)) {
    return "Choose a parts category.";
  }
  if (!Number.isFinite(input.price) || input.price <= 0)
    return "Enter the selling price in rupees.";
  if (input.mrp !== null && input.mrp !== undefined && input.mrp !== 0 && input.mrp < input.price) {
    return "The MRP must be at least as large as the selling price.";
  }
  if (!Number.isFinite(input.stock ?? 0) || (input.stock ?? 0) < 0) {
    return "Enter a whole number of units in stock.";
  }
  return null;
}

/** Publish one part from a partner shop. Photo and stock are optional. */
export function addPartnerListing(input: ListingInput): ListingResult {
  const invalid = validate(input);
  if (invalid) return { ok: false, error: invalid };

  const condition = conditionFor(input.condition);
  const now = new Date().toISOString();
  const listing: PartnerListing = {
    id: `MW-LST-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`,
    name: input.name.trim().replace(/\s+/g, " ").slice(0, 120),
    categoryId: input.categoryId,
    condition,
    price: Math.round(input.price),
    mrp: input.mrp && input.mrp > 0 ? Math.round(input.mrp) : null,
    photoUrl: (input.photoUrl ?? "").trim(),
    // A used part is one unique unit, whatever the form said.
    stock: isNewCondition(condition) ? Math.max(1, Math.round(input.stock ?? 1)) : 1,
    soldOut: false,
    partnerId: input.partnerId,
    shopName: (input.shopName ?? "").trim().slice(0, 120),
    fits: (input.fits ?? "").trim().slice(0, 160),
    createdAt: now,
    updatedAt: now,
  };

  if (!write([listing, ...readPartnerListings()])) {
    return { ok: false, error: "Storage is full or blocked, so the part was not saved." };
  }
  return { ok: true };
}

export function updatePartnerListing(
  id: string,
  patch: { price?: number; stock?: number; soldOut?: boolean; photoUrl?: string },
): ListingResult {
  const listings = readPartnerListings();
  const listing = listings.find((item) => item.id === id);
  if (!listing) return { ok: false, error: "That listing no longer exists." };

  const stock = patch.stock === undefined ? listing.stock : Math.max(0, Math.round(patch.stock));
  const soldOut = patch.soldOut ?? (stock <= 0 ? true : listing.soldOut);
  const next: PartnerListing = {
    ...listing,
    stock,
    soldOut,
    price: patch.price === undefined ? listing.price : Math.round(patch.price),
    photoUrl: patch.photoUrl === undefined ? listing.photoUrl : patch.photoUrl,
    updatedAt: new Date().toISOString(),
  };

  if (!write(listings.map((item) => (item.id === id ? next : item)))) {
    return { ok: false, error: "Storage is full or blocked, so the change was not saved." };
  }
  return { ok: true };
}

export function removePartnerListing(id: string): ListingResult {
  const listings = readPartnerListings();
  if (!write(listings.filter((item) => item.id !== id))) {
    return { ok: false, error: "Storage is full or blocked, so the listing was not removed." };
  }
  return { ok: true };
}

/**
 * Move stock after a paid order: new parts lose the units sold, a used part is
 * marked Sold Out. Cart product ids are `listing:<id>`.
 */
export function consumeListingStock(lines: { productId: string; quantity: number }[]): void {
  const listings = readPartnerListings();
  let changed = false;

  const next = listings.map((listing) => {
    const sold = lines
      .filter((line) => line.productId === `listing:${listing.id}`)
      .reduce((sum, line) => sum + Math.max(0, Math.round(line.quantity)), 0);
    if (sold === 0) return listing;

    changed = true;
    const stock = Math.max(0, listing.stock - sold);
    return {
      ...listing,
      stock,
      soldOut: !isNewCondition(listing.condition) || stock <= 0,
      updatedAt: new Date().toISOString(),
    };
  });

  if (changed) write(next);
}

/* ------------------------------------------------------------------ photos */

/**
 * Shrink a vendor photo to a listing-sized JPEG data URL.
 *
 * Vendors list from a phone, often on a bad connection, and this build has no
 * storage bucket wired up — a 640 px JPEG keeps the listing itself
 * self-contained and small enough for the replica.
 */
export async function listingPhotoFromFile(
  file: File,
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  if (!file.type.startsWith("image/")) {
    return { ok: false, error: "Choose a JPG, PNG or WebP photo." };
  }
  if (file.size > MAX_LISTING_PHOTO_BYTES) {
    return { ok: false, error: "That photo is larger than 6 MB — pick a smaller one." };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return { ok: false, error: "This browser could not read that photo." };
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return { ok: true, dataUrl: canvas.toDataURL("image/jpeg", 0.72) };
  } catch {
    return { ok: false, error: "That photo could not be read — try a different file." };
  }
}

/** Opens Google Images for the part, so a vendor can reuse a catalogue photo. */
export const googleImageSearchUrl = (name: string, categoryLabel: string): string =>
  `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
    `${name} ${categoryLabel} auto part`.trim(),
  )}`;
