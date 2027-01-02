/**
 * POST /api/upload-check — magic-byte upload check (KHULA fix 3).
 *
 * Accepts multipart/form-data with a `file` field (or a raw body) and inspects
 * the first bytes. The browser file name and Content-Type are ignored.
 */
import { createFileRoute } from "@tanstack/react-router";

import { json, preflight } from "@/lib/api/http";
import { detectUploadBytes } from "@/lib/server/upload-bytes";

const MAX_BYTES = 26 * 1024 * 1024;

export const Route = createFileRoute("/api/upload-check")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        try {
          let size = 0;
          let head: Uint8Array;
          const contentType = request.headers.get("content-type") ?? "";
          if (contentType.includes("multipart/form-data")) {
            const form = await request.formData();
            const file = form.get("file");
            if (!file || typeof file === "string") {
              return json(
                { error: { code: "bad_request", message: "Choose a file to upload." } },
                400,
              );
            }
            size = file.size;
            head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
          } else {
            const buffer = await request.arrayBuffer();
            size = buffer.byteLength;
            head = new Uint8Array(buffer.slice(0, 64));
          }
          if (size <= 0) {
            return json({ error: { code: "bad_request", message: "The file is empty." } }, 400);
          }
          if (size > MAX_BYTES) {
            return json(
              { error: { code: "bad_request", message: "The file is larger than 25 MB." } },
              400,
            );
          }
          const result = detectUploadBytes(head);
          if (!result.ok) {
            return json(
              { error: { code: "bad_request", message: result.error } },
              400,
            );
          }
          return json({
            data: {
              ok: true,
              kind: result.kind,
              mime: result.mime,
              ext: result.ext,
              size,
            },
          });
        } catch {
          return json(
            { error: { code: "bad_request", message: "Could not read the uploaded file." } },
            400,
          );
        }
      },
    },
  },
});
