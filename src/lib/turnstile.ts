/**
 * Cloudflare Turnstile CAPTCHA helpers.
 *
 * The site key is a public build input. The secret key lives only on the server
 * (`TURNSTILE_SECRET_KEY`) and is checked by `/api/otp/send` and
 * `/api/workshop-otp`. Supabase Auth reads the same Turnstile token from the
 * `captchaToken` option on sign-in, sign-up and password reset calls.
 */
export const TURNSTILE_SITE_KEY =
  (import.meta.env["VITE_TURNSTILE_SITE_KEY"] as string | undefined)?.trim() ||
  "0x4AAAAAAHNq3kbtdNMzROae";

/** The message the login forms show when the check fails or returns no token. */
export const CAPTCHA_FAILED_MESSAGE = "Verification failed. Please try again.";

export type TurnstileRenderOptions = {
  sitekey: string;
  action?: string;
  cData?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: (code?: string) => void;
  "timeout-callback"?: () => void;
  theme?: "light" | "dark" | "auto";
  language?: string;
  tabindex?: number;
  appearance?: "always" | "execute" | "interaction-only";
  execution?: "render" | "execute";
  size?: "normal" | "compact" | "flexible";
  retry?: "auto" | "never";
  "refresh-expiry"?: boolean;
  "autoResetOnExpire"?: boolean;
};

export type TurnstileApi = {
  render: (container: HTMLElement | string, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
  execute: (widgetId?: string) => void;
  ready: (callback: () => void) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SELECTOR = 'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]';
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";
const LOAD_TIMEOUT_MS = 12_000;

let scriptPromise: Promise<boolean> | null = null;

/**
 * Load the Turnstile script. `index`/root shell loads it on every page, so this
 * usually resolves at once. When the script failed (network issue), `force`
 * removes the failed tag and tries again.
 */
export function loadTurnstileScript(force = false): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.turnstile) return Promise.resolve(true);
  if (scriptPromise && !force) return scriptPromise;

  scriptPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    let timeout = 0;
    let poll = 0;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      window.clearInterval(poll);
      resolve(Boolean(ok && window.turnstile));
    };

    timeout = window.setTimeout(() => finish(false), LOAD_TIMEOUT_MS);
    poll = window.setInterval(() => {
      if (window.turnstile) finish(true);
    }, 120);

    const existing = document.querySelector<HTMLScriptElement>(SCRIPT_SELECTOR);
    if (existing && !force && !existing.dataset["mwTurnstileFailed"]) {
      existing.addEventListener("load", () => finish(true), { once: true });
      existing.addEventListener(
        "error",
        () => {
          existing.dataset["mwTurnstileFailed"] = "1";
          finish(false);
        },
        { once: true },
      );
      return;
    }

    existing?.remove();
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => finish(true), { once: true });
    script.addEventListener(
      "error",
      () => {
        script.dataset["mwTurnstileFailed"] = "1";
        finish(false);
      },
      { once: true },
    );
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * Run a hidden Turnstile widget and return its token.
 *
 * Used for flows that have no visible widget: server OTP requests from pop-ups
 * and workshop OTP calls, plus the anonymous Supabase sign-in that backs cloud
 * sync. Returns "" when Turnstile is unavailable.
 */
export async function invisibleTurnstileToken(action: string): Promise<string> {
  if (typeof window === "undefined") return "";
  const loaded = await loadTurnstileScript();
  const api = window.turnstile;
  if (!loaded || !api) return "";

  return await new Promise<string>((resolve) => {
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.position = "fixed";
    host.style.left = "-9999px";
    host.style.top = "0";
    host.style.width = "300px";
    host.style.height = "65px";
    host.style.pointerEvents = "none";
    document.body.appendChild(host);

    let widgetId: string | null = null;
    let settled = false;
    let timer = 0;

    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        if (widgetId) api.remove(widgetId);
      } catch {
        /* widget already gone */
      }
      host.remove();
      resolve(value);
    };

    timer = window.setTimeout(() => finish(""), 15_000);
    try {
      widgetId = api.render(host, {
        sitekey: TURNSTILE_SITE_KEY,
        action,
        appearance: "interaction-only",
        execution: "execute",
        callback: (token) => finish(token),
        "error-callback": () => finish(""),
        "timeout-callback": () => finish(""),
      });
      api.execute(widgetId);
    } catch {
      finish("");
    }
  });
}
