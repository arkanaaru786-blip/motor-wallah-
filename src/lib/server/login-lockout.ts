/**
 * Server-side login lockout (KHULA fix 1).
 *
 * Five wrong passwords in 15 minutes lock the identity for 15 minutes.
 * The primary store is the public.login_attempts table (Supabase service role);
 * when that is unavailable (local build without a service key) the shared KV
 * store is used as fallback. Nothing is stored in the browser.
 */
import { getJson, setJson, deleteKey } from "@/lib/server/store";
import { serverSupabase, serviceConfigured } from "@/lib/server/admin-supabase";

export type LoginScope = "admin" | "employee" | "partner" | "dealer";
export type LockState = { locked: boolean; retryAfterSeconds: number; remaining: number; failed: number };

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_WINDOW_SECONDS = 15 * 60;
export const LOGIN_LOCK_SECONDS = 15 * 60;
export const LOCKED_MESSAGE = "Too many attempts. Try again in 15 minutes.";

export function identityKey(value: string): string {
  return value.trim().toLowerCase();
}

function normalise(data: unknown): LockState {
  const row = (Array.isArray(data) ? data[0] : data) as
    | { locked_seconds?: number; remaining?: number; failed?: number }
    | null
    | undefined;
  const seconds = Math.max(0, Number(row?.locked_seconds ?? 0));
  return {
    locked: seconds > 0,
    retryAfterSeconds: seconds,
    remaining: Math.max(0, Number(row?.remaining ?? 0)),
    failed: Math.max(0, Number(row?.failed ?? 0)),
  };
}

type KvState = { failed: number; firstAt: number; lockedUntil: number };

async function kvStatus(scope: LoginScope, key: string): Promise<LockState> {
  const state = await getJson<KvState>(`login:${scope}:${key}`);
  const now = Date.now();
  if (!state) return { locked: false, retryAfterSeconds: 0, remaining: MAX_LOGIN_ATTEMPTS, failed: 0 };
  if (state.lockedUntil > now) {
    const seconds = Math.ceil((state.lockedUntil - now) / 1000);
    return { locked: true, retryAfterSeconds: seconds, remaining: 0, failed: 0 };
  }
  const inWindow = now - state.firstAt < LOGIN_WINDOW_SECONDS * 1000;
  const failed = inWindow ? state.failed : 0;
  return {
    locked: false,
    retryAfterSeconds: 0,
    remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - failed),
    failed,
  };
}

export async function checkLoginLock(scope: LoginScope, identity: string): Promise<LockState> {
  const key = identityKey(identity);
  if (!key) return { locked: false, retryAfterSeconds: 0, remaining: MAX_LOGIN_ATTEMPTS, failed: 0 };
  if (serviceConfigured()) {
    try {
      const { data, error } = await serverSupabase().rpc("login_attempt_status", {
        p_scope: scope,
        p_identity: key,
      });
      if (!error) return normalise(data);
    } catch {
      /* fall through to KV */
    }
  }
  return kvStatus(scope, key);
}

export async function recordLoginFailure(scope: LoginScope, identity: string): Promise<LockState> {
  const key = identityKey(identity);
  if (!key) return { locked: false, retryAfterSeconds: 0, remaining: MAX_LOGIN_ATTEMPTS, failed: 0 };
  if (serviceConfigured()) {
    try {
      const { data, error } = await serverSupabase().rpc("login_attempt_fail", {
        p_scope: scope,
        p_identity: key,
      });
      if (!error) return normalise(data);
    } catch {
      /* fall through to KV */
    }
  }

  const now = Date.now();
  const current = await getJson<KvState>(`login:${scope}:${key}`);
  const inWindow = current && now - current.firstAt < LOGIN_WINDOW_SECONDS * 1000;
  const failed = (inWindow ? current!.failed : 0) + 1;
  if (current?.lockedUntil && current.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((current.lockedUntil - now) / 1000),
      remaining: 0,
      failed: 0,
    };
  }
  if (failed >= MAX_LOGIN_ATTEMPTS) {
    const state: KvState = { failed: 0, firstAt: now, lockedUntil: now + LOGIN_LOCK_SECONDS * 1000 };
    await setJson(`login:${scope}:${key}`, state, LOGIN_WINDOW_SECONDS);
    return { locked: true, retryAfterSeconds: LOGIN_LOCK_SECONDS, remaining: 0, failed: 0 };
  }
  const state: KvState = {
    failed,
    firstAt: inWindow ? current!.firstAt : now,
    lockedUntil: 0,
  };
  await setJson(`login:${scope}:${key}`, state, LOGIN_WINDOW_SECONDS);
  return {
    locked: false,
    retryAfterSeconds: 0,
    remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - failed),
    failed,
  };
}

export async function clearLoginFailures(scope: LoginScope, identity: string): Promise<void> {
  const key = identityKey(identity);
  if (!key) return;
  if (serviceConfigured()) {
    try {
      const { error } = await serverSupabase().rpc("login_attempt_success", {
        p_scope: scope,
        p_identity: key,
      });
      if (!error) return;
    } catch {
      /* fall through to KV */
    }
  }
  await deleteKey(`login:${scope}:${key}`);
}
