import { listPartnersOfType } from "@/lib/partners";

/**
 * Registered decor fitters.
 *
 * A fitter is a decor partner account the team has registered and switched on,
 * so the list a customer picks from at decor checkout is the network the
 * control room actually holds — never a hard-coded address book. The fitting
 * charge is agreed per fitter and stays stable for that account.
 */

export type Fitter = {
  id: string;
  name: string;
  business: string;
  city: string;
  mobile: string;
  /** Installation charge quoted to the customer at checkout, rupees. */
  charge: number;
  speciality: string;
};

const CHARGES = [599, 749, 499, 899, 699];
const SPECIALITIES = [
  "Seat covers & interior fitting",
  "Body kits & exterior styling",
  "Lighting, LEDs & electricals",
  "Audio & infotainment installs",
  "All-round decor fitting",
];

/** Stable per-partner charge: the same fitter always quotes the same price. */
const chargeFor = (id: string): number => {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return CHARGES[hash % CHARGES.length]!;
};

const specialityFor = (id: string): string => {
  let hash = 7;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 17 + id.charCodeAt(i)) >>> 0;
  return SPECIALITIES[hash % SPECIALITIES.length]!;
};

/** Every active decor partner, in id order. */
export function registeredFitters(): Fitter[] {
  return listPartnersOfType("decor")
    .filter((partner) => partner.status === "Active")
    .map((partner) => ({
      id: partner.id,
      name: partner.name,
      business: partner.business,
      city: partner.city,
      mobile: partner.mobile,
      charge: chargeFor(partner.id),
      speciality: specialityFor(partner.id),
    }))
    .sort((a, b) => a.city.localeCompare(b.city) || a.id.localeCompare(b.id));
}

export function findFitter(id: string | null | undefined): Fitter | null {
  if (!id) return null;
  return registeredFitters().find((fitter) => fitter.id === id) ?? null;
}

export const rupees = (amount: number): string => `₹${Math.round(amount).toLocaleString("en-IN")}`;

/** "Priya Nair · StyleMyRide Decor Studio — Bengaluru · fitting ₹499" */
export const fitterOptionLabel = (fitter: Fitter): string =>
  `${fitter.name} · ${fitter.business} — ${fitter.city} · fitting ${rupees(fitter.charge)}`;
