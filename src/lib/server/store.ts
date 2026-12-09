/**
 * Small server-side key/value store used by the OTP service, the rate limiter
 * and the Razorpay webhook's idempotency check.
 *
 * On Cloudflare Workers the store is the `OTP_KV` namespace when the deployment
 * binds one (wrangler.jsonc). KV really is shared across every isolate, so the
 * limits and the OTP hashes survive a restart.
 *
 * With no binding, the store falls back to a process-local map. That keeps the
 * app working while it is developed, but it is NOT shared between instances —
 * `storeIsShared()` reports which one is in use so a health check or the UI can
 * say so. Nothing secret is ever written to the browser.
 */

type Entry = { value: unknown; expiresAt: number | null };

const memory = new Map<string, Entry>();
const PREFIX = "mw:";

type KvNamespace = {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
  delete: (key: string) => Promise<void>;
};

let cachedKv: KvNamespace | null | undefined;

/** The Cloudflare KV namespace, when this deployment binds one. */
async function kvNamespace(): Promise<KvNamespace | null> {
  if (cachedKv !== undefined) return cachedKv;
  cachedKv = null;
  try {
    // The specifier is a variable on purpose: a static `cloudflare:workers`
    // import would break the Node/Vite build where that module does not exist.
    const specifier = "cloudflare:workers";
    const mod = (await import(/* @vite-ignore */ specifier)) as {
      env?: Record<string, unknown>;
    };
    const candidate = mod.env?.["OTP_KV"] ?? mod.env?.["RATE_LIMIT_KV"] ?? null;
    if (
      candidate &&
      typeof (candidate as KvNamespace).get === "function" &&
      typeof (candidate as KvNamespace).put === "function"
    ) {
      cachedKv = candidate as KvNamespace;
    }
  } catch {
    cachedKv = null;
  }
  return cachedKv;
}

/** True when reads and writes go to a store shared by every instance. */
export async function storeIsShared(): Promise<boolean> {
  return (await kvNamespace()) !== null;
}

const prune = () => {
  const now = Date.now();
  for (const [key, entry] of memory) {
    if (entry.expiresAt !== null && entry.expiresAt <= now) memory.delete(key);
  }
};

export async function getJson<T>(key: string): Promise<T | null> {
  const kv = await kvNamespace();
  if (kv) {
    try {
      const raw = await kv.get(PREFIX + key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return entry.value as T;
}

export async function setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const kv = await kvNamespace();
  if (kv) {
    try {
      await kv.put(PREFIX + key, JSON.stringify(value), {
        expirationTtl: Math.max(60, Math.round(ttlSeconds)),
      });
      return;
    } catch {
      /* fall through to memory so the request still completes */
    }
  }
  if (memory.size > 2000) prune();
  memory.set(key, {
    value,
    expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
  });
}

export async function deleteKey(key: string): Promise<void> {
  const kv = await kvNamespace();
  if (kv) {
    try {
      await kv.delete(PREFIX + key);
      return;
    } catch {
      /* fall through */
    }
  }
  memory.delete(key);
}

/**
 * Sliding-window counter. Returns how many hits are left and when the window
 * ends. KV is eventually consistent, so two requests in the same instant can
 * both pass; the limit is a cost control, not an authorisation check.
 */
export async function consumeRateLimit(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const record = await getJson<{ hits: number[] }>(`rl:${key}`);
  const hits = (record?.hits ?? []).filter((at) => now - at < windowMs);
  if (hits.length >= max) {
    const oldest = hits[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }
  hits.push(now);
  await setJson(`rl:${key}`, { hits }, windowSeconds);
  return { allowed: true, remaining: max - hits.length, retryAfterSeconds: 0 };
}

/** Random digits from the platform CSPRNG. */
export function randomDigits(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i += 1) out += String(bytes[i]! % 10);
  return out;
}

/** SHA-256 hex of a string. Used for OTP hashes — never store the code itself. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison for two hex/ASCII strings of equal length. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
