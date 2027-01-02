/**
 * Server-only Supabase helpers.
 *
 * Uses the service role key when the deployment has one (Cloudflare secret).
 * Never import this file from browser code.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { serverEnv } from "@/lib/email";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase";

export function serviceKey(): string {
  return serverEnv("SUPABASE_SERVICE_ROLE_KEY").trim();
}

export function serviceConfigured(): boolean {
  return Boolean(serviceKey());
}

/** Service-role client (falls back to the publishable key when no secret is set). */
export function serverSupabase(): SupabaseClient {
  return createClient(SUPABASE_URL, serviceKey() || SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-application-name": "motor-wallah-server" } },
  });
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export type CallerUser = { id: string; email: string | null };

/** Verify a Supabase access token with the Auth server. */
export async function verifyCaller(request: Request): Promise<CallerUser | null> {
  const token = bearerToken(request);
  if (!token) return null;
  try {
    const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? null };
  } catch {
    return null;
  }
}
