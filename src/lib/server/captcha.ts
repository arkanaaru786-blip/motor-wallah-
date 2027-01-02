/**
 * Server-side CAPTCHA verification for the OTP endpoints.
 *
 * Cloudflare Turnstile is used when `TURNSTILE_SECRET_KEY` is set on the server
 * (Cloudflare secret / .env.local). Google reCAPTCHA v3 stays as a legacy
 * fallback when only `RECAPTCHA_SECRET_KEY` is set. Without either secret the
 * check is skipped so a local build keeps working; set the secret to turn it
 * on.
 */
import { serverEnv } from "@/lib/email";

let workerEnv: Record<string, unknown> | null = null;
try {
  const specifier = "cloudflare:workers";
  const mod = (await import(/* @vite-ignore */ specifier)) as { env?: Record<string, unknown> };
  if (mod.env && typeof mod.env === "object") workerEnv = mod.env;
} catch {
  workerEnv = null;
}

function readEnv(name: string): string {
  const workerValue = workerEnv?.[name];
  if (typeof workerValue === "string" && workerValue.trim()) return workerValue.trim();
  const globalEnv = (globalThis as { __env__?: Record<string, unknown> }).__env__;
  const globalValue = globalEnv?.[name];
  if (typeof globalValue === "string" && globalValue.trim()) return globalValue.trim();
  return serverEnv(name).trim();
}

export function turnstileConfigured(): boolean {
  return Boolean(readEnv("TURNSTILE_SECRET_KEY"));
}

export function captchaConfigured(): boolean {
  return turnstileConfigured() || Boolean(readEnv("RECAPTCHA_SECRET_KEY"));
}

export type CaptchaResult = { ok: true } | { ok: false; error: string };

/** Verify a Cloudflare Turnstile token against siteverify. */
async function verifyTurnstile(
  response: string,
  secret: string,
  remoteIp: string,
): Promise<CaptchaResult> {
  try {
    const form = new URLSearchParams({ secret, response });
    if (remoteIp && remoteIp !== "unknown") form.set("remoteip", remoteIp);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
    if (!data?.success) {
      return { ok: false, error: "Verification failed. Please try again." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not verify the security check. Try again." };
  }
}

/** Verify a Google reCAPTCHA v3 token (legacy fallback). */
async function verifyRecaptcha(
  response: string,
  secret: string,
  remoteIp: string,
): Promise<CaptchaResult> {
  try {
    const form = new URLSearchParams({ secret, response });
    if (remoteIp && remoteIp !== "unknown") form.set("remoteip", remoteIp);
    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const data = (await res.json().catch(() => null)) as
      | { success?: boolean; score?: number }
      | null;
    if (!data?.success) {
      return { ok: false, error: "The security check failed. Try again." };
    }
    if (typeof data.score === "number" && data.score < 0.5) {
      return { ok: false, error: "The security check failed. Try again." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not verify the security check. Try again." };
  }
}

/**
 * Verify a CAPTCHA token. Turnstile takes priority; reCAPTCHA v3 is used only
 * when no Turnstile secret is configured. No secret configured → allow.
 */
export async function verifyCaptchaToken(
  token: string | undefined,
  remoteIp: string,
): Promise<CaptchaResult> {
  const response = (token ?? "").trim();
  const turnstileSecret = readEnv("TURNSTILE_SECRET_KEY");
  if (turnstileSecret) {
    if (!response) {
      return { ok: false, error: "Verification failed. Please try again." };
    }
    return verifyTurnstile(response, turnstileSecret, remoteIp);
  }

  const recaptchaSecret = readEnv("RECAPTCHA_SECRET_KEY");
  if (!recaptchaSecret) return { ok: true };
  if (!response) {
    return { ok: false, error: "Complete the security check and try again." };
  }
  return verifyRecaptcha(response, recaptchaSecret, remoteIp);
}
