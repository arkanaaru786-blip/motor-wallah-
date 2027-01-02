/**
 * POST /api/employee-login — server-side employee credential check (fix 1+2).
 *
 * The password is verified here against the salted PBKDF2 hash from
 * public.employees (via the employee_signin RPC, service role). Five failures
 * in 15 minutes answer HTTP 429. The hash never returns to the browser.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { json, preflight, readJson } from "@/lib/api/http";
import { serverSupabase, serviceConfigured } from "@/lib/server/admin-supabase";
import {
  LOCKED_MESSAGE,
  checkLoginLock,
  clearLoginFailures,
  recordLoginFailure,
} from "@/lib/server/login-lockout";
import { parseCredential, verifyServerPassword } from "@/lib/server/password";

const schema = z.object({
  email: z.string().trim().min(2).max(200),
  password: z.string().min(1).max(200),
});

export const Route = createFileRoute("/api/employee-login")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        if (!serviceConfigured()) {
          return json(
            {
              error: {
                code: "database_not_ready",
                message: "Server sign-in is not configured.",
              },
            },
            503,
          );
        }

        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return json(
            { error: { code: "bad_request", message: "Enter your employee ID and password." } },
            400,
          );
        }
        const email = parsed.data.email.toLowerCase();
        const password = parsed.data.password;

        const lock = await checkLoginLock("employee", email);
        if (lock.locked) {
          return json(
            { error: { code: "too_many_requests", message: LOCKED_MESSAGE } },
            429,
            { "retry-after": String(lock.retryAfterSeconds) },
          );
        }

        const invalid = "Employee ID or password is incorrect.";
        try {
          const admin = serverSupabase();
          const { data, error } = await admin
            .rpc("employee_signin", { p_email: email })
            .maybeSingle();
          const row = (data ?? null) as Record<string, unknown> | null;
          const credential = parseCredential(row?.["credential"]);
          const valid =
            Boolean(row && credential && (await verifyServerPassword(password, credential!)));

          if (error || !row || !valid) {
            const failed = await recordLoginFailure("employee", email);
            if (failed.locked) {
              return json(
                { error: { code: "too_many_requests", message: LOCKED_MESSAGE } },
                429,
                { "retry-after": String(failed.retryAfterSeconds) },
              );
            }
            const suffix =
              failed.remaining > 0
                ? ` ${failed.remaining} attempt${failed.remaining === 1 ? "" : "s"} left.`
                : "";
            return json({ error: { code: "unauthorized", message: `${invalid}${suffix}` } }, 401);
          }

          if (String(row["status"] ?? "") === "Disabled") {
            return json(
              {
                error: {
                  code: "forbidden",
                  message:
                    "This employee account is disabled. Ask an administrator to re-enable it.",
                },
              },
              403,
            );
          }

          await clearLoginFailures("employee", email);
          try {
            await admin.rpc("employee_touch_login", { p_id: String(row["id"]) });
          } catch {
            /* timestamp is best-effort */
          }

          return json({
            data: {
              employee: {
                id: String(row["id"] ?? ""),
                name: String(row["name"] ?? ""),
                email: String(row["email"] ?? email),
                mobile: String(row["mobile"] ?? ""),
                department: String(row["department"] ?? ""),
                category: row["category"] == null ? null : String(row["category"]),
                role: String(row["role"] ?? "read_only"),
                status: String(row["status"] ?? "Active"),
                createdAt: String(row["created_at"] ?? new Date().toISOString()),
                lastLoginAt: new Date().toISOString(),
              },
            },
          });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not check the employee account." } },
            503,
          );
        }
      },
    },
  },
});
