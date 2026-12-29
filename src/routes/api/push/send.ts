/**
 * POST /api/push/send — send one system push notification.
 *
 * Body: { audience, ownerId, title, body, url?, tag?, email?, mobile? }
 *
 * Sends a Web Push message to every saved device for that customer/partner.
 * If no device receives it (permission denied, unsupported browser, no
 * subscription), it falls back to email and SMS when those services are
 * configured. The response never throws: the calling feature has already
 * saved its change.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { deliverPush } from "@/lib/server/push-service";

const schema = z.object({
  audience: z.enum(["customer", "partner"]),
  ownerId: z.string().trim().min(1).max(160),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(500),
  url: z.string().trim().max(500).optional(),
  tag: z.string().trim().max(120).optional(),
  email: z.string().trim().email().max(200).optional(),
  mobile: z.string().trim().max(20).optional(),
});

export const Route = createFileRoute("/api/push/send")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "Push notification details are not valid.");
        }
        let origin = "";
        try {
          origin = new URL(request.url).origin;
        } catch {
          origin = "";
        }
        try {
          const result = await deliverPush(parsed.data, origin);
          return json({ data: result });
        } catch (error) {
          console.warn("[push] send route failed:", error);
          return apiError("server_error", "The push notification could not be sent.");
        }
      },
      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
