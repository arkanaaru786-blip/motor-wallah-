/**
 * Dealer subscription tiers (Phase 5 — featured listings).
 *
 * A dealer is either Free or Premium. Premium dealers get the Featured badge on
 * their vehicles and rank above Free dealers in the BUY grid.
 *
 * The tier is stored in `public.dealer_subscriptions`
 * (supabase/phase45b-live-revenue-tables.sql), which every visitor may read, so
 * a Premium upgrade made in the admin panel shows on every phone at once. The
 * table is read into an on-device cache (`mw_dealer_tiers_v1`) because the buy
 * grid sorts synchronously during render.
 */
import { replicaCache, replicaRead, replicaWrite } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import { allOwnerValues, isMissingTable } from "@/lib/shared-live";

const TIER_KEY = "mw_dealer_tiers_v1";

export type SubscriptionTier = "Free" | "Premium";

type TierMap = Record<string, SubscriptionTier>;

function readTiers(): TierMap {
  const raw = replicaRead<unknown>(TIER_KEY, {});
  return raw && typeof raw === "object" ? (raw as TierMap) : {};
}

/** The tier of one dealer; Free unless an admin upgraded them. */
export const dealerTier = (dealerId: string | null | undefined): SubscriptionTier =>
  (dealerId ? readTiers()[dealerId] : undefined) === "Premium" ? "Premium" : "Free";

/** True when this dealer's listings must be shown as Featured and ranked first. */
export const isPremiumDealer = (dealerId: string | null | undefined): boolean =>
  dealerTier(dealerId) === "Premium";

/**
 * Load every Premium dealer from Supabase into the on-device cache.
 *
 * Runs on start-up for every visitor, so the Featured badge and the ordering on
 * /buy come from the shared table rather than from this browser's own storage.
 * Before the table exists, an admin session can still read every owner's copy.
 */
export async function loadDealerTiers(): Promise<void> {
  if (!supabaseConfigured) return;

  const client = supabaseClient();
  if (client) {
    const { data, error } = await client
      .from("dealer_subscriptions")
      .select("dealer_id,tier")
      .limit(2000);
    if (!error && Array.isArray(data)) {
      const map: TierMap = {};
      for (const row of data as { dealer_id?: unknown; tier?: unknown }[]) {
        if (typeof row.dealer_id === "string" && row.tier === "Premium") {
          map[row.dealer_id] = "Premium";
        }
      }
      replicaCache(TIER_KEY, map);
      return;
    }
  }

  // Before the table exists: a staff session can read all owners' copies.
  const archived = await allOwnerValues(TIER_KEY);
  if (archived.missing) return;
  const map: TierMap = {};
  for (const value of archived.values) {
    if (!value || typeof value !== "object") continue;
    for (const [id, tier] of Object.entries(value as TierMap)) {
      if (tier === "Premium") map[id] = "Premium";
    }
  }
  replicaCache(TIER_KEY, map);
}

/**
 * Set one dealer's tier in Supabase, then in the cache.
 *
 * The admin panel calls this. Before the table exists the tier is kept in the
 * admin's own `app_records` copy so the panel still works.
 */
export async function saveDealerTier(
  dealerId: string,
  tier: SubscriptionTier,
): Promise<{ ok: boolean; error?: string }> {
  if (!dealerId) return { ok: false, error: "That dealer no longer exists." };

  const next: TierMap = { ...readTiers() };
  if (tier === "Premium") next[dealerId] = "Premium";
  else delete next[dealerId];
  replicaCache(TIER_KEY, next);

  const staff = staffClient();
  if (staff && supabaseConfigured) {
    const { error } =
      tier === "Premium"
        ? await staff
            .from("dealer_subscriptions")
            .upsert(
              { dealer_id: dealerId, tier, updated_at: new Date().toISOString() },
              { onConflict: "dealer_id" },
            )
        : await staff.from("dealer_subscriptions").delete().eq("dealer_id", dealerId);

    if (!error) return { ok: true };
    const message = describeSupabaseError(error);
    if (!isMissingTable(message)) return { ok: false, error: message };
  }

  return replicaWrite(TIER_KEY, next)
    ? { ok: true }
    : { ok: false, error: "Storage is blocked, so the tier was not saved." };
}

export const premiumDealerIds = (): string[] =>
  Object.entries(readTiers())
    .filter(([, tier]) => tier === "Premium")
    .map(([id]) => id);
