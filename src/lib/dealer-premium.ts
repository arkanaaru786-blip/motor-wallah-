/**
 * Dealer subscription tiers (Phase 5 — featured listings).
 *
 * A dealer is either Free or Premium. Premium dealers get the Featured badge on
 * their vehicles and rank above Free dealers in the BUY grid.
 *
 * The tier is kept in its own replicated collection keyed by the dealer's login
 * ID, and `supabase/phase45-marketing-revenue.sql` also adds a
 * `subscription_tier` column to `public.dealers` for reporting. Keeping the UI
 * on the collection means the toggle works on a database that has not run that
 * migration yet, and no existing dealer read or write had to change.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";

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

export function setDealerTier(
  dealerId: string,
  tier: SubscriptionTier,
): { ok: boolean; error?: string } {
  if (!dealerId) return { ok: false, error: "That dealer no longer exists." };
  const tiers = readTiers();
  const next: TierMap = { ...tiers };
  if (tier === "Premium") next[dealerId] = "Premium";
  else delete next[dealerId];
  if (!replicaWrite(TIER_KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the tier was not saved." };
  }
  return { ok: true };
}

export const premiumDealerIds = (): string[] =>
  Object.entries(readTiers())
    .filter(([, tier]) => tier === "Premium")
    .map(([id]) => id);
