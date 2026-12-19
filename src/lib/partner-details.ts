/**
 * Extra partner profile fields managed from the Add Partner form.
 *
 * Stored beside the existing dealer and partner registries so the older
 * records and sign-in paths stay exactly as they are. The map is additive:
 * an account without an entry simply has no extra details yet.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { levelFromCapacity, type WorkshopLevel } from "@/lib/workshop-services";

const KEY = "mw_partner_details_v1";

export type PartnerDetails = {
  id: string;
  ownerName: string;
  vehicleCategory: string;
  trades: string[];
  areaSqft: number;
  parkingCapacity: number;
  autoLevel: WorkshopLevel;
  rateCard: Record<string, number>;
  addressLine: string;
  pincode: string;
  state: string;
  otpVerified: boolean;
  updatedAt: string;
};

export type PartnerDetailsInput = Omit<PartnerDetails, "updatedAt">;

function readAll(): Record<string, PartnerDetails> {
  const raw = replicaRead<unknown>(KEY, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, PartnerDetails>;
}

function writeAll(value: Record<string, PartnerDetails>): boolean {
  return replicaWrite(KEY, value);
}

export function getPartnerDetails(id: string): PartnerDetails | null {
  return readAll()[id] ?? null;
}

export function savePartnerDetails(input: PartnerDetailsInput): {
  ok: boolean;
  error?: string;
} {
  const autoLevel = levelFromCapacity(input.areaSqft, input.parkingCapacity);
  const record: PartnerDetails = {
    ...input,
    autoLevel,
    updatedAt: new Date().toISOString(),
  };
  const all = readAll();
  if (!writeAll({ ...all, [record.id]: record })) {
    return { ok: false, error: "Storage is blocked, so the partner details were not saved." };
  }
  return { ok: true };
}
