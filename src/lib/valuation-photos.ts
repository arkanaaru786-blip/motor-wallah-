import { startCloudSync } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";

/**
 * Photos attached to a valuation enquiry.
 *
 * The Value page never creates a listing, so its photos are only evidence for
 * the estimate — they are uploaded to the same public `vehicle-photos` bucket
 * the sell wizard uses (see supabase/sell-listings.sql) and the URLs travel
 * with the `vehicle_valuation` lead.
 */

export const VALUE_PHOTO_BUCKET = "vehicle-photos";
export const MAX_VALUE_PHOTOS = 5;
export const MAX_VALUE_PHOTO_BYTES = 6 * 1024 * 1024;
export const VALUE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Human reason a photo cannot be used, or null when it is fine. */
export function valuePhotoProblem(file: File): string | null {
  if (!VALUE_PHOTO_TYPES.includes(file.type)) {
    return `${file.name} is not a JPG, PNG or WebP photo.`;
  }
  if (file.size > MAX_VALUE_PHOTO_BYTES) {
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

async function uploadOne(file: File): Promise<{ url?: string; error?: string }> {
  const problem = valuePhotoProblem(file);
  if (problem) return { error: problem };
  const { uploadBytesProblem } = await import("@/lib/upload-check");
  const unsafe = await uploadBytesProblem(file);
  if (unsafe) return { error: unsafe };

  const client = supabaseClient();
  if (!client) return { error: "The database is not configured for this build." };

  await startCloudSync();

  const path = `valuation-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionOf(file)}`;
  const { error } = await client.storage.from(VALUE_PHOTO_BUCKET).upload(path, file, {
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

  const { data } = client.storage.from(VALUE_PHOTO_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl };
}

/**
 * Small range adjustment driven by the basic photo check notes.
 * Clean photos nudge the range up 2%; low-resolution or small photos nudge it
 * down 2%; anything else leaves the range unchanged. Never a physical check.
 */
export function photoConditionAdjustment(notes: string[]): { factor: number; note: string } {
  if (notes.length === 0) return { factor: 1, note: "" };
  const text = notes.join(" ").toLowerCase();
  const hasIssue = /low resolution|look small|looks small/.test(text);
  const clean = /photos look clean|clear and well-sized/.test(text);
  if (hasIssue) {
    return {
      factor: 0.98,
      note: "Photo check: some photos are low resolution or small — range adjusted slightly (−2%).",
    };
  }
  if (clean) {
    return {
      factor: 1.02,
      note: "Photo check: photos look clean — range adjusted slightly (+2%).",
    };
  }
  return {
    factor: 1,
    note: "Photo check: photos added — no change to the range from the photo check.",
  };
}

/**
 * Upload every attached photo (best effort). A storage problem never blocks the
 * estimate: the URLs that do upload travel with the lead and the failures are
 * reported back so the page can mention them.
 */
export async function uploadValuePhotos(
  files: File[],
): Promise<{ urls: string[]; failed: string[] }> {
  const urls: string[] = [];
  const failed: string[] = [];
  for (const file of files.slice(0, MAX_VALUE_PHOTOS)) {
    const result = await uploadOne(file);
    if (result.url) urls.push(result.url);
    else failed.push(result.error ?? "Photo upload failed.");
  }
  return { urls, failed };
}
