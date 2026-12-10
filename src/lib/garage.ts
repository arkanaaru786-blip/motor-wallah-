/**
 * Motor Wallah Garage — gamification.
 *
 * Coins and badges are for fun and recognition only. Coins can be converted to
 * loyalty points at 100 coins = ₹10 (10 points, because 1 point waives ₹1 of the
 * platform fee). There is no cash-out path anywhere in this module.
 *
 * Coins are credited from records that already exist, so no existing flow is
 * changed: a workshop booking (lib/workshop-enquiries.ts), a paid parts order
 * (`mw_payments`) and a Spin & Win prize (lib/spin-win.ts). Every credit uses a
 * reference key, so reading the same record twice never credits twice.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import { readSpinLeads } from "@/lib/spin-win";
import { earnPoints, normaliseMobile } from "@/lib/loyalty";

const GARAGE_KEY = "mw_garage_v1";
/** Device-level signals (a reel was opened here), kept apart from wallets. */
const SIGNALS_KEY = "mw_garage_signals_v1";

export const GARAGE_KEY_NAME = GARAGE_KEY;

/** 100 coins = ₹10. A loyalty point is ₹1, so 100 coins = 10 points. */
export const COINS_PER_CONVERSION = 100;
export const POINTS_PER_CONVERSION = 10;

export const COIN_AWARDS = {
  serviceBooking: 200,
  partsPurchase: 50,
  spinWin: 150,
} as const;

export type GarageBadgeId =
  | "first-booking"
  | "reel-watcher"
  | "spin-winner"
  | "parts-buyer"
  | "garage-legend";

export type GarageBadge = {
  id: GarageBadgeId;
  label: string;
  blurb: string;
};

export const GARAGE_BADGES: GarageBadge[] = [
  {
    id: "first-booking",
    label: "First Booking",
    blurb: "You booked a workshop job through Motor Wallah.",
  },
  {
    id: "reel-watcher",
    label: "Reel Watcher",
    blurb: "You opened the Reel View on the buy page.",
  },
  {
    id: "spin-winner",
    label: "Spin Winner",
    blurb: "You won a prize on Spin & Win.",
  },
  {
    id: "parts-buyer",
    label: "Parts Saver",
    blurb: "You bought a spare part or decor on the site.",
  },
  {
    id: "garage-legend",
    label: "Garage Legend",
    blurb: "You collected 1,000 coins or more.",
  },
];

export type GarageEntry = {
  at: string;
  /** Positive when earned, negative when converted. */
  delta: number;
  note: string;
  /** Idempotency key. */
  ref: string;
};

export type GarageState = {
  mobile: string;
  coins: number;
  badges: GarageBadgeId[];
  history: GarageEntry[];
  updatedAt: string;
};

type GarageMap = Record<string, GarageState>;

const SIGNAL_KEY_NAME = SIGNALS_KEY;

type Signals = { reelWatched?: boolean; updatedAt?: string };

function readSignals(): Signals {
  const raw = replicaRead<unknown>(SIGNALS_KEY, {});
  return raw && typeof raw === "object" ? (raw as Signals) : {};
}

/** Called when the visitor opens the Reel View on /buy. */
export function markReelWatched(): void {
  const signals = readSignals();
  if (signals.reelWatched) return;
  replicaWrite(SIGNALS_KEY, { reelWatched: true, updatedAt: new Date().toISOString() });
}

export const hasWatchedReels = (): boolean => readSignals().reelWatched === true;

export const GARAGE_SIGNALS_KEY = SIGNAL_KEY_NAME;

function readGarages(): GarageMap {
  const raw = replicaRead<unknown>(GARAGE_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as GarageMap) : {};
}

function writeGarages(garages: GarageMap): boolean {
  return replicaWrite(GARAGE_KEY, garages);
}

const blankGarage = (mobile: string): GarageState => ({
  mobile,
  coins: 0,
  badges: [],
  history: [],
  updatedAt: new Date().toISOString(),
});

export function readGarage(mobileInput: string): GarageState {
  const mobile = normaliseMobile(mobileInput);
  if (!mobile) return blankGarage("");
  return readGarages()[mobile] ?? blankGarage(mobile);
}

type PaidRecord = { mobile?: unknown; amount?: unknown; at?: unknown; id?: unknown };

/** Paid parts or decor purchases recorded by the Razorpay checkout. */
function readPaidPurchases(mobile: string): { ref: string; note: string }[] {
  const raw = replicaRead<unknown>("mw_payments", []);
  if (!Array.isArray(raw)) return [];
  return (raw as PaidRecord[])
    .filter((row) => row && typeof row === "object")
    .filter((row) => normaliseMobile(String(row.mobile ?? "")) === mobile)
    .map((row, index) => ({
      ref: `parts:${String(row.id ?? `${index}-${String(row.at ?? "")}`)}`,
      note: "Parts purchase",
    }));
}

/**
 * Credit every coin the customer has earned but does not have yet.
 * Returns the garage, plus how many coins this call added.
 */
export function syncGarage(mobileInput: string): { garage: GarageState; awarded: number } {
  const mobile = normaliseMobile(mobileInput);
  if (!mobile) return { garage: blankGarage(""), awarded: 0 };

  const garages = readGarages();
  const garage = garages[mobile] ?? blankGarage(mobile);
  let coins = garage.coins;
  const badges = new Set<GarageBadgeId>(garage.badges);
  const history = [...garage.history];
  let awarded = 0;

  const credit = (points: number, ref: string, note: string) => {
    if (history.some((entry) => entry.ref === ref)) return;
    coins += points;
    awarded += points;
    history.unshift({ at: new Date().toISOString(), delta: points, note, ref });
  };

  const enquiries = allWorkshopEnquiries().filter(
    (enquiry) => normaliseMobile(enquiry.mobile) === mobile,
  );
  if (enquiries.length > 0) badges.add("first-booking");
  for (const enquiry of enquiries) {
    credit(COIN_AWARDS.serviceBooking, `service:${enquiry.id}`, "Workshop booking");
  }

  const purchases = readPaidPurchases(mobile);
  if (purchases.length > 0) badges.add("parts-buyer");
  for (const purchase of purchases) {
    credit(COIN_AWARDS.partsPurchase, purchase.ref, purchase.note);
  }

  const spins = readSpinLeads().filter(
    (lead) => normaliseMobile(lead.mobile) === mobile && lead.prizeId !== "try-again",
  );
  if (spins.length > 0) badges.add("spin-winner");
  for (const spin of spins) credit(COIN_AWARDS.spinWin, `spin:${spin.id}`, "Spin & Win prize");

  if (hasWatchedReels()) badges.add("reel-watcher");
  if (coins >= 1000) badges.add("garage-legend");

  const next: GarageState = {
    mobile,
    coins,
    badges: [...badges],
    history: history.slice(0, 60),
    updatedAt: new Date().toISOString(),
  };
  writeGarages({ ...garages, [mobile]: next });
  return { garage: next, awarded };
}

export type ConversionResult = {
  ok: boolean;
  coins: number;
  points: number;
  error?: string;
};

/**
 * Convert coins to loyalty points at 100 coins = ₹10.
 * Whole hundreds only; the leftover coins stay in the garage.
 */
export function convertCoins(mobileInput: string, coinsWanted?: number): ConversionResult {
  const mobile = normaliseMobile(mobileInput);
  if (!mobile) return { ok: false, coins: 0, points: 0, error: "Sign in to convert coins." };

  const { garage } = syncGarage(mobile);
  const blocks = Math.floor(
    Math.min(garage.coins, Math.max(0, Math.floor(coinsWanted ?? garage.coins))) / COINS_PER_CONVERSION,
  );
  if (blocks <= 0) {
    return {
      ok: false,
      coins: garage.coins,
      points: 0,
      error: `You need at least ${COINS_PER_CONVERSION} coins to convert.`,
    };
  }

  const coins = blocks * COINS_PER_CONVERSION;
  const points = blocks * POINTS_PER_CONVERSION;
  const at = new Date().toISOString();
  const earned = earnPoints({
    mobile,
    points,
    ref: `garage:${at}`,
    note: `${coins} Garage coins converted to ${points} loyalty points`,
  });
  if (!earned.ok) {
    return { ok: false, coins: garage.coins, points: 0, error: "Could not reach the loyalty wallet." };
  }

  const garages = readGarages();
  const current = garages[mobile] ?? garage;
  const next: GarageState = {
    ...current,
    coins: Math.max(0, current.coins - coins),
    history: [
      {
        at,
        delta: -coins,
        note: `Converted ${coins} coins to ${points} loyalty points`,
        ref: `convert:${at}`,
      },
      ...current.history,
    ].slice(0, 60),
    updatedAt: at,
  };
  writeGarages({ ...garages, [mobile]: next });
  return { ok: true, coins: next.coins, points };
}

/** Coins to rupees, for the explanation line on the page. */
export const coinsToRupees = (coins: number): number =>
  Math.floor(Math.max(0, coins) / COINS_PER_CONVERSION) * 10;

export const listGarages = (): GarageState[] =>
  Object.values(readGarages())
    .filter((garage) => garage && typeof garage.mobile === "string")
    .sort((a, b) => b.coins - a.coins || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
