/**
 * Commission and partner payouts (admin desk).
 *
 * Money is derived from the records that already exist — storefront orders,
 * paid workshop estimates and finance leads — so the desk can never show a
 * payout that has no underlying sale. Only the "paid" mark is stored here.
 */
import { replicaCache, replicaRead, replicaWrite, startCloudSync } from "@/lib/cloud-store";
import { readShopOrders } from "@/lib/shop-orders";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import { readLeadQueue } from "@/lib/leads";
import { describeSupabaseError, supabaseClient, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import { findPartner } from "@/lib/partners";
import { pushPartnerPayout } from "@/lib/push-events";

export type PayoutDepartment = "Parts" | "Decor" | "Service" | "Finance";

/** Commission taken by Motor Wallah, in percent. */
export const COMMISSION_RATE: Record<PayoutDepartment, number> = {
  Parts: 8,
  Decor: 12,
  Service: 15,
  Finance: 2,
};

export type PayoutRow = {
  id: string;
  department: PayoutDepartment;
  partnerId: string | null;
  partnerName: string;
  reference: string;
  grossAmount: number;
  commission: number;
  payable: number;
  status: "pending" | "paid";
  createdAt: string;
};

export type DepartmentSummary = {
  department: PayoutDepartment;
  gross: number;
  commission: number;
  payable: number;
  paid: number;
  pending: number;
  count: number;
};

const PAID_KEY = "mw_payouts_paid_v1";

const readPaid = (): Record<string, string> => {
  const raw = replicaRead<unknown>(PAID_KEY, {});
  return raw && typeof raw === "object" ? (raw as Record<string, string>) : {};
};

const writePaid = (value: Record<string, string>): boolean => replicaWrite(PAID_KEY, value);

const money = (value: number) => Math.round(value * 100) / 100;

/** Every payout line, newest first. */
export function payoutRows(): PayoutRow[] {
  const paid = readPaid();
  const rows: PayoutRow[] = [];

  for (const order of readShopOrders()) {
    const department: PayoutDepartment = order.itemType === "parts" ? "Parts" : "Decor";
    const gross = order.total || order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const commission = money((gross * COMMISSION_RATE[department]) / 100);
    rows.push({
      id: `${department}-${order.id}`,
      department,
      partnerId: null,
      partnerName: order.itemType === "parts" ? "Auto parts partner" : "Decor studio",
      reference: order.id,
      grossAmount: gross,
      commission,
      payable: money(gross - commission),
      status: paid[`${department}-${order.id}`] ? "paid" : "pending",
      createdAt: order.placedAt,
    });
  }

  for (const enquiry of allWorkshopEnquiries()) {
    if (enquiry.payment.status !== "Paid") continue;
    const gross = enquiry.payment.amount ?? 0;
    const commission = money((gross * COMMISSION_RATE.Service) / 100);
    rows.push({
      id: `Service-${enquiry.id}`,
      department: "Service",
      partnerId: enquiry.partnerId,
      partnerName: enquiry.workshopName ?? enquiry.partnerId ?? "Workshop",
      reference: enquiry.id,
      grossAmount: gross,
      commission,
      payable: money(gross - commission),
      status: paid[`Service-${enquiry.id}`] ? "paid" : "pending",
      createdAt: enquiry.payment.paidAt ?? enquiry.updatedAt,
    });
  }

  for (const lead of readLeadQueue()) {
    if (lead.type !== "finance_enquiry") continue;
    const loan = Number(lead.fields?.["loanAmount"] ?? lead.fields?.["Loan amount"] ?? 0) || 0;
    const gross = money((loan * COMMISSION_RATE.Finance) / 100);
    rows.push({
      id: `Finance-${lead.createdAt}-${lead.mobile ?? "lead"}`,
      department: "Finance",
      partnerId: null,
      partnerName: "Finance partner",
      reference: lead.vehicleName ?? "Finance lead",
      grossAmount: loan,
      commission: gross,
      payable: 0,
      status: paid[`Finance-${lead.createdAt}-${lead.mobile ?? "lead"}`] ? "paid" : "pending",
      createdAt: lead.createdAt,
    });
  }

  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function departmentSummaries(): DepartmentSummary[] {
  const rows = payoutRows();
  const departments: PayoutDepartment[] = ["Parts", "Decor", "Service", "Finance"];
  return departments.map((department) => {
    const list = rows.filter((row) => row.department === department);
    return {
      department,
      gross: money(list.reduce((sum, row) => sum + row.grossAmount, 0)),
      commission: money(list.reduce((sum, row) => sum + row.commission, 0)),
      payable: money(list.reduce((sum, row) => sum + row.payable, 0)),
      paid: money(list.filter((row) => row.status === "paid").reduce((sum, row) => sum + row.payable, 0)),
      pending: money(
        list.filter((row) => row.status === "pending").reduce((sum, row) => sum + row.payable, 0),
      ),
      count: list.length,
    };
  });
}

type PayoutTableRow = {
  payout_key?: unknown;
  status?: unknown;
  paid_at?: unknown;
  updated_at?: unknown;
};

type PayoutUpsert = {
  payout_key: string;
  department: PayoutDepartment;
  partner_id: string | null;
  partner_name: string;
  reference: string;
  gross_amount: number;
  commission: number;
  payable: number;
  status: "pending" | "paid";
  paid_at: string | null;
  updated_at: string;
};

const toUpsert = (row: PayoutRow, paidAt: string | null): PayoutUpsert => ({
  payout_key: row.id,
  department: row.department,
  partner_id: row.partnerId,
  partner_name: row.partnerName,
  reference: row.reference,
  gross_amount: row.grossAmount,
  commission: row.commission,
  payable: row.payable,
  status: row.status,
  paid_at: paidAt,
  updated_at: new Date().toISOString(),
});

/**
 * Push payout lines into the shared `payouts` table.
 *
 * Staff can upsert every department. A customer or workshop browser may only
 * insert Service rows (its RLS policy), so non-staff pushes are limited to
 * Service lines and errors are logged instead of thrown.
 */
async function pushPayouts(rows: PayoutRow[], paid: Record<string, string>): Promise<void> {
  if (!supabaseConfigured || typeof window === "undefined") return;
  const staff = staffClient();
  let staffReady = false;
  if (staff) {
    try {
      const { data } = await staff.auth.getSession();
      staffReady = Boolean(data.session);
    } catch {
      staffReady = false;
    }
  }

  const payload = rows.map((row) => toUpsert(row, paid[row.id] ?? null));
  if (!staffReady) {
    // The table grant is for signed-in users only (anon insert is revoked).
    await startCloudSync();
  }
  const target = staffReady ? staff : supabaseClient();
  if (!target) return;
  const insertRows = staffReady ? payload : payload.filter((row) => row.department === "Service");
  if (insertRows.length === 0) return;

  try {
    const { error } = await target
      .from("payouts")
      .upsert(insertRows, { onConflict: "payout_key", ignoreDuplicates: !staffReady });
    if (error) console.warn("[payouts] sync to public.payouts failed:", describeSupabaseError(error));
  } catch (error) {
    console.warn("[payouts] sync to public.payouts threw:", error);
  }
}

/**
 * Pull every payout from the shared `payouts` table into the local cache, then
 * push any derived line that is not in the table yet. This is what makes a
 * Service payout written by a workshop/customer browser visible on the admin
 * Payouts page on another device.
 */
export async function loadPayouts(): Promise<{ error: string | null }> {
  if (!supabaseConfigured || typeof window === "undefined") return { error: null };
  let error: string | null = null;
  const staff = staffClient();
  let staffReady = false;
  if (staff) {
    try {
      const { data } = await staff.auth.getSession();
      staffReady = Boolean(data.session);
    } catch {
      staffReady = false;
    }
  }

  if (staffReady && staff) {
    const { data, error: readError } = await staff
      .from("payouts")
      .select("payout_key,status,paid_at,updated_at")
      .not("payout_key", "is", null)
      .limit(2000);
    if (readError) {
      error = describeSupabaseError(readError);
      console.warn("[payouts] read from public.payouts failed:", error);
    } else if (Array.isArray(data)) {
      const paid = { ...readPaid() };
      for (const raw of data as PayoutTableRow[]) {
        if (typeof raw.payout_key !== "string") continue;
        if (raw.status === "paid") {
          paid[raw.payout_key] =
            typeof raw.paid_at === "string"
              ? raw.paid_at
              : typeof raw.updated_at === "string"
                ? raw.updated_at
                : new Date().toISOString();
        }
      }
      replicaCache(PAID_KEY, paid);
    }
  }

  const rows = payoutRows();
  await pushPayouts(rows, readPaid());
  return { error };
}

/** Mark one payout line as paid. Stored separately so the sale stays untouched. */
export async function markPayoutPaid(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = payoutRows().find((item) => item.id === id);
  if (!row) return { ok: false, error: "That payout line no longer exists." };
  const paid = readPaid();
  const paidAt = new Date().toISOString();
  paid[id] = paidAt;
  if (!writePaid(paid)) {
    return { ok: false, error: "Storage is blocked, so the payout was not marked." };
  }

  // Tell the partner their money has been transferred.
  if (row.partnerId && typeof window !== "undefined") {
    const partner = findPartner(row.partnerId);
    void pushPartnerPayout({
      partnerId: row.partnerId,
      amount: row.payable,
      reference: row.reference,
      email: partner?.email,
      mobile: partner?.mobile,
    });
  }

  if (supabaseConfigured && typeof window !== "undefined") {
    const staff = staffClient();
    const client = staff ?? supabaseClient();
    if (client) {
      try {
        const { error } = await client
          .from("payouts")
          .upsert(toUpsert({ ...row, status: "paid" }, paidAt), { onConflict: "payout_key" });
        if (error) console.warn("[payouts] mark paid failed:", describeSupabaseError(error));
      } catch (error) {
        console.warn("[payouts] mark paid threw:", error);
      }
    }
  }
  return { ok: true };
}
