/**
 * Manageable work types / skills.
 *
 * The master admin can add, edit and delete the work types shown as skill
 * checkboxes on the workshop registration form. Stored on the device replica so
 * the list survives a refresh and is shared through the cloud store.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";

export type WorkType = {
  id: string;
  name: string;
  createdAt: string;
};

const KEY = "mw_work_types_v1";

const DEFAULTS: string[] = [
  "Denting",
  "Painting",
  "Mechanical",
  "Electrical",
  "CNG/LPG",
  "Detailing",
  "General Service",
  "Engine",
  "Transmission",
  "Brakes",
  "Suspension",
  "Clutch",
  "AC",
  "Car Wash",
];

let seeded = false;

function seed(): WorkType[] {
  const raw = replicaRead<unknown>(KEY, null);
  if (Array.isArray(raw) && raw.length > 0) return raw as WorkType[];
  if (seeded) return [];
  seeded = true;
  const now = new Date().toISOString();
  const rows: WorkType[] = DEFAULTS.map((name, index) => ({
    id: `wt-${index + 1}`,
    name,
    createdAt: now,
  }));
  replicaWrite(KEY, rows);
  return rows;
}

export function listWorkTypes(): WorkType[] {
  const rows = seed();
  return Array.isArray(rows)
    ? rows.filter((row) => row && typeof row.id === "string" && typeof row.name === "string")
    : [];
}

export function workTypeNames(): string[] {
  return listWorkTypes().map((row) => row.name);
}

export function addWorkType(name: string): { ok: true; id: string } | { ok: false; error: string } {
  const trimmed = name.trim().slice(0, 80);
  if (trimmed.length < 2) return { ok: false, error: "Enter a work type name." };
  const rows = listWorkTypes();
  if (rows.some((row) => row.name.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, error: "That work type already exists." };
  }
  const next: WorkType = {
    id: `wt-${Date.now()}`,
    name: trimmed,
    createdAt: new Date().toISOString(),
  };
  const merged = [...rows, next];
  if (!replicaWrite(KEY, merged)) return { ok: false, error: "Storage is blocked." };
  return { ok: true, id: next.id };
}

export function updateWorkType(id: string, name: string): { ok: true } | { ok: false; error: string } {
  const trimmed = name.trim().slice(0, 80);
  if (trimmed.length < 2) return { ok: false, error: "Enter a work type name." };
  const rows = listWorkTypes();
  if (!rows.some((row) => row.id === id)) return { ok: false, error: "Work type not found." };
  if (rows.some((row) => row.id !== id && row.name.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, error: "That work type already exists." };
  }
  const next = rows.map((row) => (row.id === id ? { ...row, name: trimmed } : row));
  if (!replicaWrite(KEY, next)) return { ok: false, error: "Storage is blocked." };
  return { ok: true };
}

export function deleteWorkType(id: string): { ok: true } | { ok: false; error: string } {
  const rows = listWorkTypes();
  if (!rows.some((row) => row.id === id)) return { ok: false, error: "Work type not found." };
  const next = rows.filter((row) => row.id !== id);
  if (!replicaWrite(KEY, next)) return { ok: false, error: "Storage is blocked." };
  return { ok: true };
}
