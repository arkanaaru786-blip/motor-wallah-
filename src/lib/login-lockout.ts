/**
 * Client helper for the server login lockout (KHULA fix 1).
 * The state lives on the server; this only asks and reports the outcome.
 */
export type LockoutScope = "partner" | "dealer";

export type LockoutState = {
  locked: boolean;
  retryAfterSeconds: number;
  remaining: number;
  message?: string;
};

const FAILED_MESSAGE = "Too many failed attempts. Try again in 15 minutes.";

async function call(
  scope: LockoutScope,
  identity: string,
  action: "check" | "fail" | "success",
): Promise<LockoutState | null> {
  try {
    const response = await fetch("/api/auth/lockout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, identity, action }),
    });
    if (response.status === 429) return { locked: true, retryAfterSeconds: 900, remaining: 0, message: FAILED_MESSAGE };
    const body = (await response.json()) as { data?: LockoutState };
    return body.data ?? null;
  } catch {
    return null;
  }
}

export async function checkLoginLock(
  scope: LockoutScope,
  identity: string,
): Promise<LockoutState | null> {
  return call(scope, identity, "check");
}

export async function recordLoginFailure(
  scope: LockoutScope,
  identity: string,
): Promise<LockoutState | null> {
  return call(scope, identity, "fail");
}

export async function clearLoginFailures(scope: LockoutScope, identity: string): Promise<void> {
  await call(scope, identity, "success");
}

export const LOCKED_MESSAGE = "Too many attempts. Try again in 15 minutes.";
export const lockError = (state: LockoutState | null): string | null =>
  state?.locked ? LOCKED_MESSAGE : null;
