/**
 * POST /api/spin — server-side Spin & Win (KHULA fix 5).
 *
 * The daily claim, the prize, the points and the coupon code are created in
 * one database transaction (public.spin_play). The browser only sends the
 * mobile number.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { json, preflight, readJson } from "@/lib/api/http";
import { serverSupabase, serviceConfigured } from "@/lib/server/admin-supabase";
import { consumeRateLimit } from "@/lib/server/store";

const schema = z.object({ mobile: z.string().trim().min(8).max(20) });

const normalise = (raw: string) => raw.replace(/\D/g, "").slice(-10);

export const Route = createFileRoute("/api/spin")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const ip =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "unknown";
        const limited = await consumeRateLimit(`spin:${ip}`, 30, 10 * 60);
        if (!limited.allowed) {
          return json(
            { error: { code: "conflict", message: "Too many spins from this network. Wait a few minutes." } },
            429,
            { "retry-after": String(limited.retryAfterSeconds) },
          );
        }

        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return json(
            { error: { code: "bad_request", message: "Enter a valid 10-digit Indian mobile number." } },
            400,
          );
        }
        const mobile = normalise(parsed.data.mobile);
        if (!/^[6-9]\d{9}$/.test(mobile)) {
          return json(
            { error: { code: "bad_request", message: "Enter a valid 10-digit Indian mobile number." } },
            400,
          );
        }
        if (!serviceConfigured()) {
          return json(
            { error: { code: "database_not_ready", message: "Spin service is not configured." } },
            503,
          );
        }

        try {
          const { data, error } = await serverSupabase().rpc("spin_play", { p_mobile: mobile });
          if (error) {
            return json(
              { error: { code: "server_error", message: "Could not record the spin." } },
              503,
            );
          }
          const result = data as Record<string, unknown> | null;
          if (!result || result["ok"] !== true) {
            return json(
              {
                error: {
                  code: "conflict",
                  message:
                    String(result?.["error"] ?? "") ||
                    "You have already used your spin today. Come back tomorrow!",
                },
              },
              409,
            );
          }
          return json({
            data: {
              ok: true,
              slice: Number(result["slice"] ?? 0),
              prizeId: String(result["prize_id"] ?? ""),
              prize: String(result["prize"] ?? ""),
              points: Number(result["points"] ?? 0),
              awarded: Number(result["awarded"] ?? 0),
              balance: Number(result["balance"] ?? 0),
              code: String(result["code"] ?? ""),
              mobile: String(result["mobile"] ?? mobile),
              createdAt: String(result["created_at"] ?? new Date().toISOString()),
            },
          });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not record the spin." } },
            503,
          );
        }
      },
    },
  },
});
