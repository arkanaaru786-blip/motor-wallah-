import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import type { WorkshopEnquiry } from "@/lib/workshop-enquiries";

export type VehicleServicePart = {
  name: string;
  status: "Repaired" | "Replaced" | "Used";
  type?: "New" | "Used" | null;
  cost?: number | null;
};

export type VehicleServiceRecord = {
  id: string;
  enquiryId: string;
  trackingId: string | null;
  vehicleNumber: string;
  serviceDate: string;
  workshopPartnerId: string | null;
  workshopName: string | null;
  serviceType: string;
  parts: VehicleServicePart[];
  cost: number | null;
  notes: string;
  photos: string[];
  createdAt: string;
};

const KEY = "mw_vehicle_service_history_v1";

function readAll(): VehicleServiceRecord[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as VehicleServiceRecord[]).filter(
    (row) => row && typeof row.id === "string" && typeof row.vehicleNumber === "string",
  );
}

function writeAll(rows: VehicleServiceRecord[]): boolean {
  return replicaWrite(KEY, rows);
}

function normaliseVehicleNumber(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function vehicleHistoryFor(vehicleNumber: string): VehicleServiceRecord[] {
  const wanted = normaliseVehicleNumber(vehicleNumber);
  return readAll()
    .filter((row) => normaliseVehicleNumber(row.vehicleNumber) === wanted)
    .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
}

export function recordVehicleService(
  enquiry: WorkshopEnquiry,
  completedAt: string,
): { ok: boolean } {
  const rows = readAll();
  if (rows.some((row) => row.enquiryId === enquiry.id)) return { ok: true };
  const parts: VehicleServicePart[] = [];
  for (const item of enquiry.checklist.repairItems ?? []) {
    parts.push({
      name: item.name,
      status: "Repaired",
      cost: item.repair ? item.repair.labour + item.repair.material : item.cost,
    });
  }
  for (const item of enquiry.checklist.replaceItems ?? []) {
    parts.push({
      name: item.name,
      status: "Replaced",
      type: item.replacement?.type ?? null,
      cost: item.cost,
    });
  }
  for (const item of enquiry.extraParts ?? []) {
    if (item.status === "Approved") {
      parts.push({ name: item.name, status: "Used", cost: item.cost + item.labour });
    }
  }
  const photos = [
    ...(enquiry.media?.photos.map((photo) => photo.dataUrl) ?? []),
    ...((enquiry.checklist.repairItems ?? []).flatMap((item) =>
      [item.repair?.beforePhoto, item.repair?.afterPhoto].filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      ),
    )),
    ...((enquiry.checklist.replaceItems ?? []).flatMap((item) =>
      [item.replacement?.beforePhoto, item.replacement?.afterPhoto].filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      ),
    )),
  ];
  const record: VehicleServiceRecord = {
    id: `VH-${Math.floor(Math.random() * 900000) + 100000}`,
    enquiryId: enquiry.id,
    trackingId: enquiry.trackingId ?? null,
    vehicleNumber: enquiry.vehicleNumber,
    serviceDate: completedAt,
    workshopPartnerId: enquiry.partnerId,
    workshopName: enquiry.workshopName,
    serviceType: enquiry.serviceType,
    parts,
    cost: enquiry.approval.lockedTotal ?? enquiry.quotedTotal ?? null,
    notes: enquiry.checklist.notes ?? "",
    photos,
    createdAt: new Date().toISOString(),
  };
  return { ok: writeAll([record, ...rows]) };
}
