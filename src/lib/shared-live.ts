/**
 * Shared helpers for data that more than one browser must see.
 *
 * `app_records` is owned per browser (`owner_id = auth.uid()`), so a row written
 * by a visitor is invisible to the staff panel in another browser unless the
 * call carries a staff session: `supabase/schema.sql` gives staff a
 * `app_records staff read` policy. The admin screens use these helpers to read
 * every owner's copy when the dedicated table has not been created yet.
 *
 * Writes always prefer the dedicated table (`spin_leads`, `lead_commissions`,
 * `dealer_subscriptions`), because only those rows are shared between browsers
 * and can be updated by staff.
 */
import { describeSupabaseError, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";

/** True when the table (or column) has not been created in this project yet. */
export const isMissingTable = (message: string): boolean =>
  /does not exist|schema cache|relation .* not found|PGRST205|42P01|could not find the table/i.test(
    message,
  );

/**
 * Every owner's copy of one `app_records` collection.
 *
 * Requires a staff session; without one the read is skipped and `missing` is
 * true, so callers keep serving the on-device replica.
 */
export async function allOwnerValues(
  key: string,
): Promise<{ values: unknown[]; error: string | null; missing: boolean }> {
  const staff = staffClient();
  if (!staff || !supabaseConfigured) return { values: [], error: null, missing: true };
  try {
    const { data, error } = await staff.from("app_records").select("value").eq("key", key).limit(1000);
    if (error) {
      const message = describeSupabaseError(error);
      return { values: [], error: isMissingTable(message) ? null : message, missing: true };
    }
    return {
      values: (data ?? []).map((row) => (row as { value?: unknown }).value),
      error: null,
      missing: false,
    };
  } catch {
    return { values: [], error: null, missing: true };
  }
}
