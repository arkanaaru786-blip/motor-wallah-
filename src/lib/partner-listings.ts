import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { BUY_CATEGORY_LIST } from "@/lib/buy-catalog";
import { PART_CATEGORY_LIST } from "@/lib/parts-store";

/**
 * Quick listings — the photo-optional parts desk for vendor shops.
 *
 * A listing is always tied to a vehicle: **Vehicle category → Brand → Part
 * category**, and it can cover several models at once (a Swift headlight also
 * fits a Dzire). Shoppers pick their vehicle (brand → model → year) and only see
 * the parts that fit it.
 *
 * Most second-hand parts vendors cannot photograph every part before they list
 * it, so a listing here needs only the essentials: name, price, condition and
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

/** The vehicle categories the parts desk sells for (Cars, Bikes, Trucks, …). */
export const VEHICLE_CATEGORIES = BUY_CATEGORY_LIST.map((category) => ({
  id: category.id,
  label: category.label,
}));

export const vehicleCategoryLabel = (id: string): string =>
  BUY_CATEGORY_LIST.find((category) => category.id === id)?.label ?? "";

export type VehicleFitment = {
  /** BuyCategoryId — "cars", "bikes", "tractors", … Empty on older listings. */
  vehicleCategoryId: string;
  brand: string;
  /** Every model this part fits, e.g. ["Swift", "Dzire"]. */
  models: string[];
  /** Model years the part suits; null means "any year". */
  yearFrom: number | null;
  yearTo: number | null;
};

export type PartnerListing = VehicleFitment & {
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
  /** Optional free-text fitment note, e.g. "Left side only". */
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
  vehicleCategoryId: string;
  brand: string;
  models: string[];
  yearFrom?: number | null;
  yearTo?: number | null;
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

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const yearOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 1950 ? Math.round(value) : null;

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
      // Listings created before vehicle fitment existed stay valid: they simply
      // match every vehicle instead of being hidden from the storefront.
      vehicleCategoryId:
        typeof listing.vehicleCategoryId === "string" ? listing.vehicleCategoryId : "",
      brand: typeof listing.brand === "string" ? listing.brand : "",
      models: stringList(listing.models),
      yearFrom: yearOrNull(listing.yearFrom),
      yearTo: yearOrNull(listing.yearTo),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const write = (listings: PartnerListing[]): boolean =>
  replicaWrite(LISTINGS_KEY, listings.slice(0, 400));

/** What the customer is shopping for, as chosen in the vehicle filter. */
export type VehicleFilter = {
  categoryId?: string | undefined;
  brand?: string | undefined;
  model?: string | undefined;
  year?: number | null | undefined;
};

export const yearRangeLabel = (listing: VehicleFitment): string => {
  if (!listing.yearFrom && !listing.yearTo) return "";
  if (listing.yearFrom && listing.yearTo && listing.yearFrom !== listing.yearTo) {
    return `${listing.yearFrom}–${listing.yearTo}`;
  }
  return String(listing.yearFrom ?? listing.yearTo);
};

/** "Cars · Maruti Suzuki · Swift, Dzire · 2018–2023" for the storefront card. */
export function listingCompatibility(listing: PartnerListing): string {
  const parts = [
    vehicleCategoryLabel(listing.vehicleCategoryId),
    listing.brand,
    listing.models.slice(0, 3).join(", ") + (listing.models.length > 3 ? " +" : ""),
    yearRangeLabel(listing),
  ].filter(Boolean);
  return parts.join(" · ");
}

/**
 * Does this part fit the shopper's vehicle?
 *
 * A listing only shows the vehicles it was filed for — that is the whole point
 * of the vehicle filter. Older listings without fitment data are still shown so
 * a vendor's existing shelf does not vanish.
 */
export function listingFitsVehicle(listing: PartnerListing, filter: VehicleFilter): boolean {
  const filedForVehicle = Boolean(
    listing.vehicleCategoryId || listing.brand || listing.models.length,
  );
  if (!filedForVehicle) return true;
  if (
    filter.categoryId &&
    listing.vehicleCategoryId &&
    listing.vehicleCategoryId !== filter.categoryId
  ) {
    return false;
  }
  if (filter.brand && listing.brand && listing.brand !== filter.brand) return false;
  if (filter.model && listing.models.length > 0 && !listing.models.includes(filter.model))
    return false;
  if (filter.year) {
    if (listing.yearFrom && filter.year < listing.yearFrom) return false;
    if (listing.yearTo && filter.year > listing.yearTo) return false;
  }
  return true;
}

/**
 * Listings a shopper should see for one part category + New/Used filter,
 * narrowed to the vehicle they selected.
 */
export function visiblePartnerListings(
  listings: PartnerListing[],
  categoryId: string | undefined,
  condition: "all" | "New" | "Used",
  vehicle?: VehicleFilter,
): PartnerListing[] {
  if (!categoryId) return [];
  return listings
    .filter((listing) => listing.categoryId === categoryId)
    .filter((listing) => {
      if (condition === "all") return true;
      const used = !isNewCondition(listing.condition);
      return condition === "Used" ? used : !used;
    })
    .filter((listing) => (vehicle ? listingFitsVehicle(listing, vehicle) : true))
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
  if (!VEHICLE_CATEGORIES.some((category) => category.id === input.vehicleCategoryId)) {
    return "Choose the vehicle category this part is for (Cars, Bikes, Trucks…).";
  }
  if (!input.brand.trim()) return "Choose the vehicle brand, e.g. Maruti Suzuki.";
  if (input.models.filter((model) => model.trim()).length === 0) {
    return "Pick at least one vehicle model this part fits.";
  }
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
  if (input.yearFrom && input.yearTo && input.yearFrom > input.yearTo) {
    return "The first model year must be earlier than the last one.";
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
    vehicleCategoryId: input.vehicleCategoryId,
    brand: input.brand.trim().slice(0, 60),
    models: input.models
      .map((model) => model.trim())
      .filter(Boolean)
      .slice(0, 24),
    yearFrom: yearOrNull(input.yearFrom ?? null),
    yearTo: yearOrNull(input.yearTo ?? null),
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
  patch: {
    price?: number;
    stock?: number;
    soldOut?: boolean;
    photoUrl?: string;
    models?: string[];
    yearFrom?: number | null;
    yearTo?: number | null;
  },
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
    models: patch.models ?? listing.models,
    yearFrom: patch.yearFrom === undefined ? listing.yearFrom : yearOrNull(patch.yearFrom),
    yearTo: patch.yearTo === undefined ? listing.yearTo : yearOrNull(patch.yearTo),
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
