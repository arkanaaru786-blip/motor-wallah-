/**
 * Admin rate card.
 *
 * The master admin sets a price for each service per vehicle category, plus
 * optional add-ons (Teflon coating and similar). The booking form reads the
 * same list, so a customer sees the admin price before they submit.
 *
 * Stored on the device replica so the list survives a refresh and is shared
 * through the cloud store.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";

export const RATE_CARD_CATEGORIES = ["Cars", "Bikes", "Trucks"] as const;

export type RateCardCategory = (typeof RATE_CARD_CATEGORIES)[number];

export type RateAddOn = {
  name: string;
  /** Rupees. 0 means "price on request". */
  price: number;
};

export type RateCardEntry = {
  id: string;
  category: RateCardCategory;
  serviceName: string;
  /** Rupees. */
  price: number;
  addOns: RateAddOn[];
  updatedAt: string;
};

export type RateCardInput = {
  category: string;
  serviceName: string;
  price: number;
  addOns: RateAddOn[];
};

const KEY = "mw_rate_card_v1";

export const isRateCategory = (value: unknown): value is RateCardCategory =>
  typeof value === "string" && (RATE_CARD_CATEGORIES as readonly string[]).includes(value);

const isEntry = (row: unknown): row is RateCardEntry => {
  if (!row || typeof row !== "object") return false;
  const item = row as Partial<RateCardEntry>;
  return (
    typeof item.id === "string" &&
    isRateCategory(item.category) &&
    typeof item.serviceName === "string" &&
    typeof item.price === "number"
  );
};

const normalizeAddOns = (addOns: unknown): RateAddOn[] => {
  if (!Array.isArray(addOns)) return [];
  return addOns.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Partial<RateAddOn>;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 60) : "";
    if (!name) return [];
    const price = typeof item.price === "number" && Number.isFinite(item.price)
      ? Math.max(0, Math.round(item.price))
      : 0;
    return [{ name, price }];
  });
};

export function listRates(): RateCardEntry[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isEntry).map((row) => ({
    ...row,
    serviceName: row.serviceName.trim(),
    price: Math.max(0, Math.round(row.price)),
    addOns: normalizeAddOns(row.addOns),
  }));
}

/** Rates for one vehicle category, sorted by service name. */
export function ratesForCategory(category: string): RateCardEntry[] {
  const wanted = category.trim().toLowerCase();
  return listRates()
    .filter((row) => row.category.toLowerCase() === wanted)
    .sort((a, b) => a.serviceName.localeCompare(b.serviceName));
}

const clean = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Find the admin rate that covers a booking service.
 *
 * The admin types a free service name, so a rate called "Denting" must also
 * cover the booking option "Denting & Painting". The longest matching name
 * wins, so a more specific rate overrides a general one.
 */
export function rateCardMatch(
  category: string,
  serviceName: string,
): RateCardEntry | null {
  const target = clean(serviceName);
  if (!target) return null;
  const candidates = ratesForCategory(category)
    .map((row) => ({ row, key: clean(row.serviceName) }))
    .filter((item) => item.key.length >= 2)
    .filter((item) => target === item.key || target.includes(item.key))
    .sort((a, b) => b.key.length - a.key.length);
  return candidates[0]?.row ?? null;
}

function validate(input: RateCardInput): { ok: true; value: Omit<RateCardEntry, "id" | "updatedAt"> } | { ok: false; error: string } {
  const category = input.category.trim();
  if (!isRateCategory(category)) {
    return { ok: false, error: "Choose a vehicle category: Cars, Bikes or Trucks." };
  }
  const serviceName = input.serviceName.trim().slice(0, 80);
  if (serviceName.length < 2) return { ok: false, error: "Enter a service name." };
  const price = Math.round(input.price);
  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, error: "Enter a price in rupees. Use 0 for price on request." };
  }
  if (price > 10_000_000) return { ok: false, error: "That price is too large." };
  return { ok: true, value: { category, serviceName, price, addOns: normalizeAddOns(input.addOns) } };
}

const sameRate = (a: RateCardEntry, b: RateCardEntry) =>
  a.category === b.category && clean(a.serviceName) === clean(b.serviceName);

export function addRate(
  input: RateCardInput,
): { ok: true; id: string } | { ok: false; error: string } {
  const checked = validate(input);
  if (!checked.ok) return checked;
  const rows = listRates();
  const draft: RateCardEntry = {
    id: `rc-${Date.now()}`,
    ...checked.value,
    updatedAt: new Date().toISOString(),
  };
  if (rows.some((row) => sameRate(row, draft))) {
    return { ok: false, error: "A rate for that service and category already exists." };
  }
  if (!replicaWrite(KEY, [...rows, draft])) return { ok: false, error: "Storage is blocked." };
  return { ok: true, id: draft.id };
}

export function updateRate(
  id: string,
  input: RateCardInput,
): { ok: true } | { ok: false; error: string } {
  const checked = validate(input);
  if (!checked.ok) return checked;
  const rows = listRates();
  if (!rows.some((row) => row.id === id)) return { ok: false, error: "Rate not found." };
  const draft: RateCardEntry = {
    id,
    ...checked.value,
    updatedAt: new Date().toISOString(),
  };
  if (rows.some((row) => row.id !== id && sameRate(row, draft))) {
    return { ok: false, error: "A rate for that service and category already exists." };
  }
  const next = rows.map((row) => (row.id === id ? draft : row));
  if (!replicaWrite(KEY, next)) return { ok: false, error: "Storage is blocked." };
  return { ok: true };
}

export function deleteRate(id: string): { ok: true } | { ok: false; error: string } {
  const rows = listRates();
  if (!rows.some((row) => row.id === id)) return { ok: false, error: "Rate not found." };
  if (!replicaWrite(KEY, rows.filter((row) => row.id !== id))) {
    return { ok: false, error: "Storage is blocked." };
  }
  return { ok: true };
}
