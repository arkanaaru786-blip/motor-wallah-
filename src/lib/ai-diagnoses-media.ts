/**
 * Small helpers that turn an attached file into the stored media record.
 *
 * Kept in its own module because the record store imports it lazily: the data
 * URL is only read when a customer actually attaches something.
 */
import type { DiagnosisMedia, DiagnosisMediaKind } from "@/lib/ai-diagnoses";
import { keepMediaUrl, mediaTypeOf, readFileAsDataUrl } from "@/lib/ai-diagnoses";

export async function toDiagnosisMedia(
  kind: DiagnosisMediaKind,
  file: File,
): Promise<DiagnosisMedia> {
  const url = keepMediaUrl(file) ? await readFileAsDataUrl(file) : "";
  return {
    kind,
    name: file.name.slice(0, 120) || `${kind}-attachment`,
    type: mediaTypeOf(file),
    size: file.size,
    url,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
