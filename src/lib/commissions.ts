/**
 * Finance and insurance commission tracking (Phase 5).
 *
 * A finance or insurance enquiry becomes money for Motor Wallah only after the
 * partner confirms the case and pays its commission. The amount cannot be
 * guessed from the loan size, so an admin records it once the partner confirms
 * it, and marks it Received when the bank transfer arrives.
 *
 * Records live in `public.lead_commissions`
 * (supabase/phase45b-live-revenue-tables.sql), keyed by the lead itself, so the
 * lead row is never modified. The table is read into the on-device cache because
 * the ledger renders synchronously.
 */
import { replicaCache, replicaRead, replicaWrite } from "@/lib/cloud-store";
import { readLeadQueue, type Lead, type LeadType } from "@/lib/leads";
import { describeSupabaseError, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import { allOwnerValues, isMissingTable } from "@/lib/shared-live";

const COMMISSION_KEY = "mw_lead_commissions_v1";

export type CommissionStatus = "Pending" | "Received";

export type CommissionRecord = {
  /** `type|createdAt|mobile` — the lead's own identity. */
  key: string;
  leadType: LeadType;
  mobile: string;
  customerName: string;
  vehicleName: string;
  /** Commission in rupees. */
  amount: number;
  status: CommissionStatus;
  updatedAt: string;
};

type CommissionMap = Record<string, CommissionRecord>;

export const COMMISSION_LEAD_TYPES: LeadType[] = ["finance_enquiry", "insurance_enquiry"];

export const commissionLeadKey = (lead: Pick<Lead, "type" | "createdAt" | "mobile">): string =>
  `${lead.type}|${lead.createdAt}|${lead.mobile ?? ""}`;

const readAll = (): CommissionMap => {
  const raw = replicaRead<unknown>(COMMISSION_KEY, {});
  return raw && typeof raw === "object" ? (raw as CommissionMap) : {};
};

const writeAll = (value: CommissionMap): boolean => replicaWrite(COMMISSION_KEY, value);

export function commissionFor(lead: Pick<Lead, "type" | "createdAt" | "mobile">): CommissionRecord | null {
  return readAll()[commissionLeadKey(lead)] ?? null;
}

type CommissionRow = {
  lead_key?: unknown;
  lead_type?: unknown;
  mobile?: unknown;
  customer_name?: unknown;
  vehicle_name?: unknown;
  amount?: unknown;
  status?: unknown;
  updated_at?: unknown;
};

const fromRow = (row: CommissionRow): CommissionRecord | null => {
  if (typeof row.lead_key !== "string" || typeof row.lead_type !== "string") return null;
  const amount = typeof row.amount === "number" ? row.amount : Number(row.amount ?? 0);
  return {
    key: row.lead_key,
    leadType: row.lead_type as LeadType,
    mobile: typeof row.mobile === "string" ? row.mobile : "",
    customerName: typeof row.customer_name === "string" ? row.customer_name : "",
    vehicleName: typeof row.vehicle_name === "string" ? row.vehicle_name : "",
    amount: Number.isFinite(amount) ? amount : 0,
    status: row.status === "Received" ? "Received" : "Pending",
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : "",
  };
};

export type CommissionLoad = {
  records: CommissionRecord[];
  /** Set when a read failed for a reason other than a missing table. */
  error: string | null;
  /** True when the shared table does not exist yet (supabase/phase45b). */
  missing: boolean;
};

/**
 * Every recorded commission, from every browser, for the payouts ledger.
 *
 * Reads the shared `lead_commissions` table as staff. Until that table exists it
 * falls back to every owner's `app_records` copy, which the staff read policy
 * also exposes.
 */
export async function loadCommissions(): Promise<CommissionLoad> {
  const staff = staffClient();
  let records: CommissionRecord[] = [];
  let error: string | null = null;
  let missing = !supabaseConfigured;

  if (staff && supabaseConfigured) {
    const { data, error: readError } = await staff
      .from("lead_commissions")
      .select("lead_key,lead_type,mobile,customer_name,vehicle_name,amount,status,updated_at")
      .order("updated_at", { ascending: false })
      .limit(2000);
    if (readError) {
      const message = describeSupabaseError(readError);
      if (isMissingTable(message)) missing = true;
      else error = message;
    } else {
      missing = false;
      records = ((data ?? []) as CommissionRow[])
        .map(fromRow)
        .filter((record): record is CommissionRecord => record !== null);
    }
  }

  const archived = await allOwnerValues(COMMISSION_KEY);
  if (archived.error) error = error ?? archived.error;

  const byKey = new Map<string, CommissionRecord>(records.map((record) => [record.key, record]));
  for (const value of archived.values) {
    if (!value || typeof value !== "object") continue;
    for (const [key, record] of Object.entries(value as CommissionMap)) {
      if (!record || typeof record !== "object") continue;
      if (!byKey.has(key)) byKey.set(key, { ...record, key });
    }
  }
  for (const [key, record] of Object.entries(readAll())) {
    if (!byKey.has(key)) byKey.set(key, record);
  }

  const merged = [...byKey.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  replicaCache(COMMISSION_KEY, Object.fromEntries(merged.map((record) => [record.key, record])));
  return { records: merged, error, missing };
}

/** Record (or update) the commission on one finance / insurance lead. */
export async function saveCommission(
  lead: Lead,
  amount: number,
  status: CommissionStatus = "Pending",
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!COMMISSION_LEAD_TYPES.includes(lead.type)) {
    return { ok: false, error: "Only finance and insurance leads carry a commission." };
  }
  const rupees = Math.round(amount);
  if (!Number.isFinite(rupees) || rupees < 0) {
    return { ok: false, error: "Enter the commission amount in rupees." };
  }

  const key = commissionLeadKey(lead);
  const record: CommissionRecord = {
    key,
    leadType: lead.type,
    mobile: lead.mobile ?? "",
    customerName: lead.name ?? "",
    vehicleName: lead.vehicleName ?? "",
    amount: rupees,
    status,
    updatedAt: new Date().toISOString(),
  };

  const all = { ...readAll(), [key]: record };
  replicaCache(COMMISSION_KEY, all);

  const staff = staffClient();
  if (staff && supabaseConfigured) {
    const { error } = await staff.from("lead_commissions").upsert(
      {
        lead_key: key,
        lead_type: record.leadType,
        mobile: record.mobile,
        customer_name: record.customerName,
        vehicle_name: record.vehicleName,
        amount: rupees,
        status,
        updated_at: record.updatedAt,
      },
      { onConflict: "lead_key" },
    );
    if (!error) return { ok: true };
    const message = describeSupabaseError(error);
    if (!isMissingTable(message)) return { ok: false, error: message };
  }

  return writeAll(all)
    ? { ok: true }
    : { ok: false, error: "Storage is blocked, so the commission was not saved." };
}

export async function saveCommissionStatus(
  lead: Lead,
  status: CommissionStatus,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = commissionFor(lead);
  if (!existing) return { ok: false, error: "Record the commission amount first." };
  return saveCommission(lead, existing.amount, status);
}

/** Every recorded commission, newest first. */
export const listCommissions = (): CommissionRecord[] =>
  Object.values(readAll())
    .filter((row) => row && typeof row.key === "string")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export type CommissionSummary = {
  count: number;
  total: number;
  pending: number;
  received: number;
};

export function commissionSummary(leadType: LeadType): CommissionSummary {
  const rows = listCommissions().filter((row) => row.leadType === leadType);
  return {
    count: rows.length,
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    pending: rows.filter((row) => row.status === "Pending").reduce((sum, row) => sum + row.amount, 0),
    received: rows
      .filter((row) => row.status === "Received")
      .reduce((sum, row) => sum + row.amount, 0),
  };
}

/** Finance / insurance leads from the lead queue, newest first. */
export const commissionLeads = (leadType: LeadType): Lead[] =>
  readLeadQueue()
    .filter((lead) => lead.type === leadType)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
