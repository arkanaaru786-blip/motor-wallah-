/**
 * Role-based access control for the master control room.
 *
 * One policy file decides what a signed-in person may see and change. The CRM
 * data layer calls these helpers before every write, so access is enforced
 * where the mutation happens rather than only by hiding buttons.
 *
 * Scope rules:
 *   super_admin  every department, every employee, the full audit log
 *   manager      every case in their department, can assign work, reads the log
 *   executive    reads their department's queue, may only change the cases
 *                assigned to them
 *   read_only    may read their department's cases, may not change anything
 *
 * Departments are the visibility boundary: a Finance employee never sees
 * Service, Franchise or Sales work. Roles decide what may be done with it.
 */
import type { CaseType } from "./admin-crm";

export const DEPARTMENTS = [
  "Sales",
  "Service",
  "Auto Parts",
  "Finance",
  "Insurance",
  "Decor",
  "Scrap & RTO",
  "Customer Support",
  "Marketing",
  "Operations",
] as const;
/** Old records may still carry IT. It stays readable but is not offered for new staff. */
export const LEGACY_DEPARTMENTS = ["IT"] as const;
export type Department = (typeof DEPARTMENTS)[number] | (typeof LEGACY_DEPARTMENTS)[number];

export const isDepartment = (value: unknown): value is Department =>
  typeof value === "string" &&
  ([...DEPARTMENTS, ...LEGACY_DEPARTMENTS] as readonly string[]).includes(value);

export const ROLES = ["super_admin", "manager", "executive", "read_only"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: "Super Admin",
  manager: "Manager",
  executive: "Executive",
  read_only: "Read-Only",
};

/** One-line description used in the employee form and the audit log. */
export const ROLE_HINT: Record<Role, string> = {
  super_admin: "Full control: every department, the employee directory and the audit log.",
  manager: "Every case in their department. Can assign work and open the audit log.",
  executive: "Only the cases assigned to them. Can progress status and add notes.",
  read_only: "May read their department's cases. Cannot change anything.",
};

/**
 * The business lines each desk owns. A Finance employee never sees Service or
 * Franchise work, and cannot be assigned it either.
 */
export const DEPARTMENT_CASE_TYPES: Record<Department, CaseType[]> = {
  Sales: ["Sell", "Exchange", "Test Drive", "Vehicle Enquiry"],
  Service: ["Service", "Parts Order", "Decor Order"],
  "Auto Parts": ["Parts Order"],
  Finance: ["Finance"],
  Insurance: ["Insurance"],
  Decor: ["Decor Order"],
  "Scrap & RTO": ["Scrap"],
  "Customer Support": ["Vehicle Enquiry", "Service", "Parts Order", "Decor Order"],
  Marketing: ["Vehicle Enquiry", "Franchise"],
  Operations: ["Franchise", "Scrap"],
  IT: [],
};

export const DEPARTMENT_HINT: Record<Department, string> = {
  Sales: "Buy, sell, exchange and test drives",
  Service: "Workshop and service jobs",
  "Auto Parts": "Parts orders and auto part enquiries",
  Finance: "Loan files, approvals and disbursal",
  Insurance: "Policy quotes, renewals and claims",
  Decor: "Vehicle decor orders and styling jobs",
  "Scrap & RTO": "Vehicle scrap and RTO paperwork",
  "Customer Support": "Customer questions, service and order help",
  Marketing: "Campaigns, ads and customer reach",
  Operations: "Franchise, scrap and partnerships",
  IT: "Systems, access and tooling",
};

export type Permission =
  | "case.view.department"
  | "case.view.assigned"
  | "case.view.all"
  | "case.update_status"
  | "case.assign"
  | "case.note"
  | "employee.view"
  | "employee.manage"
  | "audit.view"
  | "automation.view"
  | "automation.manage"
  | "reliability.view"
  | "reports.view"
  | "intelligence.use";

const PERMISSIONS: Record<Role, Permission[]> = {
  super_admin: [
    "case.view.department",
    "case.view.assigned",
    "case.view.all",
    "case.update_status",
    "case.assign",
    "case.note",
    "employee.view",
    "employee.manage",
    "audit.view",
    "automation.view",
    "automation.manage",
    "reliability.view",
    "reports.view",
    "intelligence.use",
  ],
  manager: [
    "case.view.department",
    "case.view.assigned",
    "case.update_status",
    "case.assign",
    "case.note",
    "employee.view",
    "audit.view",
    "automation.view",
    "automation.manage",
    "reliability.view",
    "reports.view",
    "intelligence.use",
  ],
  // Executives read the whole desk queue, but may only change their own work.
  executive: ["case.view.department", "case.update_status", "case.note", "intelligence.use"],
  read_only: ["case.view.department", "intelligence.use"],
};

/** The signed-in person, as the data layer sees them. */
export type Actor = {
  /** Employee id (EMP-1001) or OWNER-1 for the environment credential. */
  id: string;
  name: string;
  email: string;
  role: Role;
  /** null only for a super admin, who is not tied to one desk. */
  department: Department | null;
};

export const can = (actor: Actor, permission: Permission): boolean =>
  PERMISSIONS[actor.role].includes(permission);

export const isSuperAdmin = (actor: Actor): boolean => actor.role === "super_admin";

/** Case fields the policy needs — keeps this module free of CRM imports. */
export type CaseScope = { type: CaseType; assignedTo: string | null };

/** Which desk owns a business line. */
export function departmentForCaseType(type: CaseType): Department | null {
  // Specialised desks win over the wider Service desk for routing labels.
  const precedence: Department[] = [
    "Sales",
    "Auto Parts",
    "Decor",
    "Finance",
    "Insurance",
    "Scrap & RTO",
    "Service",
    "Customer Support",
    "Marketing",
    "Operations",
    "IT",
  ];
  for (const department of precedence) {
    if (DEPARTMENT_CASE_TYPES[department].includes(type)) return department;
  }
  return null;
}

/** A department can handle a business line if it owns it or has no desk limit. */
export function departmentCovers(department: Department, type: CaseType): boolean {
  return DEPARTMENT_CASE_TYPES[department].includes(type);
}

/**
 * Visibility is the union of the role's scope: super admins see everything,
 * managers and read-only users see their department, executives see only their
 * own work.
 */
export function canViewCase(actor: Actor, kase: CaseScope): boolean {
  if (isSuperAdmin(actor)) return true;
  if (can(actor, "case.view.department")) {
    return actor.department ? departmentCovers(actor.department, kase.type) : false;
  }
  return kase.assignedTo === actor.id;
}

/** True when the role may open work that is not theirs inside the department. */
export const canReadWholeDesk = (actor: Actor): boolean =>
  isSuperAdmin(actor) || can(actor, "case.view.department");

export function canEditCase(actor: Actor, kase: CaseScope): boolean {
  if (!canViewCase(actor, kase)) return false;
  if (!can(actor, "case.update_status")) return false;
  if (actor.role === "executive") return kase.assignedTo === actor.id;
  return true;
}

export const canAssignCase = (actor: Actor, kase: CaseScope): boolean =>
  can(actor, "case.assign") && canViewCase(actor, kase);

/** Case types a person can filter by — the desk's lines, or all for a super admin. */
export function visibleCaseTypes(actor: Actor): CaseType[] {
  if (isSuperAdmin(actor)) return Object.values(DEPARTMENT_CASE_TYPES).flat();
  if (can(actor, "case.view.department") && actor.department) {
    return DEPARTMENT_CASE_TYPES[actor.department];
  }
  return [];
}

/** Human description of what a person is allowed to see, for banners. */
export function scopeLabel(actor: Actor): string {
  if (isSuperAdmin(actor)) return "All departments";
  if (actor.department) return `${actor.department} desk only`;
  return "Assigned to me only";
}

/** Toggle availability: "All tasks" needs department-level visibility. */
export const canViewAllTasks = (actor: Actor): boolean => canReadWholeDesk(actor);

/**
 * Autopilot rules are admin-level automation. Only a super admin writes rules
 * for every desk; a manager may tune the rules that touch their own department.
 */
export const canViewAutomation = (actor: Actor): boolean => can(actor, "automation.view");
export const canManageAutomation = (actor: Actor): boolean => can(actor, "automation.manage");
export const canViewReliability = (actor: Actor): boolean => can(actor, "reliability.view");
export const canUseIntelligence = (actor: Actor): boolean => can(actor, "intelligence.use");

/** Which desk a new rule belongs to — managers can never author cross-desk rules. */
export const ruleDepartmentFor = (actor: Actor): Department | null =>
  isSuperAdmin(actor) ? null : actor.department;

/** Every change is attributed, so the log always names a person and a role. */
export function actorFromSession(session: {
  employeeId: string;
  name: string;
  email: string;
  role: Role;
  department: Department | null;
}): Actor {
  return {
    id: session.employeeId,
    name: session.name,
    email: session.email,
    role: session.role,
    department: session.department,
  };
}
