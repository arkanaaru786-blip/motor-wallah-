import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import { staffClient, staffSession } from "@/lib/staff-auth";
import { isPremiumDealer } from "@/lib/dealer-premium";
import { BUY_CATEGORY_LIST, type BuyCategoryId, type BuyListing } from "@/lib/buy-catalog";
import type { DealerScope, DealerVehicle } from "@/lib/dealer-data";

/**
 * Vehicle approval queue.
 *
 * A dealer's new listing is written to `vehicle_approvals` as Pending (see
 * supabase/admin-features.sql). The control room approves or rejects it; the
 * public site can read Approved rows, which is how an approved vehicle goes
 * live without giving dealers a way to publish directly.
 */

export type ApprovalStatus = "Pending" | "Approved" | "Rejected";

export type VehicleApproval = {
  id: string;
  dealerId: string;
  dealerName: string;
  category: BuyCategoryId;
  brand: string;
  model: string;
  vehicleName: string;
  year: number;
  price: number;
  km: number;
  fuel: string;
  city: string;
  status: ApprovalStatus;
  featured: boolean;
  description: string;
  images: string[];
  /** Gearbox chosen by the seller ("" on rows saved before the wizard). */
  transmission: string;
  /** Customer's mobile, from a Sell wizard submission. */
  contactMobile: string;
  /** Who submitted the row: a customer through the wizard, or a dealer. */
  sellerType: "customer" | "dealer";
  /** Walkaround video URL (YouTube, Instagram or the vehicle-videos bucket). */
  videoUrl: string;
  /** AI summary of the video ("" when the listing has no video). */
  videoSummary: string;
  videoHighlights: string[];
  videoAiStatus: "" | "pending" | "done" | "failed";
  /** Set by Master Admin when the video is checked. */
  videoVerified: boolean;
  /** Instant AI valuation shown to the seller (0 when none was saved). */
  valuationLow: number;
  valuationHigh: number;
  valuationCondition: string;
  valuationNotes: string[];
  rejectionReason: string;
  createdAt: string;
  decidedAt: string | null;
};

export const APPROVALS_SETUP_HINT =
  "The vehicle_approvals table is not in this database yet. Run supabase/admin-features.sql in the Supabase SQL editor, then reload this page.";

/** Columns that exist before supabase/vehicle-videos.sql is run. */
const BASE_COLUMNS =
  "id, dealer_id, dealer_name, category, brand, model, vehicle_name, year, price, km, fuel, city, status, featured, description, image_urls, rejection_reason, created_at, decided_at, transmission, contact_mobile, seller_type";
const VIDEO_COLUMNS =
  ", video_url, video_summary, video_highlights, video_ai_status, video_verified";
const VALUATION_COLUMNS =
  ", valuation_low, valuation_high, valuation_condition, valuation_notes";
/** Newest column set: customer + video + valuation columns. */
const COLUMNS = BASE_COLUMNS + VIDEO_COLUMNS + VALUATION_COLUMNS;
/** Before supabase/sell-valuation.sql the valuation columns are missing. */
const VIDEO_ONLY_COLUMNS = BASE_COLUMNS + VIDEO_COLUMNS;

/** Columns that exist before supabase/sell-listings.sql is run. */
const LEGACY_COLUMNS =
  "id, dealer_id, dealer_name, category, brand, model, vehicle_name, year, price, km, fuel, city, status, featured, description, image_urls, rejection_reason, created_at, decided_at";

type Row = {
  id: string;
  dealer_id: string;
  dealer_name: string | null;
  category: string;
  brand: string;
  model: string;
  vehicle_name: string | null;
  year: number;
  price: number | string;
  km: number | null;
  fuel: string | null;
  city: string | null;
  status: string | null;
  featured: boolean | null;
  description: string | null;
  image_urls: string[] | null;
  rejection_reason: string | null;
  created_at: string;
  decided_at: string | null;
  transmission?: string | null;
  contact_mobile?: string | null;
  seller_type?: string | null;
  video_url?: string | null;
  video_summary?: string | null;
  video_highlights?: string[] | null;
  video_ai_status?: string | null;
  video_verified?: boolean | null;
  valuation_low?: number | string | null;
  valuation_high?: number | string | null;
  valuation_condition?: string | null;
  valuation_notes?: string[] | null;
};

const normalizeAiStatus = (value: string | null | undefined): "" | "pending" | "done" | "failed" =>
  value === "pending" || value === "done" || value === "failed" ? value : "";

const isBuyCategory = (value: string): value is BuyCategoryId =>
  BUY_CATEGORY_LIST.some((category) => category.id === value);

const rowToApproval = (row: Row): VehicleApproval => ({
  id: row.id,
  dealerId: row.dealer_id,
  dealerName: row.dealer_name ?? "",
  category: isBuyCategory(row.category) ? row.category : "cars",
  brand: row.brand,
  model: row.model,
  vehicleName: row.vehicle_name ?? `${row.brand} ${row.model}`,
  year: Number(row.year),
  price: Number(row.price),
  km: Number(row.km ?? 0),
  fuel: row.fuel ?? "Petrol",
  city: row.city ?? "",
  status: row.status === "Approved" || row.status === "Rejected" ? row.status : "Pending",
  featured: Boolean(row.featured),
  description: row.description ?? "",
  images: Array.isArray(row.image_urls)
    ? row.image_urls.filter((url) => typeof url === "string" && url.trim().length > 0)
    : [],
  rejectionReason: row.rejection_reason ?? "",
  transmission: row.transmission ?? "",
  contactMobile: row.contact_mobile ?? "",
  sellerType: row.seller_type === "customer" ? "customer" : "dealer",
  videoUrl: (row.video_url ?? "").trim(),
  videoSummary: (row.video_summary ?? "").trim(),
  videoHighlights: Array.isArray(row.video_highlights)
    ? row.video_highlights
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
        .slice(0, 8)
    : [],
  videoAiStatus: normalizeAiStatus(row.video_ai_status),
  videoVerified: Boolean(row.video_verified),
  valuationLow: Number(row.valuation_low ?? 0) || 0,
  valuationHigh: Number(row.valuation_high ?? 0) || 0,
  valuationCondition: (row.valuation_condition ?? "").trim(),
  valuationNotes: Array.isArray(row.valuation_notes)
    ? row.valuation_notes
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
        .slice(0, 8)
    : [],
  createdAt: row.created_at,
  decidedAt: row.decided_at,
});

const isMissingTable = (error: { code?: string; message?: string } | null): boolean =>
  Boolean(error) &&
  (error?.code === "42P01" ||
    error?.code === "42703" ||
    error?.code === "PGRST202" ||
    error?.code === "PGRST204" ||
    error?.code === "PGRST205" ||
    /does not exist|column .* does not exist|could not find the table|could not find the function|schema cache/i.test(
      error?.message ?? "",
    ));

/**
 * Submit a dealer's new vehicle for review. Fire-and-forget: the portal's own
 * inventory is saved first, and a missing queue must not break that save.
 */
export async function submitVehicleForApproval(
  dealer: DealerScope & { dealerName?: string },
  vehicle: DealerVehicle,
): Promise<string | null> {
  const client = supabaseClient();
  if (!client) return null;

  // The row id is generated here so the dealer portal can later update this
  // listing's video through set_vehicle_video (anon insert cannot select back).
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}-4000-8000-${Math.random()
          .toString(16)
          .slice(2, 14)}`;

  const base = {
    id,
    dealer_id: dealer.dealerId,
    dealer_name: dealer.dealerName ?? "",
    category: vehicle.category,
    brand: vehicle.brand,
    model: vehicle.model,
    vehicle_name: vehicle.name,
    year: vehicle.year,
    price: vehicle.price,
    km: vehicle.km,
    fuel: vehicle.fuel,
    city: "",
  };
  const withVideo = vehicle.videoUrl
    ? {
        ...base,
        video_url: vehicle.videoUrl,
        video_summary: vehicle.videoSummary ?? "",
        video_highlights: vehicle.videoHighlights ?? [],
        video_ai_status: vehicle.videoAiStatus || "done",
      }
    : base;

  try {
    const first = await client.from("vehicle_approvals").insert(withVideo);
    if (!first.error) return id;
    // Before supabase/vehicle-videos.sql the video columns are missing: keep
    // the listing in the queue without the video instead of losing it.
    if (vehicle.videoUrl && isMissingTable(first.error)) {
      const retry = await client.from("vehicle_approvals").insert(base);
      return retry.error ? null : id;
    }
    return null;
  } catch {
    /* the approval queue is unavailable; the dealer's own record is kept */
    return null;
  }
}

export async function loadApprovals(): Promise<{
  approvals: VehicleApproval[];
  missing: boolean;
  error: string | null;
}> {
  const client = staffClient();
  if (!client) return { approvals: [], missing: false, error: "The database is not configured." };
  await staffSession();

  const full = await client
    .from("vehicle_approvals")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(300);

  let data: Row[] | null = (full.data ?? null) as unknown as Row[] | null;
  let error = full.error;

  // Fall back one migration at a time: no valuation columns, then no video
  // columns, then no customer columns.
  if (error && isMissingTable(error)) {
    const videoOnly = await client
      .from("vehicle_approvals")
      .select(VIDEO_ONLY_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(300);
    data = (videoOnly.data ?? null) as unknown as Row[] | null;
    error = videoOnly.error;
  }
  if (error && isMissingTable(error)) {
    const base = await client
      .from("vehicle_approvals")
      .select(BASE_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(300);
    data = (base.data ?? null) as unknown as Row[] | null;
    error = base.error;
  }
  if (error && isMissingTable(error)) {
    const legacy = await client
      .from("vehicle_approvals")
      .select(LEGACY_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(300);
    data = (legacy.data ?? null) as unknown as Row[] | null;
    error = legacy.error;
  }

  if (error) {
    return {
      approvals: [],
      missing: isMissingTable(error),
      error: isMissingTable(error) ? APPROVALS_SETUP_HINT : describeSupabaseError(error),
    };
  }
  return { approvals: ((data ?? []) as Row[]).map(rowToApproval), missing: false, error: null };
}

export type AdminVehicleInput = {
  category: BuyCategoryId;
  brand: string;
  model: string;
  year: number;
  price: number;
  km: number;
  fuel: string;
  city: string;
  description: string;
  photos: string[];
  featured: boolean;
};

/**
 * Add a vehicle directly from Master Control.
 *
 * It is inserted already Approved (the admin is the reviewer), and the
 * featured flag is what lifts it above normal inventory in the BUY grid.
 */
export async function createAdminVehicle(
  input: AdminVehicleInput,
): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };
  await staffSession();

  const { error } = await client.from("vehicle_approvals").insert({
    dealer_id: "master-admin",
    dealer_name: "Motor Wallah",
    category: input.category,
    brand: input.brand.trim(),
    model: input.model.trim(),
    vehicle_name: `${input.brand.trim()} ${input.model.trim()}`,
    year: Math.round(input.year),
    price: Math.round(input.price),
    km: Math.round(input.km),
    fuel: input.fuel,
    city: input.city.trim(),
    description: input.description.trim(),
    image_urls: input.photos.map((url) => url.trim()).filter(Boolean),
    featured: input.featured,
    status: "Approved",
    decided_at: new Date().toISOString(),
  });

  return error ? { ok: false, error: describeSupabaseError(error) } : { ok: true };
}

export async function decideApproval(
  id: string,
  status: "Approved" | "Rejected",
  reason = "",
  options: { verifyVideo?: boolean } = {},
): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };
  await staffSession();

  const base = {
    status,
    rejection_reason: status === "Rejected" ? reason.trim() : "",
    decided_at: new Date().toISOString(),
  };
  const payload = options.verifyVideo ? { ...base, video_verified: true } : base;
  let { error } = await client.from("vehicle_approvals").update(payload).eq("id", id);

  // Before supabase/vehicle-videos.sql the video_verified column is missing:
  // approving must still work, just without marking the video verified.
  if (error && options.verifyVideo && isMissingTable(error)) {
    const retry = await client.from("vehicle_approvals").update(base).eq("id", id);
    error = retry.error;
  }

  return error ? { ok: false, error: describeSupabaseError(error) } : { ok: true };
}

/** Master Admin: mark the listing's video as checked (or clear the mark). */
export async function verifyApprovalVideo(
  id: string,
  verified: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };
  await staffSession();

  const { error } = await client
    .from("vehicle_approvals")
    .update({ video_verified: verified })
    .eq("id", id);

  if (error) {
    return {
      ok: false,
      error: isMissingTable(error)
        ? "Video columns are not in the database yet — run supabase/vehicle-videos.sql, then reload."
        : describeSupabaseError(error),
    };
  }
  return { ok: true };
}

/**
 * Dealer portal: save or replace the walkaround video of the dealer's own
 * listing in the approval queue (RPC from supabase/vehicle-videos.sql).
 */
export async function syncDealerVideoToQueue(
  approvalId: string | null | undefined,
  dealerId: string,
  vehicleName: string,
  video: {
    videoUrl: string;
    videoSummary?: string;
    videoHighlights?: string[];
    videoAiStatus?: string;
  },
): Promise<{ ok: boolean; error?: string }> {
  const client = supabaseClient();
  if (!client) return { ok: false, error: "The database is not configured." };
  try {
    const { data, error } = await client.rpc("set_vehicle_video", {
      p_id: approvalId ?? null,
      p_dealer_id: dealerId,
      p_vehicle_name: vehicleName,
      p_video_url: video.videoUrl,
      p_summary: video.videoSummary ?? "",
      p_highlights: video.videoHighlights ?? [],
      p_ai_status: video.videoAiStatus || "done",
    });
    if (error) {
      return {
        ok: false,
        error: isMissingTable(error)
          ? "Run supabase/vehicle-videos.sql to update listing videos in the approval queue."
          : error.message,
      };
    }
    if (data === false) {
      return { ok: false, error: "No matching listing in the approval queue was found." };
    }
    return { ok: true };
  } catch (thrown) {
    return {
      ok: false,
      error: thrown instanceof Error ? thrown.message : "The video could not be saved to the queue.",
    };
  }
}

/** Public: approved dealer vehicles, shaped like the BUY catalogue. */
export async function loadApprovedListings(): Promise<BuyListing[]> {
  const client = supabaseClient();
  if (!client) return [];

  const full = await client
    .from("vehicle_approvals")
    .select(COLUMNS)
    .eq("status", "Approved")
    .order("decided_at", { ascending: false })
    .limit(100);

  let data: unknown = full.data;
  let error = full.error;
  // Fall back one migration at a time: no valuation columns, then no video
  // columns, then no customer columns. Approved listings always load.
  if (error && isMissingTable(error)) {
    const videoOnly = await client
      .from("vehicle_approvals")
      .select(VIDEO_ONLY_COLUMNS)
      .eq("status", "Approved")
      .order("decided_at", { ascending: false })
      .limit(100);
    data = videoOnly.data;
    error = videoOnly.error;
  }
  if (error && isMissingTable(error)) {
    const base = await client
      .from("vehicle_approvals")
      .select(BASE_COLUMNS)
      .eq("status", "Approved")
      .order("decided_at", { ascending: false })
      .limit(100);
    data = base.data;
    error = base.error;
  }
  if (error && isMissingTable(error)) {
    const legacy = await client
      .from("vehicle_approvals")
      .select(LEGACY_COLUMNS)
      .eq("status", "Approved")
      .order("decided_at", { ascending: false })
      .limit(100);
    data = legacy.data;
    error = legacy.error;
  }

  if (error) return [];

  return ((data ?? []) as Row[]).map((row): BuyListing => {
    const approval = rowToApproval(row);
    const category = BUY_CATEGORY_LIST.find((entry) => entry.id === approval.category);
    const name = approval.vehicleName || `${approval.brand} ${approval.model}`;
    return {
      id: `dealer-${approval.id}`,
      categoryId: approval.category,
      categoryLabel: category?.label ?? "Vehicle",
      brand: approval.brand,
      model: approval.model,
      variant: null,
      year: approval.year,
      registrationYear: null,
      priceLakh: approval.price / 100000,
      kilometres: approval.km,
      fuel: approval.fuel,
      transmission: approval.transmission || null,
      bodyType: null,
      city: approval.city || "Indore",
      locality: null,
      ownership: null,
      images: approval.images.length > 0 ? approval.images : category ? [category.image] : [],
      verified: true,
      status: "Available",
      demo: false,
      featured: approval.featured,
      premium: isPremiumDealer(approval.dealerId),
      description:
        approval.description ||
        `Approved ${approval.dealerName === "Motor Wallah" ? "Motor Wallah" : "dealer"} listing from ${approval.dealerName || approval.dealerId}.`,
      photoNote:
        approval.images.length > 0
          ? "Photos supplied with this listing."
          : "Illustrative category photograph — real photos are added after handover.",
      photoAlt: `${name} ${category?.label ?? "vehicle"} photograph`,
      ...(approval.videoUrl ? { videoUrl: approval.videoUrl } : {}),
      ...(approval.videoSummary ? { videoSummary: approval.videoSummary } : {}),
      ...(approval.videoHighlights.length
        ? { videoHighlights: approval.videoHighlights }
        : {}),
      ...(approval.videoAiStatus ? { videoAiStatus: approval.videoAiStatus } : {}),
      ...(approval.videoVerified ? { videoVerified: true } : {}),
      ...(approval.valuationHigh > 0
        ? {
            valuationLow: approval.valuationLow,
            valuationHigh: approval.valuationHigh,
            valuationCondition: approval.valuationCondition,
            valuationNotes: approval.valuationNotes,
          }
        : {}),
    };
  });
}

export const approvalDate = (iso: string | null) => {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
};

export const approvalPrice = (price: number) => `₹${Math.round(price).toLocaleString("en-IN")}`;
