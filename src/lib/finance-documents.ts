import { startCloudSync } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";
import type { FinanceDocuments } from "@/lib/finance-applications";

/**
 * KYC documents for a finance application.
 *
 * Files are optional and upload to the private `finance-docs` bucket. The
 * stored value in the application is the storage path (older rows hold the old
 * public URL, which is converted back to its path). Views resolve a short-lived
 * signed URL (1 hour) when a document is opened, so the bucket stays private.
 */
export const FINANCE_DOC_BUCKET = "finance-docs";
export const FINANCE_DOC_SIGNED_TTL_SECONDS = 60 * 60;
export const MAX_FINANCE_DOC_BYTES = 5 * 1024 * 1024;
export const FINANCE_DOC_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

export type FinanceDocField = keyof FinanceDocuments;

export const FINANCE_DOC_FIELDS: { field: FinanceDocField; label: string; testId: string }[] = [
  { field: "panDocument", label: "PAN card", testId: "doc-pan" },
  { field: "aadhaarDocument", label: "Aadhaar card", testId: "doc-aadhaar" },
  { field: "salarySlip", label: "Salary slip", testId: "doc-salary-slip" },
  { field: "bankStatement", label: "Bank statement", testId: "doc-bank-statement" },
];

export function financeDocProblem(file: File): string | null {
  if (!FINANCE_DOC_TYPES.includes(file.type)) {
    return `${file.name} is not a JPG, PNG, WebP or PDF file.`;
  }
  if (file.size > MAX_FINANCE_DOC_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `${file.name} is ${mb} MB. Each document must be under 5 MB.`;
  }
  return null;
}

const extensionOf = (file: File) => {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "application/pdf") return "pdf";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
};

/** Human size cap for the file input hint. */
export const FINANCE_DOC_HINT = "JPG, PNG, WebP or PDF · up to 5 MB each · optional";

export async function uploadFinanceDocuments(
  files: Partial<Record<FinanceDocField, File | null | undefined>>,
): Promise<{ documents: FinanceDocuments; failed: string[] }> {
  const documents: FinanceDocuments = {};
  const failed: string[] = [];
  const client = supabaseClient();

  for (const { field, label } of FINANCE_DOC_FIELDS) {
    const file = files[field];
    if (!file || file.size === 0) continue;
    const problem = financeDocProblem(file);
    if (problem) {
      failed.push(`${label}: ${problem}`);
      continue;
    }
    const { uploadBytesProblem } = await import("@/lib/upload-check");
    const unsafe = await uploadBytesProblem(file);
    if (unsafe) {
      failed.push(`${label}: ${unsafe}`);
      continue;
    }
    if (!client) {
      failed.push(`${label}: the upload service is not configured for this build.`);
      continue;
    }
    try {
      await startCloudSync();
      const path = `finance-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionOf(file)}`;
      const { error } = await client.storage.from(FINANCE_DOC_BUCKET).upload(path, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });
      if (error) {
        failed.push(
          `${label}: ${
            /bucket/i.test(error.message)
              ? "the finance-docs bucket does not exist yet — run supabase/finance-leads.sql."
              : error.message
          }`,
        );
        continue;
      }
      // Store the storage path, not a public URL: the bucket is private and a
      // signed link is created each time the document is opened.
      documents[field] = path;
    } catch {
      failed.push(`${label}: upload failed. Check your connection and try again.`);
    }
  }

  return { documents, failed };
}

/** Storage path for a stored document (path, marker or old public URL). */
export function financeDocumentPath(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const prefix = `${FINANCE_DOC_BUCKET}:`;
  if (raw.startsWith(prefix)) return raw.slice(prefix.length).replace(/^\/+/, "");
  if (/^https?:\/\//i.test(raw)) {
    const marker = `/storage/v1/object/public/${FINANCE_DOC_BUCKET}/`;
    const index = raw.indexOf(marker);
    if (index < 0) return "";
    return decodeURIComponent(raw.slice(index + marker.length).split("?")[0] ?? "");
  }
  return raw.replace(/^\/+/, "");
}

/** Create a 1-hour signed link for one stored finance document. */
export async function resolveFinanceDocumentUrl(
  value: string | null | undefined,
  expiresInSeconds = FINANCE_DOC_SIGNED_TTL_SECONDS,
): Promise<string> {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const path = financeDocumentPath(raw);
  // An external link (not our bucket) is returned unchanged.
  if (/^https?:\/\//i.test(raw) && !path) return raw;
  if (!path) return "";
  const client = supabaseClient();
  if (!client) return "";
  try {
    await startCloudSync();
    const { data, error } = await client.storage
      .from(FINANCE_DOC_BUCKET)
      .createSignedUrl(path, expiresInSeconds);
    if (error) return "";
    return data?.signedUrl ?? "";
  } catch {
    return "";
  }
}

/** Resolve a signed link and open it in a new tab. */
export async function openFinanceDocument(value: string | null | undefined): Promise<boolean> {
  const url = await resolveFinanceDocumentUrl(value);
  if (!url || typeof window === "undefined") return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}
