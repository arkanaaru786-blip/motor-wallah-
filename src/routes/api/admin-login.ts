/**
 * POST /api/admin-login — server-side staff sign-in with lockout (KHULA fix 1+2).
 *
 * Verifies the password with Supabase Auth, then checks public.staff through the
 * service role. Five failures in 15 minutes answer HTTP 429.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { json, preflight, readJson } from "@/lib/api/http";
import { serverEnv } from "@/lib/email";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase";
import { serverSupabase } from "@/lib/server/admin-supabase";
import {
  LOCKED_MESSAGE,
  checkLoginLock,
  clearLoginFailures,
  recordLoginFailure,
} from "@/lib/server/login-lockout";

const schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
  captchaToken: z.string().trim().max(4096).optional(),
});

type AuthResponse = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
  user: { id: string; email?: string };
};

type AuthErrorResponse = AuthResponse & {
  error_description?: string;
  msg?: string;
  error?: string;
};

export const Route = createFileRoute("/api/admin-login")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return json(
            { error: { code: "bad_request", message: "Enter your email address and password." } },
            400,
          );
        }
        const email = parsed.data.email.toLowerCase();
        const password = parsed.data.password;

        const lock = await checkLoginLock("admin", email);
        if (lock.locked) {
          return json(
            { error: { code: "too_many_requests", message: LOCKED_MESSAGE } },
            429,
            { "retry-after": String(lock.retryAfterSeconds) },
          );
        }

        const endpoint = new URL(`${SUPABASE_URL.replace(/\/$/, "")}/auth/v1/token`);
        endpoint.searchParams.set("grant_type", "password");
        const authBody: Record<string, unknown> = { email, password };
        if (parsed.data.captchaToken) {
          authBody["gotrue_meta_security"] = { captcha_token: parsed.data.captchaToken };
        }

        let session: AuthResponse;
        try {
          const response = await fetch(endpoint, {
            method: "POST",
            headers: {
              apikey: SUPABASE_PUBLISHABLE_KEY,
              "content-type": "application/json",
            },
            body: JSON.stringify(authBody),
          });
          const payload = (await response.json().catch(() => null)) as
            | AuthErrorResponse
            | null;

          if (!response.ok || !payload?.access_token || !payload.user?.id) {
            const messageText =
              payload?.error_description ?? payload?.msg ?? payload?.error ?? "";
            const failed = await recordLoginFailure("admin", email);
            if (failed.locked) {
              return json(
                { error: { code: "too_many_requests", message: LOCKED_MESSAGE } },
                429,
                { "retry-after": String(failed.retryAfterSeconds) },
              );
            }
            const friendly = /invalid login credentials|invalid_grant/i.test(messageText)
              ? "That email and password do not match a user in this project."
              : /rate limit/i.test(messageText)
                ? "Too many requests. Wait a little and try again."
                : messageText || "Sign-in was not accepted.";
            return json({ error: { code: "unauthorized", message: friendly } }, 401);
          }
          session = payload;
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not reach the sign-in service." } },
            502,
          );
        }

        // The password was right: the account must also be in public.staff.
        const userId = session.user.id;
        try {
          const admin = serverSupabase();
          const { data: staff, error } = await admin
            .from("staff")
            .select("role, email")
            .eq("user_id", userId)
            .maybeSingle();
          if (error || !staff) {
            return json(
              {
                error: {
                  code: "forbidden",
                  message: serverEnv("SUPABASE_SERVICE_ROLE_KEY")
                    ? "This account is not in public.staff, so it cannot open the control room."
                    : "The staff check could not run: set the server key.",
                },
              },
              403,
            );
          }

          await clearLoginFailures("admin", email);
          const role = String((staff as { role?: unknown }).role ?? "");
          return json({
            data: {
              access_token: session.access_token,
              refresh_token: session.refresh_token,
              expires_at: session.expires_at,
              expires_in: session.expires_in,
              token_type: session.token_type ?? "bearer",
              user: { id: userId, email: session.user.email ?? email },
              role,
              staffEmail: String((staff as { email?: unknown }).email ?? ""),
              isAdmin: role === "admin" || role === "super_admin",
            },
          });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not verify the staff account." } },
            503,
          );
        }
      },
      GET: () => json({ error: { code: "bad_request", message: "Use POST." } }, 405),
    },
  },
});
