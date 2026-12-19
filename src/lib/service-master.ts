/**
 * Service & Rate Master.
 *
 * The master admin types any service name (for example "Sunroof Repair") and
 * sets a vehicle category, pricing type, base price and optional add-ons. Rows
 * live in the Supabase `services_master` table (supabase/services-master.sql)
 * and in a local replica so the booking form can read them synchronously.
 *
 * The booking form, the workshop estimate checklist and the admin panel all
 * read the same list. If the table is not created yet, the panel still saves
 * to the local replica and shows the setup hint.
 */
import { replicaCache, replicaRead, replicaRemove, replicaWrite } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import type { BuyCategoryId } from "@/lib/buy-catalog";

export const SERVICE_CATEGORIES = ["Car", "Bike", "Truck", "Bus", "Tractor", "3-Wheeler"] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const PRICING_TYPES = ["Per Piece", "Per Panel", "Full Body", "Hourly", "Fixed"] as const;
export type PricingType = (typeof PRICING_TYPES)[number];

export type ServiceAddOn = {
  name: string;
  /** Rupees. 0 means "price on request". */
  price: number;
};

export type ServiceMasterEntry = {
  id: string;
  serviceName: string;
  category: ServiceCategory;
  pricingType: PricingType;
  /** Rupees. */
  basePrice: number;
  addOns: ServiceAddOn[];
  updatedAt: string;
};

export type ServiceMasterInput = {
  serviceName: string;
  category: string;
  pricingType: string;
  basePrice: number;
  addOns: ServiceAddOn[];
};

export const SERVICES_MASTER_SETUP_HINT =
  "The services_master table is not in this database yet. Run supabase/services-master.sql in the Supabase SQL editor, then reload this page.";

const KEY = "mw_services_master_v1";
const TABLE = "services_master";
const COLUMNS =
  "id, service_name, category, pricing_type, base_price, add_ons, updated_at";

type Row = {
  id: string;
  service_name: string | null;
  category: string | null;
  pricing_type: string | null;
  base_price: number | null;
  add_ons: unknown;
  updated_at: string | null;
};

export const isServiceCategory = (value: unknown): value is ServiceCategory =>
  typeof value === "string" && (SERVICE_CATEGORIES as readonly string[]).includes(value);

export const isPricingType = (value: unknown): value is PricingType =>
  typeof value === "string" && (PRICING_TYPES as readonly string[]).includes(value);

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const newId = (): string => {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
  } catch {
    /* fall through to the manual uuid below */
  }
  const hex = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 32; i += 1) out += hex[Math.floor(Math.random() * 16)];
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-4${out.slice(13, 16)}-a${out.slice(17, 20)}-${out.slice(20, 32)}`;
};

export const normalizeAddOns = (addOns: unknown): ServiceAddOn[] => {
  if (!Array.isArray(addOns)) return [];
  return addOns
    .flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const item = raw as Partial<ServiceAddOn>;
      const name = typeof item.name === "string" ? item.name.trim().slice(0, 60) : "";
      if (!name) return [];
      const price =
        typeof item.price === "number" && Number.isFinite(item.price)
          ? Math.max(0, Math.round(item.price))
          : Number(item.price) > 0
            ? Math.max(0, Math.round(Number(item.price)))
            : 0;
      return [{ name, price }];
    })
    .slice(0, 20);
};

const normalizeEntry = (raw: unknown): ServiceMasterEntry | null => {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<ServiceMasterEntry>;
  if (typeof item.id !== "string" || typeof item.serviceName !== "string") return null;
  if (!isServiceCategory(item.category)) return null;
  if (!isPricingType(item.pricingType)) return null;
  const price = typeof item.basePrice === "number" && Number.isFinite(item.basePrice)
    ? Math.max(0, Math.round(item.basePrice))
    : 0;
  return {
    id: item.id,
    serviceName: item.serviceName.trim().slice(0, 80),
    category: item.category,
    pricingType: item.pricingType,
    basePrice: price,
    addOns: normalizeAddOns(item.addOns),
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date(0).toISOString(),
  };
};

const rowToEntry = (row: Row): ServiceMasterEntry | null => {
  const category = row.category;
  const pricing = row.pricing_type;
  if (!isServiceCategory(category) || !isPricingType(pricing)) return null;
  return {
    id: row.id,
    serviceName: (row.service_name ?? "").trim().slice(0, 80),
    category,
    pricingType: pricing,
    basePrice:
      typeof row.base_price === "number" && Number.isFinite(row.base_price)
        ? Math.max(0, Math.round(row.base_price))
        : 0,
    addOns: normalizeAddOns(row.add_ons),
    updatedAt: row.updated_at ?? new Date().toISOString(),
  };
};

const clean = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/* ------------------------------------------------------------------- read */

/** Synchronous read from the on-device replica. */
export function listServices(): ServiceMasterEntry[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeEntry)
    .filter((row): row is ServiceMasterEntry => row !== null);
}

export function servicesForCategory(category: ServiceCategory): ServiceMasterEntry[] {
  return listServices()
    .filter((row) => row.category === category)
    .sort((a, b) => a.serviceName.localeCompare(b.serviceName));
}

/** Booking form category → Service Master category. */
export function bookingCategoryToServiceCategory(
  id: BuyCategoryId | null | undefined,
): ServiceCategory | null {
  switch (id) {
    case "cars":
    case "taxi":
    case "ev":
      return "Car";
    case "bikes":
      return "Bike";
    case "trucks":
    case "scv":
      return "Truck";
    case "buses":
      return "Bus";
    case "tractors":
      return "Tractor";
    case "three-wheelers":
      return "3-Wheeler";
    default:
      return null;
  }
}

/** Enquiry category label (for example "Cars") → Service Master category. */
export function serviceCategoryFromLabel(label: string | null | undefined): ServiceCategory | null {
  const key = clean(label ?? "");
  switch (key) {
    case "car":
    case "cars":
    case "taxi":
    case "taxi commercial cars":
      return "Car";
    case "bike":
    case "bikes":
      return "Bike";
    case "truck":
    case "trucks":
    case "scv":
    case "scv mini trucks":
    case "small commercial vehicle":
      return "Truck";
    case "bus":
    case "buses":
      return "Bus";
    case "tractor":
    case "tractors":
      return "Tractor";
    case "3 wheeler":
    case "3 wheelers":
    case "three wheeler":
    case "three wheelers":
      return "3-Wheeler";
    default:
      return null;
  }
}

/**
 * Find the Service Master row that covers a booking service name. An exact
 * match wins; otherwise the longest service name contained in the booking
 * option wins, so "Denting" also covers "Denting & Painting".
 */
export function serviceMatch(
  category: ServiceCategory,
  serviceName: string,
): ServiceMasterEntry | null {
  const target = clean(serviceName);
  if (!target) return null;
  const rows = servicesForCategory(category);
  const exact = rows.find((row) => clean(row.serviceName) === target);
  if (exact) return exact;
  const candidates = rows
    .map((row) => ({ row, key: clean(row.serviceName) }))
    .filter((item) => item.key.length >= 2 && target.includes(item.key))
    .sort((a, b) => b.key.length - a.key.length);
  return candidates[0]?.row ?? null;
}

const isMissingTable = (error: { code?: string; message?: string } | null): boolean =>
  Boolean(error) &&
  (error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    /does not exist|could not find the table|schema cache/i.test(error?.message ?? ""));

/* --------------------------------------------------- old Rate Card merge */

/** Old Rate Card replica key used before Service Master became the only list. */
const LEGACY_RATE_KEY = "mw_rate_card_v1";

const LEGACY_CATEGORY: Record<string, ServiceCategory> = {
  cars: "Car",
  bikes: "Bike",
  trucks: "Truck",
};

type LegacyRate = {
  category: ServiceCategory;
  serviceName: string;
  price: number;
  addOns: ServiceAddOn[];
};

/** Read rows from the old Rate Card replica. Invalid rows are skipped. */
function readLegacyRates(): LegacyRate[] {
  const raw = replicaRead<unknown>(LEGACY_RATE_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as {
      category?: unknown;
      serviceName?: unknown;
      price?: unknown;
      addOns?: unknown;
    };
    const category =
      typeof item.category === "string"
        ? LEGACY_CATEGORY[item.category.trim().toLowerCase()]
        : undefined;
    const serviceName =
      typeof item.serviceName === "string" ? item.serviceName.trim().slice(0, 80) : "";
    if (!category || serviceName.length < 2) return [];
    if (typeof item.price !== "number" || !Number.isFinite(item.price) || item.price < 0) {
      return [];
    }
    return [
      {
        category,
        serviceName,
        price: Math.min(10_000_000, Math.round(item.price)),
        addOns: normalizeAddOns(item.addOns),
      },
    ];
  });
}

/**
 * Move the old Rate Card rows into Service Master. Old rows become "Fixed"
 * services with the same category, price and add-ons. Rows that already exist
 * in Service Master are skipped. The old replica key is removed only after the
 * merge is saved.
 */
export async function migrateLegacyRates(): Promise<{ migrated: number; warning?: string }> {
  const legacy = readLegacyRates();
  if (legacy.length === 0) {
    replicaRemove(LEGACY_RATE_KEY);
    return { migrated: 0 };
  }
  const rows = listServices();
  const drafts: ServiceMasterEntry[] = [];
  for (const item of legacy) {
    const candidate = {
      serviceName: item.serviceName,
      category: item.category,
      pricingType: "Fixed" as PricingType,
      basePrice: item.price,
      addOns: item.addOns,
    };
    if (
      rows.some((row) => sameService(row, candidate)) ||
      drafts.some((row) => sameService(row, candidate))
    ) {
      continue;
    }
    drafts.push({
      id: newId(),
      ...candidate,
      updatedAt: new Date().toISOString(),
    });
  }
  if (drafts.length === 0) {
    replicaRemove(LEGACY_RATE_KEY);
    return { migrated: 0 };
  }

  const saved: ServiceMasterEntry[] = [...rows];
  const client = supabaseClient();
  let warning: string | undefined;
  if (client) {
    for (const draft of drafts) {
      const { data, error } = await client
        .from(TABLE)
        .insert(toRow(draft))
        .select(COLUMNS)
        .maybeSingle();
      if (error) {
        if (isMissingTable(error)) {
          // No table yet: keep the merged rows in the local replica.
          warning = SERVICES_MASTER_SETUP_HINT;
          saved.push(draft);
          continue;
        }
        // The table refused the write (for example, not signed in as staff).
        // Keep every old row working in the local replica and keep the old key
        // so the merge is tried again on the next load.
        saved.push(...drafts.slice(saved.length - rows.length));
        saveReplica(saved);
        return { migrated: 0, warning: describeSupabaseError(error) };
      }
      saved.push(data ? rowToEntry(data as Row) ?? draft : draft);
    }
  } else {
    saved.push(...drafts);
    warning = "Saved on this device only. The database is not configured.";
  }
  saveReplica(saved);
  replicaRemove(LEGACY_RATE_KEY);
  return warning ? { migrated: drafts.length, warning } : { migrated: drafts.length };
}

/** Load the table into the local replica. Safe to call from any effect. */
export async function loadServicesMaster(): Promise<{
  ok: boolean;
  missing: boolean;
  error: string | null;
  migrated: number;
  warning: string | null;
}> {
  const client = supabaseClient();
  if (!client) {
    const old = await migrateLegacyRates();
    return {
      ok: false,
      missing: false,
      error: "The database is not configured.",
      migrated: old.migrated,
      warning: old.warning ?? null,
    };
  }
  const { data, error } = await client
    .from(TABLE)
    .select(COLUMNS)
    .order("service_name", { ascending: true });
  if (error) {
    const missing = isMissingTable(error);
    if (missing) {
      // Table not created yet: merge the old Rate Card into the replica.
      const old = await migrateLegacyRates();
      return {
        ok: false,
        missing: true,
        error: SERVICES_MASTER_SETUP_HINT,
        migrated: old.migrated,
        warning: old.warning ?? SERVICES_MASTER_SETUP_HINT,
      };
    }
    return {
      ok: false,
      missing: false,
      error: describeSupabaseError(error),
      migrated: 0,
      warning: null,
    };
  }
  const rows = ((data ?? []) as Row[])
    .map(rowToEntry)
    .filter((row): row is ServiceMasterEntry => row !== null);
  replicaCache(KEY, rows);
  // Table exists: push any old Rate Card rows into it.
  const old = await migrateLegacyRates();
  return {
    ok: true,
    missing: false,
    error: null,
    migrated: old.migrated,
    warning: old.warning ?? null,
  };
}

/* ------------------------------------------------------------------ write */

type Validated = Omit<ServiceMasterEntry, "id" | "updatedAt">;

function validate(
  input: ServiceMasterInput,
): { ok: true; value: Validated } | { ok: false; error: string } {
  if (!isServiceCategory(input.category)) {
    return { ok: false, error: "Choose a vehicle category." };
  }
  if (!isPricingType(input.pricingType)) {
    return { ok: false, error: "Choose a pricing type." };
  }
  const serviceName = input.serviceName.trim().slice(0, 80);
  if (serviceName.length < 2) return { ok: false, error: "Type the service name." };
  const basePrice = Math.round(input.basePrice);
  if (!Number.isFinite(basePrice) || basePrice < 0) {
    return { ok: false, error: "Enter a base price in rupees. Use 0 for price on request." };
  }
  if (basePrice > 10_000_000) return { ok: false, error: "That price is too large." };
  return {
    ok: true,
    value: {
      serviceName,
      category: input.category,
      pricingType: input.pricingType,
      basePrice,
      addOns: normalizeAddOns(input.addOns),
    },
  };
}

const sameService = (a: Validated, b: Validated) =>
  a.category === b.category && clean(a.serviceName) === clean(b.serviceName);

function saveReplica(rows: ServiceMasterEntry[]) {
  replicaWrite(KEY, rows);
}

const toRow = (entry: ServiceMasterEntry) => ({
  id: isUuid(entry.id) ? entry.id : newId(),
  service_name: entry.serviceName,
  category: entry.category,
  pricing_type: entry.pricingType,
  base_price: entry.basePrice,
  add_ons: entry.addOns,
  updated_at: entry.updatedAt,
});

export type ServiceWriteResult =
  | { ok: true; entry: ServiceMasterEntry; warning?: string }
  | { ok: false; error: string };

export async function addService(input: ServiceMasterInput): Promise<ServiceWriteResult> {
  const checked = validate(input);
  if (!checked.ok) return checked;
  const rows = listServices();
  const draft: ServiceMasterEntry = {
    id: newId(),
    ...checked.value,
    updatedAt: new Date().toISOString(),
  };
  if (rows.some((row) => sameService(row, draft))) {
    return { ok: false, error: "A service with that name already exists in this category." };
  }

  const client = supabaseClient();
  if (client) {
    const { data, error } = await client
      .from(TABLE)
      .insert(toRow(draft))
      .select(COLUMNS)
      .maybeSingle();
    if (error) {
      if (!isMissingTable(error)) return { ok: false, error: describeSupabaseError(error) };
      saveReplica([...rows, draft]);
      return { ok: true, entry: draft, warning: SERVICES_MASTER_SETUP_HINT };
    }
    const saved = data ? rowToEntry(data as Row) : null;
    const entry = saved ?? draft;
    saveReplica([...rows, entry]);
    return { ok: true, entry };
  }
  saveReplica([...rows, draft]);
  return { ok: true, entry: draft, warning: "Saved on this device only. The database is not configured." };
}

export async function updateService(
  id: string,
  input: ServiceMasterInput,
): Promise<ServiceWriteResult> {
  const checked = validate(input);
  if (!checked.ok) return checked;
  const rows = listServices();
  const current = rows.find((row) => row.id === id);
  if (!current) return { ok: false, error: "Service not found." };
  const draft: ServiceMasterEntry = {
    id,
    ...checked.value,
    updatedAt: new Date().toISOString(),
  };
  if (rows.some((row) => row.id !== id && sameService(row, draft))) {
    return { ok: false, error: "A service with that name already exists in this category." };
  }

  const client = supabaseClient();
  if (client && isUuid(id)) {
    const { data, error } = await client
      .from(TABLE)
      .update({
        service_name: draft.serviceName,
        category: draft.category,
        pricing_type: draft.pricingType,
        base_price: draft.basePrice,
        add_ons: draft.addOns,
        updated_at: draft.updatedAt,
      })
      .eq("id", id)
      .select(COLUMNS)
      .maybeSingle();
    if (error) {
      if (!isMissingTable(error)) return { ok: false, error: describeSupabaseError(error) };
      saveReplica(rows.map((row) => (row.id === id ? draft : row)));
      return { ok: true, entry: draft, warning: SERVICES_MASTER_SETUP_HINT };
    }
    const saved = data ? rowToEntry(data as Row) : null;
    const entry = saved ?? draft;
    saveReplica(rows.map((row) => (row.id === id ? entry : row)));
    return { ok: true, entry };
  }
  saveReplica(rows.map((row) => (row.id === id ? draft : row)));
  return { ok: true, entry: draft, warning: "Saved on this device only. The database is not configured." };
}

export async function deleteService(
  id: string,
): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  const rows = listServices();
  if (!rows.some((row) => row.id === id)) return { ok: false, error: "Service not found." };

  const client = supabaseClient();
  if (client && isUuid(id)) {
    const { error } = await client.from(TABLE).delete().eq("id", id);
    if (error) {
      if (!isMissingTable(error)) return { ok: false, error: describeSupabaseError(error) };
      saveReplica(rows.filter((row) => row.id !== id));
      return { ok: true, warning: SERVICES_MASTER_SETUP_HINT };
    }
  }
  saveReplica(rows.filter((row) => row.id !== id));
  return { ok: true };
}
