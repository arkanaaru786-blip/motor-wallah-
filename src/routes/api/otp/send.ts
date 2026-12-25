/**
 * POST /api/otp/send — request a customer login code.
 *
 *   { "mobile": "9876543210" }
 *
 * The code is generated and hashed on the server and sent by SMS only. It is
 * never in this response. Five requests per mobile per ten minutes.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { issueCustomerOtp, otpProviderEnvPresent } from "@/lib/server/otp";

const schema = z.object({ mobile: z.string().trim().min(8).max(20) });

// Debug details appear only when Vite runs in development mode.
const isDev = import.meta.env?.DEV === true;

export const Route = createFileRoute("/api/otp/send")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: () => {
        if (!isDev) return methodNotAllowed(["POST", "OPTIONS"]);
        return json({ data: { debug: otpProviderEnvPresent() } });
      },
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "Enter a valid mobile number.");
        }

        const result = await issueCustomerOtp(parsed.data.mobile);
        if (!result.ok) {
          const headers: Record<string, string> = {};
          if (result.retryAfterSeconds) headers["retry-after"] = String(result.retryAfterSeconds);
          return json(
            {
              error: { code: result.status === 429 ? "conflict" : "server_error", message: result.error },
              ...(isDev ? { debug: otpProviderEnvPresent() } : {}),
            },
            result.status,
          );
        }
        return json({
          data: {
            sent: true,
            expiresInSeconds: result.expiresInSeconds,
            message: "A verification code is on its way by SMS.",
            ...(isDev ? { debug: otpProviderEnvPresent() } : {}),
          },
        });
      },
    },
  },
});
