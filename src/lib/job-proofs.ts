/**
 * Media storage for a job card.
 *
 * Before/after photos, repair videos and review photos used to be kept as
 * base64 data URLs inside the job record, which made every synced row heavy.
 * Now the file goes to the private `job-proofs` Supabase Storage bucket and a
 * signed link (1-hour expiry) is saved in the record. The bucket is private so
 * number plates and address details in proof photos are not world-readable.
 *
 * Limits: photo 5 MB, video 20 MB. A photo is also shrunk to 1600 px JPEG
 * before it is uploaded, so the customer's page loads quickly.
 *
 * Until supabase/job-proofs.sql is run, the upload falls back to a bucket that
 * already exists (`vehicle-photos` for photos, `stories-media` for videos), so
 * a workshop never loses a proof. Those fallback buckets are public, so their
 * public URL is saved instead.
 */
import { startCloudSync } from "@/lib/cloud-store";
import { readFileAsDataUrl } from "@/lib/uploads";
import { supabaseClient } from "@/lib/supabase";

export const JOB_PROOF_BUCKET = "job-proofs";
export const JOB_PROOF_SIGNED_TTL_SECONDS = 60 * 60;
export const MAX_PROOF_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PROOF_VIDEO_BYTES = 20 * 1024 * 1024;

export const PROOF_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
export const PROOF_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export const JOB_PROOF_SETUP_HINT =
  "Run supabase/job-proofs.sql in the Supabase SQL editor once, so job photos and videos get their own bucket.";

/** Buckets tried in order. The first one that accepts the file wins. */
const PHOTO_BUCKETS = [JOB_PROOF_BUCKET, "vehicle-photos"];
const VIDEO_BUCKETS = [JOB_PROOF_BUCKET, "stories-media"];

const megabytes = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

/** Human reason a photo cannot be used, or null when it is fine. */
export function proofPhotoProblem(file: File): string | null {
  if (!file.type.startsWith("image/")) {
    return `${file.name} is not a photo. Choose a JPG, PNG or WebP photo.`;
  }
  if (file.size > MAX_PROOF_PHOTO_BYTES) {
    return `${file.name} is ${megabytes(file.size)} MB. Each photo must be under 5 MB.`;
  }
  return null;
}

/** Human reason a video cannot be used, or null when it is fine. */
export function proofVideoProblem(file: File): string | null {
  if (!file.type.startsWith("video/")) {
    return `${file.name} is not a video. Choose an MP4, WebM or MOV clip.`;
  }
  if (file.size > MAX_PROOF_VIDEO_BYTES) {
    return `${file.name} is ${megabytes(file.size)} MB. Each video must be under 20 MB. Add a shorter clip.`;
  }
  return null;
}

const extensionOf = (file: File): string => {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "video/mp4") return "mp4";
  if (file.type === "video/webm") return "webm";
  if (file.type === "video/quicktime") return "mov";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  if (file.type === "image/avif") return "avif";
  return "jpg";
};

/** A short, unique file name inside the bucket. */
const proofPath = (prefix: string, file: File): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionOf(file)}`;

/** Shrink a photo to at most 1600 px on its long side and re-encode as JPEG. */
async function shrinkPhoto(file: File): Promise<File> {
  if (typeof document === "undefined") return file;
  let source: string;
  try {
    source = await readFileAsDataUrl(file);
  } catch {
    return file;
  }
  const shrunk = await new Promise<File>((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(1, image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(file);
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          resolve(
            new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
              type: "image/jpeg",
            }),
          );
        },
        "image/jpeg",
        0.85,
      );
    };
    image.onerror = () => resolve(file);
    image.src = source;
  });
  return shrunk;
}

async function uploadProofFile(file: File, buckets: string[], prefix: string): Promise<string> {
  const { uploadBytesProblem } = await import("@/lib/upload-check");
  const unsafe = await uploadBytesProblem(file);
  if (unsafe) throw new Error(unsafe);
  const client = supabaseClient();
  if (!client) throw new Error("The database is not configured for this build.");

  await startCloudSync();

  const path = proofPath(prefix, file);
  let lastError = "The file could not be uploaded. Try again.";

  for (const bucket of buckets) {
    const { error } = await client.storage.from(bucket).upload(path, file, {
      cacheControl: "31536000",
      upsert: false,
      contentType: file.type,
    });

    if (!error) {
      if (bucket === JOB_PROOF_BUCKET) {
        // Private bucket: hand back a 1-hour signed link instead of a public URL.
        const { data, error: signError } = await client.storage
          .from(bucket)
          .createSignedUrl(path, JOB_PROOF_SIGNED_TTL_SECONDS);
        if (!signError && data?.signedUrl) return data.signedUrl;
        lastError = signError?.message ?? "Could not create a signed link for the upload.";
        continue;
      }
      const { data } = client.storage.from(bucket).getPublicUrl(path);
      return data.publicUrl;
    }

    lastError = error.message;
    // A missing bucket is worth retrying elsewhere; any other error (size,
    // MIME, network) is the real answer.
    if (!/bucket not found|nosuchbucket/i.test(error.message)) break;
  }

  throw new Error(
    /bucket not found|nosuchbucket/i.test(lastError)
      ? `Media storage is not ready. ${JOB_PROOF_SETUP_HINT}`
      : `The file could not be uploaded: ${lastError}`,
  );
}

/**
 * Upload one proof photo and return its link (1-hour signed URL for the private
 * `job-proofs` bucket, public URL for a fallback bucket).
 * Throws a plain, showable message when the file or the upload fails.
 */
export async function uploadProofPhoto(file: File): Promise<string> {
  const problem = proofPhotoProblem(file);
  if (problem) throw new Error(problem);
  const shrunk = await shrinkPhoto(file);
  return uploadProofFile(shrunk, PHOTO_BUCKETS, "photo");
}

/** Upload one repair video and return its public URL. */
export async function uploadProofVideo(file: File): Promise<string> {
  const problem = proofVideoProblem(file);
  if (problem) throw new Error(problem);
  return uploadProofFile(file, VIDEO_BUCKETS, "video");
}
