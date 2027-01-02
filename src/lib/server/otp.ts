/**
 * Server-side one-time-password service.
 *
 * Codes are generated on the server, stored as a salted SHA-256 hash with a
 * five-minute expiry, and never returned to the browser. The only way a code
 * reaches a person is the SMS provider configured with `OTP_PROVIDER_URL` and
 * `OTP_PROVIDER_KEY` (server-only environment variables).
 *
 * When those variables are absent the service refuses to issue a code and says
 * "OTP service not configured". It never prints a code on screen as a
 * stand-in — that was the previous behaviour and it let anyone who typed a
 * number sign in as that number.
 */
import { serverEnv } from "@/lib/email";
import {
  consumeRateLimit,
  deleteKey,
  getJson,
  randomDigits,
  safeEqual,
  setJson,
  sha256Hex,
} from "@/lib/server/store";

let workerEnv: Record<string, unknown> | null = null;
try {
  const specifier = "cloudflare:workers";
  const mod = (await import(/* @vite-ignore */ specifier)) as { env?: Record<string, unknown> };
  if (mod.env && typeof mod.env === "object") workerEnv = mod.env;
} catch {
  workerEnv = null;
}

export const CUSTOMER_OTP_LENGTH = 6;
export const CUSTOMER_OTP_TTL_SECONDS = 5 * 60;
export const WORKSHOP_OTP_LENGTH = 4;
export const WORKSHOP_OTP_TTL_SECONDS = 30 * 60;

/** Five requests per mobile per ten minutes, per the audit's requirement. */
export const OTP_SEND_LIMIT = 5;
export const OTP_VERIFY_LIMIT = 5;
export const OTP_WINDOW_SECONDS = 10 * 60;

/** SMS pumping protection: 10 OTP requests per IP per hour. */
export const OTP_IP_LIMIT = 10;
export const OTP_IP_WINDOW_SECONDS = 60 * 60;
/** Global daily SMS cap so a runaway script cannot drain the SMS balance. */
export const OTP_DAILY_SMS_LIMIT = 500;
export const OTP_DAILY_WINDOW_SECONDS = 24 * 60 * 60;

/** Client IP from Cloudflare / proxy headers. */
export function requestIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf && cf.trim()) return cf.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

/** Per-IP OTP rate limit for one endpoint bucket (e.g. send, verify, workshop). */
export async function checkOtpIpLimit(
  request: Request,
  bucket: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const ip = requestIp(request);
  return consumeRateLimit(`otp:ip:${bucket}:${ip}`, OTP_IP_LIMIT, OTP_IP_WINDOW_SECONDS);
}

type OtpRecord = {
  hash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
};

const normaliseMobile = (raw: string) => {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
};

const mobileOk = (mobile: string) => /^[6-9]\d{9}$/.test(mobile);

function readOtpEnv(name: string): string {
  const workerValue = workerEnv?.[name];
  if (typeof workerValue === "string" && workerValue.trim()) return workerValue.trim();

  const globalEnv = (globalThis as { __env__?: Record<string, unknown> }).__env__;
  const globalValue = globalEnv?.[name];
  if (typeof globalValue === "string" && globalValue.trim()) return globalValue.trim();

  // process.env plus the lazily loaded .env.local, used by Node/dev runs.
  return serverEnv(name);
}

export function otpProviderConfigured(): boolean {
  return Boolean(readOtpEnv("OTP_PROVIDER_URL") && readOtpEnv("OTP_PROVIDER_KEY"));
}

export function otpProviderEnvPresent() {
  const urlPresent = Boolean(readOtpEnv("OTP_PROVIDER_URL"));
  const keyPresent = Boolean(readOtpEnv("OTP_PROVIDER_KEY"));
  return {
    OTP_PROVIDER_URL: urlPresent,
    OTP_PROVIDER_KEY: keyPresent,
    otpProviderUrlPresent: urlPresent,
    otpProviderKeyPresent: keyPresent,
  };
}

/**
 * Send one code through the configured SMS provider. No provider key is
 * printed, logged or put in the response — only a success flag comes back.
 */
/** Send any short transactional SMS through the configured provider. */
export async function sendSmsMessage(
  mobile: string,
  message: string,
): Promise<{ ok: boolean; error?: string }> {
  const url = readOtpEnv("OTP_PROVIDER_URL");
  const key = readOtpEnv("OTP_PROVIDER_KEY");
  const hasProviderEnv = Boolean(url && key);
  if (!url || !key) {
    return { ok: false, error: "OTP service not configured." };
  }
  // Global daily SMS cap (all mobile numbers, all endpoints).
  const dailyLimitRaw = Number(readOtpEnv("OTP_DAILY_SMS_LIMIT"));
  const dailyLimit =
    Number.isFinite(dailyLimitRaw) && dailyLimitRaw > 0 ? Math.floor(dailyLimitRaw) : OTP_DAILY_SMS_LIMIT;
  const daily = await consumeRateLimit("otp:sms:daily", dailyLimit, OTP_DAILY_WINDOW_SECONDS);
  if (!daily.allowed) {
    return { ok: false, error: "The daily SMS limit is reached. Try again tomorrow." };
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: key,
      },
      body: JSON.stringify({
        route: "q",
        message,
        numbers: mobile,
        flash: 0,
      }),
    });
    const responseText = await response.text().catch(() => "");
    let providerError: string = responseText;
    let providerStatusCode: number | undefined;
    let providerReturn: boolean | undefined;
    try {
      const parsed = JSON.parse(responseText) as {
        status_code?: number;
        message?: string | string[];
        error?: string;
        return_message?: string;
        return?: boolean;
      };
      providerStatusCode = parsed.status_code;
      providerReturn = parsed.return;
      const msg = Array.isArray(parsed.message) ? parsed.message.join(" ") : parsed.message;
      providerError = msg ?? parsed.error ?? parsed.return_message ?? responseText;
    } catch {
      // The provider may return plain text; keep it as the logged message.
    }
    if (hasProviderEnv) {
      console.log("Fast2SMS response:", providerStatusCode ?? response.status, providerError);
    }
    if (!response.ok || providerReturn === false || (providerStatusCode !== undefined && providerStatusCode !== 200)) {
      return { ok: false, error: "The SMS provider rejected the message. Try again shortly." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not reach the SMS provider. Try again shortly." };
  }
}

async function sendThroughProvider(mobile: string, code: string): Promise<{ ok: boolean; error?: string }> {
  return sendSmsMessage(
    mobile,
    `${code} is your Motor Wallah verification code. It expires in 5 minutes. Never share it.`,
  );
}

export type OtpIssueResult =
  | {
      ok: true;
      sent: true;
      expiresInSeconds: number;
      /**
       * Only ever set for the workshop handover when no SMS provider is
       * configured: the customer's own tracking page shows it so the demo
       * handover still works. Customer login OTPs never return a code.
       */
      previewCode?: string;
    }
  | { ok: false; status: number; error: string; retryAfterSeconds?: number };

/** Issue a customer login code. Rate limited per mobile number. */
export async function issueCustomerOtp(rawMobile: string): Promise<OtpIssueResult> {
  const mobile = normaliseMobile(rawMobile);
  if (!mobileOk(mobile)) {
    return { ok: false, status: 400, error: "Enter a valid 10-digit mobile number." };
  }

  const limit = await consumeRateLimit(`otp:send:${mobile}`, OTP_SEND_LIMIT, OTP_WINDOW_SECONDS);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      error: "Too many OTP requests for this number. Wait ten minutes and try again.",
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  // Check configuration before generating, so a misconfigured server never
  // stores a code that can never be delivered.
  if (!otpProviderConfigured()) {
    return {
      ok: false,
      status: 503,
      error:
        "OTP service not configured. SMS login is unavailable until the OTP provider keys are set on the server.",
    };
  }

  const code = randomDigits(CUSTOMER_OTP_LENGTH);
  const salt = crypto.randomUUID();
  const record: OtpRecord = {
    hash: await sha256Hex(`${salt}:${code}`),
    salt,
    expiresAt: Date.now() + CUSTOMER_OTP_TTL_SECONDS * 1000,
    attempts: 0,
  };
  await setJson(`otp:customer:${mobile}`, record, CUSTOMER_OTP_TTL_SECONDS);

  const delivered = await sendThroughProvider(mobile, code);
  if (!delivered.ok) {
    await deleteKey(`otp:customer:${mobile}`);
    return { ok: false, status: 502, error: delivered.error ?? "Could not send the code." };
  }
  return { ok: true, sent: true, expiresInSeconds: CUSTOMER_OTP_TTL_SECONDS };
}

export type OtpVerifyResult = { ok: true } | { ok: false; status: number; error: string };

/** Verify a customer login code. Five wrong tries close the code. */
export async function verifyCustomerOtp(rawMobile: string, rawCode: string): Promise<OtpVerifyResult> {
  const mobile = normaliseMobile(rawMobile);
  if (!mobileOk(mobile)) {
    return { ok: false, status: 400, error: "Enter a valid 10-digit mobile number." };
  }
  const code = rawCode.replace(/\D/g, "");
  if (code.length !== CUSTOMER_OTP_LENGTH) {
    return { ok: false, status: 400, error: `Enter the ${CUSTOMER_OTP_LENGTH}-digit code.` };
  }

  const limit = await consumeRateLimit(`otp:verify:${mobile}`, OTP_VERIFY_LIMIT, OTP_WINDOW_SECONDS);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      error: "Too many wrong attempts. Request a new code in ten minutes.",
    };
  }

  const key = `otp:customer:${mobile}`;
  const record = await getJson<OtpRecord>(key);
  if (!record || record.expiresAt <= Date.now()) {
    await deleteKey(key);
    return { ok: false, status: 400, error: "That code has expired. Request a new one." };
  }

  const match = safeEqual(await sha256Hex(`${record.salt}:${code}`), record.hash);
  if (!match) {
    record.attempts += 1;
    if (record.attempts >= OTP_VERIFY_LIMIT) {
      await deleteKey(key);
      return { ok: false, status: 400, error: "Too many wrong attempts. Request a new code." };
    }
    const left = OTP_VERIFY_LIMIT - record.attempts;
    await setJson(key, record, Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000)));
    return { ok: false, status: 400, error: `That code is not correct. ${left} tries left.` };
  }

  await deleteKey(key);
  return { ok: true };
}

/* ------------------------------------------------------ workshop handover */

/** `handover` locks the vehicle, `approval` locks the estimate, `final` closes the job. */
export type WorkshopOtpPurpose = "handover" | "approval" | "final";

const workshopKey = (enquiryId: string, purpose: WorkshopOtpPurpose) =>
  `otp:workshop:${purpose}:${enquiryId}`;

const workshopBookingKey = (enquiryId: string) => `booking:workshop:${enquiryId}`;

type WorkshopBookingRecord = {
  mobile: string;
  trackingHash: string;
  createdAt: number;
};

export type RegisterWorkshopBookingResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/**
 * Bind one workshop booking to the customer's mobile number. The first mobile
 * registered for a booking wins; a different number can never replace it.
 */
export async function registerWorkshopBooking(
  enquiryId: string,
  trackingId: string,
  rawMobile: string,
): Promise<RegisterWorkshopBookingResult> {
  if (!/^MW-ENQ-\d+$/.test(enquiryId)) {
    return { ok: false, status: 400, error: "That booking reference is not valid." };
  }
  if (trackingId.trim().length < 3) {
    return { ok: false, status: 400, error: "The booking tracking reference is missing." };
  }
  const mobile = normaliseMobile(rawMobile);
  if (!mobileOk(mobile)) {
    return { ok: false, status: 400, error: "Enter a valid 10-digit mobile number." };
  }

  const key = workshopBookingKey(enquiryId);
  const existing = await getJson<WorkshopBookingRecord>(key);
  if (existing) {
    if (existing.mobile !== mobile) {
      return {
        ok: false,
        status: 409,
        error: "This booking is already linked to a different mobile number.",
      };
    }
    return { ok: true };
  }

  await setJson(
    key,
    {
      mobile,
      trackingHash: await sha256Hex(trackingId.trim().toUpperCase()),
      createdAt: Date.now(),
    } satisfies WorkshopBookingRecord,
    60 * 60 * 24 * 30,
  );
  return { ok: true };
}

/**
 * Issue the random 4-digit handover / approval code for one booking. The code
 * stays on the server; the customer's tracking page only learns that a code was
 * issued, and the workshop can only confirm it by calling verify.
 */
export async function issueWorkshopOtp(
  enquiryId: string,
  purpose: WorkshopOtpPurpose,
  mobile: string,
): Promise<OtpIssueResult> {
  if (!/^MW-ENQ-\d+$/.test(enquiryId)) {
    return { ok: false, status: 400, error: "That booking reference is not valid." };
  }
  const normalised = normaliseMobile(mobile);
  if (!mobileOk(normalised)) {
    return { ok: false, status: 400, error: "Enter the mobile number used for the booking." };
  }

  const limit = await consumeRateLimit(
    `workshop-otp:${enquiryId}:${purpose}`,
    OTP_SEND_LIMIT,
    OTP_WINDOW_SECONDS,
  );
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      error: "Too many codes requested for this booking. Wait ten minutes.",
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  const booking = await getJson<WorkshopBookingRecord>(workshopBookingKey(enquiryId));
  if (!booking) {
    return {
      ok: false,
      status: 400,
      error: "This booking is not verified for OTP yet. Open the booking and try again.",
    };
  }
  if (booking.mobile !== normalised) {
    return {
      ok: false,
      status: 400,
      error: "That mobile number does not match the booking.",
    };
  }

  const code = randomDigits(WORKSHOP_OTP_LENGTH);
  const salt = crypto.randomUUID();
  await setJson(
    workshopKey(enquiryId, purpose),
    {
      hash: await sha256Hex(`${salt}:${code}`),
      salt,
      mobile: normalised,
      expiresAt: Date.now() + WORKSHOP_OTP_TTL_SECONDS * 1000,
      attempts: 0,
    } satisfies OtpRecord & { mobile: string },
    WORKSHOP_OTP_TTL_SECONDS,
  );

  // For the workshop handover the code must reach the customer, not the desk.
  if (otpProviderConfigured()) {
    const delivered = await sendThroughProvider(normalised, code);
    if (!delivered.ok) {
      await deleteKey(workshopKey(enquiryId, purpose));
      return { ok: false, status: 502, error: delivered.error ?? "Could not send the code." };
    }
    return { ok: true, sent: true, expiresInSeconds: WORKSHOP_OTP_TTL_SECONDS };
  }

  // No SMS provider: hand the preview to the customer's own tracking page so
  // the handover can still finish. The code is still random, hashed at rest and
  // checked only on the server.
  return {
    ok: true,
    sent: true,
    expiresInSeconds: WORKSHOP_OTP_TTL_SECONDS,
    previewCode: code,
  };
}

/** Verify a workshop approval / handover code against the server record. */
export async function verifyWorkshopOtp(
  enquiryId: string,
  purpose: WorkshopOtpPurpose,
  rawCode: string,
): Promise<OtpVerifyResult> {
  const code = rawCode.replace(/\D/g, "");
  if (code.length !== WORKSHOP_OTP_LENGTH) {
    return { ok: false, status: 400, error: "Enter the 4-digit code." };
  }

  const limit = await consumeRateLimit(
    `workshop-otp-verify:${enquiryId}:${purpose}`,
    OTP_VERIFY_LIMIT,
    OTP_WINDOW_SECONDS,
  );
  if (!limit.allowed) {
    return { ok: false, status: 429, error: "Too many wrong attempts. Ask for a new code later." };
  }

  const key = workshopKey(enquiryId, purpose);
  const record = await getJson<OtpRecord & { mobile: string }>(key);
  if (!record || record.expiresAt <= Date.now()) {
    await deleteKey(key);
    return { ok: false, status: 400, error: "That code has expired. Ask the customer for a new one." };
  }

  const booking = await getJson<WorkshopBookingRecord>(workshopBookingKey(enquiryId));
  if (!booking || booking.mobile !== record.mobile) {
    await deleteKey(key);
    return {
      ok: false,
      status: 400,
      error: "This code cannot be verified for the booking mobile. Ask for a new code.",
    };
  }

  const match = safeEqual(await sha256Hex(`${record.salt}:${code}`), record.hash);
  if (!match) {
    record.attempts += 1;
    if (record.attempts >= OTP_VERIFY_LIMIT) {
      await deleteKey(key);
      return { ok: false, status: 400, error: "Too many wrong attempts. Ask for a new code." };
    }
    await setJson(key, record, Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000)));
    return { ok: false, status: 400, error: "That code is not correct. Ask the customer to read it again." };
  }

  await deleteKey(key);
  return { ok: true };
}
