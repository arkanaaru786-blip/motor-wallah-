/**
 * Server-side Web Push delivery and fallback alerts.
 *
 * Runs only inside /api/push/* routes. VAPID keys stay in server secrets:
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (optional)
 *
 * Subscriptions are stored in public.push_subscriptions (service role only)
 * with an in-memory copy so local preview works before the SQL table exists.
 * If a recipient has no working push subscription, the same event falls back
 * to Resend email and the configured SMS provider.
 */
import { sendEmail, serverEnv } from "@/lib/email";
import { sendSmsMessage, otpProviderConfigured } from "@/lib/server/otp";
import { SUPABASE_URL } from "@/lib/supabase";

let workerEnv: Record<string, unknown> | null = null;
try {
  const specifier = "cloudflare:workers";
  const mod = (await import(/* @vite-ignore */ specifier)) as { env?: Record<string, unknown> };
  if (mod.env && typeof mod.env === "object") workerEnv = mod.env;
} catch {
  workerEnv = null;
}

function readEnv(name: string): string {
  const workerValue = workerEnv?.[name];
  if (typeof workerValue === "string" && workerValue.trim()) return workerValue.trim();
  const globalEnv = (globalThis as { __env__?: Record<string, unknown> }).__env__;
  const globalValue = globalEnv?.[name];
  if (typeof globalValue === "string" && globalValue.trim()) return globalValue.trim();
  return serverEnv(name);
}

export type PushAudience = "customer" | "partner";

export type StoredSubscription = {
  audience: PushAudience;
  owner_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  email: string | null;
  mobile: string | null;
  user_agent: string | null;
  updated_at: string;
};

export type PushSendInput = {
  audience: PushAudience;
  ownerId: string;
  title: string;
  body: string;
  url?: string | undefined;
  tag?: string | undefined;
  email?: string | undefined;
  mobile?: string | undefined;
};

export type PushSendResult = {
  sent: number;
  total: number;
  pushConfigured: boolean;
  fallback: { email: boolean; sms: boolean };
  note?: string | undefined;
};

type MemoryStore = { subs: Map<string, StoredSubscription> };
const memoryKey = "__mw_push_subscriptions_v1";

function memory(): Map<string, StoredSubscription> {
  const root = globalThis as unknown as Record<string, MemoryStore | undefined>;
  if (!root[memoryKey]) root[memoryKey] = { subs: new Map() };
  return root[memoryKey]!.subs;
}

function supabaseAdmin(): { url: string; key: string } | null {
  const key = readEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) return null;
  const url =
    readEnv("SUPABASE_URL") || readEnv("VITE_SUPABASE_URL") || SUPABASE_URL || "";
  if (!url) return null;
  return { url: url.replace(/\/+$/, ""), key };
}

export function pushConfigured(): boolean {
  return Boolean(readEnv("VAPID_PUBLIC_KEY") && readEnv("VAPID_PRIVATE_KEY"));
}

export function vapidPublicKey(): string {
  return readEnv("VAPID_PUBLIC_KEY");
}

export async function savePushSubscription(input: {
  audience: PushAudience;
  ownerId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  email?: string | undefined;
  mobile?: string | undefined;
  userAgent?: string | undefined;
}): Promise<{ persisted: boolean }> {
  const row: StoredSubscription = {
    audience: input.audience,
    owner_id: input.ownerId,
    endpoint: input.endpoint,
    p256dh: input.p256dh,
    auth: input.auth,
    email: input.email?.trim() || null,
    mobile: input.mobile?.trim() || null,
    user_agent: input.userAgent?.trim() || null,
    updated_at: new Date().toISOString(),
  };
  memory().set(row.endpoint, row);

  const admin = supabaseAdmin();
  if (!admin) return { persisted: false };
  try {
    const response = await fetch(`${admin.url}/rest/v1/push_subscriptions?on_conflict=endpoint`, {
      method: "POST",
      headers: {
        apikey: admin.key,
        authorization: `Bearer ${admin.key}`,
        "content-type": "application/json",
        prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(row),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      console.warn("[push] subscription not stored in Supabase:", response.status, text.slice(0, 200));
      return { persisted: false };
    }
    return { persisted: true };
  } catch (error) {
    console.warn("[push] subscription store failed:", error);
    return { persisted: false };
  }
}

async function listSubscriptions(
  audience: PushAudience,
  ownerId: string,
): Promise<StoredSubscription[]> {
  const merged = new Map<string, StoredSubscription>();
  for (const row of memory().values()) {
    if (row.audience === audience && row.owner_id === ownerId) merged.set(row.endpoint, row);
  }

  const admin = supabaseAdmin();
  if (admin) {
    try {
      const query = new URLSearchParams({
        audience: `eq.${audience}`,
        owner_id: `eq.${ownerId}`,
        select: "*",
        limit: "50",
      });
      const response = await fetch(`${admin.url}/rest/v1/push_subscriptions?${query.toString()}`, {
        headers: { apikey: admin.key, authorization: `Bearer ${admin.key}` },
      });
      if (response.ok) {
        const rows = (await response.json().catch(() => null)) as unknown;
        if (Array.isArray(rows)) {
          for (const raw of rows) {
            if (!raw || typeof raw !== "object") continue;
            const row = raw as Partial<StoredSubscription>;
            if (
              typeof row.endpoint !== "string" ||
              typeof row.p256dh !== "string" ||
              typeof row.auth !== "string"
            ) {
              continue;
            }
            const item: StoredSubscription = {
              audience,
              owner_id: ownerId,
              endpoint: row.endpoint,
              p256dh: row.p256dh,
              auth: row.auth,
              email: typeof row.email === "string" ? row.email : null,
              mobile: typeof row.mobile === "string" ? row.mobile : null,
              user_agent: typeof row.user_agent === "string" ? row.user_agent : null,
              updated_at: typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
            };
            merged.set(item.endpoint, item);
            memory().set(item.endpoint, item);
          }
        }
      }
    } catch (error) {
      console.warn("[push] subscription read failed:", error);
    }
  }

  return [...merged.values()];
}

async function removeSubscription(endpoint: string): Promise<void> {
  memory().delete(endpoint);
  const admin = supabaseAdmin();
  if (!admin) return;
  try {
    const query = new URLSearchParams({ endpoint: `eq.${endpoint}` });
    await fetch(`${admin.url}/rest/v1/push_subscriptions?${query.toString()}`, {
      method: "DELETE",
      headers: { apikey: admin.key, authorization: `Bearer ${admin.key}` },
    });
  } catch {
    /* a stale endpoint is harmless; it will fail again next time */
  }
}

/* --------------------------------------------------------------- encoding */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toAb(view: ArrayBufferView): Uint8Array<ArrayBuffer> {
  const source = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const copy = new Uint8Array(new ArrayBuffer(source.length));
  copy.set(source);
  return copy;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function encodeText(value: string): Uint8Array<ArrayBuffer> {
  return toAb(encoder.encode(value));
}

function base64UrlEncode(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

type VapidKeys = {
  publicKey: string;
  signingKey: CryptoKey;
  subject: string;
};

async function loadVapid(): Promise<VapidKeys | null> {
  const publicKey = readEnv("VAPID_PUBLIC_KEY");
  const privateKey = readEnv("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return null;
  try {
    const pub = base64UrlDecode(publicKey);
    const priv = base64UrlDecode(privateKey);
    if (pub.length !== 65 || pub[0] !== 4 || priv.length !== 32) return null;
    const jwk: JsonWebKey = {
      kty: "EC",
      crv: "P-256",
      x: base64UrlEncode(pub.slice(1, 33)),
      y: base64UrlEncode(pub.slice(33, 65)),
      d: base64UrlEncode(priv),
      ext: true,
    };
    const signingKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    return {
      publicKey,
      signingKey,
      subject: readEnv("VAPID_SUBJECT") || "mailto:admin@motorwallah.com",
    };
  } catch (error) {
    console.warn("[push] invalid VAPID keys:", error);
    return null;
  }
}

async function vapidAuthorization(endpoint: string, keys: VapidKeys): Promise<string> {
  const target = new URL(endpoint);
  const audience = `${target.protocol}//${target.host}`;
  const header = base64UrlEncode(encodeText(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = base64UrlEncode(
    encodeText(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: keys.subject,
      }),
    ),
  );
  const unsigned = encodeText(`${header}.${payload}`);
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keys.signingKey,
    unsigned,
  );
  return `vapid t=${header}.${payload}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

async function encryptPayload(
  plaintext: Uint8Array<ArrayBuffer>,
  uaPublicBytes: Uint8Array<ArrayBuffer>,
  authSecret: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const ephemeral = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const asPublic = toAb(new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey)));

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = toAb(
    new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: uaPublicKey }, ephemeral.privateKey, 256),
    ),
  );

  const ikmKey = await crypto.subtle.importKey("raw", ecdhSecret, "HKDF", false, ["deriveBits"]);
  const keyInfo = concatBytes(
    encodeText("WebPush: info\0"),
    uaPublicBytes,
    asPublic,
  );
  const prk = toAb(
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: authSecret, info: keyInfo },
        ikmKey,
        256,
      ),
    ),
  );

  const prkKey = await crypto.subtle.importKey("raw", prk, "HKDF", false, ["deriveBits"]);
  const salt = toAb(crypto.getRandomValues(new Uint8Array(16)));
  const cek = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: encodeText("Content-Encoding: aes128gcm\0"),
    },
    prkKey,
    128,
  );
  const nonce = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: encodeText("Content-Encoding: nonce\0"),
    },
    prkKey,
    96,
  );

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = concatBytes(plaintext, new Uint8Array([2]));
  const cipher = toAb(
    new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record)),
  );

  const recordSize = new Uint8Array(new ArrayBuffer(4));
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concatBytes(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, cipher);
}

async function sendWebPush(
  subscription: StoredSubscription,
  payload: string,
  keys: VapidKeys,
): Promise<{ ok: boolean; remove: boolean }> {
  try {
    const uaPublic = base64UrlDecode(subscription.p256dh);
    const authSecret = base64UrlDecode(subscription.auth);
    const body = await encryptPayload(encodeText(payload), uaPublic, authSecret);
    const authorization = await vapidAuthorization(subscription.endpoint, keys);
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        authorization,
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: "86400",
        urgency: "high",
      },
      body,
    });
    if (response.ok) return { ok: true, remove: false };
    return { ok: false, remove: response.status === 404 || response.status === 410 };
  } catch (error) {
    console.warn("[push] send failed:", error);
    return { ok: false, remove: false };
  }
}

/* --------------------------------------------------------------- fallback */

async function lookupCustomerEmail(mobile: string): Promise<string> {
  const admin = supabaseAdmin();
  if (!admin || !mobile) return "";
  try {
    const query = new URLSearchParams({
      mobile: `eq.${mobile}`,
      select: "email",
      limit: "1",
    });
    const response = await fetch(`${admin.url}/rest/v1/profiles?${query.toString()}`, {
      headers: { apikey: admin.key, authorization: `Bearer ${admin.key}` },
    });
    if (!response.ok) return "";
    const rows = (await response.json().catch(() => null)) as unknown;
    if (!Array.isArray(rows) || rows.length === 0) return "";
    const first = rows[0] as { email?: unknown } | null;
    return typeof first?.email === "string" ? first.email.trim() : "";
  } catch {
    return "";
  }
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function sendFallback(input: {
  email: string;
  mobile: string;
  title: string;
  body: string;
  link: string;
}): Promise<{ email: boolean; sms: boolean }> {
  let emailSent = false;
  let smsSent = false;

  if (input.email) {
    const result = await sendEmail({
      to: input.email,
      subject: `Motor Wallah — ${input.title}`,
      text: `${input.body}${input.link ? `\n\n${input.link}` : ""}`,
      html: `<p>${escapeHtml(input.body)}</p>${input.link ? `<p><a href="${escapeHtml(input.link)}">Open Motor Wallah</a></p>` : ""}`,
    }).catch(() => ({ ok: false as const }));
    emailSent = result.ok;
  }

  if (input.mobile && otpProviderConfigured()) {
    const text = `${input.title} ${input.body}${input.link ? ` ${input.link}` : ""}`.trim();
    const result = await sendSmsMessage(input.mobile, text).catch(() => ({ ok: false }));
    smsSent = result.ok;
  }

  return { email: emailSent, sms: smsSent };
}

/* ------------------------------------------------------------------ public */

export async function deliverPush(
  input: PushSendInput,
  origin = "",
): Promise<PushSendResult> {
  const subs = await listSubscriptions(input.audience, input.ownerId);
  const vapid = await loadVapid();
  const url = input.url?.trim() || "/";
  const tag = input.tag?.trim() || "mw-push";
  const payload = JSON.stringify({
    title: input.title,
    body: input.body,
    url,
    tag,
  });

  let sent = 0;
  if (vapid && subs.length > 0) {
    for (const sub of subs) {
      const result = await sendWebPush(sub, payload, vapid);
      if (result.ok) sent += 1;
      if (result.remove) await removeSubscription(sub.endpoint);
    }
  }

  let fallback = { email: false, sms: false };
  if (sent === 0) {
    const mobile = input.mobile?.trim() || "";
    const email =
      input.email?.trim() || (input.audience === "customer" && mobile ? await lookupCustomerEmail(mobile) : "");
    const link = /^https?:\/\//i.test(url) ? url : origin ? `${origin.replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}` : url;
    fallback = await sendFallback({
      email,
      mobile,
      title: input.title,
      body: input.body,
      link,
    });
  }

  return {
    sent,
    total: subs.length,
    pushConfigured: Boolean(vapid),
    fallback,
    ...(vapid ? {} : { note: "VAPID keys are not configured on the server." }),
  };
}
