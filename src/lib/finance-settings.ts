/**
 * Bank lead-forwarding settings (Admin Settings → Bank lead forwarding).
 *
 * Stored as rows in `site_settings` with `finance_` keys. The table is
 * staff-only, so the admin panel reads and saves them with a staff session and
 * the server route `/api/finance-lead` reads the same rows with the server
 * service key to forward each lead to the bank's email, WhatsApp number and/or
 * API endpoint.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { describeSupabaseError } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";

export type FinanceBankSettings = {
  bankName: string;
  bankEmail: string;
  bankWhatsapp: string;
  apiUrl: string;
  apiKey: string;
};

export const EMPTY_FINANCE_BANK_SETTINGS: FinanceBankSettings = {
  bankName: "",
  bankEmail: "",
  bankWhatsapp: "",
  apiUrl: "",
  apiKey: "",
};

export const FINANCE_BANK_KEYS: Record<keyof FinanceBankSettings, string> = {
  bankName: "finance_bank_name",
  bankEmail: "finance_bank_email",
  bankWhatsapp: "finance_bank_whatsapp",
  apiUrl: "finance_bank_api_url",
  apiKey: "finance_bank_api_key",
};

/** Local cache of the last saved values (kept out of cloud collections). */
const CACHE_KEY = "mw_finance_bank_settings_v1";

const readCache = (): FinanceBankSettings => {
  const raw = replicaRead<unknown>(CACHE_KEY, null);
  if (!raw || typeof raw !== "object") return { ...EMPTY_FINANCE_BANK_SETTINGS };
  return { ...EMPTY_FINANCE_BANK_SETTINGS, ...(raw as Partial<FinanceBankSettings>) };
};

const valueText = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "value" in (value as object)) {
    const inner = (value as { value?: unknown }).value;
    if (typeof inner === "string") return inner;
  }
  return "";
};

/** Load the saved bank settings, preferring the shared table. */
export async function loadFinanceBankSettings(): Promise<FinanceBankSettings> {
  // Finance keys are staff-only in RLS, so only a staff session can read them.
  // Visitors keep using the on-device cache and never see the bank API key.
  const client = staffClient();
  if (!client) return readCache();
  try {
    const { data: session } = await client.auth.getSession();
    if (!session.session) return readCache();
    const { data, error } = await client
      .from("site_settings")
      .select("key, value")
      .in("key", Object.values(FINANCE_BANK_KEYS));
    if (error || !Array.isArray(data)) return readCache();
    // A signed-in non-staff user sees no rows; keep the cache in that case.
    if (data.length === 0) return readCache();
    const next = { ...EMPTY_FINANCE_BANK_SETTINGS };
    for (const row of data as { key?: string; value?: unknown }[]) {
      const field = (Object.keys(FINANCE_BANK_KEYS) as (keyof FinanceBankSettings)[]).find(
        (name) => FINANCE_BANK_KEYS[name] === row.key,
      );
      if (field) next[field] = valueText(row.value);
    }
    replicaWrite(CACHE_KEY, next);
    return next;
  } catch {
    return readCache();
  }
}

/** Save the bank settings. Requires a staff session, like the other site settings. */
export async function saveFinanceBankSettings(
  patch: FinanceBankSettings,
): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  const now = new Date().toISOString();
  const rows = (Object.keys(FINANCE_BANK_KEYS) as (keyof FinanceBankSettings)[]).map((field) => ({
    key: FINANCE_BANK_KEYS[field],
    value: patch[field].trim(),
    updated_at: now,
  }));

  const { error } = await client.from("site_settings").upsert(rows, { onConflict: "key" });
  if (error) {
    return {
      ok: false,
      error: `${describeSupabaseError(error)} — sign in below with a staff account, then save again.`,
    };
  }
  replicaWrite(CACHE_KEY, {
    bankName: patch.bankName.trim(),
    bankEmail: patch.bankEmail.trim(),
    bankWhatsapp: patch.bankWhatsapp.trim(),
    apiUrl: patch.apiUrl.trim(),
    apiKey: patch.apiKey.trim(),
  });
  return { ok: true };
}
