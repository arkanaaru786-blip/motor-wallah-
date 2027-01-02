/**
 * POST /api/workshop-otp — issue or verify a workshop approval / handover code.
 *
 *   { "action": "issue",  "enquiryId": "MW-ENQ-12345", "purpose": "approval", "mobile": "9876543210" }
 *   { "action": "verify", "enquiryId": "MW-ENQ-12345", "purpose": "final",    "code": "4821" }
 *
 * The random 4-digit code is generated here and kept here (hashed, 30 minutes).
 * The demo codes `1234` and `5678` are gone: no code appears in the page, so a
 * workshop cannot hand a vehicle over by guessing a number written in the UI.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { verifyCaptchaToken } from "@/lib/server/captcha";
import {
  checkOtpIpLimit,
  issueWorkshopOtp,
  registerWorkshopBooking,
  requestIp,
  verifyWorkshopOtp,
} from "@/lib/server/otp";

const schema = z.union([
  z.object({
    action: z.literal("register"),
    enquiryId: z.string().trim().min(3).max(40),
    trackingId: z.string().trim().min(3).max(60),
    mobile: z.string().trim().min(8).max(20),
    captchaToken: z.string().trim().max(4096).optional(),
  }),
  z.object({
    action: z.literal("issue"),
    enquiryId: z.string().trim().min(3).max(40),
    purpose: z.enum(["handover", "approval", "final"]),
    mobile: z.string().trim().min(8).max(20),
    captchaToken: z.string().trim().max(4096).optional(),
  }),
  z.object({
    action: z.literal("verify"),
    enquiryId: z.string().trim().min(3).max(40),
    purpose: z.enum(["handover", "approval", "final"]),
    code: z.string().trim().min(1).max(10),
    captchaToken: z.string().trim().max(4096).optional(),
  }),
]);

export const Route = createFileRoute("/api/workshop-otp")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "The OTP request is not valid.");
        }
        const input = parsed.data;

        const ipLimit = await checkOtpIpLimit(request, "workshop");
        if (!ipLimit.allowed) {
          return json(
            {
              error: {
                code: "conflict",
                message: "Too many workshop OTP requests from this network. Wait an hour and try again.",
              },
            },
            429,
          );
        }

        const captcha = await verifyCaptchaToken(input.captchaToken, requestIp(request));
        if (!captcha.ok) {
          return json({ error: { code: "bad_request", message: captcha.error } }, 400);
        }

        if (input.action === "register") {
          const registered = await registerWorkshopBooking(
            input.enquiryId,
            input.trackingId,
            input.mobile,
          );
          if (!registered.ok) {
            return json(
              { error: { code: "bad_request", message: registered.error } },
              registered.status,
            );
          }
          return json({ data: { ok: true } });
        }

        const result =
          input.action === "issue"
            ? await issueWorkshopOtp(input.enquiryId, input.purpose, input.mobile)
            : await verifyWorkshopOtp(input.enquiryId, input.purpose, input.code);

        if (!result.ok) {
          const code = result.status === 429 ? "conflict" : result.status === 503 ? "database_not_ready" : "bad_request";
          return json({ error: { code, message: result.error } }, result.status);
        }
        return json({
          data: {
            ok: true,
            ...(result.ok && "previewCode" in result && result.previewCode
              ? { previewCode: result.previewCode }
              : {}),
          },
        });
      },
      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
