/**
 * Magic-byte checks for uploaded files (KHULA fix 3).
 *
 * Only the file header is inspected — never the file name or the browser's
 * Content-Type. HTML, SVG and script files are rejected.
 */

export type SafeUploadKind = "png" | "jpeg" | "webp" | "gif" | "mp4" | "pdf";

export type UploadDetection =
  | { ok: true; kind: SafeUploadKind; mime: string; ext: string }
  | { ok: false; error: string };

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.slice(start, end));

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);

export function detectUploadBytes(input: Uint8Array): UploadDetection {
  const bytes = input.slice(0, 64);
  if (bytes.length < 4) {
    return { ok: false, error: "The file is empty or too small." };
  }

  // Text-based files (HTML, SVG, scripts, XML) are never allowed.
  const head = ascii(bytes, 0, bytes.length).replace(/^\uFEFF/, "").trimStart().toLowerCase();
  if (
    head.startsWith("<") ||
    head.startsWith("<!doctype") ||
    head.startsWith("<?xml") ||
    /\<svg|\<html|\<script|\<body|\<iframe/i.test(head)
  ) {
    return { ok: false, error: "HTML, SVG and script files are not allowed." };
  }

  // PNG
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { ok: true, kind: "png", mime: "image/png", ext: "png" };
  }
  // JPEG
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { ok: true, kind: "jpeg", mime: "image/jpeg", ext: "jpg" };
  }
  // WebP: RIFF....WEBP
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return { ok: true, kind: "webp", mime: "image/webp", ext: "webp" };
  }
  // GIF
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") {
    return { ok: true, kind: "gif", mime: "image/gif", ext: "gif" };
  }
  // MP4 / ISO BMFF: ....ftyp
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
    return { ok: true, kind: "mp4", mime: "video/mp4", ext: "mp4" };
  }
  // PDF
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { ok: true, kind: "pdf", mime: "application/pdf", ext: "pdf" };
  }

  return {
    ok: false,
    error: "This file type is not allowed. Use PNG, JPEG, WebP, GIF, MP4 or PDF.",
  };
}
