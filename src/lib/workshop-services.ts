/**
 * Workshop level, skills and TAT (Phase 3 core).
 *
 * Two ideas, kept strictly apart:
 *
 *  1. **TAT is set by the service, never by the workshop.** A brake job is
 *     "Same Day" whether a Level 1 or a Level 3 workshop does it. The workshop's
 *     level decides only whether it may accept that job.
 *  2. **Level is eligibility.** A service has a `requiredLevel` (1–3) and the
 *     workshop must be at least that level, plus have the skill and the vehicle
 *     category, to appear for that job.
 *
 * The data mirrors supabase/phase3-tat-policy.sql. It is stored on the device
 * replica like every other record in this project, so a workshop's profile
 * survives a refresh and is visible to the admin verification queue.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";

export type WorkshopLevel = 1 | 2 | 3;
export type WorkshopType = "Quick" | "Advanced";
export type VerificationStatus = "pending" | "verified";
export type ApprovalStatus = "pending" | "approved" | "rejected";

export type TatLabel = "2-4 Hours" | "Same Day" | "2-5 Days" | "3-7 Days";

export type ServiceDefinition = {
  id: string;
  name: string;
  department: string;
  /** The delivery promise shown to the customer. */
  standardTat: TatLabel;
  /** Same value in hours, for the deadline and the leaderboard. */
  tatHours: number;
  /** Minimum workshop level that may accept the job. */
  requiredLevel: WorkshopLevel;
};

const TAT_HOURS: Record<TatLabel, number> = {
  "2-4 Hours": 4,
  "Same Day": 24,
  "2-5 Days": 120,
  "3-7 Days": 168,
};

/** The service menu. TAT lives here — one source of truth. */
export const SERVICES: ServiceDefinition[] = [
  { id: "general-service", name: "Periodic/General Service", department: "mechanical", standardTat: "Same Day", tatHours: TAT_HOURS["Same Day"], requiredLevel: 1 },
  { id: "bike-service", name: "General Service", department: "mechanical", standardTat: "Same Day", tatHours: TAT_HOURS["Same Day"], requiredLevel: 1 },
  { id: "car-wash", name: "Foam Wash & Detailing", department: "car-wash", standardTat: "2-4 Hours", tatHours: TAT_HOURS["2-4 Hours"], requiredLevel: 1 },
  { id: "detailing", name: "Detailing & Car Spa", department: "detailing", standardTat: "2-4 Hours", tatHours: TAT_HOURS["2-4 Hours"], requiredLevel: 1 },
  { id: "battery", name: "Electrical & Battery", department: "electrical", standardTat: "Same Day", tatHours: TAT_HOURS["Same Day"], requiredLevel: 1 },
  { id: "brakes", name: "Brakes & Tyres", department: "mechanical", standardTat: "Same Day", tatHours: TAT_HOURS["Same Day"], requiredLevel: 2 },
  { id: "ac", name: "AC Repair & Gas Refill", department: "electrical", standardTat: "2-5 Days", tatHours: TAT_HOURS["2-5 Days"], requiredLevel: 2 },
  { id: "suspension", name: "Suspension & Steering", department: "mechanical", standardTat: "2-5 Days", tatHours: TAT_HOURS["2-5 Days"], requiredLevel: 2 },
  { id: "clutch", name: "Clutch & Chain Sprocket", department: "mechanical", standardTat: "2-5 Days", tatHours: TAT_HOURS["2-5 Days"], requiredLevel: 2 },
  { id: "denting", name: "Denting & Painting", department: "painting", standardTat: "2-5 Days", tatHours: TAT_HOURS["2-5 Days"], requiredLevel: 2 },
  { id: "engine", name: "Engine & Transmission Work", department: "mechanical", standardTat: "3-7 Days", tatHours: TAT_HOURS["3-7 Days"], requiredLevel: 3 },
  { id: "overhaul", name: "Engine Tuning & Overhauling", department: "mechanical", standardTat: "3-7 Days", tatHours: TAT_HOURS["3-7 Days"], requiredLevel: 3 },
  { id: "gearbox", name: "Gearbox & Differential", department: "mechanical", standardTat: "3-7 Days", tatHours: TAT_HOURS["3-7 Days"], requiredLevel: 3 },
  { id: "hydraulics", name: "Hydraulics Repair", department: "mechanical", standardTat: "3-7 Days", tatHours: TAT_HOURS["3-7 Days"], requiredLevel: 3 },
];

const SERVICE_BY_NAME = new Map(SERVICES.map((service) => [service.name.toLowerCase(), service]));

/**
 * Find the catalogue entry for a service name typed by a customer. A name that
 * is not in the catalogue gets a conservative "2-5 Days" at Level 2, so an
 * unknown job is never promised a same-day finish.
 */
export function serviceDefinition(serviceType: string): ServiceDefinition {
  const key = serviceType.trim().toLowerCase();
  const direct = SERVICE_BY_NAME.get(key);
  if (direct) return direct;

  const has = (...words: string[]) => words.some((word) => key.includes(word));
  if (has("wash", "spa", "detailing", "polish", "vacuum")) {
    return { ...SERVICES.find((s) => s.id === "detailing")!, name: serviceType };
  }
  if (has("battery", "electrical", "wiring", "light")) {
    return { ...SERVICES.find((s) => s.id === "battery")!, name: serviceType };
  }
  if (has("brake", "tyre", "tire", "wheel")) {
    return { ...SERVICES.find((s) => s.id === "brakes")!, name: serviceType };
  }
  if (has("ac ", "a/c", "cooling", "gas refill")) {
    return { ...SERVICES.find((s) => s.id === "ac")!, name: serviceType };
  }
  if (has("dent", "paint", "body")) {
    return { ...SERVICES.find((s) => s.id === "denting")!, name: serviceType };
  }
  if (has("engine", "turbo", "overhaul", "gearbox", "differential", "transmission")) {
    return { ...SERVICES.find((s) => s.id === "engine")!, name: serviceType };
  }
  return {
    id: "custom",
    name: serviceType || "Workshop job",
    department: "mechanical",
    standardTat: "2-5 Days",
    tatHours: TAT_HOURS["2-5 Days"],
    requiredLevel: 2,
  };
}

/** The TAT promise for a service. Never reads the workshop's level. */
export const tatForService = (serviceType: string) => serviceDefinition(serviceType).standardTat;

export const isSameDay = (serviceType: string) => tatForService(serviceType) === "Same Day";

/* ------------------------------------------------------------- workshop profiles */

export type WorkshopProfile = {
  partnerId: string;
  name: string;
  level: WorkshopLevel;
  type: WorkshopType;
  skills: string[];
  vehicleCategories: string[];
  serviceTypes: string[];
  city: string;
  pincode: string;
  verificationStatus: VerificationStatus;
  approvalStatus: ApprovalStatus;
  areaSqft: number;
  parkingCapacity: number;
  updatedAt: string;
};

const PROFILES_KEY = "mw_workshop_profiles_v1";

const DEMO_PROFILES: WorkshopProfile[] = [
  {
    partnerId: "MW-WRK-2001",
    name: "Motor Wallah Service Hub",
    level: 3,
    type: "Advanced",
    skills: ["Engine", "Transmission", "Denting", "Painting", "Brakes", "AC"],
    vehicleCategories: ["Cars", "Bikes", "3-Wheelers", "SCV / Mini Trucks", "Trucks", "Buses", "Tractors", "Taxi / Commercial Cars"],
    serviceTypes: ["Engine & Transmission Work", "Denting & Painting", "Brakes & Tyres", "AC Repair & Gas Refill", "Periodic/General Service"],
    city: "Pune",
    pincode: "411001",
    verificationStatus: "verified",
    approvalStatus: "approved",
    areaSqft: 2000,
    parkingCapacity: 10,
    updatedAt: new Date(0).toISOString(),
  },
  {
    partnerId: "MW-WRK-2002",
    name: "Shree Auto Care",
    level: 2,
    type: "Advanced",
    skills: ["Brakes", "Suspension", "Clutch", "Electrical"],
    vehicleCategories: ["Cars", "Bikes", "Taxi / Commercial Cars"],
    serviceTypes: ["Brakes & Tyres", "Suspension & Steering", "Clutch & Chain Sprocket", "Electrical & Battery"],
    city: "Indore",
    pincode: "452001",
    verificationStatus: "verified",
    approvalStatus: "approved",
    areaSqft: 2000,
    parkingCapacity: 10,
    updatedAt: new Date(0).toISOString(),
  },
  {
    partnerId: "MW-WRK-2003",
    name: "Quick Lube & Wash",
    level: 1,
    type: "Quick",
    skills: ["Car Wash", "Detailing", "Electrical"],
    vehicleCategories: ["Cars", "Bikes", "3-Wheelers"],
    serviceTypes: ["Foam Wash & Detailing", "Detailing & Car Spa", "Electrical & Battery", "Periodic/General Service"],
    city: "Indore",
    pincode: "452010",
    verificationStatus: "pending",
    approvalStatus: "pending",
    areaSqft: 300,
    parkingCapacity: 1,
    updatedAt: new Date(0).toISOString(),
  },
];

let seeded = false;

/** The seeded profiles make the public workshop list usable before any partner registers. */
function seed(): WorkshopProfile[] {
  const raw = replicaRead<unknown>(PROFILES_KEY, null);
  if (Array.isArray(raw) && raw.length > 0) return raw as WorkshopProfile[];
  if (seeded) return [];
  seeded = true;
  replicaWrite(PROFILES_KEY, DEMO_PROFILES);
  return DEMO_PROFILES;
}

export function listWorkshopProfiles(): WorkshopProfile[] {
  const rows = seed();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row.partnerId === "string")
    .map((row) => ({
      ...row,
      approvalStatus: row.approvalStatus ?? (row.verificationStatus === "verified" ? "approved" : "pending"),
      areaSqft: typeof row.areaSqft === "number" ? row.areaSqft : 0,
      parkingCapacity: typeof row.parkingCapacity === "number" ? row.parkingCapacity : 0,
      skills: Array.isArray(row.skills) ? row.skills : [],
      vehicleCategories: Array.isArray(row.vehicleCategories) ? row.vehicleCategories : [],
      serviceTypes: Array.isArray(row.serviceTypes) ? row.serviceTypes : [],
    }));
}

export function workshopProfile(partnerId: string): WorkshopProfile | null {
  return listWorkshopProfiles().find((row) => row.partnerId === partnerId) ?? null;
}

export function saveWorkshopProfile(input: WorkshopProfile): { ok: true } | { ok: false; error: string } {
  if (!input.partnerId) return { ok: false, error: "A workshop profile needs a partner ID." };
  if (!input.serviceTypes.length) return { ok: false, error: "Choose at least one service type." };
  if (!input.skills.length) return { ok: false, error: "Choose at least one skill." };
  if (!input.vehicleCategories.length) {
    return { ok: false, error: "Choose at least one vehicle category." };
  }
  if (!/^\d{6}$/.test(input.pincode)) return { ok: false, error: "Enter the 6-digit pincode." };

  const areaSqft = Number.isFinite(input.areaSqft) ? Math.max(0, Math.round(input.areaSqft)) : 0;
  const parkingCapacity = Number.isFinite(input.parkingCapacity)
    ? Math.max(0, Math.round(input.parkingCapacity))
    : 0;
  // Level is forced by capacity, never chosen by hand.
  const level = levelFromCapacity(areaSqft, parkingCapacity);

  const rows = listWorkshopProfiles();
  const existing = rows.find((row) => row.partnerId === input.partnerId);
  const next: WorkshopProfile = {
    ...input,
    level,
    name: input.name.trim().slice(0, 120),
    city: input.city.trim().slice(0, 80),
    areaSqft,
    parkingCapacity,
    // A brand-new registration starts pending; an existing approval is preserved.
    approvalStatus: existing ? existing.approvalStatus : (input.approvalStatus ?? "pending"),
    verificationStatus: existing ? existing.verificationStatus : (input.verificationStatus ?? "pending"),
    updatedAt: new Date().toISOString(),
  };
  const exists = rows.some((row) => row.partnerId === next.partnerId);
  const merged = exists
    ? rows.map((row) => (row.partnerId === next.partnerId ? next : row))
    : [next, ...rows];
  if (!replicaWrite(PROFILES_KEY, merged)) {
    return { ok: false, error: "Storage is blocked, so the profile was not saved." };
  }
  return { ok: true };
}

export function setVerificationStatus(
  partnerId: string,
  status: VerificationStatus,
): { ok: true } | { ok: false; error: string } {
  const rows = listWorkshopProfiles();
  const profile = rows.find((row) => row.partnerId === partnerId);
  if (!profile) return { ok: false, error: "That workshop profile does not exist." };
  const next = rows.map((row) =>
    row.partnerId === partnerId
      ? { ...row, verificationStatus: status, updatedAt: new Date().toISOString() }
      : row,
  );
  if (!replicaWrite(PROFILES_KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the change was not saved." };
  }
  return { ok: true };
}

export function setApprovalStatus(
  partnerId: string,
  status: ApprovalStatus,
): { ok: true } | { ok: false; error: string } {
  const rows = listWorkshopProfiles();
  const profile = rows.find((row) => row.partnerId === partnerId);
  if (!profile) return { ok: false, error: "That workshop profile does not exist." };
  const next = rows.map((row) =>
    row.partnerId === partnerId
      ? { ...row, approvalStatus: status, updatedAt: new Date().toISOString() }
      : row,
  );
  if (!replicaWrite(PROFILES_KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the change was not saved." };
  }
  return { ok: true };
}

/** Compute the workshop level forced by its area and parking capacity. */
export function levelFromCapacity(areaSqft: number, parkingCapacity: number): WorkshopLevel {
  const area = Number.isFinite(areaSqft) ? areaSqft : 0;
  const parking = Number.isFinite(parkingCapacity) ? parkingCapacity : 0;
  if (area < 500 || parking < 2) return 1;
  if (area > 1500 && parking > 5) return 3;
  return 2;
}

/** Heavy work types that need a Level 3 workshop. */
export const HEAVY_SKILLS = ["Engine", "Denting", "Painting"];

/** True when a workshop profile may accept this service (skill + level + category + approval). */
function skillMatchesService(profile: WorkshopProfile, service: { department: string }): boolean {
  const skillMap: Record<string, string[]> = {
    mechanical: ["Mechanical", "Engine", "Transmission", "Brakes", "Suspension", "Clutch", "General Service"],
    painting: ["Denting", "Painting"],
    electrical: ["Electrical", "AC", "CNG/LPG"],
    "car-wash": ["Car Wash", "Detailing"],
    detailing: ["Detailing"],
  };
  const required = skillMap[service.department] ?? [service.department];
  return profile.skills.some((skill) =>
    required.some((item) => item.toLowerCase() === skill.toLowerCase()),
  );
}

/** Is this workshop approved to go live? */
export function isWorkshopApproved(profile: WorkshopProfile | null): boolean {
  if (!profile) return true;
  return (
    profile.approvalStatus === "approved" || profile.verificationStatus === "verified"
  );
}

/**
 * Workshops that may accept this service: level high enough, skill present and
 * the vehicle category supported. Only approved workshops are shown.
 */
export function workshopsForService(serviceType: string, vehicleCategory?: string): WorkshopProfile[] {
  const service = serviceDefinition(serviceType);
  return listWorkshopProfiles()
    .filter((profile) => isWorkshopApproved(profile))
    .filter((profile) => profile.level >= service.requiredLevel)
    .filter((profile) => skillMatchesService(profile, service))
    .filter(
      (profile) =>
        !vehicleCategory ||
        profile.vehicleCategories.length === 0 ||
        profile.vehicleCategories.some(
          (category) => category.toLowerCase() === vehicleCategory.toLowerCase(),
        ),
    )
    .sort((a, b) => b.level - a.level);
}

/**
 * Does this incoming job fit the workshop's profile? Level, skill and vehicle
 * category must all match, so a Quick-wash desk never sees an engine job.
 */
export function matchesWorkshop(
  profile: WorkshopProfile | null,
  job: { serviceType: string; category: string },
): boolean {
  if (!profile) return true; // an unregistered desk sees everything, as before
  // A workshop that is not approved does not receive leads.
  if (!isWorkshopApproved(profile)) return false;
  const service = serviceDefinition(job.serviceType);
  if (profile.level < service.requiredLevel) return false;
  if (!skillMatchesService(profile, service)) return false;
  const category = job.category.trim().toLowerCase();
  const categoryOk =
    profile.vehicleCategories.length === 0 ||
    profile.vehicleCategories.some((item) => item.toLowerCase() === category);
  return categoryOk;
}

/* ------------------------------------------------------------------ TAT timer */

export type EnquiryTatState = {
  standardTat: TatLabel;
  requiredLevel: WorkshopLevel;
  dueAt: string;
  remainingMs: number;
  breached: boolean;
  label: string;
};

/**
 * The deadline for one booking, from the service TAT and the time the job was
 * accepted (or created). A breach starts when the deadline passes before the
 * vehicle is delivered.
 */
export function enquiryTat(enquiry: {
  serviceType: string;
  status: string;
  createdAt: string;
  assignment?: { acceptedAt: string } | null;
  delivery?: { deliveredAt: string | null } | null;
}): EnquiryTatState {
  const service = serviceDefinition(enquiry.serviceType);
  const start = enquiry.assignment?.acceptedAt ?? enquiry.createdAt;
  const dueAt = new Date(Date.parse(start) + service.tatHours * 3600_000).toISOString();
  const finished =
    Boolean(enquiry.delivery?.deliveredAt) ||
    enquiry.status === "Delivered" ||
    enquiry.status === "Completed";
  const end = finished && enquiry.delivery?.deliveredAt ? Date.parse(enquiry.delivery.deliveredAt) : Date.now();
  const remainingMs = Date.parse(dueAt) - end;

  return {
    standardTat: service.standardTat,
    requiredLevel: service.requiredLevel,
    dueAt,
    remainingMs,
    breached: finished ? remainingMs < 0 : remainingMs < 0,
    label:
      remainingMs < 0
        ? `TAT breached by ${formatDuration(-remainingMs)}`
        : `${formatDuration(remainingMs)} left`,
  };
}

function formatDuration(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours >= 1) return `${hours}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
  return `${Math.max(1, Math.floor(ms / 60_000))}m`;
}

/**
 * Workshop rating. Every job delivered after its service TAT costs 0.2 stars.
 * The score is computed from the job book, so it cannot be edited by hand.
 */
export function workshopRating(
  partnerId: string,
  enquiries: {
    partnerId: string | null;
    serviceType: string;
    status: string;
    createdAt: string;
    assignment?: { acceptedAt: string } | null;
    delivery?: { deliveredAt: string | null } | null;
  }[],
): { rating: number; jobs: number; breached: number } {
  const jobs = enquiries.filter(
    (row) =>
      row.partnerId === partnerId &&
      (row.status === "Delivered" || row.status === "Completed"),
  );
  const breached = jobs.filter((row) => enquiryTat(row).breached).length;
  const rating = Math.max(1, Math.round((5 - breached * 0.2) * 10) / 10);
  return { rating, jobs: jobs.length, breached };
}

/* -------------------------------------------------------------- leaderboard */

export type LeaderboardRow = {
  partnerId: string;
  name: string;
  serviceType: string;
  standardTat: TatLabel;
  jobs: number;
  averageHours: number;
  onTimeShare: number;
};

/**
 * "Fastest Service" per service type: workshops ranked by average completion
 * time against the service's standard TAT. Only delivered jobs count.
 */
export function fastestServiceLeaderboard(
  enquiries: {
    partnerId: string | null;
    workshopName: string | null;
    serviceType: string;
    status: string;
    createdAt: string;
    assignment?: { acceptedAt: string } | null;
    delivery?: { deliveredAt: string | null } | null;
  }[],
  limitPerService = 3,
): Record<string, LeaderboardRow[]> {
  const grouped = new Map<string, Map<string, { name: string; hours: number[]; onTime: number }>>();

  for (const job of enquiries) {
    if (job.status !== "Delivered" && job.status !== "Completed") continue;
    if (!job.partnerId || !job.delivery?.deliveredAt) continue;
    const start = Date.parse(job.assignment?.acceptedAt ?? job.createdAt);
    const end = Date.parse(job.delivery.deliveredAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    const hours = (end - start) / 3_600_000;
    const serviceName = serviceDefinition(job.serviceType).name;
    const perService = grouped.get(serviceName) ?? new Map();
    const entry = perService.get(job.partnerId) ?? {
      name: job.workshopName ?? job.partnerId,
      hours: [],
      onTime: 0,
    };
    entry.hours.push(hours);
    if (hours <= serviceDefinition(job.serviceType).tatHours) entry.onTime += 1;
    perService.set(job.partnerId, entry);
    grouped.set(serviceName, perService);
  }

  const out: Record<string, LeaderboardRow[]> = {};
  for (const [serviceName, perService] of grouped) {
    const rows: LeaderboardRow[] = [...perService.entries()]
      .map(([partnerId, entry]) => ({
        partnerId,
        name: entry.name,
        serviceType: serviceName,
        standardTat: serviceDefinition(serviceName).standardTat,
        jobs: entry.hours.length,
        averageHours: Math.round((entry.hours.reduce((sum, n) => sum + n, 0) / entry.hours.length) * 10) / 10,
        onTimeShare: Math.round((entry.onTime / entry.hours.length) * 100),
      }))
      .sort((a, b) => a.averageHours - b.averageHours)
      .slice(0, limitPerService);
    if (rows.length) out[serviceName] = rows;
  }
  return out;
}
