/**
 * Workshop services & rates.
 *
 * Each workshop sets its own services, rates and optional add-ons during
 * onboarding (and later in Workshop Portal → Services & Rates). Rows live in
 * the Supabase `workshop_services` table (supabase/workshop-services.sql) and
 * in the on-device replica so every screen can read them synchronously.
 *
 * The master admin reviews the rates in Workshop Approvals: approve means the
 * rates are live for customers; reject stores a reason and the workshop is
 * asked to update the rates. Until rates are approved, booking shows
 * "Rate on request" for that workshop.
 */
import { replicaCache, replicaRead, replicaWrite } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import { serviceTypesForTrades } from "@/lib/workshop-services";

export type RateStatus = "pending" | "approved" | "rejected";

export type RateServiceInput = {
  trade: string;
  serviceName: string;
  /** Rupees. 0 means "rate on request". */
  rate: number;
};

export type RateAddOnInput = {
  name: string;
  /** Rupees. 0 means "price on request". */
  price: number;
};

export type WorkshopRates = {
  services: RateServiceInput[];
  addOns: RateAddOnInput[];
};

export type WorkshopServiceEntry = {
  id: string;
  workshopId: string;
  kind: "service" | "addon";
  trade: string;
  serviceName: string;
  rate: number;
  addOnName: string;
  addOnPrice: number;
  status: RateStatus;
  rejectionReason: string;
  updatedAt: string;
};

export type WorkshopRatesStatus = {
  status: RateStatus | "none";
  rejectionReason: string;
  services: number;
  addOns: number;
};

const KEY = "mw_workshop_services_v1";
const TABLE = "workshop_services";
const COLUMNS =
  "id, workshop_id, service_name, rate, add_on_name, add_on_price, trade, status, rejection_reason, updated_at";

/* --------------------------------------------------- service choices by trade */

/**
 * Services a workshop can tick for each trade. A workshop may still add a
 * custom service name. Names match the booking form service list.
 */
const TRADE_SERVICE_OPTIONS: Record<string, string[]> = {
  Mechanical: [
    "Periodic/General Service",
    "General Service",
    "Brakes & Tyres",
    "Suspension & Steering",
    "Clutch & Chain Sprocket",
    "Engine & Transmission Work",
    "Engine Tuning & Overhauling",
    "Gearbox & Differential",
    "Hydraulics Repair",
    "Suspension & Leaf Spring Work",
    "Brakes & Clutch",
  ],
  Denting: ["Denting & Painting", "Panel Denting", "Body Repair", "Fabrication & Body Repair"],
  Painting: ["Denting & Painting", "Full Body Painting", "Panel Painting"],
  Detailing: ["Detailing & Car Spa", "Foam Wash & Detailing", "Ceramic Coating", "Teflon Coating"],
  Electrical: ["Electrical & Battery", "Electrical & Software Diagnostics", "Wiring Repair"],
  "AC Repair": ["AC Repair & Gas Refill", "AC & Cabin Cooling", "AC Compressor Repair"],
  "Car Wash": ["Foam Wash & Detailing", "Interior Cleaning", "General Service & Greasing"],
  "CNG/LPG": ["CNG/LPG Kit Service", "Electrical & Battery"],
  "Battery Care": [
    "Battery Health Check & Repair",
    "Battery Replacement (EV)",
    "Electrical & Battery",
  ],
};

/** Service options for one trade. Falls back to the trade's mapped services. */
export function serviceOptionsForTrade(trade: string): string[] {
  const direct = TRADE_SERVICE_OPTIONS[trade];
  if (direct) return direct;
  const mapped = serviceTypesForTrades([trade]);
  return mapped.length ? mapped : ["Periodic/General Service"];
}

/* ---------------------------------------------------------------- utilities */

const clean = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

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

const isMissingTable = (error: { code?: string; message?: string } | null): boolean =>
  Boolean(error) &&
  (error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    /does not exist|could not find the table|schema cache/i.test(error?.message ?? ""));

const toRupees = (value: unknown): number => {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(10_000_000, Math.round(num));
};

const normalizeStatus = (value: unknown): RateStatus =>
  value === "approved" || value === "rejected" ? value : "pending";

const normalizeEntry = (raw: unknown): WorkshopServiceEntry | null => {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<WorkshopServiceEntry>;
  if (typeof item.id !== "string" || typeof item.workshopId !== "string") return null;
  const kind: "service" | "addon" = item.kind === "addon" ? "addon" : "service";
  const serviceName = typeof item.serviceName === "string" ? item.serviceName.trim().slice(0, 80) : "";
  const addOnName = typeof item.addOnName === "string" ? item.addOnName.trim().slice(0, 80) : "";
  if (kind === "service" && !serviceName) return null;
  if (kind === "addon" && !addOnName) return null;
  return {
    id: item.id,
    workshopId: item.workshopId,
    kind,
    trade: typeof item.trade === "string" ? item.trade.trim().slice(0, 60) : "",
    serviceName,
    rate: toRupees(item.rate),
    addOnName,
    addOnPrice: toRupees(item.addOnPrice),
    status: normalizeStatus(item.status),
    rejectionReason: typeof item.rejectionReason === "string" ? item.rejectionReason : "",
    updatedAt:
      typeof item.updatedAt === "string" && item.updatedAt
        ? item.updatedAt
        : new Date(0).toISOString(),
  };
};

type Row = {
  id: string;
  workshop_id: string | null;
  service_name: string | null;
  rate: number | null;
  add_on_name: string | null;
  add_on_price: number | null;
  trade: string | null;
  status: string | null;
  rejection_reason: string | null;
  updated_at: string | null;
};

const rowToEntry = (row: Row): WorkshopServiceEntry | null => {
  if (!row || typeof row.workshop_id !== "string" || !row.workshop_id) return null;
  const serviceName = (row.service_name ?? "").trim().slice(0, 80);
  const addOnName = (row.add_on_name ?? "").trim().slice(0, 80);
  const kind: "service" | "addon" = serviceName ? "service" : "addon";
  if (kind === "service" && !serviceName) return null;
  if (kind === "addon" && !addOnName) return null;
  return {
    id: typeof row.id === "string" ? row.id : newId(),
    workshopId: row.workshop_id,
    kind,
    trade: (row.trade ?? "").trim().slice(0, 60),
    serviceName,
    rate: kind === "service" ? toRupees(row.rate) : 0,
    addOnName,
    addOnPrice: kind === "addon" ? toRupees(row.add_on_price) : 0,
    status: normalizeStatus(row.status),
    rejectionReason: row.rejection_reason ?? "",
    updatedAt: row.updated_at ?? new Date().toISOString(),
  };
};

/* ------------------------------------------------------------------- read */

function allEntries(): WorkshopServiceEntry[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeEntry)
    .filter((row): row is WorkshopServiceEntry => row !== null);
}

export function listWorkshopServices(workshopId?: string): WorkshopServiceEntry[] {
  const rows = allEntries();
  return workshopId ? rows.filter((row) => row.workshopId === workshopId) : rows;
}

/** Saved services and add-ons for one workshop (any review status). */
export function workshopRates(workshopId: string): WorkshopRates {
  const rows = listWorkshopServices(workshopId);
  return {
    services: rows
      .filter((row) => row.kind === "service")
      .map((row) => ({ trade: row.trade, serviceName: row.serviceName, rate: row.rate })),
    addOns: rows
      .filter((row) => row.kind === "addon")
      .map((row) => ({ name: row.addOnName, price: row.addOnPrice })),
  };
}

/** Review status for one workshop's rates. */
export function ratesStatusFor(workshopId: string): WorkshopRatesStatus {
  const rows = listWorkshopServices(workshopId);
  if (rows.length === 0) {
    return { status: "none", rejectionReason: "", services: 0, addOns: 0 };
  }
  const rejected = rows.find((row) => row.status === "rejected");
  const allApproved = rows.every((row) => row.status === "approved");
  const status: RateStatus = rejected ? "rejected" : allApproved ? "approved" : "pending";
  return {
    status,
    rejectionReason: rejected?.rejectionReason ?? "",
    services: rows.filter((row) => row.kind === "service").length,
    addOns: rows.filter((row) => row.kind === "addon").length,
  };
}

/** Approved services for a workshop — the only rates customers can see. */
export function approvedWorkshopServices(workshopId: string): RateServiceInput[] {
  return listWorkshopServices(workshopId)
    .filter((row) => row.kind === "service" && row.status === "approved")
    .map((row) => ({ trade: row.trade, serviceName: row.serviceName, rate: row.rate }));
}

/** Approved add-ons for a workshop. */
export function workshopAddOns(workshopId: string): RateAddOnInput[] {
  return listWorkshopServices(workshopId)
    .filter((row) => row.kind === "addon" && row.status === "approved")
    .map((row) => ({ name: row.addOnName, price: row.addOnPrice }));
}

/**
 * Find the approved workshop rate for a booking service name. An exact match
 * wins; otherwise the longest service name contained in the booking option
 * wins, so "Denting" also matches "Denting & Painting".
 */
export function workshopServiceMatch(
  workshopId: string,
  serviceName: string,
): WorkshopServiceEntry | null {
  const target = clean(serviceName);
  if (!target) return null;
  const rows = listWorkshopServices(workshopId).filter(
    (row) => row.kind === "service" && row.status === "approved",
  );
  const exact = rows.find((row) => clean(row.serviceName) === target);
  if (exact) return exact;
  const candidates = rows
    .map((row) => ({ row, key: clean(row.serviceName) }))
    .filter((item) => item.key.length >= 2 && target.includes(item.key))
    .sort((a, b) => b.key.length - a.key.length);
  return candidates[0]?.row ?? null;
}

/* --------------------------------------------------------- cloud sync */

function toRow(entry: WorkshopServiceEntry) {
  return {
    id: isUuid(entry.id) ? entry.id : newId(),
    workshop_id: entry.workshopId,
    service_name: entry.kind === "service" ? entry.serviceName : null,
    rate: entry.kind === "service" ? entry.rate : 0,
    add_on_name: entry.kind === "addon" ? entry.addOnName : null,
    add_on_price: entry.kind === "addon" ? entry.addOnPrice : 0,
    trade: entry.trade || null,
    status: entry.status,
    rejection_reason: entry.rejectionReason,
    updated_at: entry.updatedAt,
  };
}

async function ratesWriteClient() {
  const staff = staffClient();
  if (staff) {
    try {
      const { data } = await staff.auth.getSession();
      if (data.session) return staff;
    } catch {
      /* fall back to the visitor client */
    }
  }
  return supabaseClient();
}

async function pushWorkshopRates(workshopId: string, entries: WorkshopServiceEntry[]) {
  const client = await ratesWriteClient();
  if (!client) return;
  try {
    const { error: deleteError } = await client
      .from(TABLE)
      .delete()
      .eq("workshop_id", workshopId);
    if (deleteError) return;
    if (entries.length === 0) return;
    await client.from(TABLE).insert(entries.map(toRow));
  } catch {
    // Offline or table not created yet — the replica keeps the rates working.
  }
}

async function pushStatus(workshopId: string, status: RateStatus, reason: string) {
  const client = await ratesWriteClient();
  if (!client) return;
  try {
    await client
      .from(TABLE)
      .update({
        status,
        rejection_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq("workshop_id", workshopId);
  } catch {
    // Ignore offline errors — the replica already has the new status.
  }
}

/**
 * Load the `workshop_services` table into the local replica. Safe to call from
 * any effect. If the table is missing (SQL not run yet), the replica stays.
 */
export async function loadWorkshopRates(): Promise<{
  ok: boolean;
  missing: boolean;
  error: string | null;
}> {
  const client = supabaseClient();
  if (!client) return { ok: false, missing: false, error: "The database is not configured." };
  const { data, error } = await client
    .from(TABLE)
    .select(COLUMNS)
    .order("updated_at", { ascending: true })
    .limit(5000);
  if (error) {
    const missing = isMissingTable(error);
    return { ok: false, missing, error: missing ? null : error.message };
  }
  const remote = ((data ?? []) as Row[])
    .map(rowToEntry)
    .filter((row): row is WorkshopServiceEntry => row !== null);
  if (remote.length === 0) return { ok: true, missing: false, error: null };

  const local = allEntries();
  const byWorkshop = new Map<string, WorkshopServiceEntry[]>();
  for (const row of remote) {
    const list = byWorkshop.get(row.workshopId) ?? [];
    list.push(row);
    byWorkshop.set(row.workshopId, list);
  }
  const merged: WorkshopServiceEntry[] = local.filter((row) => !byWorkshop.has(row.workshopId));
  for (const [workshopId, remoteRows] of byWorkshop) {
    const localRows = local.filter((row) => row.workshopId === workshopId);
    const remoteAt = remoteRows.reduce(
      (max, row) => Math.max(max, Date.parse(row.updatedAt) || 0),
      0,
    );
    const localAt = localRows.reduce(
      (max, row) => Math.max(max, Date.parse(row.updatedAt) || 0),
      0,
    );
    if (localRows.length > 0 && localAt > remoteAt) merged.push(...localRows);
    else merged.push(...remoteRows);
  }
  replicaCache(KEY, merged);
  return { ok: true, missing: false, error: null };
}

/* ------------------------------------------------------------------ write */

function normalizeInput(
  services: RateServiceInput[],
  addOns: RateAddOnInput[],
):
  | { ok: true; services: RateServiceInput[]; addOns: RateAddOnInput[] }
  | { ok: false; error: string } {
  const outServices: RateServiceInput[] = [];
  for (const raw of services ?? []) {
    const serviceName = typeof raw.serviceName === "string" ? raw.serviceName.trim().slice(0, 80) : "";
    if (!serviceName) return { ok: false, error: "Every selected service needs a name." };
    const rate = toRupees(raw.rate);
    if (outServices.some((item) => clean(item.serviceName) === clean(serviceName))) continue;
    outServices.push({
      trade: typeof raw.trade === "string" ? raw.trade.trim().slice(0, 60) : "",
      serviceName,
      rate,
    });
    if (outServices.length >= 100) break;
  }
  const outAddOns: RateAddOnInput[] = [];
  for (const raw of addOns ?? []) {
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
    if (!name) continue;
    if (outAddOns.some((item) => clean(item.name) === clean(name))) continue;
    outAddOns.push({ name, price: toRupees(raw.price) });
    if (outAddOns.length >= 30) break;
  }
  return { ok: true, services: outServices, addOns: outAddOns };
}

/**
 * Replace one workshop's services and add-ons. Status resets to pending so the
 * master admin reviews the new rates again.
 */
export function saveWorkshopRates(
  workshopId: string,
  services: RateServiceInput[],
  addOns: RateAddOnInput[],
  options?: { status?: RateStatus; rejectionReason?: string },
): { ok: true } | { ok: false; error: string } {
  if (!workshopId) return { ok: false, error: "A workshop ID is needed to save rates." };
  const checked = normalizeInput(services, addOns);
  if (!checked.ok) return checked;
  const status: RateStatus = options?.status ?? "pending";
  const rejectionReason = status === "rejected" ? (options?.rejectionReason ?? "").trim().slice(0, 300) : "";
  const now = new Date().toISOString();
  const entries: WorkshopServiceEntry[] = [
    ...checked.services.map((item) => ({
      id: newId(),
      workshopId,
      kind: "service" as const,
      trade: item.trade,
      serviceName: item.serviceName,
      rate: item.rate,
      addOnName: "",
      addOnPrice: 0,
      status,
      rejectionReason,
      updatedAt: now,
    })),
    ...checked.addOns.map((item) => ({
      id: newId(),
      workshopId,
      kind: "addon" as const,
      trade: "",
      serviceName: "",
      rate: 0,
      addOnName: item.name,
      addOnPrice: item.price,
      status,
      rejectionReason,
      updatedAt: now,
    })),
  ];
  const others = allEntries().filter((row) => row.workshopId !== workshopId);
  if (!replicaWrite(KEY, [...others, ...entries])) {
    return { ok: false, error: "Storage is blocked, so the rates were not saved." };
  }
  void pushWorkshopRates(workshopId, entries);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("mw-workshop-rates"));
  }
  return { ok: true };
}

/** Admin approves every rate for one workshop. */
export function approveWorkshopRates(workshopId: string): { ok: true } | { ok: false; error: string } {
  const rows = allEntries();
  if (!rows.some((row) => row.workshopId === workshopId)) {
    return { ok: false, error: "This workshop has not added any services or rates yet." };
  }
  const now = new Date().toISOString();
  const next = rows.map((row) =>
    row.workshopId === workshopId
      ? { ...row, status: "approved" as RateStatus, rejectionReason: "", updatedAt: now }
      : row,
  );
  if (!replicaWrite(KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the rates were not approved." };
  }
  void pushStatus(workshopId, "approved", "");
  if (typeof window !== "undefined") window.dispatchEvent(new Event("mw-workshop-rates"));
  return { ok: true };
}

/** Admin rejects one workshop's rates with a reason. */
export function rejectWorkshopRates(
  workshopId: string,
  reason: string,
): { ok: true } | { ok: false; error: string } {
  const cleanReason = reason.trim().slice(0, 300);
  if (cleanReason.length < 2) return { ok: false, error: "Type a reason for rejecting the rates." };
  const rows = allEntries();
  if (!rows.some((row) => row.workshopId === workshopId)) {
    return { ok: false, error: "This workshop has not added any services or rates yet." };
  }
  const now = new Date().toISOString();
  const next = rows.map((row) =>
    row.workshopId === workshopId
      ? { ...row, status: "rejected" as RateStatus, rejectionReason: cleanReason, updatedAt: now }
      : row,
  );
  if (!replicaWrite(KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the rates were not rejected." };
  }
  void pushStatus(workshopId, "rejected", cleanReason);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("mw-workshop-rates"));
  return { ok: true };
}
