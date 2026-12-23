import { replicaRead, replicaWrite } from "@/lib/cloud-store";

export const WORKSHOP_EMPLOYEE_ROLES = [
  "Pickup Boy",
  "Mechanic",
  "Denter",
  "Painter",
  "Electrician",
  "Detailer",
  "Washer",
  "Manager",
] as const;

export type WorkshopEmployeeRole = (typeof WORKSHOP_EMPLOYEE_ROLES)[number];

export type WorkshopEmployee = {
  id: string;
  partnerId: string;
  name: string;
  mobile: string;
  role: WorkshopEmployeeRole;
  createdAt: string;
  updatedAt: string;
};

const KEY = "mw_workshop_employees_v1";

function readAll(): WorkshopEmployee[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as WorkshopEmployee[]).filter(
    (row) => row && typeof row.id === "string" && typeof row.partnerId === "string",
  );
}

function writeAll(rows: WorkshopEmployee[]): boolean {
  return replicaWrite(KEY, rows);
}

function newId(existing: WorkshopEmployee[]): string {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const id = `WEMP-${Math.floor(Math.random() * 90000) + 10000}`;
    if (!existing.some((row) => row.id === id)) return id;
  }
  return `WEMP-${String(Date.now()).slice(-5)}`;
}

export function workshopEmployees(partnerId: string): WorkshopEmployee[] {
  return readAll()
    .filter((row) => row.partnerId === partnerId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function workshopEmployeesByRole(
  partnerId: string,
  role: WorkshopEmployeeRole,
): WorkshopEmployee[] {
  return workshopEmployees(partnerId).filter((row) => row.role === role);
}

export function addWorkshopEmployee(
  partnerId: string,
  input: { name: string; mobile: string; role: string },
): { ok: true; employee: WorkshopEmployee } | { ok: false; error: string } {
  const name = input.name.trim();
  const mobile = input.mobile.trim();
  if (name.length < 2) return { ok: false, error: "Enter the employee name." };
  if (!/^[0-9+ ]{10,15}$/.test(mobile)) return { ok: false, error: "Enter a valid mobile number." };
  if (!WORKSHOP_EMPLOYEE_ROLES.includes(input.role as WorkshopEmployeeRole)) {
    return { ok: false, error: "Choose a valid role." };
  }
  const rows = readAll();
  const now = new Date().toISOString();
  const employee: WorkshopEmployee = {
    id: newId(rows),
    partnerId,
    name,
    mobile,
    role: input.role as WorkshopEmployeeRole,
    createdAt: now,
    updatedAt: now,
  };
  if (!writeAll([employee, ...rows])) {
    return { ok: false, error: "Storage is full or blocked, so the employee was not saved." };
  }
  return { ok: true, employee };
}

export function updateWorkshopEmployee(
  partnerId: string,
  employeeId: string,
  input: { name: string; mobile: string; role: string },
): { ok: true; employee: WorkshopEmployee } | { ok: false; error: string } {
  const rows = readAll();
  const existing = rows.find((row) => row.id === employeeId && row.partnerId === partnerId);
  if (!existing) return { ok: false, error: "That employee could not be found." };
  const name = input.name.trim();
  const mobile = input.mobile.trim();
  if (name.length < 2) return { ok: false, error: "Enter the employee name." };
  if (!/^[0-9+ ]{10,15}$/.test(mobile)) return { ok: false, error: "Enter a valid mobile number." };
  if (!WORKSHOP_EMPLOYEE_ROLES.includes(input.role as WorkshopEmployeeRole)) {
    return { ok: false, error: "Choose a valid role." };
  }
  const now = new Date().toISOString();
  const next: WorkshopEmployee = {
    ...existing,
    name,
    mobile,
    role: input.role as WorkshopEmployeeRole,
    updatedAt: now,
  };
  if (!writeAll(rows.map((row) => (row.id === employeeId ? next : row)))) {
    return { ok: false, error: "Storage is full or blocked, so the employee was not saved." };
  }
  return { ok: true, employee: next };
}

export function deleteWorkshopEmployee(partnerId: string, employeeId: string): { ok: boolean; error?: string } {
  const rows = readAll();
  const existing = rows.find((row) => row.id === employeeId && row.partnerId === partnerId);
  if (!existing) return { ok: false, error: "That employee could not be found." };
  if (!writeAll(rows.filter((row) => !(row.id === employeeId && row.partnerId === partnerId)))) {
    return { ok: false, error: "Storage is full or blocked, so the employee was not deleted." };
  }
  return { ok: true };
}
