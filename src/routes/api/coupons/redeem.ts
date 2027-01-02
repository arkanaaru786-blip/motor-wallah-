/**
 * POST /api/coupons/redeem — mark a Spin & Win coupon used (KHULA fix 5).
 *
 * The used flag is checked and set atomically inside public.redeem_coupon().
 * A second attempt returns 409 "This coupon has already been used."
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { json, preflight, readJson } from "@/lib/api/http";
import { serverSupabase, serviceConfigured } from "@/lib/server/admin-supabase";

const schema = z.object({ code: z.string().trim().min(3).max(40) });

export const Route = createFileRoute("/api/coupons/redeem")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return json({ error: { code: "bad_request", message: "Enter a coupon code." } }, 400);
        }
        if (!serviceConfigured()) {
          return json(
            { error: { code: "database_not_ready", message: "Coupon service is not configured." } },
            503,
          );
        }
        try {
          const { data, error } = await serverSupabase().rpc("redeem_coupon", {
            p_code: parsed.data.code.toUpperCase(),
          });
          if (error) {
            return json(
              { error: { code: "server_error", message: "Could not check the coupon." } },
              503,
            );
          }
          const result = data as Record<string, unknown> | null;
          if (!result || result["ok"] !== true) {
            const message = String(result?.["error"] ?? "That coupon code is not valid.");
            const status = /already been used/i.test(message) ? 409 : 400;
            return json(
              { error: { code: status === 409 ? "conflict" : "bad_request", message } },
              status,
            );
          }
          return json({
            data: {
              ok: true,
              code: String(result["code"] ?? parsed.data.code.toUpperCase()),
              prize: String(result["prize"] ?? ""),
              points: Number(result["points"] ?? 0),
            },
          });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not check the coupon." } },
            503,
          );
        }
      },
    },
  },
});
