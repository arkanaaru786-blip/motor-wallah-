/**
 * POST /api/push/subscribe — save one browser push subscription.
 *
 * Body: { audience, ownerId, subscription: { endpoint, keys: { p256dh, auth } },
 *         email?, mobile? }
 *
 * Stored in public.push_subscriptions with the service role key, with an
 * in-memory copy as a local-preview fallback.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { savePushSubscription } from "@/lib/server/push-service";

const schema = z.object({
  audience: z.enum(["customer", "partner"]),
  ownerId: z.string().trim().min(1).max(160),
  subscription: z.object({
    endpoint: z.string().trim().url().max(2048),
    keys: z.object({
      p256dh: z.string().trim().min(16).max(512),
      auth: z.string().trim().min(8).max(512),
    }),
  }),
  email: z.string().trim().email().max(200).optional(),
  mobile: z.string().trim().max(20).optional(),
});

export const Route = createFileRoute("/api/push/subscribe")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "Push subscription details are not valid.");
        }
        const data = parsed.data;
        const result = await savePushSubscription({
          audience: data.audience,
          ownerId: data.ownerId,
          endpoint: data.subscription.endpoint,
          p256dh: data.subscription.keys.p256dh,
          auth: data.subscription.keys.auth,
          email: data.email,
          mobile: data.mobile,
          userAgent: request.headers.get("user-agent") ?? undefined,
        });
        return json({ data: { saved: true, persisted: result.persisted } });
      },
      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
