/**
 * POST /api/auth/lockout — shared server lockout for partner and dealer logins.
 *
 * body: { scope: "partner" | "dealer", identity, action: "check" | "fail" | "success" }
 *
 * Five wrong passwords in 15 minutes lock the identity for 15 minutes. The
 * counter lives on the server (public.login_attempts / KV), never in
 * localStorage.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { json, preflight, readJson } from "@/lib/api/http";
import { consumeRateLimit } from "@/lib/server/store";
import {
  LOCKED_MESSAGE,
  checkLoginLock,
  clearLoginFailures,
  recordLoginFailure,
} from "@/lib/server/login-lockout";

const schema = z.object({
  scope: z.enum(["partner", "dealer"]),
  identity: z.string().trim().min(1).max(200),
  action: z.enum(["check", "fail", "success"]),
});

export const Route = createFileRoute("/api/auth/lockout")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const ip =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "unknown";
        const limited = await consumeRateLimit(`lockout:${ip}`, 60, 10 * 60);
        if (!limited.allowed) {
          return json(
            { error: { code: "conflict", message: "Too many requests. Wait a few minutes." } },
            429,
            { "retry-after": String(limited.retryAfterSeconds) },
          );
        }

        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return json({ error: { code: "bad_request", message: "Invalid lockout request." } }, 400);
        }
        const { scope, identity, action } = parsed.data;

        if (action === "check") {
          const state = await checkLoginLock(scope, identity);
          return json({
            data: {
              locked: state.locked,
              retryAfterSeconds: state.retryAfterSeconds,
              remaining: state.remaining,
              ...(state.locked ? { message: LOCKED_MESSAGE } : {}),
            },
          });
        }
        if (action === "success") {
          await clearLoginFailures(scope, identity);
          return json({ data: { ok: true, locked: false } });
        }
        const state = await recordLoginFailure(scope, identity);
        return json({
          data: {
            locked: state.locked,
            retryAfterSeconds: state.retryAfterSeconds,
            remaining: state.remaining,
            ...(state.locked ? { message: LOCKED_MESSAGE } : {}),
          },
        });
      },
    },
  },
});
