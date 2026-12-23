import { startCloudSync } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";
import type { FinanceDocuments } from "@/lib/finance-applications";

/**
 * KYC documents for a finance application.
 *
 * Files are optional and upload to the public `finance-docs` bucket
 * (supabase/finance-leads.sql). The public URLs travel with the finance lead
 * and are shown in the admin Finance Commission tab and the tracking page.
 */
export const FINANCE_DOC_BUCKET = "finance-docs";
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
      const { data } = client.storage.from(FINANCE_DOC_BUCKET).getPublicUrl(path);
      if (data.publicUrl) documents[field] = data.publicUrl;
      else failed.push(`${label}: uploaded, but no public link was returned.`);
    } catch {
      failed.push(`${label}: upload failed. Check your connection and try again.`);
    }
  }

  return { documents, failed };
}
