/**
 * Server-side CAPTCHA verification for the OTP send endpoint.
 *
 * Uses Google reCAPTCHA v3 when `RECAPTCHA_SECRET_KEY` is set on the server
 * (Cloudflare secret / .env.local). Without the secret the check is skipped so
 * an existing deployment keeps working; set the secret to turn it on.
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

export function captchaConfigured(): boolean {
  return Boolean(readEnv("RECAPTCHA_SECRET_KEY"));
}

export type CaptchaResult = { ok: true } | { ok: false; error: string };

/** Verify a reCAPTCHA v3 token. No secret configured → allow (not active yet). */
export async function verifyCaptchaToken(
  token: string | undefined,
  remoteIp: string,
): Promise<CaptchaResult> {
  const secret = readEnv("RECAPTCHA_SECRET_KEY");
  if (!secret) return { ok: true };
  const response = (token ?? "").trim();
  if (!response) {
    return { ok: false, error: "Complete the security check and try again." };
  }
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
