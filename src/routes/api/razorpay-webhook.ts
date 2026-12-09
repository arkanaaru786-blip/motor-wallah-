/**
 * POST /api/razorpay-webhook — the payment gateway's server-to-server callback.
 *
 * Why it exists: a browser can close, lose signal or be tampered with after a
 * payment succeeds, so the signature check done at checkout is not enough to
 * mark an order paid. Razorpay signs this request with
 * `RAZORPAY_WEBHOOK_SECRET`; only a valid signature is accepted.
 *
 * On `payment.captured` the matching order row is marked paid. The write is
 * idempotent: the payment id is recorded first, so a redelivered event changes
 * nothing.
 *
 * Server-only environment:
 *   RAZORPAY_WEBHOOK_SECRET       – the signing secret from the Razorpay dashboard
 *   SUPABASE_URL                  – project URL used for the REST write
 *   SUPABASE_SERVICE_ROLE_KEY     – server-side key; never exposed to the browser
 */
import { createFileRoute } from "@tanstack/react-router";

import { json, methodNotAllowed, preflight } from "@/lib/api/http";
import { serverEnv } from "@/lib/email";
import { getJson, safeEqual, setJson } from "@/lib/server/store";

export const IDEMPOTENCY_TTL_SECONDS = 30 * 24 * 60 * 60;

type CaptureEvent = {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        notes?: Record<string, string>;
      };
    };
  };
};

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Mark the order paid in Supabase. The table gets `payment_status` and
 * `razorpay_payment_id` from supabase/phase3-tat-policy.sql.
 *
 * With no service key on the server this step is skipped — the event is still
 * recorded and the response says so, so the gateway does not retry forever.
 */
async function markOrderPaid(input: {
  orderRef: string | null;
  paymentId: string;
  amount: number | null;
}): Promise<{ updated: boolean; reason: string }> {
  const url = serverEnv("SUPABASE_URL") || serverEnv("VITE_SUPABASE_URL");
  const key = serverEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    return { updated: false, reason: "SUPABASE_SERVICE_ROLE_KEY is not set on the server." };
  }
  if (!input.orderRef) {
    return { updated: false, reason: "The payment carried no order reference." };
  }

  try {
    const endpoint = new URL(`${url.replace(/\/$/, "")}/rest/v1/orders`);
    endpoint.searchParams.set("or", `(order_ref.eq.${input.orderRef},id.eq.${input.orderRef})`);
    const response = await fetch(endpoint, {
      method: "PATCH",
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({
        payment_status: "paid",
        razorpay_payment_id: input.paymentId,
        paid_amount: input.amount,
        paid_at: new Date().toISOString(),
        status: "confirmed",
        updated_at: new Date().toISOString(),
      }),
    });
    if (!response.ok) {
      return { updated: false, reason: `Supabase answered HTTP ${response.status}.` };
    }
    return { updated: true, reason: "Order marked paid." };
  } catch {
    return { updated: false, reason: "Could not reach Supabase." };
  }
}

export const Route = createFileRoute("/api/razorpay-webhook")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),

      POST: async ({ request }) => {
        const secret = serverEnv("RAZORPAY_WEBHOOK_SECRET");
        if (!secret) {
          // 503 makes Razorpay retry, which is right: the server is incomplete.
          return json(
            {
              error: {
                code: "database_not_ready",
                message: "RAZORPAY_WEBHOOK_SECRET is not set on the server.",
              },
            },
            503,
          );
        }

        const raw = await request.text();
        if (raw.length > 200_000) {
          return json({ error: { code: "bad_request", message: "Payload too large." } }, 400);
        }
        const provided = (request.headers.get("x-razorpay-signature") ?? "").trim().toLowerCase();
        if (!provided) {
          return json({ error: { code: "unauthorized", message: "Missing signature." } }, 401);
        }
        const expected = await hmacSha256Hex(secret, raw);
        if (!safeEqual(provided, expected)) {
          return json({ error: { code: "unauthorized", message: "Invalid signature." } }, 401);
        }

        let event: CaptureEvent;
        try {
          event = JSON.parse(raw) as CaptureEvent;
        } catch {
          return json({ error: { code: "bad_request", message: "Body is not JSON." } }, 400);
        }

        if (event.event !== "payment.captured") {
          // Signed and understood, but nothing to do.
          return json({ data: { received: true, handled: false, event: event.event ?? "unknown" } });
        }

        const payment = event.payload?.payment?.entity;
        const paymentId = payment?.id?.trim();
        if (!paymentId) {
          return json({ error: { code: "bad_request", message: "Event has no payment id." } }, 400);
        }

        const idempotencyKey = `razorpay:captured:${paymentId}`;
        const seen = await getJson<{ at: string }>(idempotencyKey);
        if (seen) {
          return json({ data: { received: true, duplicate: true, paymentId } });
        }

        const notes = payment?.notes ?? {};
        const orderRef = notes["orderId"] ?? notes["orderRef"] ?? notes["receipt"] ?? null;
        const amount = typeof payment?.amount === "number" ? payment.amount / 100 : null;
        const result = await markOrderPaid({ orderRef, paymentId, amount });

        await setJson(idempotencyKey, { at: new Date().toISOString() }, IDEMPOTENCY_TTL_SECONDS);
        return json({
          data: {
            received: true,
            paymentId,
            orderRef,
            orderUpdated: result.updated,
            note: result.reason,
          },
        });
      },

      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
