/**
 * Live workshop reviews.
 *
 * A review is written by a customer, with or without a completed booking, and
 * appears on the workshop profile as soon as it is saved. The workshop can hide
 * or delete a review of its own profile; hidden reviews stay in the record for
 * the admin but leave the public page.
 *
 * Photos are compressed to a small JPEG before they are stored. A short video
 * is stored as it is, so the size limit is lower. The records live in the
 * replicated collection, so they sync to Supabase like every other store here.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { isAcceptedUpload, readFileAsDataUrl } from "@/lib/uploads";

const KEY = "mw_workshop_reviews_v1";

export type ReviewMedia = {
  id: string;
  type: "photo" | "video";
  dataUrl: string;
  name: string;
};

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
      media: Array.isArray(row.media) ? row.media : [],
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

const MAX_PHOTO_MB = 8;
const MAX_VIDEO_MB = 4;

/** Shrink a photo to a 900 px JPEG so four photos fit in one storage record. */
async function compressPhoto(file: File): Promise<string> {
  const source = await readFileAsDataUrl(file);
  if (typeof document === "undefined") return source;
  return new Promise<string>((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 900 / Math.max(1, image.width));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(source);
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    image.onerror = () => resolve(source);
    image.src = source;
  });
}

/** Turn picked files into review media. Throws a plain message on a bad file. */
export async function prepareReviewMedia(files: FileList | File[]): Promise<ReviewMedia[]> {
  const out: ReviewMedia[] = [];
  for (const file of Array.from(files).slice(0, 4)) {
    const isVideo = file.type.startsWith("video/");
    if (isVideo) {
      if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
        throw new Error(`${file.name} is larger than ${MAX_VIDEO_MB} MB. Add a shorter video.`);
      }
      out.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: "video",
        dataUrl: await readFileAsDataUrl(file),
        name: file.name.slice(0, 80),
      });
      continue;
    }
    if (!isAcceptedUpload(file.type) || !file.type.startsWith("image/")) {
      throw new Error(`${file.name} is not a photo or a video.`);
    }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      throw new Error(`${file.name} is larger than ${MAX_PHOTO_MB} MB.`);
    }
    out.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: "photo",
      dataUrl: await compressPhoto(file),
      name: file.name.slice(0, 80),
    });
  }
  return out;
}
