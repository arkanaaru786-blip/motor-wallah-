/**
 * GET /api/admin-check — verify the caller's JWT and staff role (KHULA fix 2).
 *
 * The /master-admin route calls this before rendering the control room, so the
 * browser session copy alone no longer opens the panel.
 */
import { createFileRoute } from "@tanstack/react-router";

import { json, preflight } from "@/lib/api/http";
import { serverSupabase, verifyCaller } from "@/lib/server/admin-supabase";

export const Route = createFileRoute("/api/admin-check")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: async ({ request }) => {
        const caller = await verifyCaller(request);
        if (!caller) {
          return json(
            { error: { code: "unauthorized", message: "Sign in with a staff account." } },
            401,
          );
        }

        try {
          const admin = serverSupabase();
          const { data, error } = await admin
            .from("staff")
            .select("role, email")
            .eq("user_id", caller.id)
            .maybeSingle();
          if (error) {
            return json(
              { error: { code: "server_error", message: "Could not check the staff role." } },
              503,
            );
          }
          if (!data) {
            return json(
              { error: { code: "forbidden", message: "This account is not in public.staff." } },
              403,
            );
          }
          const role = String((data as { role?: unknown }).role ?? "");
          return json({
            data: {
              ok: true,
              userId: caller.id,
              email: caller.email,
              staffEmail: String((data as { email?: unknown }).email ?? ""),
              role,
              isStaff: true,
              isAdmin: role === "admin" || role === "super_admin",
            },
          });
        } catch {
          return json(
            { error: { code: "server_error", message: "Could not check the staff role." } },
            503,
          );
        }
      },
    },
  },
});
