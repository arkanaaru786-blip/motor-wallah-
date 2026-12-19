/**
 * Read-only partner performance summary for the admin detail drawer.
 * Composes the existing job, order, review, enquiry and payout stores so no
 * new database table is needed and every page keeps the same source of truth.
 */
import { allWorkshopEnquiries, finalBill, type WorkshopEnquiry } from "@/lib/workshop-enquiries";
import { partnerOrders, orderTotal } from "@/lib/partner-data";
import { payoutRows } from "@/lib/payouts";
import { reviewStats } from "@/lib/workshop-reviews";
import { enquiryTat, workshopRating } from "@/lib/workshop-services";

export type PerformanceRow = {
  id: string;
  title: string;
  detail: string;
  status: string;
  date: string;
};

export type PartnerPerformance = {
  totalLeads: number;
  acceptedJobs: number;
  completedJobs: number;
  averageRating: number | null;
  onTimePct: number | null;
  totalRevenue: number;
  recent: PerformanceRow[];
  payoutStatus: "Pending" | "Paid" | "No payouts";
  payoutPending: number;
  payoutPaid: number;
  payoutCount: number;
};

const ACCEPTED_STATUSES = new Set([
  "Accepted",
  "Vehicle Received",
  "Estimate Sent",
  "Approved",
  "Estimate Locked",
  "Paid",
  "Ready for Delivery",
  "Delivered",
  "Completed",
]);

const COMPLETED_STATUSES = new Set(["Delivered", "Completed"]);

function workshopPerformance(partnerId: string): PartnerPerformance {
  const all = allWorkshopEnquiries();
  const own = all.filter((row) => row.partnerId === partnerId);
  const leads = all.filter(
    (row) =>
      row.partnerId === partnerId ||
      row.routing?.currentPartnerId === partnerId ||
      Boolean(row.routing?.offeredTo?.includes(partnerId)),
  );
  const accepted = own.filter((row) => ACCEPTED_STATUSES.has(row.status));
  const completed = own.filter((row) => COMPLETED_STATUSES.has(row.status));

  const reviews = reviewStats(partnerId);
  const jobRating = workshopRating(partnerId, all);
  const averageRating =
    reviews.count > 0 ? reviews.rating : jobRating.jobs > 0 ? jobRating.rating : null;

  const delivered = completed.filter((row) => Boolean(row.delivery?.deliveredAt));
  const onTime = delivered.filter((row) => !enquiryTat(row).breached).length;
  const onTimePct = delivered.length > 0 ? Math.round((onTime / delivered.length) * 100) : null;

  const revenueRows = own.filter(
    (row) => COMPLETED_STATUSES.has(row.status) || row.payment.status === "Paid",
  );
  const totalRevenue = revenueRows.reduce((sum, row) => sum + finalBill(row).total, 0);

  const recent: PerformanceRow[] = [...own]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 5)
    .map((row: WorkshopEnquiry) => ({
      id: row.id,
      title: `${row.customerName} · ${row.vehicle || row.serviceType}`,
      detail: `${row.trackingId} · ${row.serviceType}`,
      status: row.status,
      date: row.updatedAt || row.createdAt,
    }));

  const payouts = payoutRows().filter((row) => row.partnerId === partnerId);
  const payoutPending = payouts
    .filter((row) => row.status === "pending")
    .reduce((sum, row) => sum + row.payable, 0);
  const payoutPaid = payouts
    .filter((row) => row.status === "paid")
    .reduce((sum, row) => sum + row.payable, 0);

  return {
    totalLeads: leads.length,
    acceptedJobs: accepted.length,
    completedJobs: completed.length,
    averageRating,
    onTimePct,
    totalRevenue,
    recent,
    payoutStatus: payouts.length === 0 ? "No payouts" : payoutPending > 0 ? "Pending" : "Paid",
    payoutPending,
    payoutPaid,
    payoutCount: payouts.length,
  };
}

function orderPerformance(partnerId: string): PartnerPerformance {
  const orders = partnerOrders(partnerId);
  const accepted = orders.filter((row) => row.status !== "Cancelled");
  const completed = orders.filter((row) => row.status === "Delivered");
  const totalRevenue = accepted.reduce((sum, row) => sum + orderTotal(row), 0);

  const recent: PerformanceRow[] = orders.slice(0, 5).map((row) => ({
    id: row.id,
    title: `${row.customerName} · ${row.items.map((item) => item.name).join(", ") || "Order"}`,
    detail: `${row.id} · ${row.city || "—"}`,
    status: row.status,
    date: row.placedAt,
  }));

  return {
    totalLeads: orders.length,
    acceptedJobs: accepted.length,
    completedJobs: completed.length,
    averageRating: null,
    onTimePct: null,
    totalRevenue,
    recent,
    payoutStatus: "No payouts",
    payoutPending: 0,
    payoutPaid: 0,
    payoutCount: 0,
  };
}

export function partnerPerformance(input: {
  kind: "dealer" | "partner";
  type: "dealer" | "workshop" | "parts" | "decor";
  id: string;
}): PartnerPerformance {
  if (input.type === "workshop") return workshopPerformance(input.id);
  if (input.type === "parts" || input.type === "decor") return orderPerformance(input.id);
  return {
    totalLeads: 0,
    acceptedJobs: 0,
    completedJobs: 0,
    averageRating: null,
    onTimePct: null,
    totalRevenue: 0,
    recent: [],
    payoutStatus: "No payouts",
    payoutPending: 0,
    payoutPaid: 0,
    payoutCount: 0,
  };
}
