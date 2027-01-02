/**
 * Exchange flow data: customer exchange requests and dealer offers.
 *
 * Two Supabase tables back this (see supabase/exchange-offers.sql):
 *   exchange_requests — old vehicle, instant quote range, AI condition notes,
 *                       walkaround video, wanted vehicle and contact.
 *   exchange_offers   — dealer offers (price + notes) on a request. The seller
 *                       chooses one; admin sees who offered what.
 *
 * Every write also goes to a device-local mirror (`mw_exchange_hub_v1`) so the
 * flow keeps working before the SQL migration is run: the seller sees offers
 * and the dealer portal sees requests on the same browser. Run the SQL for
 * cross-device visibility.
 */
import {
  cloudOwnerId,
  replicaRead,
  replicaWrite,
  startCloudSync,
} from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import type { BuyCategoryId } from "@/lib/buy-catalog";
import { resolveVehicleVideoDraft, type VehicleVideoDraft } from "@/lib/vehicle-video";
import { staffClient } from "@/lib/staff-auth";

export const EXCHANGE_SETUP_HINT =
  "Dealer offers are not shared across devices yet — run supabase/exchange-offers.sql in the Supabase SQL editor to store exchange requests and offers. This device still keeps the request.";

export type ExchangeRequestStatus = "Open" | "Offer Accepted" | "Confirmed" | "Closed";
export type ExchangeOfferStatus = "Submitted" | "Chosen" | "Not Chosen";

export type ExchangeRequest = {
  id: string;
  category: string;
  categoryLabel: string;
  brand: string;
  model: string;
  year: number;
  km: number;
  fuel: string;
  transmission: string;
  condition: string;
  oldVehicle: string;
  valuationLow: number;
  valuationHigh: number;
  valuationNotes: string[];
  photoUrls: string[];
  photoNotes: string[];
  videoUrl: string;
  videoSummary: string;
  videoHighlights: string[];
  videoAiStatus: string;
  newVehicleId: string;
  newVehicleName: string;
  newVehiclePrice: number;
  difference: number;
  name: string;
  mobile: string;
  city: string;
  status: ExchangeRequestStatus;
  chosenOfferId: string;
  createdAt: string;
  updatedAt: string;
};

export type ExchangeOffer = {
  id: string;
  requestId: string;
  dealerId: string;
  dealerName: string;
  showroom: string;
  dealerEmail: string;
  price: number;
  notes: string;
  status: ExchangeOfferStatus;
  createdAt: string;
  updatedAt: string;
};

type Hub = { requests: ExchangeRequest[]; offers: ExchangeOffer[] };

const LOCAL_KEY = "mw_exchange_hub_v1";
const MY_KEY = "mw_exchange_my_requests";

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const arr = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const newId = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `ex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const isMissingTable = (error: { code?: string; message?: string } | null): boolean => {
  if (!error) return false;
  if (["42P01", "42703", "PGRST205", "PGRST204"].includes(error.code ?? "")) return true;
  return /does not exist|could not find the table|schema cache/i.test(error.message ?? "");
};

/* ------------------------------------------------------------ local mirror */

function readLocal(): Hub {
  const raw = replicaRead<unknown>(LOCAL_KEY, null);
  if (!raw || typeof raw !== "object") return { requests: [], offers: [] };
  const data = raw as Partial<Hub>;
  return {
    requests: Array.isArray(data.requests) ? data.requests : [],
    offers: Array.isArray(data.offers) ? data.offers : [],
  };
}

function writeLocal(hub: Hub): void {
  replicaWrite(LOCAL_KEY, {
    requests: hub.requests.slice(-200),
    offers: hub.offers.slice(-1000),
  });
}

/** Ids submitted from this device, so the seller can find the offer list again. */
export function myExchangeRequestIds(): string[] {
  try {
    const raw = window.localStorage.getItem(MY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function rememberMyRequest(id: string): void {
  try {
    const ids = myExchangeRequestIds().filter((item) => item !== id);
    window.localStorage.setItem(MY_KEY, JSON.stringify([id, ...ids].slice(0, 20)));
  } catch {
    /* storage blocked — the done screen still shows the offers */
  }
}

/* --------------------------------------------------------------- row mappers */

const rowToRequest = (row: Record<string, unknown>): ExchangeRequest => {
  const status = str(row["status"]);
  return {
    id: str(row["id"]),
    category: str(row["category"]),
    categoryLabel: str(row["category_label"]),
    brand: str(row["brand"]),
    model: str(row["model"]),
    year: num(row["year"]),
    km: num(row["km"]),
    fuel: str(row["fuel"]),
    transmission: str(row["transmission"]),
    condition: str(row["condition"]) || "Good",
    oldVehicle: str(row["old_vehicle"]),
    valuationLow: num(row["valuation_low"]),
    valuationHigh: num(row["valuation_high"]),
    valuationNotes: arr(row["valuation_notes"]),
    photoUrls: arr(row["photo_urls"]),
    photoNotes: arr(row["photo_notes"]),
    videoUrl: str(row["video_url"]),
    videoSummary: str(row["video_summary"]),
    videoHighlights: arr(row["video_highlights"]),
    videoAiStatus: str(row["video_ai_status"]),
    newVehicleId: str(row["new_vehicle_id"]),
    newVehicleName: str(row["new_vehicle_name"]),
    newVehiclePrice: num(row["new_vehicle_price"]),
    difference: num(row["difference"]),
    name: str(row["name"]),
    mobile: str(row["mobile"]),
    city: str(row["city"]),
    status:
      status === "Offer Accepted" || status === "Confirmed" || status === "Closed" ? status : "Open",
    chosenOfferId: str(row["chosen_offer_id"]),
    createdAt: str(row["created_at"]) || new Date().toISOString(),
    updatedAt: str(row["updated_at"]) || str(row["created_at"]) || new Date().toISOString(),
  };
};

const rowToOffer = (row: Record<string, unknown>): ExchangeOffer => {
  const status = str(row["status"]);
  return {
    id: str(row["id"]),
    requestId: str(row["request_id"]),
    dealerId: str(row["dealer_id"]),
    dealerName: str(row["dealer_name"]),
    showroom: str(row["showroom"]),
    dealerEmail: str(row["dealer_email"]),
    price: num(row["price"]),
    notes: str(row["notes"]),
    status: status === "Chosen" || status === "Not Chosen" ? status : "Submitted",
    createdAt: str(row["created_at"]) || new Date().toISOString(),
    updatedAt: str(row["updated_at"]) || str(row["created_at"]) || new Date().toISOString(),
  };
};

const requestToRow = (request: ExchangeRequest): Record<string, unknown> => ({
  id: request.id,
  category: request.category,
  category_label: request.categoryLabel,
  brand: request.brand,
  model: request.model,
  year: Math.round(request.year),
  km: Math.round(request.km),
  fuel: request.fuel,
  transmission: request.transmission,
  condition: request.condition,
  old_vehicle: request.oldVehicle,
  valuation_low: Math.round(request.valuationLow),
  valuation_high: Math.round(request.valuationHigh),
  valuation_notes: request.valuationNotes,
  photo_urls: request.photoUrls,
  photo_notes: request.photoNotes,
  video_url: request.videoUrl,
  video_summary: request.videoSummary,
  video_highlights: request.videoHighlights,
  video_ai_status: request.videoAiStatus,
  new_vehicle_id: request.newVehicleId,
  new_vehicle_name: request.newVehicleName,
  new_vehicle_price: Math.round(request.newVehiclePrice),
  difference: Math.round(request.difference),
  name: request.name,
  mobile: request.mobile,
  city: request.city,
  status: request.status,
  chosen_offer_id: request.chosenOfferId,
  created_at: request.createdAt,
  updated_at: request.updatedAt,
});

const offerToRow = (offer: ExchangeOffer): Record<string, unknown> => ({
  id: offer.id,
  request_id: offer.requestId,
  dealer_id: offer.dealerId,
  dealer_name: offer.dealerName,
  showroom: offer.showroom,
  dealer_email: offer.dealerEmail,
  price: Math.round(offer.price),
  notes: offer.notes,
  status: offer.status,
  created_at: offer.createdAt,
  updated_at: offer.updatedAt,
});

/* ------------------------------------------------------------------ reads */

const mergeById = <T extends { id: string }>(local: T[], cloud: T[]): T[] => {
  const map = new Map(local.map((item) => [item.id, item]));
  for (const item of cloud) map.set(item.id, item);
  return [...map.values()];
};

export type ExchangeHub = {
  requests: ExchangeRequest[];
  offers: ExchangeOffer[];
  /** True when the exchange tables are not in the database yet. */
  missing: boolean;
};

/** Local + cloud requests and offers, merged. Never throws. */
export async function loadExchangeHub(): Promise<ExchangeHub> {
  const local = readLocal();
  let cloudRequests: ExchangeRequest[] = [];
  let cloudOffers: ExchangeOffer[] = [];
  let missing = false;

  const client = supabaseClient();
  if (client) {
    try {
      const [requestsResult, offersResult] = await Promise.all([
        client.from("exchange_requests").select("*").order("created_at", { ascending: false }).limit(200),
        client.from("exchange_offers").select("*").order("created_at", { ascending: false }).limit(1000),
      ]);
      if (requestsResult.error && isMissingTable(requestsResult.error)) missing = true;
      else if (!requestsResult.error && Array.isArray(requestsResult.data)) {
        cloudRequests = (requestsResult.data as Record<string, unknown>[]).map(rowToRequest);
      }
      if (offersResult.error && isMissingTable(offersResult.error)) missing = true;
      else if (!offersResult.error && Array.isArray(offersResult.data)) {
        cloudOffers = (offersResult.data as Record<string, unknown>[]).map(rowToOffer);
      }
    } catch {
      /* offline — local mirror still answers */
    }
  }

  const requests = mergeById(local.requests, cloudRequests).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1,
  );
  const offers = mergeById(local.offers, cloudOffers).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1,
  );

  if (cloudRequests.length || cloudOffers.length) {
    writeLocal({ requests, offers });
  }
  return { requests, offers, missing };
}

/** Requests submitted from this device, newest first (with the full hub). */
export async function loadMyExchangeHub(): Promise<ExchangeHub & { mine: ExchangeRequest[] }> {
  const hub = await loadExchangeHub();
  const ids = new Set(myExchangeRequestIds());
  return { ...hub, mine: hub.requests.filter((request) => ids.has(request.id)) };
}

/* ---------------------------------------------------------------- uploads */

const PHOTO_BUCKET = "vehicle-photos";
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

async function uploadExchangePhoto(file: File): Promise<string | null> {
  if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) return null;
  const { uploadBytesProblem } = await import("@/lib/upload-check");
  if (await uploadBytesProblem(file)) return null;
  const client = supabaseClient();
  if (!client) return null;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
  const path = `exchange-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${/^[a-z0-9]{2,5}$/.test(ext) ? ext : "jpg"}`;
  try {
    const { error } = await client.storage.from(PHOTO_BUCKET).upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });
    if (error) return null;
    return client.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    return null;
  }
}

/* ----------------------------------------------------------------- writes */

export type ExchangeSubmitInput = {
  category: BuyCategoryId;
  categoryLabel: string;
  brand: string;
  model: string;
  year: number;
  km: number;
  fuel: string;
  transmission: string;
  condition: string;
  valuation: { low: number; high: number; notes: string[] };
  photoFiles: File[];
  photoNotes: string[];
  video: VehicleVideoDraft | undefined;
  newVehicleId: string;
  newVehicleName: string;
  newVehiclePrice: number;
  difference: number;
  name: string;
  mobile: string;
  city: string;
};

export type ExchangeSubmitResult =
  | { ok: true; request: ExchangeRequest; photoWarning: string; cloudWarning: string }
  | { ok: false; error: string };

/** Save one exchange request: photos + video, local mirror, then Supabase. */
export async function submitExchangeRequest(
  input: ExchangeSubmitInput,
): Promise<ExchangeSubmitResult> {
  const vehicleName = [input.year, input.brand, input.model].filter(Boolean).join(" ").trim();

  let videoUrl = "";
  let videoSummary = "";
  let videoHighlights: string[] = [];
  let videoAiStatus = "";
  if (input.video && (input.video.file || (input.video.link ?? "").trim())) {
    const resolved = await resolveVehicleVideoDraft(input.video, {
      title: vehicleName,
      brand: input.brand,
      model: input.model,
      year: Math.round(input.year),
      fuel: input.fuel,
      km: Math.round(Math.max(0, input.km)),
      city: input.city,
      description: `${input.condition} condition · Instant exchange quote ${input.valuation.low}-${input.valuation.high}`,
    });
    if (!resolved.ok) return { ok: false, error: resolved.error };
    if (resolved.url) {
      videoUrl = resolved.url;
      videoSummary = resolved.summary ?? "";
      videoHighlights = resolved.highlights ?? [];
      videoAiStatus = resolved.aiStatus || "done";
    }
  }

  const photoUrls: string[] = [];
  let photoFailed = 0;
  for (const file of input.photoFiles.slice(0, 10)) {
    const url = await uploadExchangePhoto(file);
    if (url) photoUrls.push(url);
    else photoFailed += 1;
  }

  const now = new Date().toISOString();
  const request: ExchangeRequest = {
    id: newId(),
    category: input.category,
    categoryLabel: input.categoryLabel,
    brand: input.brand.trim().slice(0, 80),
    model: input.model.trim().slice(0, 80),
    year: Math.round(input.year),
    km: Math.round(Math.max(0, input.km)),
    fuel: input.fuel,
    transmission: input.transmission,
    condition: input.condition,
    oldVehicle: vehicleName.slice(0, 120),
    valuationLow: Math.round(input.valuation.low),
    valuationHigh: Math.round(input.valuation.high),
    valuationNotes: input.valuation.notes.slice(0, 8),
    photoUrls,
    photoNotes: input.photoNotes.slice(0, 8),
    videoUrl,
    videoSummary,
    videoHighlights,
    videoAiStatus,
    newVehicleId: input.newVehicleId,
    newVehicleName: input.newVehicleName.slice(0, 140),
    newVehiclePrice: Math.round(input.newVehiclePrice),
    difference: Math.round(input.difference),
    name: input.name.trim().slice(0, 80),
    mobile: input.mobile.trim().slice(0, 20),
    city: input.city.trim().slice(0, 80),
    status: "Open",
    chosenOfferId: "",
    createdAt: now,
    updatedAt: now,
  };

  const hub = readLocal();
  writeLocal({
    requests: [request, ...hub.requests.filter((item) => item.id !== request.id)],
    offers: hub.offers,
  });
  rememberMyRequest(request.id);

  let cloudWarning = "";
  const client = supabaseClient();
  if (!client) {
    cloudWarning = EXCHANGE_SETUP_HINT;
  } else {
    try {
      await startCloudSync();
      const owner = cloudOwnerId();
      const { error } = await client
        .from("exchange_requests")
        .insert({ ...requestToRow(request), ...(owner ? { owner_id: owner } : {}) });
      if (error) {
        cloudWarning = isMissingTable(error)
          ? EXCHANGE_SETUP_HINT
          : `${describeSupabaseError(error)} — the request is saved on this device only.`;
      }
    } catch (e) {
      cloudWarning =
        e instanceof Error && e.message
          ? `${e.message} — the request is saved on this device only.`
          : EXCHANGE_SETUP_HINT;
    }
  }

  const photoWarning =
    photoFailed > 0
      ? `${photoFailed} photo${photoFailed === 1 ? "" : "s"} could not be uploaded; the request is saved without ${photoFailed === 1 ? "it" : "them"}.`
      : "";

  return { ok: true, request, photoWarning, cloudWarning };
}

export type OfferInput = {
  requestId: string;
  dealerId: string;
  dealerName: string;
  showroom: string;
  dealerEmail: string;
  price: number;
  notes: string;
};

export type OfferResult =
  | { ok: true; offer: ExchangeOffer; cloudWarning: string }
  | { ok: false; error: string };

/** Dealer submits (or updates) an offer on an exchange request. */
export async function submitExchangeOffer(input: OfferInput): Promise<OfferResult> {
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: "Enter an offer price in rupees (greater than zero)." };
  }
  if (!input.requestId) return { ok: false, error: "That exchange request is not available." };
  if (!input.dealerId) return { ok: false, error: "Sign in as a dealer to send an offer." };

  const now = new Date().toISOString();
  const hub = readLocal();
  const existing = hub.offers.find(
    (offer) => offer.requestId === input.requestId && offer.dealerId === input.dealerId,
  );
  const offer: ExchangeOffer = {
    id: existing?.id ?? newId(),
    requestId: input.requestId,
    dealerId: input.dealerId.slice(0, 80),
    dealerName: input.dealerName.trim().slice(0, 80),
    showroom: input.showroom.trim().slice(0, 100),
    dealerEmail: input.dealerEmail.trim().slice(0, 120),
    price: Math.round(price),
    notes: input.notes.trim().slice(0, 500),
    status: "Submitted",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  writeLocal({
    requests: hub.requests,
    offers: [...hub.offers.filter((item) => item.id !== offer.id), offer],
  });

  let cloudWarning = "";
  const client = supabaseClient();
  if (!client) {
    cloudWarning = EXCHANGE_SETUP_HINT;
  } else {
    try {
      await startCloudSync();
      const owner = cloudOwnerId();
      const { error } = existing
        ? await client.from("exchange_offers").update(offerToRow(offer)).eq("id", offer.id)
        : await client
            .from("exchange_offers")
            .insert({ ...offerToRow(offer), ...(owner ? { owner_id: owner } : {}) });
      if (error) {
        cloudWarning = isMissingTable(error)
          ? EXCHANGE_SETUP_HINT
          : `${describeSupabaseError(error)} — the offer is saved on this device only.`;
      }
    } catch (e) {
      cloudWarning = e instanceof Error && e.message ? e.message : EXCHANGE_SETUP_HINT;
    }
  }

  return { ok: true, offer, cloudWarning };
}

/** Seller picks the best dealer offer. */
export async function chooseExchangeOffer(
  requestId: string,
  offerId: string,
): Promise<{ ok: boolean; error?: string }> {
  const hub = readLocal();
  const target = hub.offers.find((offer) => offer.id === offerId && offer.requestId === requestId);
  if (!target) return { ok: false, error: "That offer is no longer available." };

  const now = new Date().toISOString();
  const nextRequest: ExchangeRequest = {
    ...(hub.requests.find((request) => request.id === requestId) ?? {
      id: requestId,
      category: "",
      categoryLabel: "",
      brand: "",
      model: "",
      year: 0,
      km: 0,
      fuel: "",
      transmission: "",
      condition: "",
      oldVehicle: "",
      valuationLow: 0,
      valuationHigh: 0,
      valuationNotes: [],
      photoUrls: [],
      photoNotes: [],
      videoUrl: "",
      videoSummary: "",
      videoHighlights: [],
      videoAiStatus: "",
      newVehicleId: "",
      newVehicleName: "",
      newVehiclePrice: 0,
      difference: 0,
      name: "",
      mobile: "",
      city: "",
      status: "Open",
      chosenOfferId: "",
      createdAt: now,
      updatedAt: now,
    }),
    status: "Offer Accepted",
    chosenOfferId: offerId,
    updatedAt: now,
  };
  const nextOffers = hub.offers.map((offer) =>
    offer.requestId === requestId
      ? {
          ...offer,
          status: (offer.id === offerId ? "Chosen" : "Not Chosen") as ExchangeOfferStatus,
          updatedAt: now,
        }
      : offer,
  );
  writeLocal({
    requests: [nextRequest, ...hub.requests.filter((item) => item.id !== requestId)],
    offers: nextOffers,
  });

  const client = supabaseClient();
  if (client) {
    try {
      await client
        .from("exchange_requests")
        .update({ status: "Offer Accepted", chosen_offer_id: offerId, updated_at: now })
        .eq("id", requestId);
      await client
        .from("exchange_offers")
        .update({ status: "Not Chosen", updated_at: now })
        .eq("request_id", requestId);
      await client
        .from("exchange_offers")
        .update({ status: "Chosen", updated_at: now })
        .eq("id", offerId);
    } catch {
      /* local mirror already holds the choice */
    }
  }
  return { ok: true };
}

/** Admin decision on an exchange request (Approved → Confirmed, Rejected → Closed). */
export async function setExchangeRequestStatus(
  requestId: string,
  status: ExchangeRequestStatus,
): Promise<{ ok: boolean; error?: string }> {
  const hub = readLocal();
  const request = hub.requests.find((item) => item.id === requestId);
  const now = new Date().toISOString();
  if (request) {
    writeLocal({
      requests: hub.requests.map((item) =>
        item.id === requestId ? { ...item, status, updatedAt: now } : item,
      ),
      offers: hub.offers,
    });
  }
  // Admin updates run with the staff session when one exists (is_staff() RLS);
  // otherwise the request owner's visitor session is used.
  let client = supabaseClient();
  const staff = staffClient();
  if (staff) {
    try {
      const { data } = await staff.auth.getSession();
      if (data.session) client = staff;
    } catch {
      /* fall back to the visitor client */
    }
  }
  if (client) {
    try {
      const { error } = await client
        .from("exchange_requests")
        .update({ status, updated_at: now })
        .eq("id", requestId);
      if (error && !isMissingTable(error)) {
        return { ok: false, error: describeSupabaseError(error) };
      }
    } catch {
      /* saved locally only */
    }
  }
  return { ok: true };
}
