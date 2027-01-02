/**
 * POST /api/otp/verify — check a customer login code.
 *
 *   { "mobile": "9876543210", "code": "123456" }
 *
 * The hash lives on the server, so a code cannot be bypassed by editing the
 * page. Five wrong attempts close the code.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { checkOtpIpLimit, verifyCustomerOtp } from "@/lib/server/otp";

const schema = z.object({
  mobile: z.string().trim().min(8).max(20),
  code: z.string().trim().min(1).max(10),
});

export const Route = createFileRoute("/api/otp/verify")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "Enter the code you received.");
        }

        const ipLimit = await checkOtpIpLimit(request, "verify");
        if (!ipLimit.allowed) {
          return json(
            {
              error: {
                code: "conflict",
                message: "Too many verification attempts from this network. Wait an hour and try again.",
              },
            },
            429,
          );
        }

        const result = await verifyCustomerOtp(parsed.data.mobile, parsed.data.code);
        if (!result.ok) {
          return json(
            { error: { code: result.status === 429 ? "conflict" : "bad_request", message: result.error } },
            result.status,
          );
        }
        return json({ data: { verified: true } });
      },
      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
