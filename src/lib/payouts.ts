/**
 * Commission and partner payouts (admin desk).
 *
 * Money is derived from the records that already exist — storefront orders,
 * paid workshop estimates and finance leads — so the desk can never show a
 * payout that has no underlying sale. Only the "paid" mark is stored here.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { readShopOrders } from "@/lib/shop-orders";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import { readLeadQueue } from "@/lib/leads";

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

/** Mark one payout line as paid. Stored separately so the sale stays untouched. */
export function markPayoutPaid(id: string): { ok: true } | { ok: false; error: string } {
  const row = payoutRows().find((item) => item.id === id);
  if (!row) return { ok: false, error: "That payout line no longer exists." };
  const paid = readPaid();
  paid[id] = new Date().toISOString();
  if (!writePaid(paid)) {
    return { ok: false, error: "Storage is blocked, so the payout was not marked." };
  }
  return { ok: true };
}
