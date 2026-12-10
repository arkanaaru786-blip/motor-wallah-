/**
 * Spin & Win — the gamified lead capture on /spin-win.
 *
 * A visitor enters a mobile number, spins, and receives a coupon code. The
 * spin, the prize and the code are stored as a lead (`mw_spin_leads_v1`) so the
 * admin desk can call the person. A points prize is credited to the loyalty
 * wallet at the same moment (see lib/loyalty.ts).
 *
 * The wheel has six slices and the result comes from the same list the wheel is
 * drawn from, so what the needle stops on is always the prize that was saved.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { earnPoints, normaliseMobile } from "@/lib/loyalty";

const SPIN_KEY = "mw_spin_leads_v1";

export type SpinPrizeId =
  | "car-wash"
  | "service-100"
  | "parts-10"
  | "inspection"
  | "loyalty-50"
  | "try-again";

export type SpinPrize = {
  id: SpinPrizeId;
  /** Text shown on the wheel slice. */
  label: string;
  /** What the customer won, in words. */
  result: string;
  /** Loyalty points credited immediately, when the prize is points. */
  points: number;
  /** A coupon code is issued for every prize except "better luck". */
  coupon: boolean;
  /** Colour of the slice on the wheel. */
  color: string;
};

export const SPIN_PRIZES: SpinPrize[] = [
  {
    id: "car-wash",
    label: "Free Car Wash",
    result: "Free Car Wash",
    points: 0,
    coupon: true,
    color: "#f97362",
  },
  {
    id: "service-100",
    label: "₹100 Off Service",
    result: "₹100 off your next service",
    points: 0,
    coupon: true,
    color: "#4f8dfd",
  },
  {
    id: "parts-10",
    label: "10% Off Parts",
    result: "10% off parts (up to ₹300)",
    points: 0,
    coupon: true,
    color: "#f4b942",
  },
  {
    id: "inspection",
    label: "Free Inspection",
    result: "Free 25-point vehicle inspection",
    points: 0,
    coupon: true,
    color: "#2fb98b",
  },
  {
    id: "loyalty-50",
    label: "₹50 Loyalty Points",
    result: "₹50 in loyalty points",
    points: 50,
    coupon: true,
    color: "#8b6bf2",
  },
  {
    id: "try-again",
    label: "Better Luck Next Time",
    result: "No prize this time",
    points: 0,
    coupon: false,
    color: "#c7cbd6",
  },
];

export type SpinLead = {
  id: string;
  mobile: string;
  prizeId: SpinPrizeId;
  prize: string;
  code: string;
  points: number;
  createdAt: string;
  /** "New" until the admin desk has spoken to the customer. */
  status: "New" | "Contacted" | "Closed";
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const randomIndex = (max: number): number => {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    return buffer[0]! % max;
  }
  return Math.floor(Math.random() * max);
};

/** MW-SPIN-XXXX — no 0/O/1/I, so it can be read over the phone. */
export function makeCouponCode(): string {
  let code = "";
  for (let index = 0; index < 4; index += 1) code += CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)];
  return `MW-SPIN-${code}`;
}

export function readSpinLeads(): SpinLead[] {
  const raw = replicaRead<unknown>(SPIN_KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as SpinLead[])
    .filter((lead) => lead && typeof lead.mobile === "string")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function writeSpinLeads(leads: SpinLead[]): boolean {
  return replicaWrite(SPIN_KEY, leads.slice(0, 500));
}

export type SpinResult = {
  ok: true;
  lead: SpinLead;
  prize: SpinPrize;
  slice: number;
  points: number;
};

export type SpinFailure = { ok: false; error: string };

/**
 * Play one spin for a mobile number and save the lead.
 *
 * `slice` is the index on the wheel (0–5) the animation must stop on.
 */
export function playSpin(mobileInput: string): SpinResult | SpinFailure {
  const mobile = normaliseMobile(mobileInput);
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return { ok: false, error: "Enter a valid 10-digit Indian mobile number." };
  }

  const slice = randomIndex(SPIN_PRIZES.length);
  const prize = SPIN_PRIZES[slice]!;
  const createdAt = new Date().toISOString();
  const code = prize.coupon ? makeCouponCode() : "";

  let credited = 0;
  if (prize.points > 0) {
    const earned = earnPoints({
      mobile,
      points: prize.points,
      ref: `spin:${createdAt}:${mobile}`,
      note: `Spin & Win — ${prize.result}`,
    });
    credited = earned.awarded;
  }

  const lead: SpinLead = {
    id: `${createdAt}-${mobile.slice(-4)}`,
    mobile,
    prizeId: prize.id,
    prize: prize.result,
    code,
    points: credited,
    createdAt,
    status: "New",
  };

  const saved = writeSpinLeads([lead, ...readSpinLeads()]);
  if (!saved) {
    return { ok: false, error: "This browser blocked storage, so the spin could not be saved." };
  }

  return { ok: true, lead, prize, slice, points: credited };
}

export function setSpinLeadStatus(id: string, status: SpinLead["status"]): boolean {
  const leads = readSpinLeads();
  if (!leads.some((lead) => lead.id === id)) return false;
  return writeSpinLeads(leads.map((lead) => (lead.id === id ? { ...lead, status } : lead)));
}

export const SPIN_SETUP_NOTE =
  "Spin leads are stored in the project data store. Every spin is a real mobile number the team can call.";
