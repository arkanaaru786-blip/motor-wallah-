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
import { verifyCaptchaToken } from "@/lib/server/captcha";
import {
  checkOtpIpLimit,
  issueCustomerOtp,
  otpProviderEnvPresent,
  requestIp,
} from "@/lib/server/otp";

const schema = z.object({
  mobile: z.string().trim().min(8).max(20),
  captchaToken: z.string().trim().max(4096).optional(),
});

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

        const ipLimit = await checkOtpIpLimit(request, "send");
        if (!ipLimit.allowed) {
          return json(
            {
              error: {
                code: "conflict",
                message: "Too many OTP requests from this network. Wait an hour and try again.",
              },
            },
            429,
          );
        }

        const captcha = await verifyCaptchaToken(parsed.data.captchaToken, requestIp(request));
        if (!captcha.ok) {
          return json({ error: { code: "bad_request", message: captcha.error } }, 400);
        }

        const result = await issueCustomerOtp(parsed.data.mobile);
        if (!result.ok) {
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
