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

/* ------------------------------------------------ vehicle & trade options */

/** Single-select vehicle categories on the onboarding page. */
export const VEHICLE_CATEGORIES = [
  "Car",
  "Bike",
  "3-Wheeler",
  "Truck",
  "Bus",
  "Tractor",
  "Taxi/Commercial",
  "EV",
] as const;

export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

const CAR_TRADES = [
  "Mechanical",
  "Denting",
  "Painting",
  "Detailing",
  "Electrical",
  "AC Repair",
  "Car Wash",
  "CNG/LPG",
];
const BIKE_TRADES = [
  "Mechanical",
  "Denting",
  "Painting",
  "Detailing",
  "Electrical",
  "Car Wash",
  "CNG/LPG",
];
const TRACTOR_TRADES = ["Mechanical", "Denting", "Painting", "Electrical", "CNG/LPG"];
const EV_TRADES = [
  "Mechanical",
  "Electrical",
  "Battery Care",
  "Denting",
  "Painting",
  "Detailing",
  "Car Wash",
];

/** Trade options allowed for each vehicle category. */
export const VEHICLE_TRADES: Record<VehicleCategory, string[]> = {
  Car: CAR_TRADES,
  Bike: BIKE_TRADES,
  "3-Wheeler": BIKE_TRADES,
  Truck: CAR_TRADES,
  Bus: CAR_TRADES,
  Tractor: TRACTOR_TRADES,
  "Taxi/Commercial": CAR_TRADES,
  EV: EV_TRADES,
};

const cleanKey = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Map old and new category labels to one canonical vehicle category. */
export function canonicalVehicle(value: string | null | undefined): string {
  const key = cleanKey(value ?? "");
  switch (key) {
    case "car":
    case "cars":
      return "Car";
    case "bike":
    case "bikes":
      return "Bike";
    case "3 wheeler":
    case "3 wheelers":
    case "three wheeler":
    case "three wheelers":
      return "3-Wheeler";
    case "truck":
    case "trucks":
    case "scv":
    case "scv mini trucks":
    case "small commercial vehicle":
      return "Truck";
    case "bus":
    case "buses":
      return "Bus";
    case "tractor":
    case "tractors":
      return "Tractor";
    case "taxi":
    case "taxi commercial":
    case "taxi commercial car":
    case "taxi commercial cars":
      return "Taxi/Commercial";
    case "ev":
    case "evs":
    case "electric vehicle":
    case "electric vehicles":
      return "EV";
    default:
      return (value ?? "").trim();
  }
}

/** Trades for the selected vehicle. A Bike gets no AC Repair, an EV gets Battery Care. */
export function tradesForVehicle(vehicle: string | null | undefined): string[] {
  const key = canonicalVehicle(vehicle) as VehicleCategory;
  return VEHICLE_TRADES[key] ? [...VEHICLE_TRADES[key]] : [];
}

/** Map old skill names to the new trade names. */
export function normalizeTrade(value: string): string {
  const key = cleanKey(value);
  switch (key) {
    case "ac":
    case "ac repair":
    case "air conditioning":
      return "AC Repair";
    case "cng":
    case "lpg":
    case "cng lpg":
      return "CNG/LPG";
    case "car wash":
    case "wash":
      return "Car Wash";
    case "battery":
    case "battery care":
      return "Battery Care";
    case "mechanical":
    case "general service":
    case "engine":
    case "transmission":
    case "brakes":
    case "suspension":
    case "clutch":
      return "Mechanical";
    default:
      return value.trim();
  }
}

export function normalizeTrades(values: string[] | undefined | null): string[] {
  const out: string[] = [];
  for (const raw of values ?? []) {
    if (typeof raw !== "string") continue;
    const trade = normalizeTrade(raw);
    if (!trade) continue;
    if (!out.some((item) => item.toLowerCase() === trade.toLowerCase())) out.push(trade);
  }
  return out;
}

const TRADE_SERVICES: Record<string, string[]> = {
  Mechanical: ["Periodic/General Service"],
  Denting: ["Denting & Painting"],
  Painting: ["Denting & Painting"],
  Detailing: ["Detailing & Car Spa"],
  Electrical: ["Electrical & Battery"],
  "AC Repair": ["AC Repair & Gas Refill"],
  "Car Wash": ["Foam Wash & Detailing"],
  "CNG/LPG": ["Electrical & Battery"],
  "Battery Care": ["Electrical & Battery"],
};

/** Service names offered by a workshop, from its selected trades. */
export function serviceTypesForTrades(trades: string[]): string[] {
  const out: string[] = [];
  for (const trade of trades) {
    for (const name of TRADE_SERVICES[trade] ?? []) {
      if (!out.includes(name)) out.push(name);
    }
  }
  return out;
}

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
  /** Duty ON (default) receives new enquiries; OFF stops them. */
  dutyOn?: boolean | undefined;
  /** Page 2: one vehicle category chosen on the onboarding form. */
  vehicleCategory?: string | undefined;
  /** Page 3: trades chosen for the vehicle (multi-select). */
  trades?: string[] | undefined;
  /** Page 4: rate card in rupees for each selected trade. */
  rateCard?: Record<string, number> | undefined;
  /** Optional note written when an admin rejects this workshop. */
  rejectionReason?: string | undefined;
  /** Page 5: full address, landmark, state and optional maps link. */
  addressLine?: string | undefined;
  landmark?: string | undefined;
  state?: string | undefined;
  mapsUrl?: string | undefined;
  /** Workshop map point. Changed only by the workshop in Workshop Portal → Profile. */
  lat?: number | undefined;
  lng?: number | undefined;
  updatedAt: string;
};

const PROFILES_KEY = "mw_workshop_profiles_v1";

/**
 * Partner IDs from the old sample list. Launch ships no demo workshop, so these
 * records are removed the first time the list is read on any device.
 */
const DEMO_PARTNER_IDS = new Set(["MW-WRK-2001", "MW-WRK-2002", "MW-WRK-2003"]);

let seeded = false;

/** Real registrations only: the sample workshops are cleaned out on read. */
function seed(): WorkshopProfile[] {
  const raw = replicaRead<unknown>(PROFILES_KEY, null);
  if (Array.isArray(raw)) {
    const rows = raw as WorkshopProfile[];
    const cleaned = rows.filter(
      (row) => row && typeof row.partnerId === "string" && !DEMO_PARTNER_IDS.has(row.partnerId),
    );
    if (cleaned.length !== rows.length) replicaWrite(PROFILES_KEY, cleaned);
    return cleaned;
  }
  if (seeded) return [];
  seeded = true;
  replicaWrite(PROFILES_KEY, []);
  return [];
}

export function listWorkshopProfiles(): WorkshopProfile[] {
  const rows = seed();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row.partnerId === "string")
    .map((row) => ({
      ...row,
      // One status flow: an old KYC verification counts as approved.
      approvalStatus:
        row.approvalStatus === "approved" || row.approvalStatus === "rejected"
          ? row.approvalStatus
          : row.verificationStatus === "verified"
            ? "approved"
            : "pending",
      rejectionReason: typeof row.rejectionReason === "string" ? row.rejectionReason : "",
      areaSqft: typeof row.areaSqft === "number" ? row.areaSqft : 0,
      parkingCapacity: typeof row.parkingCapacity === "number" ? row.parkingCapacity : 0,
      // Duty is ON by default for every workshop, including older records.
      dutyOn: row.dutyOn !== false,
      skills: Array.isArray(row.skills) ? row.skills : [],
      vehicleCategories: Array.isArray(row.vehicleCategories) ? row.vehicleCategories : [],
      serviceTypes: Array.isArray(row.serviceTypes) ? row.serviceTypes : [],
      vehicleCategory:
        row.vehicleCategory ??
        (Array.isArray(row.vehicleCategories) && row.vehicleCategories.length
          ? canonicalVehicle(row.vehicleCategories[0])
          : undefined),
      trades: normalizeTrades(
        Array.isArray(row.trades) && row.trades.length ? row.trades : row.skills,
      ),
      rateCard:
        row.rateCard && typeof row.rateCard === "object" ? row.rateCard : {},
      addressLine: typeof row.addressLine === "string" ? row.addressLine : "",
      landmark: typeof row.landmark === "string" ? row.landmark : "",
      state: typeof row.state === "string" ? row.state : "",
      mapsUrl: typeof row.mapsUrl === "string" ? row.mapsUrl : "",
      lat:
        typeof row.lat === "number" && Number.isFinite(row.lat) && Math.abs(row.lat) <= 90
          ? row.lat
          : undefined,
      lng:
        typeof row.lng === "number" && Number.isFinite(row.lng) && Math.abs(row.lng) <= 180
          ? row.lng
          : undefined,
    }));
}

export function workshopProfile(partnerId: string): WorkshopProfile | null {
  return listWorkshopProfiles().find((row) => row.partnerId === partnerId) ?? null;
}

export function saveWorkshopProfile(input: WorkshopProfile): { ok: true } | { ok: false; error: string } {
  if (!input.partnerId) return { ok: false, error: "A workshop profile needs a partner ID." };
  const vehicleCategory = canonicalVehicle(
    input.vehicleCategory ?? input.vehicleCategories?.[0] ?? "",
  );
  if (!vehicleCategory) return { ok: false, error: "Choose a vehicle category." };
  const allowed = tradesForVehicle(vehicleCategory);
  const rawTrades = normalizeTrades(
    Array.isArray(input.trades) && input.trades.length ? input.trades : input.skills,
  );
  const trades = rawTrades.filter((trade) => allowed.length === 0 || allowed.includes(trade));
  if (!trades.length) {
    return { ok: false, error: "Choose at least one trade for this vehicle." };
  }
  if (!/^\d{6}$/.test(input.pincode)) return { ok: false, error: "Enter the 6-digit pincode." };

  const areaSqft = Number.isFinite(input.areaSqft) ? Math.max(0, Math.round(input.areaSqft)) : 0;
  const parkingCapacity = Number.isFinite(input.parkingCapacity)
    ? Math.max(0, Math.round(input.parkingCapacity))
    : 0;
  // Level is forced by capacity, never chosen by hand.
  const level = levelFromCapacity(areaSqft, parkingCapacity);
  const serviceTypes = input.serviceTypes?.length ? input.serviceTypes : serviceTypesForTrades(trades);
  const rateCard: Record<string, number> = {};
  for (const trade of trades) {
    const value = Number(input.rateCard?.[trade]);
    rateCard[trade] = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  }

  const rows = listWorkshopProfiles();
  const existing = rows.find((row) => row.partnerId === input.partnerId);
  let mapsUrl = (input.mapsUrl ?? "").trim().slice(0, 500);
  if (mapsUrl && !/^https?:\/\//i.test(mapsUrl)) mapsUrl = `https://${mapsUrl}`;
  const next: WorkshopProfile = {
    ...input,
    level,
    vehicleCategory,
    vehicleCategories: [vehicleCategory],
    trades,
    skills: trades,
    serviceTypes,
    rateCard,
    addressLine: (input.addressLine ?? "").trim().slice(0, 200),
    landmark: (input.landmark ?? "").trim().slice(0, 120),
    state: (input.state ?? "").trim().slice(0, 80),
    mapsUrl,
    // GPS point is kept from the profile form; a saved value wins over none.
    lat: Number.isFinite(Number(input.lat)) && Math.abs(Number(input.lat)) <= 90 ? Number(input.lat) : existing?.lat,
    lng: Number.isFinite(Number(input.lng)) && Math.abs(Number(input.lng)) <= 180 ? Number(input.lng) : existing?.lng,
    name: input.name.trim().slice(0, 120),
    city: input.city.trim().slice(0, 80),
    areaSqft,
    parkingCapacity,
    dutyOn: existing ? existing.dutyOn !== false : input.dutyOn !== false,
    // A brand-new registration starts pending; an existing approval is preserved.
    approvalStatus: existing ? existing.approvalStatus : (input.approvalStatus ?? "pending"),
    verificationStatus: existing ? existing.verificationStatus : (input.verificationStatus ?? "pending"),
    rejectionReason: existing
      ? (existing.rejectionReason ?? "")
      : (input.rejectionReason ?? ""),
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

/** Duty ON/OFF toggle for the workshop portal. Saved on the workshop record. */
export function setWorkshopDuty(
  partnerId: string,
  dutyOn: boolean,
): { ok: true } | { ok: false; error: string } {
  const rows = listWorkshopProfiles();
  const profile = rows.find((row) => row.partnerId === partnerId);
  if (!profile) return { ok: false, error: "That workshop profile does not exist." };
  const next = rows.map((row) =>
    row.partnerId === partnerId
      ? { ...row, dutyOn: Boolean(dutyOn), updatedAt: new Date().toISOString() }
      : row,
  );
  if (!replicaWrite(PROFILES_KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the duty status was not saved." };
  }
  return { ok: true };
}

/** True when the workshop can receive new enquiries (duty defaults ON). */
export const isWorkshopDutyOn = (profile: WorkshopProfile | null): boolean =>
  !profile || profile.dutyOn !== false;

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
  reason = "",
): { ok: true } | { ok: false; error: string } {
  const rows = listWorkshopProfiles();
  const profile = rows.find((row) => row.partnerId === partnerId);
  if (!profile) return { ok: false, error: "That workshop profile does not exist." };
  const next = rows.map((row) =>
    row.partnerId === partnerId
      ? {
          ...row,
          approvalStatus: status,
          // Approval also clears KYC, so the workshop goes live at once.
          verificationStatus: status === "approved" ? "verified" : "pending",
          rejectionReason: status === "rejected" ? reason.trim().slice(0, 300) : "",
          updatedAt: new Date().toISOString(),
        }
      : row,
  );
  if (!replicaWrite(PROFILES_KEY, next)) {
    return { ok: false, error: "Storage is blocked, so the change was not saved." };
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("mw-admin-approvals"));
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

/** Trades the workshop selected. Old profiles fall back to their skill list. */
export function profileTrades(profile: WorkshopProfile): string[] {
  return normalizeTrades(
    Array.isArray(profile.trades) && profile.trades.length ? profile.trades : profile.skills,
  );
}

/** Vehicle categories the workshop covers. */
export function profileVehicles(profile: WorkshopProfile): string[] {
  if (profile.vehicleCategory) return [canonicalVehicle(profile.vehicleCategory)];
  return (profile.vehicleCategories ?? []).map(canonicalVehicle).filter(Boolean);
}

/**
 * Trades that can do this job. A service name and its department are checked,
 * so "Denting" needs the Denting trade, "AC Repair" needs AC Repair and
 * "Electrical & Battery" can go to Electrical or Battery Care.
 */
export function tradesForJob(job: {
  serviceType: string;
  department?: string | null | undefined;
}): string[] {
  const text = `${job.serviceType ?? ""} ${job.department ?? ""}`.toLowerCase();
  const out: string[] = [];
  const add = (trade: string) => {
    if (!out.includes(trade)) out.push(trade);
  };
  if (/(^|[^a-z])(ac|a\/c)([^a-z]|$)|air cond|cooling|gas refill/.test(text)) add("AC Repair");
  if (/cng|lpg/.test(text)) add("CNG/LPG");
  if (/battery/.test(text)) {
    add("Battery Care");
    add("Electrical");
  }
  if (/dent|panel|body/.test(text)) add("Denting");
  if (/paint/.test(text)) add("Painting");
  if (/wash|foam|vacuum/.test(text)) add("Car Wash");
  if (/detail|spa|polish|ceramic|coating/.test(text)) add("Detailing");
  if (/electric|wiring|light|alternator|starter/.test(text)) add("Electrical");
  if (
    /mechanical|engine|brake|clutch|suspension|gearbox|transmission|overhaul|hydraulic|general service|periodic|tyre|tire/.test(
      text,
    )
  ) {
    add("Mechanical");
  }
  if (out.length === 0) {
    const dept = (job.department ?? "").toLowerCase();
    if (dept === "denting") add("Denting");
    else if (dept === "painting") add("Painting");
    else if (dept === "electrical") add("Electrical");
    else if (dept === "detailing") add("Detailing");
    else if (dept === "car-wash") add("Car Wash");
    else add("Mechanical");
  }
  return out;
}

/** True when the workshop has at least one trade this job needs. */
function tradesMatchJob(
  profile: WorkshopProfile,
  job: { serviceType: string; department?: string | null | undefined },
): boolean {
  const required = tradesForJob(job);
  const owned = profileTrades(profile);
  return owned.some((trade) => required.some((item) => item.toLowerCase() === trade.toLowerCase()));
}

/** Is this workshop approved to go live? A rejected workshop is never live. */
export function isWorkshopApproved(profile: WorkshopProfile | null): boolean {
  if (!profile) return true;
  if (profile.approvalStatus === "rejected") return false;
  return (
    profile.approvalStatus === "approved" || profile.verificationStatus === "verified"
  );
}

/**
 * Workshops that may accept this service: level high enough, trade present and
 * the vehicle category supported. Only approved workshops are shown.
 */
export function workshopsForService(
  serviceType: string,
  vehicleCategory?: string,
  department?: string | null | undefined,
): WorkshopProfile[] {
  const service = serviceDefinition(serviceType);
  return listWorkshopProfiles()
    .filter((profile) => isWorkshopApproved(profile))
    .filter((profile) => profile.level >= service.requiredLevel)
    .filter((profile) => tradesMatchJob(profile, { serviceType, department }))
    .filter(
      (profile) =>
        !vehicleCategory ||
        profileVehicles(profile).length === 0 ||
        profileVehicles(profile).some((category) => sameVehicleCategory(category, vehicleCategory)),
    )
    .sort((a, b) => b.level - a.level);
}

/** Canonical vehicle comparison, so "Cars" matches "Car" and the new labels. */
function sameVehicleCategory(a: string, b: string): boolean {
  const left = canonicalVehicle(a);
  const right = canonicalVehicle(b);
  return left.length > 0 && left.toLowerCase() === right.toLowerCase();
}

/**
 * Auto lead routing: workshops that match ALL criteria for a job — approved
 * status, required trade, required level and the vehicle category. Order is
 * best level first, then by name for a stable queue.
 */
export function eligibleWorkshopsForJob(job: {
  serviceType: string;
  category: string;
  department?: string | null | undefined;
  fuel?: string | null | undefined;
}): WorkshopProfile[] {
  const service = serviceDefinition(job.serviceType);
  const electric = /electric|^ev$|\bev\b/i.test((job.fuel ?? "").trim());
  const category = electric ? "EV" : job.category.trim();
  if (!category) return [];
  return listWorkshopProfiles()
    .filter((profile) => isWorkshopApproved(profile))
    .filter((profile) => profile.level >= service.requiredLevel)
    .filter((profile) => tradesMatchJob(profile, job))
    .filter((profile) =>
      profileVehicles(profile).some((item) => sameVehicleCategory(item, category)),
    )
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}

/**
 * Does this incoming job fit the workshop's profile? Level, trade and vehicle
 * category must all match, so a Bike workshop never sees a Car lead.
 */
export function matchesWorkshop(
  profile: WorkshopProfile | null,
  job: {
    serviceType: string;
    category: string;
    department?: string | null | undefined;
    fuel?: string | null | undefined;
  },
): boolean {
  if (!profile) return true; // an unregistered desk sees everything, as before
  // A workshop that is not approved does not receive leads.
  if (!isWorkshopApproved(profile)) return false;
  const service = serviceDefinition(job.serviceType);
  if (profile.level < service.requiredLevel) return false;
  if (!tradesMatchJob(profile, job)) return false;
  const electric = /electric|^ev$|\bev\b/i.test((job.fuel ?? "").trim());
  const category = electric ? "EV" : job.category;
  return profileVehicles(profile).some((item) => sameVehicleCategory(item, category));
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
