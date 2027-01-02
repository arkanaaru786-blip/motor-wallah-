/**
 * Loyalty points (Phase 5).
 *
 * A customer earns points on money they actually spend and on Spin & Win wins.
 * A point is worth one rupee of a waived platform fee, and the waiver is hard
 * capped at PLATFORM_FEE (₹30): the platform never gives back more than its own
 * fee, so the programme cannot run at a loss. Points above the cap stay in the
 * wallet.
 *
 * The wallet is keyed by mobile number because that is the identity a checkout
 * already has. It uses the same replicated collection pattern as every other
 * store in this project (`app_records` behind the on-device replica), so it
 * works without a database migration and keeps working offline.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";

const WALLET_KEY = "mw_loyalty_wallets_v1";

/** Money the platform keeps per order. Points can waive this much, never more. */
export const PLATFORM_FEE = 30;

/** Points earned per rupee spent, as a fraction (2%). */
export const EARN_RATE = 0.02;

export type LoyaltyEntry = {
  at: string;
  /** Positive when earned, negative when redeemed. */
  delta: number;
  note: string;
  /** Idempotency key: an order id, an enquiry id or a spin lead code. */
  ref: string;
};

export type LoyaltyWallet = {
  mobile: string;
  points: number;
  updatedAt: string;
  history: LoyaltyEntry[];
};

type WalletMap = Record<string, LoyaltyWallet>;

/** Keep only the last 10 digits so "+91 98200 11223" and "9820011223" match. */
export const normaliseMobile = (value: string | null | undefined): string =>
  String(value ?? "")
    .replace(/\D/g, "")
    .slice(-10);

export const isLoyaltyMobile = (value: string | null | undefined): boolean =>
  /^[6-9]\d{9}$/.test(normaliseMobile(value));

function readWallets(): WalletMap {
  const raw = replicaRead<unknown>(WALLET_KEY, {});
  return raw && typeof raw === "object" ? (raw as WalletMap) : {};
}

function writeWallets(wallets: WalletMap): boolean {
  return replicaWrite(WALLET_KEY, wallets);
}

const blankWallet = (mobile: string): LoyaltyWallet => ({
  mobile,
  points: 0,
  updatedAt: new Date().toISOString(),
  history: [],
});

/** The wallet for a mobile number; a zero balance when there is none yet. */
export function readLoyalty(mobile: string): LoyaltyWallet {
  const key = normaliseMobile(mobile);
  if (!key) return blankWallet("");
  return readWallets()[key] ?? blankWallet(key);
}

export const loyaltyBalance = (mobile: string): number => readLoyalty(mobile).points;

/** 2% of an order value, rounded down to whole points. */
export const pointsForAmount = (amount: number): number =>
  Math.max(0, Math.floor((Math.max(0, amount) * EARN_RATE) || 0));

/**
 * Credit points once per `ref`.
 *
 * A repeated call with the same reference (a retried confirmation, a page
 * reload, a second device) does nothing, so an order can never earn twice.
 */
export function earnPoints(input: {
  mobile: string;
  points: number;
  ref: string;
  note: string;
}): { ok: boolean; points: number; awarded: number } {
  const mobile = normaliseMobile(input.mobile);
  const award = Math.floor(input.points);
  if (!isLoyaltyMobile(mobile) || award <= 0) {
    return { ok: false, points: isLoyaltyMobile(mobile) ? loyaltyBalance(mobile) : 0, awarded: 0 };
  }
  const wallets = readWallets();
  const wallet = wallets[mobile] ?? blankWallet(mobile);
  if (wallet.history.some((entry) => entry.ref === input.ref && entry.delta > 0)) {
    return { ok: true, points: wallet.points, awarded: 0 };
  }
  const next: LoyaltyWallet = {
    mobile,
    points: wallet.points + award,
    updatedAt: new Date().toISOString(),
    history: [
      { at: new Date().toISOString(), delta: award, note: input.note, ref: input.ref },
      ...wallet.history,
    ].slice(0, 100),
  };
  const ok = writeWallets({ ...wallets, [mobile]: next });
  return { ok, points: next.points, awarded: ok ? award : 0 };
}

/** Award 2% of an order the customer has paid for. */
export function earnFromOrder(input: {
  mobile: string;
  amount: number;
  ref: string;
  note: string;
}): { ok: boolean; points: number; awarded: number } {
  return earnPoints({ ...input, points: pointsForAmount(input.amount) });
}

/**
 * How much a redemption would actually waive: the cap is the platform fee, and
 * the rest of the balance stays in the wallet.
 */
export function redemptionPreview(mobile: string): {
  balance: number;
  applied: number;
  discount: number;
} {
  const balance = loyaltyBalance(mobile);
  const applied = Math.min(balance, PLATFORM_FEE);
  return { balance, applied, discount: applied };
}

/**
 * Spend points on one order. Never spends more than PLATFORM_FEE and never
 * more than the balance. Returns the discount actually granted (₹).
 */
export function redeemPoints(input: {
  mobile: string;
  ref: string;
  /** Points the caller wants to spend; clamped to the cap and the balance. */
  requested?: number;
}): { ok: boolean; discount: number; points: number; error?: string } {
  const mobile = normaliseMobile(input.mobile);
  if (!isLoyaltyMobile(mobile)) {
    return { ok: false, discount: 0, points: 0, error: "Enter the mobile number on the wallet." };
  }
  const wallets = readWallets();
  const wallet = wallets[mobile] ?? blankWallet(mobile);
  if (wallet.history.some((entry) => entry.ref === input.ref && entry.delta < 0)) {
    return { ok: true, discount: 0, points: wallet.points };
  }
  const spend = Math.min(
    Math.max(0, Math.floor(input.requested ?? PLATFORM_FEE)),
    PLATFORM_FEE,
    wallet.points,
  );
  if (spend <= 0) {
    return { ok: false, discount: 0, points: wallet.points, error: "No points to apply." };
  }
  const next: LoyaltyWallet = {
    mobile,
    points: wallet.points - spend,
    updatedAt: new Date().toISOString(),
    history: [
      {
        at: new Date().toISOString(),
        delta: -spend,
        note: `Platform fee waived on ${input.ref}`,
        ref: input.ref,
      },
      ...wallet.history,
    ].slice(0, 100),
  };
  if (!writeWallets({ ...wallets, [mobile]: next })) {
    return { ok: false, discount: 0, points: wallet.points, error: "Storage is blocked." };
  }
  return { ok: true, discount: spend, points: next.points };
}

/**
 * Credit points for paid workshop jobs the customer has not been credited for.
 *
 * This reads the existing workshop records only — it never changes an enquiry,
 * its status, its TAT or its level.
 */
export function syncServiceEarnings(mobile: string): number {
  const key = normaliseMobile(mobile);
  if (!isLoyaltyMobile(key)) return 0;
  let awarded = 0;
  for (const enquiry of allWorkshopEnquiries()) {
    if (normaliseMobile(enquiry.mobile) !== key) continue;
    if (enquiry.payment.status !== "Paid") continue;
    const amount = enquiry.payment.amount ?? 0;
    if (amount <= 0) continue;
    const result = earnPoints({
      mobile: key,
      points: pointsForAmount(amount),
      ref: `service:${enquiry.id}`,
      note: `Workshop job ${enquiry.trackingId || enquiry.id}`,
    });
    awarded += result.awarded;
  }
  return awarded;
}

/** Read the balance from the server wallet; null when the server is unavailable. */
export async function fetchLoyaltyPoints(mobile: string): Promise<number | null> {
  const key = normaliseMobile(mobile);
  if (!isLoyaltyMobile(key)) return null;
  try {
    const response = await fetch(`/api/loyalty?mobile=${encodeURIComponent(key)}`);
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { points?: number } };
    const points = Number(body.data?.points);
    return Number.isFinite(points) ? points : null;
  } catch {
    return null;
  }
}

/** Server balance first, local replica as the offline fallback. */
export async function checkLoyalty(mobile: string): Promise<number> {
  const remote = await fetchLoyaltyPoints(mobile);
  if (remote !== null) return remote;
  syncServiceEarnings(mobile);
  return loyaltyBalance(mobile);
}

/** Spend points on the server wallet. Falls back to the local replica offline. */
export async function redeemPointsServer(input: {
  mobile: string;
  ref: string;
  requested?: number;
}): Promise<{ ok: boolean; discount: number; points: number; error?: string }> {
  const mobile = normaliseMobile(input.mobile);
  const requested = Math.max(0, Math.min(Math.floor(input.requested ?? PLATFORM_FEE), PLATFORM_FEE));
  if (!isLoyaltyMobile(mobile) || requested <= 0) {
    return { ok: false, discount: 0, points: 0, error: "No points to apply." };
  }
  try {
    const response = await fetch("/api/loyalty", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "redeem", mobile, points: requested, ref: input.ref }),
    });
    const body = (await response.json().catch(() => null)) as
      | { data?: { discount?: number; points?: number }; error?: { message?: string } }
      | null;
    if (response.status === 503) {
      const local = redeemPoints({ mobile, ref: input.ref, requested });
      return local;
    }
    if (!response.ok || !body?.data) {
      return {
        ok: false,
        discount: 0,
        points: 0,
        error: body?.error?.message ?? "Could not apply loyalty points.",
      };
    }
    return {
      ok: true,
      discount: Number(body.data.discount ?? 0),
      points: Number(body.data.points ?? 0),
    };
  } catch {
    return redeemPoints({ mobile, ref: input.ref, requested });
  }
}

/** Every wallet, newest first — used by the admin loyalty view. */
export const listLoyaltyWallets = (): LoyaltyWallet[] =>
  Object.values(readWallets())
    .filter((wallet) => wallet && typeof wallet.mobile === "string")
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
