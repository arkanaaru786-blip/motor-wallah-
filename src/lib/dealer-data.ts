/**
 * Dealer portal data: this dealer's vehicles, leads and offers.
 *
 * Every read here takes the dealer and filters on BOTH `dealerId` and the
 * dealer's category. That is the hard boundary the product asks for — a Cars
 * dealer cannot see a Bike listing even by hand-crafting a URL or editing local
 * storage, because a row with a different category is never returned.
 *
 * Writes run through `ownRow`, so a dealer can only edit or delete a vehicle
 * they own and that belongs to their category.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import {
  dealerBrands,
  getDealerCategory,
  isValidDealerVehicle,
  type DealerCategoryId,
} from "@/lib/dealer-categories";
export type DealerScope = { dealerId: string; category: DealerCategoryId };

const KEY = "mw_dealer_portal_v1";

export const VEHICLE_STATUSES = ["Pending", "Active", "Sold"] as const;
export type VehicleStatus = (typeof VEHICLE_STATUSES)[number];

export const OFFER_STATUSES = ["Pending", "Accepted", "Rejected", "Counter Offer"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export type DealerVehicle = {
  id: string;
  dealerId: string;
  category: DealerCategoryId;
  brand: string;
  model: string;
  name: string;
  year: number;
  /** Asking price in whole rupees. */
  price: number;
  km: number;
  fuel: string;
  views: number;
  leads: number;
  status: VehicleStatus;
  createdAt: string;
  /** Approval queue row id, so the portal can update this listing's video. */
  approvalId?: string;
  /** Walkaround video (URL + AI summary) for this listing. */
  videoUrl?: string;
  videoSummary?: string;
  videoHighlights?: string[];
  videoAiStatus?: string;
  videoVerified?: boolean;
};

export type DealerLead = {
  id: string;
  dealerId: string;
  category: DealerCategoryId;
  customer: string;
  mobile: string;
  vehicleName: string;
  location: string;
  /** ISO timestamp the enquiry arrived. */
  date: string;
  source: "Enquiry" | "Call" | "Chat" | "Test drive";
  status: "New" | "Contacted" | "Closed";
};

export type DealerOffer = {
  id: string;
  dealerId: string;
  category: DealerCategoryId;
  customer: string;
  mobile: string;
  vehicleName: string;
  /** Customer's offer, whole rupees. */
  amount: number;
  /** Dealer's asking price when the offer arrived, whole rupees. */
  askingPrice: number;
  message: string;
  status: OfferStatus;
  /** Dealer's counter figure, set when they "Send counter offer". */
  counterAmount: number | null;
  createdAt: string;
  updatedAt: string;
};

type Database = {
  vehicles: DealerVehicle[];
  leads: DealerLead[];
  offers: DealerOffer[];
};

const EMPTY: Database = { vehicles: [], leads: [], offers: [] };

/**
 * Ids the retired demo seed wrote: `<dealerId>-V1`, `<dealerId>-L1`, `<dealerId>-O1`.
 * Listings a dealer adds for real carry a base36 timestamp suffix (lower case),
 * so no genuine row can match this shape.
 */
const DEMO_ROW_ID = /-[VLO]\d+$/;

const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

const isDemoRow = (row: unknown) => {
  const id = (row as { id?: unknown } | null)?.id;
  return typeof id === "string" && DEMO_ROW_ID.test(id);
};

function read(): Database {
  const raw = replicaRead<unknown>(KEY, null);
  if (!raw || typeof raw !== "object") return { ...EMPTY };
  const data = raw as Partial<Database>;
  const storedVehicles = listOf<DealerVehicle>(data.vehicles);
  const storedLeads = listOf<DealerLead>(data.leads);
  const storedOffers = listOf<DealerOffer>(data.offers);
  const vehicles = storedVehicles.filter((row) => !isDemoRow(row));
  const leads = storedLeads.filter((row) => !isDemoRow(row));
  const offers = storedOffers.filter((row) => !isDemoRow(row));

  // Demo rows are purged on read, then written back so a browser that seeded
  // them before this change (or a cloud copy holding them) is cleaned for good.
  if (
    vehicles.length !== storedVehicles.length ||
    leads.length !== storedLeads.length ||
    offers.length !== storedOffers.length
  ) {
    write({ vehicles, leads, offers });
  }

  return { vehicles, leads, offers };
}

function write(next: Database): boolean {
  return replicaWrite(KEY, next);
}

/* ------------------------------------------------------------------ reads */

export type DealerBook = {
  category: DealerCategoryId;
  vehicles: DealerVehicle[];
  leads: DealerLead[];
  offers: DealerOffer[];
};

/** Everything this dealer is allowed to see, category-locked. */
export function dealerBook(dealer: DealerScope): DealerBook {
  const data = read();
  const owned = (row: { dealerId: string; category: DealerCategoryId }) =>
    row.dealerId === dealer.dealerId && row.category === dealer.category;
  return {
    category: dealer.category,
    vehicles: data.vehicles.filter(owned).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    leads: data.leads.filter(owned).sort((a, b) => (a.date < b.date ? 1 : -1)),
    offers: data.offers.filter(owned).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
  };
}

export type DealerKpis = {
  listed: number;
  active: number;
  views: number;
  leads: number;
  offers: number;
  inventoryValue: number;
  categoryLabel: string;
};

export function dealerKpis(dealer: DealerScope, book: DealerBook): DealerKpis {
  const listed = book.vehicles.filter((vehicle) => vehicle.status !== "Sold");
  return {
    listed: listed.length,
    active: book.vehicles.filter((vehicle) => vehicle.status === "Active").length,
    views: book.vehicles.reduce((total, vehicle) => total + vehicle.views, 0),
    leads: book.leads.length,
    offers: book.offers.length,
    inventoryValue: listed.reduce((total, vehicle) => total + vehicle.price, 0),
    categoryLabel: getDealerCategory(dealer.category).label,
  };
}

/* ----------------------------------------------------------------- writes */

/**
 * Walkaround video as it travels through the dealer form:
 *   file / link   — a new choice, uploaded and analysed on save
 *   url           — the already-saved URL (kept when nothing new is chosen)
 *   videoUrl etc. — resolved values stored on the listing
 */
export type VehicleVideoInput = {
  file?: File | null | undefined;
  link?: string | undefined;
  url?: string | undefined;
  videoUrl?: string | undefined;
  videoSummary?: string | undefined;
  videoHighlights?: string[] | undefined;
  videoAiStatus?: string | undefined;
};

export type VehicleInput = {
  brand: string;
  model: string;
  year: number;
  price: number;
  km: number;
  fuel: string;
  status: VehicleStatus;
  /** Resolved walkaround video. Undefined keeps the saved one on edit. */
  video?: VehicleVideoInput | undefined;
};

const videoFields = (video: VehicleVideoInput | undefined) =>
  video && (video.videoUrl ?? "").trim()
    ? {
        videoUrl: (video.videoUrl ?? "").trim(),
        videoSummary: video.videoSummary ?? "",
        videoHighlights: video.videoHighlights ?? [],
        videoAiStatus: video.videoAiStatus || "done",
      }
    : {};

export type WriteResult<T> = { ok: true; value: T } | { ok: false; error: string };

function ownVehicle(dealer: DealerScope, id: string): DealerVehicle | null {
  const data = read();
  const vehicle = data.vehicles.find((item) => item.id === id);
  if (!vehicle) return null;
  if (vehicle.dealerId !== dealer.dealerId) return null;
  if (vehicle.category !== dealer.category) return null;
  return vehicle;
}

export function addVehicle(dealer: DealerScope, input: VehicleInput): WriteResult<DealerVehicle> {
  const category = dealer.category;
  if (!dealerBrands(category).includes(input.brand)) {
    return { ok: false, error: "That brand does not belong to your category." };
  }
  if (!isValidDealerVehicle(category, input.brand, input.model)) {
    return { ok: false, error: "That model does not belong to your category." };
  }
  if (!Number.isFinite(input.price) || input.price <= 0) {
    return { ok: false, error: "Enter an asking price greater than zero." };
  }
  if (!Number.isFinite(input.year) || input.year < 1990 || input.year > 2026) {
    return { ok: false, error: "Enter a year between 1990 and 2026." };
  }
  if (!Number.isFinite(input.km) || input.km < 0) {
    return { ok: false, error: "Enter the kilometres driven." };
  }
  if (!VEHICLE_STATUSES.includes(input.status)) {
    return { ok: false, error: "Choose a listing status." };
  }

  const data = read();
  const vehicle: DealerVehicle = {
    id: `${dealer.dealerId}-${Date.now().toString(36)}`,
    dealerId: dealer.dealerId,
    category,
    brand: input.brand,
    model: input.model,
    name: `${input.brand} ${input.model}`,
    year: Math.round(input.year),
    price: Math.round(input.price),
    km: Math.round(input.km),
    fuel: input.fuel,
    views: 0,
    leads: 0,
    status: input.status,
    createdAt: new Date().toISOString(),
    ...videoFields(input.video),
  };
  if (!write({ ...data, vehicles: [...data.vehicles, vehicle] })) {
    return { ok: false, error: "Storage is blocked, so the listing was not saved." };
  }
  return { ok: true, value: vehicle };
}

export function updateVehicle(
  dealer: DealerScope,
  id: string,
  input: VehicleInput,
): WriteResult<DealerVehicle> {
  const current = ownVehicle(dealer, id);
  if (!current) return { ok: false, error: "That listing is not in your inventory." };
  if (!isValidDealerVehicle(dealer.category, input.brand, input.model)) {
    return { ok: false, error: "That model does not belong to your category." };
  }
  if (!Number.isFinite(input.price) || input.price <= 0) {
    return { ok: false, error: "Enter an asking price greater than zero." };
  }
  if (!VEHICLE_STATUSES.includes(input.status)) {
    return { ok: false, error: "Choose a listing status." };
  }

  const data = read();
  const next: DealerVehicle = {
    ...current,
    brand: input.brand,
    model: input.model,
    name: `${input.brand} ${input.model}`,
    year: Math.round(input.year),
    price: Math.round(input.price),
    km: Math.round(input.km),
    fuel: input.fuel,
    status: input.status,
    ...(input.video && (input.video.videoUrl ?? "").trim()
      ? { ...videoFields(input.video), videoVerified: false }
      : {}),
  };
  if (!write({ ...data, vehicles: data.vehicles.map((item) => (item.id === id ? next : item)) })) {
    return { ok: false, error: "Storage is blocked, so the change was not saved." };
  }
  return { ok: true, value: next };
}

/** Remember which approval-queue row belongs to a dealer listing. */
export function attachApprovalId(
  dealer: DealerScope,
  id: string,
  approvalId: string | null,
): void {
  if (!approvalId) return;
  const current = ownVehicle(dealer, id);
  if (!current) return;
  const data = read();
  write({
    ...data,
    vehicles: data.vehicles.map((item) => (item.id === id ? { ...item, approvalId } : item)),
  });
}

/** Dealer portal "Add Video": save or replace the listing's walkaround video. */
export function setVehicleVideo(
  dealer: DealerScope,
  id: string,
  video: VehicleVideoInput,
): WriteResult<DealerVehicle> {
  const current = ownVehicle(dealer, id);
  if (!current) return { ok: false, error: "That listing is not in your inventory." };
  if (!(video.videoUrl ?? "").trim()) return { ok: false, error: "Add a video file or link first." };
  const data = read();
  const next: DealerVehicle = {
    ...current,
    ...videoFields(video),
    videoVerified: false,
  };
  if (!write({ ...data, vehicles: data.vehicles.map((item) => (item.id === id ? next : item)) })) {
    return { ok: false, error: "Storage is blocked, so the video was not saved." };
  }
  return { ok: true, value: next };
}

export function deleteVehicle(dealer: DealerScope, id: string): WriteResult<string> {
  const current = ownVehicle(dealer, id);
  if (!current) return { ok: false, error: "That listing is not in your inventory." };
  const data = read();
  if (!write({ ...data, vehicles: data.vehicles.filter((item) => item.id !== id) })) {
    return { ok: false, error: "Storage is blocked, so the listing was not deleted." };
  }
  return { ok: true, value: id };
}

export function setLeadStatus(
  dealer: DealerScope,
  id: string,
  status: DealerLead["status"],
): WriteResult<DealerLead> {
  const data = read();
  const lead = data.leads.find((item) => item.id === id);
  if (!lead || lead.dealerId !== dealer.dealerId || lead.category !== dealer.category) {
    return { ok: false, error: "That lead is not in your pipeline." };
  }
  const next: DealerLead = { ...lead, status };
  write({ ...data, leads: data.leads.map((item) => (item.id === id ? next : item)) });
  return { ok: true, value: next };
}

export type OfferAction = "accept" | "reject" | "counter";

/**
 * Accept, reject or counter a customer offer.
 *
 * Accepting does NOT change the listing price — it records the customer's offer
 * as accepted so both sides have the same number in writing.
 */
export function respondToOffer(
  dealer: DealerScope,
  id: string,
  action: OfferAction,
  counterAmount?: number,
): WriteResult<DealerOffer> {
  const data = read();
  const offer = data.offers.find((item) => item.id === id);
  if (!offer || offer.dealerId !== dealer.dealerId || offer.category !== dealer.category) {
    return { ok: false, error: "That offer is not in your pipeline." };
  }

  let status: OfferStatus;
  let counter: number | null = null;
  if (action === "accept") {
    status = "Accepted";
  } else if (action === "reject") {
    status = "Rejected";
  } else {
    if (!Number.isFinite(counterAmount ?? NaN) || (counterAmount ?? 0) <= 0) {
      return { ok: false, error: "Enter the counter amount in rupees." };
    }
    status = "Counter Offer";
    counter = Math.round(counterAmount!);
  }

  const next: DealerOffer = {
    ...offer,
    status,
    counterAmount: counter,
    updatedAt: new Date().toISOString(),
  };
  if (!write({ ...data, offers: data.offers.map((item) => (item.id === id ? next : item)) })) {
    return { ok: false, error: "Storage is blocked, so the offer was not updated." };
  }
  return { ok: true, value: next };
}
