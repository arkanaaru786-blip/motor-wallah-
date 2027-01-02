/**
 * Browser-side calls to the server OTP service.
 *
 * Nothing here generates or stores a code. The server does that, so a code
 * cannot be read from the page or the local storage.
 */
import { invisibleTurnstileToken } from "@/lib/turnstile";

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function post<T>(path: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as
      | { data?: T; error?: { message?: string } }
      | null;
    if (!response.ok || !payload || !("data" in payload) || payload.data === undefined) {
      return {
        ok: false,
        error: payload?.error?.message ?? "The verification service did not answer. Try again.",
      };
    }
    return { ok: true, data: payload.data as T };
  } catch {
    return {
      ok: false,
      error: "Could not reach the verification service. Check your connection and try again.",
    };
  }
}

/** Turnstile token for calls that have no visible widget on screen. */
async function hiddenCaptcha(action: string): Promise<Record<string, string>> {
  const token = await invisibleTurnstileToken(action);
  return token ? { captchaToken: token } : {};
}

export type SendOtpOutcome = { ok: true; message: string } | { ok: false; error: string };

/** Ask the server to text a login code to this mobile number. */
export async function requestLoginOtp(
  mobile: string,
  captchaToken?: string,
): Promise<SendOtpOutcome> {
  const token = captchaToken?.trim() || (await invisibleTurnstileToken("otp_send"));
  const result = await post<{ sent: boolean; expiresInSeconds: number; message: string }>(
    "/api/otp/send",
    { mobile, ...(token ? { captchaToken: token } : {}) },
  );
  if (!result.ok) return result;
  return { ok: true, message: result.data.message };
}

/** Check a login code. The server owns the hash, so this is the only test. */
export async function confirmLoginOtp(
  mobile: string,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await post<{ verified: boolean }>("/api/otp/verify", { mobile, code });
  return result.ok ? { ok: true } : result;
}

export type WorkshopOtpPurpose = "handover" | "approval" | "final";

/** Bind the booking to the customer's mobile before any workshop OTP is issued. */
export async function registerWorkshopBooking(
  enquiryId: string,
  trackingId: string,
  mobile: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await post<{ ok: boolean }>("/api/workshop-otp", {
    action: "register",
    enquiryId,
    trackingId,
    mobile,
    ...(await hiddenCaptcha("workshop_otp")),
  });
  return result.ok ? { ok: true } : result;
}

/**
 * Ask the server for a random 4-digit approval / handover code (30 min).
 * With no SMS provider the server returns a preview code so the handover can
 * still be completed on the customer's own tracking page.
 */
export async function requestWorkshopOtp(
  enquiryId: string,
  purpose: WorkshopOtpPurpose,
  mobile: string,
): Promise<{ ok: true; previewCode: string | null } | { ok: false; error: string }> {
  const result = await post<{ ok: boolean; previewCode?: string }>("/api/workshop-otp", {
    action: "issue",
    enquiryId,
    purpose,
    mobile,
    ...(await hiddenCaptcha("workshop_otp")),
  });
  return result.ok ? { ok: true, previewCode: result.data.previewCode ?? null } : result;
}

/** Check a workshop code against the server record. */
export async function confirmWorkshopOtp(
  enquiryId: string,
  purpose: WorkshopOtpPurpose,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await post<{ ok: boolean }>("/api/workshop-otp", {
    action: "verify",
    enquiryId,
    purpose,
    code,
    ...(await hiddenCaptcha("workshop_otp")),
  });
  return result.ok ? { ok: true } : result;
}
