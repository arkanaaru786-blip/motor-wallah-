/**
 * Client helper for server magic-byte upload verification (KHULA fix 3).
 *
 * Sends the file to /api/upload-check, which reads the first bytes and returns
 * the real type. Call this before any Supabase Storage upload.
 */
export type UploadCheck =
  | { ok: true; kind: string; mime: string; ext: string; size: number }
  | { ok: false; error: string };

/** Ask the server to check the file header. */
export async function checkUploadBytes(input: File | Blob, name = "upload"): Promise<UploadCheck> {
  try {
    const form = new FormData();
    form.append("file", input, name);
    const response = await fetch("/api/upload-check", { method: "POST", body: form });
    const body = (await response.json().catch(() => null)) as
      | { data?: Omit<Extract<UploadCheck, { ok: true }>, "ok">; error?: { message?: string } }
      | null;
    if (!response.ok || !body?.data) {
      return {
        ok: false,
        error: body?.error?.message ?? "This file type is not allowed.",
      };
    }
    return {
      ok: true,
      kind: body.data.kind,
      mime: body.data.mime,
      ext: body.data.ext,
      size: body.data.size,
    };
  } catch {
    return { ok: false, error: "Could not check the file before upload." };
  }
}

/** Returns an error sentence, or null when the file header is safe. */
export async function uploadBytesProblem(input: File): Promise<string | null> {
  const checked = await checkUploadBytes(input, input.name || "upload");
  return checked.ok ? null : checked.error;
}
