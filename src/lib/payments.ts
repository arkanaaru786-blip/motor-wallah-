/**
 * Razorpay payment endpoints (server only).
 *
 * These are TanStack Start server functions: the browser calls them like a
 * normal async function, but `handler` bodies are stripped from the client
 * bundle and executed on the server, which is how the Key Secret stays private.
 *
 *   createRazorpayOrder  -> POST equivalent of /api/create-order
 *   verifyRazorpayPayment-> POST equivalent of /api/verify-payment
 *
 * Razorpay's REST API is called with `fetch` + HTTP Basic auth instead of their
 * node SDK: the SDK is CommonJS and drags Node networking into the bundle,
 * while a single orders call needs no more than this.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { hmacSha256Hex, isValidRazorpaySignature } from "@/lib/payment-signature";

/**
 * Real gateway unless RAZORPAY_API_BASE points somewhere else, which is only
 * used to exercise the checkout against a local stub during development.
 */
function ordersUrl(): string {
  const base = pickEnv("RAZORPAY_API_BASE") || "https://api.razorpay.com";
  return `${base.replace(/\/+$/, "")}/v1/orders`;
}

function paymentLinksUrl(): string {
  const base = pickEnv("RAZORPAY_API_BASE") || "https://api.razorpay.com";
  return `${base.replace(/\/+$/, "")}/v1/payment_links`;
}

/**
 * Dev servers and plain Node processes do not read `.env.local` into
 * `process.env` the way Vite does for `import.meta.env`, so load it lazily on
 * the server. The secret is only ever read here — never through a VITE_ name,
 * which would compile it into the browser bundle.
 */
function loadLocalEnv(): void {
  if (typeof process === "undefined" || typeof process.loadEnvFile !== "function") return;
  for (const file of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(file);
    } catch {
      /* file absent — the deployment supplies real environment variables */
    }
  }
}

type Env = { keyId: string; keySecret: string };

type EnvMap = Record<string, string | undefined>;

/**
 * Every place a runtime may keep its environment.
 *
 * Nitro's Cloudflare runtime assigns the Worker's bindings to
 * `globalThis.__env__` on each invocation, while Node and `nodejs_compat`
 * expose them through `process.env`. Some deployments populate only one of
 * the two, so both are consulted (Cloudflare's `env` first: it is the value
 * the dashboard actually configures).
 */
function runtimeEnvs(): EnvMap[] {
  const maps: EnvMap[] = [];
  const globalEnv = (globalThis as { __env__?: unknown }).__env__;
  if (globalEnv && typeof globalEnv === "object") maps.push(globalEnv as EnvMap);
  if (typeof process !== "undefined" && process.env) maps.push(process.env as EnvMap);
  return maps;
}

/**
 * Which of the expected names the Worker can see right now. Names only — a
 * binding's value is never included, so this is safe to show in an error.
 */
function describeEnv(): string {
  const maps = runtimeEnvs();
  return ["RAZORPAY_KEY_ID", "VITE_RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"]
    .map((name) => `${name}=${pickEnv(name, maps) ? "set" : "missing"}`)
    .join(", ");
}

/** First non-empty string for `name`, or "" when nothing is configured. */
function pickEnv(name: string, maps: EnvMap[] = runtimeEnvs()): string {
  for (const map of maps) {
    const value = map[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/** A placeholder left in the file must never be sent to Razorpay as a secret. */
function isPlaceholderSecret(secret: string): boolean {
  return secret === "" || /^YOUR_SECRET|^your_secret|_HERE$/i.test(secret);
}

function readRuntimeEnv(): Env {
  const maps = runtimeEnvs();
  return {
    keyId: pickEnv("VITE_RAZORPAY_KEY_ID", maps) || pickEnv("RAZORPAY_KEY_ID", maps),
    keySecret: pickEnv("RAZORPAY_KEY_SECRET", maps),
  };
}

/**
 * Real environment variables always win. `.env.local` is only read when the
 * runtime has no usable values, so a deployment's injected secret is never
 * replaced by a developer's local placeholder.
 */
function readEnv(): Env {
  const current = readRuntimeEnv();
  if (current.keyId && !isPlaceholderSecret(current.keySecret)) return current;
  loadLocalEnv();
  const loaded = readRuntimeEnv();
  return {
    keyId: current.keyId || loaded.keyId,
    keySecret: !isPlaceholderSecret(current.keySecret) ? current.keySecret : loaded.keySecret,
  };
}

export type CreateOrderResult =
  | {
      ok: true;
      orderId: string;
      /** Charge amount in paise, exactly as Razorpay holds it. */
      amount: number;
      currency: string;
      keyId: string;
    }
  | { ok: false; code: "not_configured" | "gateway_error"; message: string };

export type VerifyPaymentResult =
  | { ok: true; verified: true; orderId: string; paymentId: string }
  | { ok: true; verified: false; orderId: string; paymentId: string; message: string }
  | { ok: false; code: "not_configured" | "bad_request"; message: string };

const createOrderInput = z.object({
  /** Order total in rupees; converted to paise here so the client cannot mis-scale it. */
  amount: z.number().finite().min(1).max(500000),
  /** Our own order reference, shown in the Razorpay dashboard. */
  receipt: z.string().min(3).max(40),
  description: z.string().max(200).optional(),
  notes: z.record(z.string(), z.string().max(500)).optional(),
});

export const createRazorpayOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) => createOrderInput.parse(input))
  .handler(async ({ data }): Promise<CreateOrderResult> => {
    const { keyId, keySecret } = readEnv();

    if (!keyId || isPlaceholderSecret(keySecret)) {
      const missing = [
        !keyId ? "RAZORPAY_KEY_ID (or VITE_RAZORPAY_KEY_ID)" : "",
        isPlaceholderSecret(keySecret) ? "RAZORPAY_KEY_SECRET" : "",
      ]
        .filter(Boolean)
        .join(" and ");
      return {
        ok: false,
        code: "not_configured",
        message:
          `Online payment is not switched on yet. Add ${missing} to the Worker environment ` +
          `(Cloudflare → Workers → this Worker → Settings → Variables) and redeploy. ` +
          `The Worker can currently see: ${describeEnv()}.`,
      };
    }

    const amountPaise = Math.round(data.amount * 100);
    const auth = btoa(`${keyId}:${keySecret}`);

    try {
      const response = await fetch(ordersUrl(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Basic ${auth}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: "INR",
          receipt: data.receipt,
          payment_capture: 1,
          notes: { ...data.notes, description: data.description ?? "" },
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        id?: string;
        amount?: number;
        currency?: string;
        error?: { description?: string };
      } | null;

      if (!response.ok || !body?.id) {
        // The gateway's message is safe to surface; credentials are never echoed.
        return {
          ok: false,
          code: "gateway_error",
          message:
            body?.error?.description ??
            `Razorpay rejected the order request (HTTP ${response.status}).`,
        };
      }

      return {
        ok: true,
        orderId: body.id,
        amount: body.amount ?? amountPaise,
        currency: body.currency ?? "INR",
        keyId,
      };
    } catch {
      return {
        ok: false,
        code: "gateway_error",
        message: "Could not reach Razorpay. Check the connection and try again.",
      };
    }
  });

const verifyInput = z.object({
  orderId: z.string().min(4).max(120),
  paymentId: z.string().min(4).max(120),
  signature: z.string().min(8).max(256),
});

/* ------------------------------------------------- payment links (80/20) */

export type CreatePaymentLinkResult =
  | { ok: true; linkId: string; shortUrl: string; amount: number }
  | { ok: false; code: "not_configured" | "gateway_error"; message: string };

const paymentLinkInput = z.object({
  /** Rupees; converted to paise here. */
  amount: z.number().finite().min(1).max(500000),
  /** Our booking reference (enquiry id), kept under Razorpay's 40-char limit. */
  referenceId: z.string().min(3).max(40),
  description: z.string().max(200).optional(),
  customerName: z.string().min(1).max(120),
  customerMobile: z.string().min(6).max(20),
  /** Where Razorpay sends the customer after payment. */
  callbackUrl: z.string().url().optional(),
  notes: z.record(z.string(), z.string().max(500)).optional(),
});

/** Create a Razorpay Payment Link (hosted checkout URL) for one instalment. */
export const createRazorpayPaymentLink = createServerFn({ method: "POST" })
  .validator((input: unknown) => paymentLinkInput.parse(input))
  .handler(async ({ data }): Promise<CreatePaymentLinkResult> => {
    const { keyId, keySecret } = readEnv();
    if (!keyId || isPlaceholderSecret(keySecret)) {
      return {
        ok: false,
        code: "not_configured",
        message: "Online payment is not switched on yet, so a payment link could not be created.",
      };
    }
    const amountPaise = Math.round(data.amount * 100);
    const auth = btoa(`${keyId}:${keySecret}`);
    const body: Record<string, unknown> = {
      amount: amountPaise,
      currency: "INR",
      accept_partial: false,
      reference_id: data.referenceId,
      description: data.description ?? "",
      customer: { name: data.customerName, contact: data.customerMobile },
      notify: { sms: true, email: false },
      reminder_enable: false,
      notes: { ...(data.notes ?? {}), description: data.description ?? "" },
    };
    if (data.callbackUrl) {
      body["callback_url"] = data.callbackUrl;
      body["callback_method"] = "get";
    }
    try {
      const response = await fetch(paymentLinksUrl(), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Basic ${auth}` },
        body: JSON.stringify(body),
      });
      const result = (await response.json().catch(() => null)) as {
        id?: string;
        short_url?: string;
        amount?: number;
        error?: { description?: string };
      } | null;
      if (!response.ok || !result?.id || !result.short_url) {
        return {
          ok: false,
          code: "gateway_error",
          message:
            result?.error?.description ??
            `Razorpay rejected the payment link request (HTTP ${response.status}).`,
        };
      }
      return {
        ok: true,
        linkId: result.id,
        shortUrl: result.short_url,
        amount: result.amount ?? amountPaise,
      };
    } catch {
      return {
        ok: false,
        code: "gateway_error",
        message: "Could not reach Razorpay. Check the connection and try again.",
      };
    }
  });

const verifyLinkInput = z.object({
  linkId: z.string().min(4).max(120),
  referenceId: z.string().min(1).max(120),
  status: z.string().min(1).max(40),
  paymentId: z.string().min(4).max(120),
  signature: z.string().min(8).max(256),
});

/**
 * Verify the signature Razorpay adds when the customer returns from a
 * Payment Link: HMAC-SHA256 of linkId|referenceId|status|paymentId.
 */
export const verifyRazorpayPaymentLink = createServerFn({ method: "POST" })
  .validator((input: unknown) => verifyLinkInput.parse(input))
  .handler(async ({ data }): Promise<VerifyPaymentResult> => {
    const { keySecret } = readEnv();
    if (isPlaceholderSecret(keySecret)) {
      return {
        ok: false,
        code: "not_configured",
        message: "Payment verification is not configured on the server.",
      };
    }
    const expected = await hmacSha256Hex(
      `${data.linkId}|${data.referenceId}|${data.status}|${data.paymentId}`,
      keySecret,
    );
    const provided = data.signature.trim().toLowerCase();
    let same = expected.length === provided.length;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ (provided.charCodeAt(i) || 0);
    same = same && diff === 0;
    if (!same || data.status.toLowerCase() !== "paid") {
      return {
        ok: true,
        verified: false,
        orderId: data.linkId,
        paymentId: data.paymentId,
        message: "This payment link could not be verified, so the job was not marked paid.",
      };
    }
    return { ok: true, verified: true, orderId: data.linkId, paymentId: data.paymentId };
  });

export const verifyRazorpayPayment = createServerFn({ method: "POST" })
  .validator((input: unknown) => verifyInput.parse(input))
  .handler(async ({ data }): Promise<VerifyPaymentResult> => {
    const { keySecret } = readEnv();

    if (isPlaceholderSecret(keySecret)) {
      return {
        ok: false,
        code: "not_configured",
        message: "Payment verification is not configured on the server.",
      };
    }

    const verified = await isValidRazorpaySignature({
      orderId: data.orderId,
      paymentId: data.paymentId,
      signature: data.signature,
      secret: keySecret,
    });

    if (!verified) {
      return {
        ok: true,
        verified: false,
        orderId: data.orderId,
        paymentId: data.paymentId,
        message: "This payment could not be verified, so the order was not marked paid.",
      };
    }

    return { ok: true, verified: true, orderId: data.orderId, paymentId: data.paymentId };
  });
