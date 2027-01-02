/**
 * PBKDF2 credential verification on the server (KHULA fix 2).
 *
 * Uses WebCrypto so the same salted hash written by the browser
 * (lib/admin-crypto.ts) can be verified in the Worker / Node runtime.
 */
export type ServerCredential = { salt: string; hash: string; iterations: number };

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function parseCredential(value: unknown): ServerCredential | null {
  if (!value) return null;
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const row = parsed as { salt?: unknown; hash?: unknown; iterations?: unknown };
  if (typeof row.salt !== "string" || typeof row.hash !== "string") return null;
  const iterations = Number(row.iterations);
  if (!Number.isInteger(iterations) || iterations < 1000) return null;
  return { salt: row.salt, hash: row.hash, iterations };
}

export async function verifyServerPassword(
  password: string,
  credential: ServerCredential,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: fromBase64(credential.salt) as unknown as BufferSource,
        iterations: credential.iterations,
        hash: "SHA-256",
      },
      key,
      256,
    );
    return safeEqual(toBase64(new Uint8Array(bits)), credential.hash);
  } catch {
    return false;
  }
}
