/**
 * Finance and insurance commission tracking (Phase 5).
 *
 * A finance or insurance enquiry becomes money for Motor Wallah only after the
 * partner confirms the case and pays its commission. The amount cannot be
 * guessed from the loan size, so an admin records it once the partner confirms
 * it, and marks it Received when the bank transfer arrives.
 *
 * The record lives beside the lead (keyed by its type, time and mobile), so the
 * lead itself is never modified. `supabase/phase45-marketing-revenue.sql` adds
 * the matching `commission_earned` / `commission_status` columns to
 * `public.leads` for reporting.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { readLeadQueue, type Lead, type LeadType } from "@/lib/leads";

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

/** Record (or update) the commission on one finance / insurance lead. */
export function recordCommission(
  lead: Lead,
  amount: number,
  status: CommissionStatus = "Pending",
): { ok: true } | { ok: false; error: string } {
  if (!COMMISSION_LEAD_TYPES.includes(lead.type)) {
    return { ok: false, error: "Only finance and insurance leads carry a commission." };
  }
  const rupees = Math.round(amount);
  if (!Number.isFinite(rupees) || rupees < 0) {
    return { ok: false, error: "Enter the commission amount in rupees." };
  }
  const key = commissionLeadKey(lead);
  const all = readAll();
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
  if (!writeAll({ ...all, [key]: record })) {
    return { ok: false, error: "Storage is blocked, so the commission was not saved." };
  }
  return { ok: true };
}

export function setCommissionStatus(
  lead: Lead,
  status: CommissionStatus,
): { ok: true } | { ok: false; error: string } {
  const existing = commissionFor(lead);
  if (!existing) return { ok: false, error: "Record the commission amount first." };
  return recordCommission(lead, existing.amount, status);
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
