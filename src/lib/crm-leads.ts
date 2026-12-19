/**
 * Read-only helpers for the Unified CRM lead tab.
 * Keeps the mapping in one place so the table, filters, drawer and global
 * search all describe a case in the same way.
 */
import type { CaseType, CrmCase } from "@/lib/admin-crm";

export const LEAD_SOURCES = [
  "All",
  "Service",
  "Sales",
  "Parts",
  "Finance",
  "Insurance",
  "Decor",
  "Scrap",
  "AI Mechanic",
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

const TYPE_SOURCE: Record<CaseType, Exclude<LeadSource, "All">> = {
  Service: "Service",
  Sell: "Sales",
  Exchange: "Sales",
  "Test Drive": "Sales",
  "Vehicle Enquiry": "Sales",
  Franchise: "Sales",
  "Parts Order": "Parts",
  Finance: "Finance",
  Insurance: "Insurance",
  "Decor Order": "Decor",
  Scrap: "Scrap",
};

export function leadSourceOf(item: CrmCase): Exclude<LeadSource, "All"> {
  if (/ai\s*mechanic/i.test(item.source)) return "AI Mechanic";
  return TYPE_SOURCE[item.type] ?? "Sales";
}

export function leadTrackingId(item: CrmCase): string {
  if (item.trackingId && item.trackingId.trim()) return item.trackingId.trim();
  const match = item.summary.match(/\b(?:MW-[A-Z0-9-]+|[A-Z]{2,}-[A-Z0-9-]+)\b/);
  return match ? match[0] : item.id;
}

/** Vehicle / category column text. */
export function leadVehicleLabel(item: CrmCase): string {
  return item.vehicle?.trim() || item.type;
}
