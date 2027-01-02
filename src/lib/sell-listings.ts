import { startCloudSync } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import type { BuyCategoryId } from "@/lib/buy-catalog";
import { resolveVehicleVideoDraft, type VehicleVideoDraft } from "@/lib/vehicle-video";

/**
 * Customer vehicle listings.
 *
 * The Sell wizard creates a real listing, not an enquiry: the row lands in
 * `vehicle_approvals` as Pending and appears in Master Admin → Vehicle
 * Approvals. Approving it is what publishes the vehicle to the BUY marketplace
 * (see loadApprovedListings in @/lib/vehicle-approvals), so a customer can
 * never put a vehicle live on their own.
 */

export const SELL_PHOTO_BUCKET = "vehicle-photos";
export const MAX_SELL_PHOTOS = 5;
export const MAX_SELL_PHOTO_BYTES = 6 * 1024 * 1024;
export const SELL_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const SELL_LISTINGS_SETUP_HINT =
  "The listing queue is not ready in this database. Run supabase/admin-features.sql (creates vehicle_approvals) and supabase/sell-listings.sql (adds customer columns + the photo bucket) in the Supabase SQL editor, then try again.";

const isMissingTable = (error: { code?: string; message?: string } | null): boolean => {
  if (!error) return false;
  if (["42P01", "42703", "PGRST205", "PGRST204"].includes(error.code ?? "")) return true;
  return /does not exist|column .* does not exist|could not find the table|schema cache/i.test(
    error.message ?? "",
  );
};

/** Human reason a photo cannot be used, or null when it is fine. */
export function sellPhotoProblem(file: File): string | null {
  if (!SELL_PHOTO_TYPES.includes(file.type)) {
    return `${file.name} is not a JPG, PNG or WebP photo.`;
  }
  if (file.size > MAX_SELL_PHOTO_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `${file.name} is ${mb} MB. Each photo must be under 6 MB.`;
  }
  return null;
}

const extensionOf = (file: File) => {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
};

/**
 * Upload one listing photo to the public `vehicle-photos` bucket.
 * Anonymous customers are allowed to insert into that bucket only; read is
 * public so an approved listing can show its photos everywhere.
 */
async function uploadListingPhoto(file: File): Promise<{ url?: string; error?: string }> {
  const problem = sellPhotoProblem(file);
  if (problem) return { error: problem };
  const { uploadBytesProblem } = await import("@/lib/upload-check");
  const unsafe = await uploadBytesProblem(file);
  if (unsafe) return { error: unsafe };

  const client = supabaseClient();
  if (!client) return { error: "The database is not configured for this build." };

  await startCloudSync();

  const path = `listing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionOf(file)}`;
  const { error } = await client.storage.from(SELL_PHOTO_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type,
  });

  if (error) {
    return {
      error: /bucket/i.test(error.message)
        ? "The vehicle photo bucket does not exist yet — run supabase/sell-listings.sql."
        : error.message,
    };
  }

  const { data } = client.storage.from(SELL_PHOTO_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl };
}

export type NewSellListing = {
  category: BuyCategoryId;
  categoryLabel: string;
  brand: string;
  model: string;
  year: number;
  km: number;
  fuel: string;
  transmission: string;
  expectedPrice: number;
  city: string;
  caption: string;
  name: string;
  mobile: string;
  photos: File[];
  /** Optional walkaround video (one clip <= 60 s / 50 MB, or a YouTube/Instagram link). */
  video?: VehicleVideoDraft;
  /** Instant AI valuation shown to the seller in the wizard (rupees). */
  valuation?: {
    low: number;
    high: number;
    condition: string;
    notes: string[];
  };
};

export type SellListingResult = {
  ok: boolean;
  error?: string;
  /** Set when the listing saved but one or more photos could not be uploaded. */
  photoWarning?: string;
  /** Set when the listing saved but the video could not be stored. */
  videoWarning?: string;
  /** Set when the listing saved but the valuation could not be stored. */
  valuationWarning?: string;
};

/**
 * Save a customer's vehicle as a Pending listing.
 *
 * Photos are uploaded first (best-effort: a storage problem never loses the
 * listing itself), then the row is inserted through the visitor client so the
 * database's `status = 'Pending'` insert policy applies.
 */
export async function submitSellListing(input: NewSellListing): Promise<SellListingResult> {
  const client = supabaseClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  await startCloudSync();

  const photoUrls: string[] = [];
  const failed: string[] = [];
  for (const file of input.photos.slice(0, MAX_SELL_PHOTOS)) {
    const result = await uploadListingPhoto(file);
    if (result.url) photoUrls.push(result.url);
    else failed.push(result.error ?? "Photo upload failed.");
  }

  const vehicleName = [input.year, input.brand, input.model].filter(Boolean).join(" ").trim();

  // Walkaround video: upload (or validate the link) and ask the server for the
  // AI summary before the row is inserted, because a visitor cannot update a
  // Pending row after it is saved. A bad link or oversized clip stops the
  // listing so the seller sees the reason; an upload outage keeps the listing.
  let videoUrl = "";
  let videoSummary = "";
  let videoHighlights: string[] = [];
  let videoAiStatus = "";
  const videoDraft = input.video;
  if (videoDraft && (videoDraft.file || (videoDraft.link ?? "").trim())) {
    const resolved = await resolveVehicleVideoDraft(videoDraft, {
      title: vehicleName,
      brand: input.brand,
      model: input.model,
      year: Math.round(input.year),
      fuel: input.fuel,
      km: Math.round(Math.max(0, input.km)),
      city: input.city,
      description: input.caption,
    });
    if (!resolved.ok) {
      return { ok: false, error: resolved.error };
    }
    if (resolved.url) {
      videoUrl = resolved.url;
      videoSummary = resolved.summary ?? "";
      videoHighlights = resolved.highlights ?? [];
      videoAiStatus = resolved.aiStatus || "done";
    }
  }

  const base = {
    // dealer_id identifies the submitter; the customer's mobile is the account
    // key, so a repeat seller is easy to spot in the queue.
    dealer_id: `customer-${input.mobile.slice(0, 40)}`.slice(0, 80),
    dealer_name: input.name.trim().slice(0, 80),
    category: input.category,
    brand: input.brand.trim().slice(0, 80),
    model: input.model.trim().slice(0, 80),
    vehicle_name: vehicleName.slice(0, 120),
    year: Math.round(input.year),
    price: Math.round(input.expectedPrice),
    km: Math.round(Math.max(0, input.km)),
    fuel: input.fuel,
    city: input.city.trim().slice(0, 80),
    description: input.caption.trim().slice(0, 600),
    image_urls: photoUrls,
    status: "Pending" as const,
  };

  const customerOnly = {
    ...base,
    transmission: input.transmission,
    contact_mobile: input.mobile,
    seller_type: "customer" as const,
  };
  const videoColumns: Record<string, unknown> = videoUrl
    ? {
        video_url: videoUrl,
        video_summary: videoSummary,
        video_highlights: videoHighlights,
        video_ai_status: videoAiStatus,
      }
    : {};
  const valuation = input.valuation;
  const hasValuation = Boolean(
    valuation &&
      Number.isFinite(valuation.low) &&
      Number.isFinite(valuation.high) &&
      valuation.high > 0,
  );
  const valuationColumns: Record<string, unknown> = hasValuation
    ? {
        valuation_low: Math.round(valuation!.low),
        valuation_high: Math.round(valuation!.high),
        valuation_condition: (valuation!.condition ?? "").slice(0, 40),
        valuation_notes: (valuation!.notes ?? []).slice(0, 8),
      }
    : {};

  const insertRow = (payload: Record<string, unknown>) =>
    client.from("vehicle_approvals").insert(payload as never);

  const extended: Record<string, unknown> = {
    ...customerOnly,
    ...videoColumns,
    ...valuationColumns,
  };
  let { error } = await insertRow(extended);
  let videoDropped = false;
  let valuationDropped = false;

  // Fall back one migration at a time so a missing column never loses the
  // listing: first the valuation columns, then the video columns.
  if (error && isMissingTable(error)) {
    if (hasValuation) {
      const withoutValuation = await insertRow({ ...customerOnly, ...videoColumns });
      if (!withoutValuation.error) {
        error = null;
        valuationDropped = true;
      } else if (isMissingTable(withoutValuation.error) && videoUrl) {
        const withoutVideo = await insertRow(customerOnly);
        if (!withoutVideo.error) {
          error = null;
          valuationDropped = true;
          videoDropped = true;
        } else {
          error = withoutVideo.error;
        }
      } else {
        error = withoutValuation.error;
      }
    } else if (videoUrl) {
      const withoutVideo = await insertRow(customerOnly);
      if (!withoutVideo.error) {
        error = null;
        videoDropped = true;
      } else {
        error = withoutVideo.error;
      }
    }
  }

  // Before supabase/sell-listings.sql is run the extra columns do not exist.
  // Keep the listing (mobile is already in dealer_id) instead of failing.
  if (error && isMissingTable(error)) {
    const legacy = await client.from("vehicle_approvals").insert({
      ...base,
      description: [
        base.description,
        `Transmission: ${input.transmission}`,
        `Mobile: ${input.mobile}`,
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 600),
    });
    if (!legacy.error) {
      error = null;
      if (videoUrl) videoDropped = true;
      if (hasValuation) valuationDropped = true;
    } else {
      error = legacy.error;
    }
  }

  if (error) {
    return {
      ok: false,
      error: isMissingTable(error) ? SELL_LISTINGS_SETUP_HINT : describeSupabaseError(error),
    };
  }

  const photoWarning =
    failed.length > 0
      ? `${failed.length} photo${failed.length === 1 ? "" : "s"} could not be uploaded (${failed[0]}). The listing itself is saved — add the photos again from your dashboard, or our team will collect them on call.`
      : undefined;
  const videoWarning = videoDropped
    ? "The video walkaround could not be saved because the video columns are not in the database yet — run supabase/vehicle-videos.sql, then add the video again from your dashboard."
    : undefined;
  const valuationWarning = valuationDropped
    ? "The instant valuation could not be saved because the valuation columns are not in the database yet — run supabase/sell-valuation.sql. The listing itself is saved."
    : undefined;

  if (photoWarning || videoWarning || valuationWarning) {
    return {
      ok: true,
      ...(photoWarning ? { photoWarning } : {}),
      ...(videoWarning ? { videoWarning } : {}),
      ...(valuationWarning ? { valuationWarning } : {}),
    };
  }

  return { ok: true };
}
