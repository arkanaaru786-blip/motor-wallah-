/**
 * Workshop pickup-policy settings (Admin Settings → Workshop pickup policy).
 *
 * Controls the pickup deadline after the workshop marks "Work Completed", the
 * penalty-free grace period, and the late pickup penalty per day. Values live
 * in site_settings and are cached on-device so the synchronous enquiry store
 * can apply them when a job is marked complete.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";

export type WorkshopSettings = {
  /** Hours the customer gets to pick up after Work Completed (default 48). */
  pickupHours: number;
  /** Extra grace hours with no penalty (default 24 = 1 day). */
  graceHours: number;
  /** Penalty in rupees for every day after the grace period (default 200). */
  penaltyPerDay: number;
  /** Months after the last service before the auto reminder is due (default 6). */
  reminderMonths: number;
};

export const DEFAULT_WORKSHOP_SETTINGS: WorkshopSettings = {
  pickupHours: 48,
  graceHours: 24,
  penaltyPerDay: 200,
  reminderMonths: 6,
};

export const WORKSHOP_SETTING_KEYS: Record<keyof WorkshopSettings, string> = {
  pickupHours: "workshop_pickup_hours",
  graceHours: "workshop_pickup_grace_hours",
  penaltyPerDay: "workshop_penalty_per_day",
  reminderMonths: "workshop_reminder_months",
};

const CACHE_KEY = "mw_workshop_settings_v1";

const toPositive = (value: unknown, fallback: number): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
};

/** Synchronous read used by the enquiry store. */
export function getWorkshopSettings(): WorkshopSettings {
  const raw = replicaRead<unknown>(CACHE_KEY, null);
  if (!raw || typeof raw !== "object") return { ...DEFAULT_WORKSHOP_SETTINGS };
  const item = raw as Partial<WorkshopSettings>;
  return {
    pickupHours: toPositive(item.pickupHours, DEFAULT_WORKSHOP_SETTINGS.pickupHours) || 48,
    graceHours: toPositive(item.graceHours, DEFAULT_WORKSHOP_SETTINGS.graceHours),
    penaltyPerDay: toPositive(item.penaltyPerDay, DEFAULT_WORKSHOP_SETTINGS.penaltyPerDay),
    reminderMonths: toPositive(item.reminderMonths, DEFAULT_WORKSHOP_SETTINGS.reminderMonths) || 6,
  };
}

const valueNumber = (value: unknown): number | null => {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/[^\d.]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  if (value && typeof value === "object" && "value" in (value as object)) {
    return valueNumber((value as { value?: unknown }).value);
  }
  return null;
};

/** Load the saved policy from site_settings into the local cache. */
export async function loadWorkshopSettings(): Promise<WorkshopSettings> {
  const client = staffClient() ?? supabaseClient();
  const cached = getWorkshopSettings();
  if (!client) return cached;
  try {
    const { data, error } = await client
      .from("site_settings_public")
      .select("key,value")
      .in("key", Object.values(WORKSHOP_SETTING_KEYS));
    if (error || !Array.isArray(data)) return cached;
    const next = { ...cached };
    for (const row of data as { key?: string; value?: unknown }[]) {
      const field = (Object.keys(WORKSHOP_SETTING_KEYS) as (keyof WorkshopSettings)[]).find(
        (name) => WORKSHOP_SETTING_KEYS[name] === row.key,
      );
      const parsed = valueNumber(row.value);
      if (field && parsed !== null) next[field] = Math.round(parsed);
    }
    if (!next.pickupHours || next.pickupHours <= 0) next.pickupHours = 48;
    replicaWrite(CACHE_KEY, next);
    return next;
  } catch {
    return cached;
  }
}

/** Save the policy. Requires a staff session, like the other site settings. */
export async function saveWorkshopSettings(
  patch: WorkshopSettings,
): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  const clean: WorkshopSettings = {
    pickupHours: Math.max(1, Math.round(patch.pickupHours)),
    graceHours: Math.max(0, Math.round(patch.graceHours)),
    penaltyPerDay: Math.max(0, Math.round(patch.penaltyPerDay)),
    reminderMonths: Math.max(1, Math.round(patch.reminderMonths ?? DEFAULT_WORKSHOP_SETTINGS.reminderMonths)),
  };
  const now = new Date().toISOString();
  const rows = (Object.keys(WORKSHOP_SETTING_KEYS) as (keyof WorkshopSettings)[]).map((field) => ({
    key: WORKSHOP_SETTING_KEYS[field],
    value: String(clean[field]),
    updated_at: now,
  }));
  const { error } = await client.from("site_settings").upsert(rows, { onConflict: "key" });
  if (error) {
    return {
      ok: false,
      error: `${describeSupabaseError(error)} — sign in below with a staff account, then save again.`,
    };
  }
  replicaWrite(CACHE_KEY, clean);
  return { ok: true };
}
