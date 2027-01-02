/**
 * GET/POST /api/loyalty — server-side loyalty wallet (KHULA fix 5).
 *
 * GET  ?mobile=9876543210            → balance from public.loyalty_wallets
 * POST { action: "redeem", mobile, points, ref }
 *        → spend points once per ref; capped at 30 (platform fee)
 *
 * Earning is done only by the server (spin_play, and /api/orders after a paid
 * order is saved). There is no public "add arbitrary points" action.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { json, preflight, readJson } from "@/lib/api/http";
import { serverSupabase, serviceConfigured } from "@/lib/server/admin-supabase";

const normalise = (raw: string) => raw.replace(/\D/g, "").slice(-10);
const mobileOk = (mobile: string) => /^[6-9]\d{9}$/.test(mobile);

const schema = z.object({
  action: z.literal("redeem"),
  mobile: z.string().trim().min(8).max(20),
  points: z.number().finite().min(0).max(30),
  ref: z.string().trim().min(2).max(120),
});

export const Route = createFileRoute("/api/loyalty")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mobile = normalise(url.searchParams.get("mobile") ?? "");
        if (!mobileOk(mobile)) {
          return json(
            { error: { code: "bad_request", message: "Enter a valid 10-digit mobile number." } },
            400,
          );
        }
        if (!serviceConfigured()) {
          return json(
            { error: { code: "database_not_ready", message: "Loyalty service is not configured." } },
            503,
          );
        }
        try {
          const { data, error } = await serverSupabase().rpc("loyalty_balance", {
            p_mobile: mobile,
          });
          if (error) {
            return json(
              { error: { code: "server_error", message: "Could not read the loyalty wallet." } },
              503,
            );
          }
          return json({ data: { ok: true, mobile, points: Number(data ?? 0) } });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not read the loyalty wallet." } },
            503,
          );
        }
      },
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return json(
            { error: { code: "bad_request", message: "Enter a valid wallet request." } },
            400,
          );
        }
        const mobile = normalise(parsed.data.mobile);
        if (!mobileOk(mobile)) {
          return json(
            { error: { code: "bad_request", message: "Enter a valid 10-digit mobile number." } },
            400,
          );
        }
        if (!serviceConfigured()) {
          return json(
            { error: { code: "database_not_ready", message: "Loyalty service is not configured." } },
            503,
          );
        }
        try {
          const { data, error } = await serverSupabase().rpc("loyalty_redeem", {
            p_mobile: mobile,
            p_points: Math.floor(parsed.data.points),
            p_ref: parsed.data.ref,
          });
          if (error) {
            return json(
              { error: { code: "server_error", message: "Could not redeem the points." } },
              503,
            );
          }
          const result = data as Record<string, unknown> | null;
          if (!result || result["ok"] !== true) {
            return json(
              {
                error: {
                  code: "bad_request",
                  message: String(result?.["error"] ?? "No points to apply."),
                },
              },
              400,
            );
          }
          return json({
            data: {
              ok: true,
              discount: Number(result["discount"] ?? 0),
              points: Number(result["points"] ?? 0),
            },
          });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not redeem the points." } },
            503,
          );
        }
      },
    },
  },
});
