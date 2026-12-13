/**
 * Live workshop reviews.
 *
 * A review is written by a customer, with or without a completed booking, and
 * appears on the workshop profile as soon as it is saved. The workshop can hide
 * or delete a review of its own profile; hidden reviews stay in the record for
 * the admin but leave the public page.
 *
 * Photos and videos are uploaded to Supabase Storage and only the public URL
 * is kept in the review record, so the synced data stays small. The records
 * live in the replicated collection, so they sync to Supabase like every other
 * store here.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { uploadProofPhoto, uploadProofVideo } from "@/lib/job-proofs";

const KEY = "mw_workshop_reviews_v1";

export type ReviewMedia = {
  id: string;
  type: "photo" | "video";
  /** Public URL in storage. Older rows may still hold a base64 data URL here. */
  src: string;
  name: string;
};

/** Read one stored media item, accepting the old `dataUrl` field. */
function normalizeMedia(value: unknown): ReviewMedia[] {
  if (!Array.isArray(value)) return [];
  const out: ReviewMedia[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { id?: unknown; type?: unknown; src?: unknown; dataUrl?: unknown; name?: unknown };
    const src =
      typeof row.src === "string" ? row.src : typeof row.dataUrl === "string" ? row.dataUrl : "";
    if (!src) continue;
    out.push({
      id: String(row.id ?? `${out.length}-${src.slice(-12)}`),
      type: row.type === "video" ? "video" : "photo",
      src,
      name: typeof row.name === "string" ? row.name : "",
    });
  }
  return out.slice(0, 4);
}

export type WorkshopReview = {
  id: string;
  partnerId: string;
  author: string;
  /** Empty for a review posted without a mobile number. */
  mobile: string;
  rating: number;
  text: string;
  serviceType: string;
  vehicle: string;
  /** Set when the review came from a real job on Track Service. */
  enquiryId: string | null;
  /** True when the customer had a completed booking on this device. */
  verified: boolean;
  media: ReviewMedia[];
  hidden: boolean;
  hiddenAt: string | null;
  createdAt: string;
};

export type ReviewInput = {
  partnerId: string;
  author: string;
  mobile?: string;
  rating: number;
  text: string;
  serviceType?: string;
  vehicle?: string;
  enquiryId?: string | null;
  verified?: boolean;
  media?: ReviewMedia[];
};

export type ReviewResult = { ok: true; review: WorkshopReview } | { ok: false; error: string };

function readAll(): WorkshopReview[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as WorkshopReview[])
    .filter((row) => row && typeof row.id === "string" && typeof row.partnerId === "string")
    .map((row) => ({
      ...row,
      rating: Math.min(5, Math.max(1, Math.round(row.rating || 5))),
      media: normalizeMedia(row.media),
      hidden: Boolean(row.hidden),
      verified: Boolean(row.verified),
      text: typeof row.text === "string" ? row.text : "",
    }));
}

function writeAll(rows: WorkshopReview[]): boolean {
  return replicaWrite(KEY, rows);
}

/** Newest visible review first — this is what the public profile shows. */
export const listWorkshopReviews = (partnerId: string): WorkshopReview[] =>
  readAll()
    .filter((row) => row.partnerId === partnerId && !row.hidden)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Every review of this workshop, hidden ones included: the desk and admin need all. */
export const allWorkshopReviews = (partnerId: string): WorkshopReview[] =>
  readAll()
    .filter((row) => row.partnerId === partnerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export function reviewStats(partnerId: string): { rating: number; count: number } {
  const rows = listWorkshopReviews(partnerId);
  if (rows.length === 0) return { rating: 0, count: 0 };
  const average = rows.reduce((sum, row) => sum + row.rating, 0) / rows.length;
  return { rating: Math.round(average * 10) / 10, count: rows.length };
}

export function addWorkshopReview(input: ReviewInput): ReviewResult {
  const author = input.author.trim();
  const text = input.text.trim();
  if (!input.partnerId) return { ok: false, error: "This workshop could not be found." };
  if (author.length < 2) return { ok: false, error: "Enter your name." };
  if (!Number.isFinite(input.rating) || input.rating < 1 || input.rating > 5) {
    return { ok: false, error: "Choose a star rating from 1 to 5." };
  }
  if (text.length < 5) return { ok: false, error: "Write a few words about the work." };
  if (text.length > 600) return { ok: false, error: "Keep the review under 600 characters." };

  const rows = readAll();
  const review: WorkshopReview = {
    id: `RV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`.toUpperCase(),
    partnerId: input.partnerId,
    author: author.slice(0, 60),
    mobile: (input.mobile ?? "").trim().slice(0, 15),
    rating: Math.round(input.rating),
    text: text.slice(0, 600),
    serviceType: (input.serviceType ?? "").trim().slice(0, 80),
    vehicle: (input.vehicle ?? "").trim().slice(0, 80),
    enquiryId: input.enquiryId ?? null,
    verified: Boolean(input.verified),
    media: (input.media ?? []).slice(0, 4),
    hidden: false,
    hiddenAt: null,
    createdAt: new Date().toISOString(),
  };

  if (!writeAll([review, ...rows])) {
    return {
      ok: false,
      error: "The review could not be saved. Remove a photo or video and try again.",
    };
  }
  return { ok: true, review };
}

/** The workshop hides a review. Nothing is deleted, so the admin can still see it. */
export function hideWorkshopReview(
  partnerId: string,
  reviewId: string,
  hidden: boolean,
): { ok: true } | { ok: false; error: string } {
  const rows = readAll();
  const row = rows.find((item) => item.id === reviewId && item.partnerId === partnerId);
  if (!row) return { ok: false, error: "That review is not on your profile." };
  const saved = writeAll(
    rows.map((item) =>
      item.id === reviewId
        ? { ...item, hidden, hiddenAt: hidden ? new Date().toISOString() : null }
        : item,
    ),
  );
  return saved ? { ok: true } : { ok: false, error: "The change was not saved." };
}

/** The workshop deletes a review of its own profile. */
export function deleteWorkshopReview(
  partnerId: string,
  reviewId: string,
): { ok: true } | { ok: false; error: string } {
  const rows = readAll();
  const row = rows.find((item) => item.id === reviewId && item.partnerId === partnerId);
  if (!row) return { ok: false, error: "That review is not on your profile." };
  const saved = writeAll(rows.filter((item) => item.id !== reviewId));
  return saved ? { ok: true } : { ok: false, error: "The change was not saved." };
}

/* ------------------------------------------------------------------ media */

/** Turn picked files into review media. Throws a plain message on a bad file. */
export async function prepareReviewMedia(files: FileList | File[]): Promise<ReviewMedia[]> {
  const out: ReviewMedia[] = [];
  for (const file of Array.from(files).slice(0, 4)) {
    const isVideo = file.type.startsWith("video/");
    try {
      const src = isVideo ? await uploadProofVideo(file) : await uploadProofPhoto(file);
      out.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: isVideo ? "video" : "photo",
        src,
        name: file.name.slice(0, 80),
      });
    } catch (error) {
      throw new Error(
        error instanceof Error
          ? error.message
          : `${file.name} could not be uploaded. Try again.`,
      );
    }
  }
  return out;
}
