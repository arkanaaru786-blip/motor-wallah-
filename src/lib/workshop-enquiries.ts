/**
 * Advanced workshop flow: customer enquiry → acceptance / pickup assignment →
 * vehicle received → digital checklist and final estimate.
 *
 * The enquiry record lives in the Supabase-backed `app_records` collection
 * (`mw_workshop_enquiries_v1`), with the customer intent also written to the
 * structured `leads` table by the booking form. A new enquiry starts
 * unclaimed (`partnerId: null`) so the first workshop that accepts it owns it;
 * after acceptance every read and write is scoped to that workshop.
 *
 * Money model: repair items are labour (denting, painting, mechanical work),
 * replacement items are parts sourced from MW Auto Parts, and the discount is
 * applied only to the labour subtotal.
 */
import { replicaCache, replicaRead, replicaWrite, startCloudSync } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import { ensureWorkshopPartsOrder, partsOrderForEnquiry } from "@/lib/partner-data";
import { newTrackingId } from "@/lib/service-tracking";
import {
  eligibleWorkshopsForJob,
  isWorkshopDutyOn,
  workshopProfile,
} from "@/lib/workshop-services";
import { MAX_NEARBY_KM, distanceFromPrefs, sameCity } from "@/lib/location-prefs";
import { getWorkshopSettings } from "@/lib/workshop-settings";
import { recordServiceDone } from "@/lib/service-reminders";
import { recordVehicleService } from "@/lib/vehicle-history";
import { workshopTrust } from "@/lib/workshop-trust";
import { workshopEmployees } from "@/lib/workshop-employees";
import {
  enquiryCoords,
  haversineKm,
  profileCoords,
  workshopDistanceKm as geoDistanceKm,
} from "@/lib/workshop-geo";
import type { PaymentLink } from "@/lib/razorpay-checkout";
import { findPartner } from "@/lib/partners";
import {
  pushCustomerBookingAccepted,
  pushCustomerPaymentConfirmed,
  pushCustomerVehicleReady,
  pushPartnerNewEnquiry,
} from "@/lib/push-events";

const KEY = "mw_workshop_enquiries_v1";

/** How long a workshop has to accept a routed lead before it moves on. */
export const LEAD_OFFER_MINUTES = 15;
export const LEAD_OFFER_MS = LEAD_OFFER_MINUTES * 60 * 1000;

/* ------------------------------------------------------------ departments */

export type WorkshopDepartmentId =
  "denting" | "painting" | "mechanical" | "electrical" | "detailing" | "car-wash";

export type WorkshopDepartment = {
  id: WorkshopDepartmentId;
  label: string;
  blurb: string;
  examples: string;
  from: number;
};

export const WORKSHOP_DEPARTMENTS: WorkshopDepartment[] = [
  {
    id: "denting",
    label: "Denting",
    blurb: "Dents, dings and panel reshaping",
    examples: "Door dents · bumper repair · panel alignment",
    from: 800,
  },
  {
    id: "painting",
    label: "Painting",
    blurb: "Panel paint, touch-ups and polish",
    examples: "Full panel paint · spot repair · clear coat",
    from: 1500,
  },
  {
    id: "mechanical",
    label: "Mechanical",
    blurb: "Engine, brakes, suspension and clutch",
    examples: "General service · brakes · clutch · suspension",
    from: 999,
  },
  {
    id: "electrical",
    label: "Electrical",
    blurb: "Battery, wiring, lights and AC",
    examples: "Battery · alternator · wiring · AC cooling",
    from: 499,
  },
  {
    id: "detailing",
    label: "Detailing",
    blurb: "Deep clean, ceramic and interior spa",
    examples: "Ceramic coating · interior spa · paint correction",
    from: 1499,
  },
  {
    id: "car-wash",
    label: "Car Wash",
    blurb: "Foam wash, underbody and vacuum",
    examples: "Foam wash · underbody · vacuum · tyre dressing",
    from: 299,
  },
];

export const isWorkshopDepartment = (value: unknown): value is WorkshopDepartmentId =>
  typeof value === "string" && WORKSHOP_DEPARTMENTS.some((item) => item.id === value);

export const getWorkshopDepartment = (id: string | undefined | null) =>
  WORKSHOP_DEPARTMENTS.find((item) => item.id === id) ?? null;

/* --------------------------------------------------------------- statuses */

export const ENQUIRY_STATUSES = [
  "New",
  "Accepted",
  "Vehicle Received",
  "Estimate Sent",
  "Approved",
  "Estimate Locked",
  "Paid",
  "Ready for Delivery",
  "Delivered",
  "Completed",
  "Rejected",
  "Cancelled",
] as const;

export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export const ENQUIRY_CHIP: Record<EnquiryStatus, string> = {
  New: "is-pending",
  Accepted: "is-progress",
  "Vehicle Received": "is-parts",
  "Estimate Sent": "is-ready",
  Approved: "is-progress",
  "Estimate Locked": "is-ready",
  Paid: "is-delivered",
  "Ready for Delivery": "is-ready",
  Delivered: "is-delivered",
  Completed: "is-delivered",
  Rejected: "is-cancelled",
  Cancelled: "is-cancelled",
};

/** Client-facing labels keep the workshop's internal wording out of the way. */
export const CUSTOMER_STATUS_LABEL: Record<EnquiryStatus, string> = {
  New: "Enquiry received",
  Accepted: "Workshop accepted",
  "Vehicle Received": "Vehicle in workshop",
  "Estimate Sent": "Estimate sent",
  Approved: "Approval OTP sent",
  "Estimate Locked": "Estimate locked — 80% advance pending",
  Paid: "80% advance paid — work in progress",
  "Ready for Delivery": "Vehicle ready — share completion OTP",
  Delivered: "Vehicle delivered — 20% balance pending",
  Completed: "Completed — balance paid",
  Rejected: "Estimate rejected",
  Cancelled: "Cancelled",
};

/** Workshop-facing labels. Paid work reads as received for service on both sides. */
export const WORKSHOP_STATUS_LABEL: Record<EnquiryStatus, string> = {
  New: "New",
  Accepted: "Accepted",
  "Vehicle Received": "Vehicle Received",
  "Estimate Sent": "Estimate Sent",
  Approved: "Approved — OTP pending",
  "Estimate Locked": "Estimate Locked — payment pending",
  Paid: "Vehicle Received for Service",
  "Ready for Delivery": "Ready for Delivery",
  Delivered: "Delivered — balance pending",
  Completed: "Completed — balance paid",
  Rejected: "Rejected by customer",
  Cancelled: "Cancelled",
};

/** Tracking stage index for the five-step customer progress bar. */
export function enquiryStageIndex(status: EnquiryStatus): number {
  switch (status) {
    case "New":
      return 0;
    case "Accepted":
      return 1;
    case "Vehicle Received":
      return 2;
    case "Estimate Sent":
    case "Approved":
    case "Estimate Locked":
    case "Paid":
      return 2;
    case "Ready for Delivery":
      return 3;
    case "Delivered":
    case "Completed":
      return 4;
    default:
      return 0;
  }
}

/* -------------------------------------------------------------- line items */

/**
 * A part the workshop repaired instead of replacing. The repair price is
 * labour plus material, saved on this one line, and proof photos show the
 * customer what was done.
 */
export type LineRepair = {
  status: "Repaired";
  /** Repair labour cost in rupees. */
  labour: number;
  /** Material or spare used on this part, in rupees. */
  material: number;
  beforePhoto: string | null;
  afterPhoto: string | null;
  /** Short clip. Only offered for engine work. */
  video: string | null;
  videoName: string;
  repairedAt: string;
};

/**
 * A part the workshop replaced. The customer sees both photos and the part
 * type, so a used part can never be billed as a new one.
 */
export type ReplacementType = "New" | "Used";

export type LineReplacement = {
  status: "Replaced";
  type: ReplacementType;
  /** Photo of the old part, removed. Required. */
  beforePhoto: string;
  /** Photo of the new or used part, installed. Required. */
  afterPhoto: string;
  note: string;
  replacedAt: string;
};

export type EnquiryLine = {
  id: string;
  name: string;
  qty: number;
  cost: number;
  /** Present only for replacement items sourced from the parts catalogue. */
  partId?: string;
  /** Present once the workshop marks this part as Repaired. */
  repair?: LineRepair | null;
  /** Present once the workshop marks this part as Replaced, with proof. */
  replacement?: LineReplacement | null;
};

export type AssignmentMode = "pickup" | "visit";

export type EnquiryAssignment = {
  mode: AssignmentMode;
  employeeId: string | null;
  employeeName: string | null;
  employeeMobile: string | null;
  note: string;
  acceptedAt: string;
};

export type EnquiryTimeline = { status: EnquiryStatus; at: string };

export type EnquiryApproval = {
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string;
  otpCode: string | null;
  otpSentAt: string | null;
  otpVerifiedAt: string | null;
  /** Snapshot of the price the customer accepted; later edits cannot change it. */
  lockedTotal: number | null;
};

/** Handover OTP: the workshop locks the vehicle before any work or money. */
export type EnquiryHandover = {
  otpCode: string | null;
  otpSentAt: string | null;
  otpVerifiedAt: string | null;
  lockedAt: string | null;
};

/**
 * Money is split 80 / 20. The advance opens the job; the balance closes it.
 * `status`, `amount`, `paidAt`, `orderId` and `paymentId` describe the advance.
 */
export type EnquiryPayment = {
  status: "Pending" | "Paid";
  /** "Preview" exists only on the development server when Razorpay keys are absent. */
  provider: "Razorpay" | "Preview";
  orderId: string | null;
  paymentId: string | null;
  amount: number | null;
  paidAt: string | null;
  advanceAmount: number | null;
  advancePaidAt: string | null;
  balanceAmount: number | null;
  balancePaidAt: string | null;
  balanceStatus: "Pending" | "Paid";
  /** Auto-generated 80% payment link, created when the customer approves. */
  advanceLink?: PaymentLink | null;
  /** Auto-generated 20% payment link, created when the job is ready. */
  balanceLink?: PaymentLink | null;
};

/**
 * Auto lead routing. A new lead is offered to one eligible workshop at a time
 * for 15 minutes. Reject (Busy) or timer expiry moves the offer to the next
 * eligible workshop in the same list.
 */
export type LeadRouting = {
  currentPartnerId: string | null;
  currentWorkshopName: string | null;
  offeredAt: string | null;
  expiresAt: string | null;
  /** Every workshop that received this enquiry in the 15-minute window. */
  offeredTo: string[];
  declinedBy: string[];
  exhausted: boolean;
  /** Nearby radius used for the broadcast (5 km first, then 10 km). */
  radiusKm?: number | null;
  radiusNote?: string | null;
};

export type TrackingStatus = "Customer Coming" | "Workshop Picking Up" | "Vehicle Received";

export const TRACKING_STATUSES: TrackingStatus[] = [
  "Customer Coming",
  "Workshop Picking Up",
  "Vehicle Received",
];

export type EnquiryTracking = {
  status: TrackingStatus | null;
  updatedAt: string | null;
  updatedBy: "customer" | "workshop" | null;
};

export type PickupState = {
  workCompletedAt: string;
  /** Pickup deadline (default 48 hours after Work Completed). */
  deadlineAt: string;
  /** Deadline plus the penalty-free grace period (default 72 hours total). */
  graceEndsAt: string;
  pickupHours: number;
  graceHours: number;
  penaltyPerDay: number;
  pickedUpAt: string | null;
  penaltyDays: number;
  penaltyCharged: number;
  penaltyWaived: boolean;
  penaltyWaivedAt: string | null;
};

export type PickupAssignment = {
  /** "self" = main khud jaunga (owner goes); "employee" = employee assigned. */
  mode: "self" | "employee";
  employeeId: string | null;
  employeeName: string | null;
  employeeMobile: string | null;
  assignedAt: string;
  /** Set when the pickup person taps the Arrived swipe. */
  arrivedAt: string | null;
  arrivedLat: number | null;
  arrivedLng: number | null;
};

/** Voice note + photos attached by the customer at booking (Part 5). */
export type EnquiryMediaPhoto = {
  id: string;
  name: string;
  type: string;
  dataUrl: string;
};

export type EnquiryVoiceNote = {
  name: string;
  type: string;
  dataUrl: string;
  /** Length in seconds, capped at 30. */
  durationSec: number;
};

export type EnquiryMedia = {
  photos: EnquiryMediaPhoto[];
  voiceNote: EnquiryVoiceNote | null;
};

export type EnquiryDelivery = {
  readyAt: string | null;
  finalOtpCode: string | null;
  finalOtpSentAt: string | null;
  finalOtpVerifiedAt: string | null;
  deliveredAt: string | null;
};

/**
 * Extra work found after the job started. The workshop asks, the customer
 * approves or rejects, and an approved part is billed with the final 20%.
 */
export type ExtraPartStatus = "Pending" | "Approved" | "Rejected";

export type ExtraPartRequest = {
  id: string;
  name: string;
  /** Part cost in rupees. Added to the final bill only after approval. */
  cost: number;
  /** Labour to fit the part. The labour-only discount also covers this. */
  labour: number;
  reason: string;
  status: ExtraPartStatus;
  requestedAt: string;
  respondedAt: string | null;
  /** Customer's note when the request is rejected. */
  rejectionReason: string;
  /** Workshop's explanation when it asks again after a rejection. */
  explanation: string;
  reRequestCount: number;
};

export type DiscountMode = "percent" | "fixed";

/** Customer's labour-only discount ask, answered by the workshop. */
export type DiscountRequest = {
  mode: DiscountMode;
  /** Percent (1–100) or a fixed rupee amount, as the customer typed it. */
  value: number;
  /** Rupees off the labour charges, worked out when the request was made. */
  amount: number;
  note: string;
  requestedAt: string;
  status: "Pending" | "Accepted" | "Rejected";
  respondedAt: string | null;
  responseNote: string;
};

/**
 * OTPs are generated, hashed and verified on the server now (see
 * `src/lib/server/otp.ts` and `POST /api/workshop-otp`). This marker is stored
 * in the record instead of a code when the code went out by SMS.
 */
export const OTP_SENT_MARKER = "SENT_BY_SMS";
export const PREPAID_ONLY_NOTICE =
  "Online Prepaid Only. Cash/Offline payments are strictly prohibited.";
export const VEHICLE_READY_NOTICE = "Your vehicle is ready. Inspect it and share final OTP.";

const emptyApproval = (): EnquiryApproval => ({
  approvedAt: null,
  rejectedAt: null,
  rejectionReason: "",
  otpCode: null,
  otpSentAt: null,
  otpVerifiedAt: null,
  lockedTotal: null,
});

const emptyPayment = (): EnquiryPayment => ({
  status: "Pending",
  provider: "Razorpay",
  orderId: null,
  paymentId: null,
  amount: null,
  paidAt: null,
  advanceAmount: null,
  advancePaidAt: null,
  balanceAmount: null,
  balancePaidAt: null,
  balanceStatus: "Pending",
  advanceLink: null,
  balanceLink: null,
});

const emptyHandover = (): EnquiryHandover => ({
  otpCode: null,
  otpSentAt: null,
  otpVerifiedAt: null,
  lockedAt: null,
});

/**
 * 80% advance, 20% balance. Rupees, rounded, and the two parts always add up to
 * the locked total. A one-rupee job still gives a payable advance.
 */
export function paymentSplit(total: number): { advance: number; balance: number } {
  const clean = Math.max(0, Math.round(total));
  const advance = clean > 0 ? Math.min(clean, Math.max(1, Math.round(clean * 0.8))) : 0;
  return { advance, balance: clean - advance };
}

const emptyDelivery = (): EnquiryDelivery => ({
  readyAt: null,
  finalOtpCode: null,
  finalOtpSentAt: null,
  finalOtpVerifiedAt: null,
  deliveredAt: null,
});

export type WorkshopEnquiry = {
  id: string;
  trackingId: string;
  /** null until a workshop accepts it. */
  partnerId: string | null;
  workshopName: string | null;
  workshopMobile: string | null;
  customerName: string;
  mobile: string;
  category: string;
  department: WorkshopDepartmentId;
  serviceType: string;
  vehicleNumber: string;
  vehicle: string;
  brand: string;
  model: string;
  year: string;
  fuel: string;
  issue: string;
  aiDiagnosisId?: string | undefined;
  aiDetectedIssue?: string | undefined;
  aiCostLow?: number | undefined;
  aiCostHigh?: number | undefined;
  location: string;
  /** Customer GPS point from the booking form (auto location fetch). */
  lat?: number | undefined;
  lng?: number | undefined;
  /** Customer city + optional pincode, used to route the lead by city. */
  city?: string | undefined;
  pincode?: string | undefined;
  /** Customer opted in to nearby workshops (max 20 km) when no same-city workshop exists. */
  nearbyOptIn?: boolean | undefined;
  preferredDate: string;
  preferredTime: string;
  photoCount: number;
  /** Optional: added at booking or at the job card. */
  chassisNumber: string;
  /** Detailed job card fields added by the workshop. */
  inspectionNotes?: string | undefined;
  odometerKm?: number | null | undefined;
  labourCharges?: number | null | undefined;
  /** Add-ons the customer ticked from the admin Service Master at booking. */
  selectedAddOns?: string[];
  /** Estimated total shown to the customer at booking (₹). */
  quotedTotal?: number | null;
  status: EnquiryStatus;
  /** Auto-routing state: the 15-minute first-accept-wins broadcast window. */
  routing: LeadRouting | null;
  /** Live tracking status after a workshop accepts (Part 6). */
  tracking?: EnquiryTracking | undefined;
  /** Set when the workshop marks the work completed; frees capacity. */
  workCompletedAt?: string | null | undefined;
  /** Pickup deadline and late pickup penalty (Part 8). */
  pickup?: PickupState | null | undefined;
  /** Radius used when matching workshops (5 or 10 km) and any note. */
  matchRadiusKm?: number | null | undefined;
  matchNote?: string | null | undefined;
  /** Pickup person assigned by the workshop after acceptance (Part 4). */
  pickupAssignment?: PickupAssignment | null | undefined;
  /** Photos and voice note attached at booking (Part 5). */
  media?: EnquiryMedia | null | undefined;
  assignment: EnquiryAssignment | null;
  vehicleReceivedAt: string | null;
  handover: EnquiryHandover;
  checklist: {
    repairItems: EnquiryLine[];
    replaceItems: EnquiryLine[];
    discount: number;
    notes: string;
    sentAt: string | null;
    sentVersion: number;
  };
  approval: EnquiryApproval;
  payment: EnquiryPayment;
  delivery: EnquiryDelivery;
  /** Extra parts found after the handover, billed with the final 20%. */
  extraParts: ExtraPartRequest[];
  /** Last labour-only discount ask from the customer. */
  discountRequest: DiscountRequest | null;
  timeline: EnquiryTimeline[];
  createdAt: string;
  updatedAt: string;
};

export type EnquiryResult = { ok: true } | { ok: false; error: string };
export type CreateEnquiryResult =
  { ok: true; enquiry: WorkshopEnquiry } | { ok: false; error: string };

/* ------------------------------------------------------- workshop team */

export type WorkshopTeamMember = {
  id: string;
  name: string;
  role: string;
  mobile: string;
};

/** Demo bay team shown to every workshop until a staff directory is connected. */
export const WORKSHOP_TEAM: WorkshopTeamMember[] = [
  { id: "WRK-TEAM-01", name: "Sagar Pawar", role: "Pickup driver", mobile: "9820012211" },
  { id: "WRK-TEAM-02", name: "Imran Shaikh", role: "Pickup driver", mobile: "9820012212" },
  { id: "WRK-TEAM-03", name: "Neha Kadam", role: "Service advisor", mobile: "9820012213" },
  { id: "WRK-TEAM-04", name: "Rohit Bhosale", role: "Senior technician", mobile: "9820012214" },
];

/* ------------------------------------------------------- parts catalogue */

export type AutoPart = { id: string; name: string; category: string; price: number };

/** Curated replacement shelf representing MW Auto Parts in the workshop. */
export const MW_AUTO_PARTS: AutoPart[] = [
  { id: "front-bumper", name: "Front Bumper", category: "Body", price: 2000 },
  { id: "rear-bumper", name: "Rear Bumper", category: "Body", price: 1800 },
  { id: "headlamp", name: "Headlamp Assembly", category: "Lights", price: 3200 },
  { id: "tail-lamp", name: "Tail Lamp Assembly", category: "Lights", price: 2400 },
  { id: "orvm", name: "ORVM Mirror Pair", category: "Body", price: 1450 },
  { id: "door-handle", name: "Door Handle Set", category: "Body", price: 850 },
  { id: "bonnet-hinge", name: "Bonnet Hinge Kit", category: "Body", price: 650 },
  { id: "brake-pads", name: "Front Brake Pad Set", category: "Brakes", price: 2890 },
  { id: "air-filter", name: "Engine Air Filter", category: "Engine", price: 690 },
  { id: "battery", name: "12V Battery", category: "Electricals", price: 6800 },
  { id: "clutch-kit", name: "Clutch Plate Kit", category: "Transmission", price: 4500 },
  { id: "windshield", name: "Windshield Glass", category: "Glass", price: 5200 },
];

/* ------------------------------------------------------------------ read */

function normaliseRouting(raw: unknown): LeadRouting | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<LeadRouting>;
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  return {
    currentPartnerId: typeof item.currentPartnerId === "string" ? item.currentPartnerId : null,
    currentWorkshopName:
      typeof item.currentWorkshopName === "string" ? item.currentWorkshopName : null,
    offeredAt: typeof item.offeredAt === "string" ? item.offeredAt : null,
    expiresAt: typeof item.expiresAt === "string" ? item.expiresAt : null,
    offeredTo: Array.from(new Set(strings(item.offeredTo))),
    declinedBy: Array.from(new Set(strings(item.declinedBy))),
    exhausted: Boolean(item.exhausted),
    radiusKm: typeof item.radiusKm === "number" ? item.radiusKm : null,
    radiusNote: typeof item.radiusNote === "string" ? item.radiusNote : null,
  };
}

/** Phase 2 records predate approval/payment, so fill their new fields on read. */
function normalisePickupAssignment(raw: unknown): PickupAssignment | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<PickupAssignment>;
  if (typeof item.assignedAt !== "string") return null;
  const num = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : null;
  return {
    mode: item.mode === "employee" ? "employee" : "self",
    employeeId: typeof item.employeeId === "string" ? item.employeeId : null,
    employeeName: typeof item.employeeName === "string" ? item.employeeName : null,
    employeeMobile: typeof item.employeeMobile === "string" ? item.employeeMobile : null,
    assignedAt: item.assignedAt,
    arrivedAt: typeof item.arrivedAt === "string" ? item.arrivedAt : null,
    arrivedLat: num(item.arrivedLat),
    arrivedLng: num(item.arrivedLng),
  };
}

function normaliseMedia(raw: unknown): EnquiryMedia | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<EnquiryMedia>;
  const photos = Array.isArray(item.photos)
    ? item.photos
        .filter(
          (photo): photo is EnquiryMediaPhoto =>
            Boolean(photo) &&
            typeof photo === "object" &&
            typeof (photo as EnquiryMediaPhoto).dataUrl === "string",
        )
        .map((photo) => ({
          id: typeof photo.id === "string" ? photo.id : `${photo.name}-${photo.dataUrl.length}`,
          name: typeof photo.name === "string" ? photo.name : "Vehicle photo",
          type: typeof photo.type === "string" ? photo.type : "image/jpeg",
          dataUrl: photo.dataUrl,
        }))
    : [];
  const voiceRaw = item.voiceNote;
  const voiceNote: EnquiryVoiceNote | null =
    voiceRaw &&
    typeof voiceRaw === "object" &&
    typeof (voiceRaw as EnquiryVoiceNote).dataUrl === "string"
      ? {
          name:
            typeof voiceRaw.name === "string" ? voiceRaw.name : "Voice note",
          type: typeof voiceRaw.type === "string" ? voiceRaw.type : "audio/webm",
          dataUrl: voiceRaw.dataUrl,
          durationSec:
            typeof voiceRaw.durationSec === "number" && Number.isFinite(voiceRaw.durationSec)
              ? Math.max(0, Math.min(30, Math.round(voiceRaw.durationSec)))
              : 0,
        }
      : null;
  if (photos.length === 0 && !voiceNote) return null;
  return { photos, voiceNote };
}

function normaliseEnquiry(row: WorkshopEnquiry): WorkshopEnquiry {
  return {
    ...row,
    city: typeof row.city === "string" ? row.city : "",
    pincode: typeof row.pincode === "string" ? row.pincode : "",
    nearbyOptIn: Boolean(row.nearbyOptIn),
    approval: { ...emptyApproval(), ...(row.approval ?? {}) },
    delivery: { ...emptyDelivery(), ...(row.delivery ?? {}) },
    handover: { ...emptyHandover(), ...(row.handover ?? {}) },
    chassisNumber: typeof row.chassisNumber === "string" ? row.chassisNumber : "",
    inspectionNotes: typeof row.inspectionNotes === "string" ? row.inspectionNotes : "",
    odometerKm:
      typeof row.odometerKm === "number" && Number.isFinite(row.odometerKm)
        ? row.odometerKm
        : null,
    labourCharges:
      typeof row.labourCharges === "number" && Number.isFinite(row.labourCharges)
        ? row.labourCharges
        : null,
    selectedAddOns: Array.isArray(row.selectedAddOns) ? row.selectedAddOns : [],
    quotedTotal: typeof row.quotedTotal === "number" ? row.quotedTotal : null,
    extraParts: Array.isArray(row.extraParts) ? row.extraParts : [],
    discountRequest: row.discountRequest ?? null,
    routing: normaliseRouting(row.routing),
    tracking:
      row.tracking && typeof row.tracking === "object"
        ? {
            status:
              row.tracking.status && TRACKING_STATUSES.includes(row.tracking.status)
                ? row.tracking.status
                : null,
            updatedAt: row.tracking.updatedAt ?? null,
            updatedBy: row.tracking.updatedBy ?? null,
          }
        : { status: null, updatedAt: null, updatedBy: null },
    workCompletedAt: typeof row.workCompletedAt === "string" ? row.workCompletedAt : null,
    pickup:
      row.pickup && typeof row.pickup === "object" ? (row.pickup as PickupState) : null,
    matchRadiusKm: typeof row.matchRadiusKm === "number" ? row.matchRadiusKm : null,
    matchNote: typeof row.matchNote === "string" ? row.matchNote : null,
    lat:
      typeof row.lat === "number" && Number.isFinite(row.lat) && Math.abs(row.lat) <= 90
        ? row.lat
        : undefined,
    lng:
      typeof row.lng === "number" && Number.isFinite(row.lng) && Math.abs(row.lng) <= 180
        ? row.lng
        : undefined,
    pickupAssignment: normalisePickupAssignment(row.pickupAssignment),
    media: normaliseMedia(row.media),
    // Jobs paid before the 80/20 split: treat the old full amount as the advance.
    payment:
      row.payment?.status === "Paid" && (row.payment.advanceAmount ?? null) === null
        ? { ...emptyPayment(), ...row.payment, advanceAmount: row.payment.amount ?? null }
        : { ...emptyPayment(), ...(row.payment ?? {}) },
  };
}

function readAll(): WorkshopEnquiry[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as WorkshopEnquiry[])
    .filter((row) => row && typeof row.id === "string" && typeof row.trackingId === "string")
    .map(normaliseEnquiry);
}

function toEnquiryRow(enquiry: WorkshopEnquiry) {
  return {
    id: enquiry.id,
    customer_name: enquiry.customerName,
    mobile: enquiry.mobile,
    vehicle_category: enquiry.category,
    vehicle_model: enquiry.vehicle,
    reg_no: enquiry.vehicleNumber,
    trade: enquiry.department,
    service_type: enquiry.serviceType,
    problem: enquiry.issue,
    photos: enquiry.media?.photos ?? [],
    voice_note: enquiry.media?.voiceNote ?? null,
    city: enquiry.city ?? "",
    pincode: enquiry.pincode ?? "",
    lat: typeof enquiry.lat === "number" ? enquiry.lat : null,
    lng: typeof enquiry.lng === "number" ? enquiry.lng : null,
    status: enquiry.status,
    assigned_workshop_id: enquiry.partnerId,
    accepted_at: enquiry.assignment?.acceptedAt ?? null,
    estimate: enquiry.checklist ?? null,
    otp_state: {
      handover: enquiry.handover,
      approval: enquiry.approval,
      delivery: enquiry.delivery,
    },
    payment_state: enquiry.payment,
    tracking_status: enquiry.tracking?.status ?? null,
    data: enquiry,
    created_at: enquiry.createdAt,
    updated_at: enquiry.updatedAt,
  };
}

/** Push changed enquiry rows into public.workshop_enquiries (best-effort). */
async function pushEnquiryRows(rows: WorkshopEnquiry[]): Promise<void> {
  if (!supabaseConfigured || typeof window === "undefined" || rows.length === 0) return;
  const client = supabaseClient();
  if (!client) return;
  try {
    // The table grant is for signed-in users only (anon insert is revoked).
    await startCloudSync();
    const { error } = await client
      .from("workshop_enquiries")
      .upsert(rows.map(toEnquiryRow), { onConflict: "id" });
    if (error) {
      console.error("[workshop-enquiries] sync failed:", describeSupabaseError(error));
    }
  } catch (error) {
    console.error("[workshop-enquiries] sync threw:", error);
  }
}

/**
 * Pull enquiries from public.workshop_enquiries into the local cache.
 *
 * RLS decides what a browser sees: a customer gets their own enquiries, a
 * workshop gets enquiries assigned to it (plus unclaimed broadcast offers),
 * and a staff session gets everything. Newest local/remote copy wins per id.
 */
export async function loadWorkshopEnquiries(): Promise<WorkshopEnquiry[]> {
  if (!supabaseConfigured || typeof window === "undefined") return allWorkshopEnquiries();
  try {
    await startCloudSync();
  } catch {
    /* keep going with whatever session exists */
  }

  let rows: unknown[] | null = null;
  let staffReady = false;
  const staff = staffClient();
  if (staff) {
    try {
      const { data } = await staff.auth.getSession();
      staffReady = Boolean(data.session);
    } catch {
      staffReady = false;
    }
  }

  if (staffReady && staff) {
    const { data, error } = await staff
      .from("workshop_enquiries")
      .select("data,updated_at")
      .order("updated_at", { ascending: false })
      .limit(1000);
    if (error) console.warn("[workshop-enquiries] staff read failed:", describeSupabaseError(error));
    else rows = (data ?? []).map((row) => (row as { data?: unknown }).data);
  } else {
    const client = supabaseClient();
    if (client) {
      const { data, error } = await client
        .from("workshop_enquiries")
        .select("data,updated_at")
        .order("updated_at", { ascending: false })
        .limit(1000);
      if (error) console.warn("[workshop-enquiries] read failed:", describeSupabaseError(error));
      else rows = (data ?? []).map((row) => (row as { data?: unknown }).data);
    }
  }

  if (rows) {
    const local = readAll();
    const byId = new Map<string, WorkshopEnquiry>(local.map((row) => [row.id, row]));
    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const candidate = raw as WorkshopEnquiry;
      if (typeof candidate.id !== "string" || typeof candidate.trackingId !== "string") continue;
      const norm = normaliseEnquiry(candidate);
      const existing = byId.get(norm.id);
      if (!existing || norm.updatedAt >= existing.updatedAt) byId.set(norm.id, norm);
    }
    replicaCache(KEY, [...byId.values()]);
  }
  return allWorkshopEnquiries();
}

function writeAll(rows: WorkshopEnquiry[]): EnquiryResult {
  const previous = new Map(readAll().map((row) => [row.id, row]));
  if (!replicaWrite(KEY, rows)) {
    return { ok: false, error: "Storage is full or blocked, so the change was not saved." };
  }
  const changed = rows.filter((row) => {
    const before = previous.get(row.id);
    return !before || JSON.stringify(before) !== JSON.stringify(row);
  });
  void pushEnquiryRows(changed);
  return { ok: true };
}

function replaceEnquiry(rows: WorkshopEnquiry[], next: WorkshopEnquiry): EnquiryResult {
  return writeAll(rows.map((row) => (row.id === next.id ? next : row)));
}

/** Every enquiry on this device: the TAT leaderboard and admin views need all of them. */
export const allWorkshopEnquiries = (): WorkshopEnquiry[] => {
  sweepLeadRouting();
  return readAll().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
};

/**
 * Jobs this workshop owns, plus the one new lead currently offered to it by
 * the automatic router. Other workshops never see a lead offered elsewhere.
 */
export const workshopEnquiries = (partnerId: string): WorkshopEnquiry[] => {
  sweepLeadRouting();
  return readAll()
    .filter((row) => {
      // Own jobs, plus every enquiry broadcast to this workshop (including ones
      // another workshop accepted first, so the card can say it is taken).
      if (row.partnerId === partnerId) return true;
      if (row.routing?.offeredTo.includes(partnerId)) return true;
      if (row.partnerId === null && row.status === "New" && !row.routing) return true;
      return false;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
};

export const findEnquiryByTracking = (
  trackingId: string,
  mobile?: string,
): WorkshopEnquiry | null => {
  sweepLeadRouting();
  const wanted = trackingId.trim().toUpperCase();
  return (
    readAll().find(
      (row) =>
        row.trackingId.toUpperCase() === wanted &&
        (mobile === undefined || row.mobile.replace(/\s+/g, "") === mobile.replace(/\s+/g, "")),
    ) ?? null
  );
};

export const getEnquiry = (id: string): WorkshopEnquiry | null =>
  readAll().find((row) => row.id === id) ?? null;

/* ------------------------------------------------------- auto routing */

/**
 * Pick the next workshop for a lead. Only workshops that match ALL criteria
 * (approved, skill, level, vehicle category) are in the list, best level
 * first. The booked workshop is preferred first when it is eligible. A
 * workshop that is already in `declinedBy` is never offered the lead again.
 */
type RoutingJob = {
  serviceType: string;
  category: string;
  department?: string | null | undefined;
  fuel?: string | null | undefined;
  city?: string | null | undefined;
  pincode?: string | null | undefined;
  lat?: number | null | undefined;
  lng?: number | null | undefined;
  nearbyOptIn?: boolean | null | undefined;
};

/**
 * Limit eligible workshops by customer location: same city first. Only when the
 * city has no eligible workshop AND the customer opted in do we consider
 * workshops within 20 km. Beyond 20 km is never used.
 */
function locationScopedWorkshops(
  eligible: ReturnType<typeof eligibleWorkshopsForJob>,
  job: RoutingJob,
) {
  const jobCity = (job.city ?? "").trim();
  if (!jobCity) return eligible;
  const same = eligible.filter((profile) => sameCity(profile.city, jobCity));
  if (same.length > 0) return same;
  if (!job.nearbyOptIn) return [];
  return eligible
    .map((profile) => ({
      profile,
      distance: distanceFromPrefs(
        { city: profile.city, pincode: profile.pincode },
        { city: jobCity, pincode: job.pincode ?? "" },
      ),
    }))
    .filter(
      (entry) =>
        entry.distance !== null && entry.distance > 0 && entry.distance <= MAX_NEARBY_KM,
    )
    .sort(
      (a, b) =>
        (a.distance ?? 0) - (b.distance ?? 0) || b.profile.level - a.profile.level,
    )
    .map((entry) => entry.profile);
}

/** Capacity limit (Part 3): parking capacity = max active enquiries. */
export function workshopCapacity(partnerId: string): number {
  const profile = workshopProfile(partnerId);
  const capacity = Math.round(Number(profile?.parkingCapacity ?? 0));
  return capacity > 0 ? capacity : 1;
}

/** Active jobs count until the workshop marks the work completed. */
export function activeEnquiryCount(rows: WorkshopEnquiry[], partnerId: string): number {
  return rows.filter(
    (row) =>
      row.partnerId === partnerId &&
      !row.workCompletedAt &&
      row.status !== "Delivered" &&
      row.status !== "Completed" &&
      row.status !== "Cancelled" &&
      row.status !== "Rejected",
  ).length;
}

export function workshopCapacityState(partnerId: string): {
  active: number;
  capacity: number;
  full: boolean;
} {
  const active = activeEnquiryCount(readAll(), partnerId);
  const capacity = workshopCapacity(partnerId);
  return { active, capacity, full: active >= capacity };
}

/** Approximate road distance in km from customer GPS/pincode to a workshop. */
function workshopDistanceKm(
  job: { city?: string | null | undefined; pincode?: string | null | undefined; lat?: number | null | undefined; lng?: number | null | undefined },
  profile: { city: string; pincode: string; lat?: number | null | undefined; lng?: number | null | undefined },
): number | null {
  return geoDistanceKm(job, profile);
}

/**
 * Rapido-style broadcast: every workshop matching vehicle category + trade +
 * city radius + duty ON + free capacity receives the enquiry at the same time.
 * Within 5 km first; if none, expand to 10 km with a note; otherwise none.
 */
function broadcastTargets(
  job: RoutingJob,
  rows: WorkshopEnquiry[],
  excluded: Set<string>,
  preferPartnerId?: string | null,
): { targets: ReturnType<typeof eligibleWorkshopsForJob>; radiusKm: number | null; radiusNote: string | null } {
  const eligible = eligibleWorkshopsForJob({
    serviceType: job.serviceType,
    category: job.category,
    department: job.department ?? null,
    fuel: job.fuel ?? null,
  })
    .filter((profile) => isWorkshopDutyOn(profile))
    .filter((profile) => !excluded.has(profile.partnerId))
    .filter(
      (profile) => activeEnquiryCount(rows, profile.partnerId) < workshopCapacity(profile.partnerId),
    );

  const preferred = preferPartnerId
    ? (eligible.find((profile) => profile.partnerId === preferPartnerId) ?? null)
    : null;
  const jobCity = (job.city ?? "").trim();
  let chosen = eligible;
  let radiusKm: number | null = null;
  let radiusNote: string | null = null;

  if (jobCity) {
    const withDistance = eligible.map((profile) => ({
      profile,
      distance: workshopDistanceKm(job, profile),
    }));
    const sortNear = (
      a: { profile: { level: number }; distance: number | null },
      b: { profile: { level: number }; distance: number | null },
    ) => (a.distance ?? 999) - (b.distance ?? 999) || b.profile.level - a.profile.level;
    const within5 = withDistance
      .filter((entry) => entry.distance !== null && entry.distance <= 5)
      .sort(sortNear);
    if (within5.length > 0) {
      chosen = within5.map((entry) => entry.profile);
      radiusKm = 5;
    } else {
      const within10 = withDistance
        .filter((entry) => entry.distance !== null && entry.distance <= 10)
        .sort(sortNear);
      if (within10.length > 0) {
        chosen = within10.map((entry) => entry.profile);
        radiusKm = 10;
        radiusNote = "No workshop within 5 km — expanded search to 10 km.";
      } else {
        chosen = [];
        radiusKm = null;
        radiusNote = "No workshop available nearby.";
      }
    }
  }

  if (preferred && !chosen.some((profile) => profile.partnerId === preferred.partnerId)) {
    chosen = [preferred, ...chosen];
    radiusKm = radiusKm ?? 5;
    radiusNote = null;
  } else if (preferred) {
    chosen = [preferred, ...chosen.filter((p) => p.partnerId !== preferred.partnerId)];
  }

  return { targets: chosen, radiusKm, radiusNote };
}

function routeLead(
  job: RoutingJob,
  now: number,
  previous: LeadRouting | null,
  declinePartnerId?: string | null,
  preferPartnerId?: string | null,
): LeadRouting {
  const rows = readAll();
  const declined = new Set(previous?.declinedBy ?? []);
  if (declinePartnerId) declined.add(declinePartnerId);
  const { targets, radiusKm, radiusNote } = broadcastTargets(
    job,
    rows,
    declined,
    preferPartnerId,
  );
  const offeredTo = targets.map((profile) => profile.partnerId);
  return {
    currentPartnerId: null,
    currentWorkshopName: null,
    offeredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + LEAD_OFFER_MS).toISOString(),
    offeredTo,
    declinedBy: [...declined],
    exhausted: offeredTo.length === 0,
    radiusKm,
    radiusNote,
  };
}

/**
 * Move every waiting lead forward: route new legacy leads, and move any lead
 * whose 15-minute accept timer has expired to the next eligible workshop.
 * Called on every workshop/enquiry read and on a one-second dashboard tick.
 */
export function sweepLeadRouting(now = Date.now()): boolean {
  const rows = readAll();
  let changed = false;
  const next = rows.map((row) => {
    if (row.partnerId !== null || row.status !== "New") return row;
    const routingJob: RoutingJob = {
      serviceType: row.serviceType,
      category: row.category,
      department: row.department ?? null,
      fuel: row.fuel ?? null,
      city: row.city ?? null,
      pincode: row.pincode ?? null,
      nearbyOptIn: row.nearbyOptIn ?? false,
    };
    const routing = row.routing;
    if (!routing) {
      changed = true;
      const nextRouting = routeLead(routingJob, now, null);
      return {
        ...row,
        routing: nextRouting,
        matchRadiusKm: nextRouting.radiusKm ?? null,
        matchNote: nextRouting.radiusNote ?? null,
      };
    }
    // Legacy sequential offer → convert to the broadcast window at once.
    if (routing.currentPartnerId) {
      changed = true;
      const nextRouting = routeLead(routingJob, now, routing, routing.currentPartnerId);
      return {
        ...row,
        routing: nextRouting,
        matchRadiusKm: nextRouting.radiusKm ?? null,
        matchNote: nextRouting.radiusNote ?? null,
      };
    }
    // 15-minute "first accept wins" window: no sequential fallback.
    if (!routing.exhausted && routing.expiresAt && Date.parse(routing.expiresAt) <= now) {
      changed = true;
      return {
        ...row,
        routing: {
          ...routing,
          exhausted: true,
          currentPartnerId: null,
          currentWorkshopName: null,
          offeredAt: null,
          expiresAt: null,
        },
      };
    }
    return row;
  });
  if (!changed) return false;
  writeAll(next);
  return true;
}

/** Milliseconds left on the 15-minute accept timer, never negative. */
export function leadOfferRemainingMs(
  enquiry: Pick<WorkshopEnquiry, "routing">,
  now = Date.now(),
): number {
  const expires = enquiry.routing?.expiresAt ? Date.parse(enquiry.routing.expiresAt) : NaN;
  return Number.isFinite(expires) ? Math.max(0, expires - now) : 0;
}

/** "14:59" style countdown label. */
export function formatOfferCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** True while this workshop holds an open offer in the 15-minute window. */
export function isEnquiryOfferedTo(
  enquiry: Pick<WorkshopEnquiry, "status" | "partnerId" | "routing">,
  partnerId: string,
  nowMs = Date.now(),
): boolean {
  if (enquiry.status !== "New" || enquiry.partnerId !== null) return false;
  const routing = enquiry.routing;
  if (!routing || routing.exhausted) return false;
  if (!routing.offeredTo.includes(partnerId)) return false;
  if (routing.declinedBy.includes(partnerId)) return false;
  if (routing.expiresAt && Date.parse(routing.expiresAt) <= nowMs) return false;
  return true;
}

/** A workshop may accept only an open broadcast offer, before expiry. */
function offerError(
  enquiry: WorkshopEnquiry,
  partnerId: string,
  nowMs: number,
): string | null {
  if (enquiry.partnerId !== null) {
    return enquiry.partnerId === partnerId
      ? null
      : "Enquiry already taken by another workshop.";
  }
  if (enquiry.status !== "New") return "This enquiry is no longer open.";
  const routing = enquiry.routing;
  if (!routing) return "This job is not offered to this workshop.";
  if (routing.expiresAt && Date.parse(routing.expiresAt) <= nowMs) {
    sweepLeadRouting(nowMs);
    return "The 15-minute accept window has expired. No workshop accepted this job.";
  }
  if (routing.declinedBy.includes(partnerId)) return "You rejected this enquiry.";
  if (!routing.offeredTo.includes(partnerId)) {
    return routing.exhausted
      ? "No workshop available nearby. Try again or change city."
      : "This job is not offered to this workshop.";
  }
  if (routing.exhausted) {
    return "No workshop available nearby. Try again or change city.";
  }
  const profile = workshopProfile(partnerId);
  if (profile && !isWorkshopDutyOn(profile)) {
    return "You are currently OFF duty. Turn ON to receive enquiries.";
  }
  const capacity = workshopCapacity(partnerId);
  const active = activeEnquiryCount(readAll(), partnerId);
  if (active >= capacity) {
    return `Capacity full (${active} / ${capacity} active enquiries). Mark a job Work Completed to receive new enquiries.`;
  }
  return null;
}

/* --------------------------------------------------------------- create */

export type NewEnquiryInput = {
  customerName: string;
  mobile: string;
  category: string;
  department: WorkshopDepartmentId;
  serviceType: string;
  vehicleNumber: string;
  vehicle: string;
  brand: string;
  model: string;
  year: string;
  fuel: string;
  issue: string;
  aiDiagnosisId?: string | undefined;
  aiDetectedIssue?: string | undefined;
  aiCostLow?: number | undefined;
  aiCostHigh?: number | undefined;
  location: string;
  lat?: number | undefined;
  lng?: number | undefined;
  city?: string | undefined;
  pincode?: string | undefined;
  nearbyOptIn?: boolean | undefined;
  preferredDate: string;
  preferredTime: string;
  photoCount: number;
  /** Photos and voice note attached at booking (Part 5). */
  photos?: { id: string; name: string; type: string; dataUrl: string }[] | undefined;
  voiceNote?: { name: string; type: string; dataUrl: string; durationSec: number } | null | undefined;
  chassisNumber?: string | undefined;
  /** Add-ons picked from the admin Service Master on the booking form. */
  selectedAddOns?: string[] | undefined;
  /** Estimated total shown on the booking form (₹). */
  quotedTotal?: number | undefined;
  /** Booking started from a workshop profile is pre-assigned to that workshop. */
  partnerId?: string | undefined;
  workshopName?: string | undefined;
  workshopMobile?: string | undefined;
};

const mobileOk = (value: string) => /^[0-9+ ]{10,15}$/.test(value.trim());

function newEnquiryId(existing: WorkshopEnquiry[]): string {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const id = `MW-ENQ-${Math.floor(Math.random() * 90000) + 10000}`;
    if (!existing.some((row) => row.id === id)) return id;
  }
  return `MW-ENQ-${String(Date.now()).slice(-5)}`;
}

export function createWorkshopEnquiry(input: NewEnquiryInput): CreateEnquiryResult {
  const name = input.customerName.trim();
  const mobile = input.mobile.trim();
  if (name.length < 2) return { ok: false, error: "Enter the customer name." };
  if (!mobileOk(mobile)) return { ok: false, error: "Enter a valid mobile number." };
  if (!isWorkshopDepartment(input.department)) {
    return { ok: false, error: "Choose a workshop department." };
  }

  const rows = readAll();
  const now = new Date().toISOString();
  const enquiry: WorkshopEnquiry = {
    id: newEnquiryId(rows),
    trackingId: newTrackingId(),
    // Automatic routing: the lead is offered to the booked workshop first when
    // it is eligible, otherwise to the best matching approved workshop. The
    // lead stays unclaimed until a workshop accepts it.
    partnerId: null,
    workshopName: null,
    workshopMobile: null,
    customerName: name,
    mobile,
    category: input.category,
    department: input.department,
    serviceType: input.serviceType,
    vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
    chassisNumber: (input.chassisNumber ?? "").trim().toUpperCase().slice(0, 30),
    selectedAddOns: input.selectedAddOns ?? [],
    quotedTotal: input.quotedTotal ?? null,
    vehicle: input.vehicle.trim(),
    brand: input.brand,
    model: input.model,
    year: input.year,
    fuel: input.fuel,
    issue: input.issue.trim(),
    aiDiagnosisId: input.aiDiagnosisId,
    aiDetectedIssue: input.aiDetectedIssue,
    aiCostLow: input.aiCostLow,
    aiCostHigh: input.aiCostHigh,
    location: input.location.trim(),
    lat:
      typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : undefined,
    lng:
      typeof input.lng === "number" && Number.isFinite(input.lng) ? input.lng : undefined,
    city: (input.city ?? "").trim(),
    pincode: (input.pincode ?? "").trim(),
    nearbyOptIn: Boolean(input.nearbyOptIn),
    preferredDate: input.preferredDate,
    preferredTime: input.preferredTime,
    photoCount: Math.max(0, Math.round(input.photoCount)),
    status: "New",
    routing: null,
    assignment: null,
    pickupAssignment: null,
    media: normaliseMedia(
      input.photos?.length || input.voiceNote
        ? { photos: input.photos ?? [], voiceNote: input.voiceNote ?? null }
        : null,
    ),
    vehicleReceivedAt: null,
    handover: emptyHandover(),
    checklist: {
      repairItems: [],
      replaceItems: [],
      discount: 0,
      notes: "",
      sentAt: null,
      sentVersion: 0,
    },
    approval: emptyApproval(),
    payment: emptyPayment(),
    delivery: emptyDelivery(),
    extraParts: [],
    discountRequest: null,
    timeline: [{ status: "New", at: now }],
    createdAt: now,
    updatedAt: now,
  };
  enquiry.routing = routeLead(
    enquiry,
    Date.parse(now),
    null,
    null,
    input.partnerId ?? null,
  );
  enquiry.matchRadiusKm = enquiry.routing.radiusKm ?? null;
  enquiry.matchNote = enquiry.routing.radiusNote ?? null;

  const saved = writeAll([enquiry, ...rows]);
  if (!saved.ok) {
    return { ok: false, error: "The enquiry could not be saved. Please try again." };
  }
  // Register the booking mobile on the server so workshop OTPs can only be
  // issued for the customer's number. The OTP request also ensures this binding.
  if (typeof window !== "undefined") {
    void import("@/lib/otp-client")
      .then(({ registerWorkshopBooking }) =>
        registerWorkshopBooking(enquiry.id, enquiry.trackingId, enquiry.mobile),
      )
      .catch(() => undefined);
    // Tell every workshop that received this lead about the new enquiry.
    const recipients = new Set<string>(enquiry.routing?.offeredTo ?? []);
    if (input.partnerId) recipients.add(input.partnerId);
    for (const partnerId of recipients) {
      const partner = findPartner(partnerId);
      void pushPartnerNewEnquiry({
        partnerId,
        customerName: enquiry.customerName,
        service: enquiry.serviceType || "Workshop service",
        enquiryId: enquiry.id,
        email: partner?.email,
        mobile: partner?.mobile,
      });
    }
  }
  return { ok: true, enquiry };
}

/* --------------------------------------------------------------- accept */

export function acceptEnquiry({
  partnerId,
  workshopName,
  workshopMobile,
  enquiryId,
  mode,
  employeeId,
  note,
}: {
  partnerId: string;
  workshopName: string;
  workshopMobile: string;
  enquiryId: string;
  mode: AssignmentMode;
  employeeId?: string | undefined;
  note?: string | undefined;
}): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry) return { ok: false, error: "That enquiry could not be found." };
  // Race condition: the first accept wins. Only when two workshops accept in
  // the same second does Trust Score decide the winner (higher score wins).
  if (enquiry.partnerId && enquiry.partnerId !== partnerId) {
    const acceptedAt = enquiry.assignment?.acceptedAt;
    const nowMs = Date.now();
    const sameSecond =
      typeof acceptedAt === "string" &&
      Math.floor(Date.parse(acceptedAt) / 1000) === Math.floor(nowMs / 1000);
    if (!sameSecond) {
      return { ok: false, error: "Enquiry already taken by another workshop." };
    }
    if (workshopTrust(partnerId).score <= workshopTrust(enquiry.partnerId).score) {
      return { ok: false, error: "Enquiry already taken by another workshop." };
    }
  }
  const routingProblem = offerError(enquiry, partnerId, Date.now());
  if (routingProblem) return { ok: false, error: routingProblem };
  if (mode !== "pickup" && mode !== "visit") {
    return { ok: false, error: "Choose pickup or workshop visit." };
  }

  const employee = employeeId
    ? (WORKSHOP_TEAM.find((item) => item.id === employeeId) ?? null)
    : null;
  if (mode === "pickup" && !employee) {
    return { ok: false, error: "Choose the employee who will pick up the vehicle." };
  }

  const now = new Date().toISOString();
  const changedStatus = enquiry.status !== "Accepted";
  const next: WorkshopEnquiry = {
    ...enquiry,
    partnerId,
    workshopName,
    workshopMobile,
    status: "Accepted",
    routing: enquiry.routing
      ? {
          ...enquiry.routing,
          currentPartnerId: null,
          currentWorkshopName: null,
          offeredAt: null,
          expiresAt: null,
        }
      : null,
    assignment: {
      mode,
      employeeId: employee?.id ?? null,
      employeeName: employee?.name ?? null,
      employeeMobile: employee?.mobile ?? null,
      note: (note ?? "").trim().slice(0, 300),
      acceptedAt: now,
    },
    updatedAt: now,
    timeline: changedStatus
      ? [...enquiry.timeline, { status: "Accepted", at: now }]
      : enquiry.timeline,
  };
  const saved = replaceEnquiry(rows, next);
  if (saved.ok) {
    void pushCustomerBookingAccepted({
      mobile: next.mobile,
      trackingId: next.trackingId,
      enquiryId: next.id,
    });
  }
  return saved;
}

/* ------------------------------------------- accept / reject a routed lead */

/**
 * "Accept Job" on a routed New Request. One click locks the job to this
 * workshop; the pickup / visit choice can still be set later on the job card.
 */
export function acceptRoutedJob({
  partnerId,
  workshopName,
  workshopMobile,
  enquiryId,
}: {
  partnerId: string;
  workshopName: string;
  workshopMobile: string;
  enquiryId: string;
}): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry) return { ok: false, error: "That enquiry could not be found." };
  if (enquiry.partnerId && enquiry.partnerId !== partnerId) {
    const acceptedAt = enquiry.assignment?.acceptedAt;
    const nowMs = Date.now();
    const sameSecond =
      typeof acceptedAt === "string" &&
      Math.floor(Date.parse(acceptedAt) / 1000) === Math.floor(nowMs / 1000);
    if (!sameSecond || workshopTrust(partnerId).score <= workshopTrust(enquiry.partnerId).score) {
      return { ok: false, error: "Enquiry already taken by another workshop." };
    }
  }
  if (enquiry.status !== "New") {
    return enquiry.partnerId === partnerId
      ? { ok: true }
      : { ok: false, error: "Enquiry already taken by another workshop." };
  }
  const problem = offerError(enquiry, partnerId, Date.now());
  if (problem) return { ok: false, error: problem };

  const now = new Date().toISOString();
  const next: WorkshopEnquiry = {
    ...enquiry,
    partnerId,
    workshopName,
    workshopMobile,
    status: "Accepted",
    routing: enquiry.routing
      ? {
          ...enquiry.routing,
          currentPartnerId: null,
          currentWorkshopName: null,
          offeredAt: null,
          expiresAt: null,
        }
      : null,
    assignment: {
      mode: "visit",
      employeeId: null,
      employeeName: null,
      employeeMobile: null,
      note: "Accepted from New Request.",
      acceptedAt: now,
    },
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Accepted", at: now }],
  };
  const saved = replaceEnquiry(rows, next);
  if (saved.ok) {
    void pushCustomerBookingAccepted({
      mobile: next.mobile,
      trackingId: next.trackingId,
      enquiryId: next.id,
    });
  }
  return saved;
}

/**
 * "Reject (Busy)": the lead moves to the next eligible workshop at once and
 * gets a fresh 15-minute timer there.
 */
export function rejectRoutedEnquiry(partnerId: string, enquiryId: string): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry) return { ok: false, error: "That enquiry could not be found." };
  if (enquiry.status !== "New" || enquiry.partnerId !== null) {
    return { ok: false, error: "This job is no longer waiting for your reply." };
  }
  const routing = enquiry.routing;
  if (!routing || !routing.offeredTo.includes(partnerId)) {
    return { ok: false, error: "This job is not offered to this workshop." };
  }
  const now = new Date().toISOString();
  const offeredTo = routing.offeredTo.filter((id) => id !== partnerId);
  const declinedBy = Array.from(new Set([...routing.declinedBy, partnerId]));
  return replaceEnquiry(rows, {
    ...enquiry,
    routing: {
      ...routing,
      offeredTo,
      declinedBy,
      exhausted: routing.exhausted || offeredTo.length === 0,
    },
    updatedAt: now,
  });
}

/* ------------------------------------- parts 3, 6, 7, 8 — new actions */

/** Workshop marks the work completed. Frees capacity and starts the pickup deadline. */
export function markWorkCompleted(partnerId: string, enquiryId: string): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.workCompletedAt) {
    return { ok: false, error: "The work is already marked as completed." };
  }
  if (
    enquiry.payment.status !== "Paid" &&
    enquiry.status !== "Ready for Delivery" &&
    enquiry.status !== "Delivered" &&
    enquiry.status !== "Completed"
  ) {
    return {
      ok: false,
      error: "Mark the work completed only after the 80% advance is paid and the vehicle is received.",
    };
  }
  const settings = getWorkshopSettings();
  const now = new Date();
  const at = now.toISOString();
  const deadlineAt = new Date(now.getTime() + settings.pickupHours * 3_600_000).toISOString();
  const graceEndsAt = new Date(
    now.getTime() + (settings.pickupHours + settings.graceHours) * 3_600_000,
  ).toISOString();
  const pickup: PickupState = {
    workCompletedAt: at,
    deadlineAt,
    graceEndsAt,
    pickupHours: settings.pickupHours,
    graceHours: settings.graceHours,
    penaltyPerDay: settings.penaltyPerDay,
    pickedUpAt: null,
    penaltyDays: 0,
    penaltyCharged: 0,
    penaltyWaived: false,
    penaltyWaivedAt: null,
  };
  const saved = replaceEnquiry(rows, {
    ...enquiry,
    workCompletedAt: at,
    pickup,
    updatedAt: at,
  });
  if (saved.ok) {
    // Part 6: remember the last service date for the auto service reminder.
    recordServiceDone(
      {
        mobile: enquiry.mobile,
        customerName: enquiry.customerName,
        vehicleNumber: enquiry.vehicleNumber,
        vehicle: enquiry.vehicle,
        serviceType: enquiry.serviceType,
        partnerId: enquiry.partnerId,
        workshopName: enquiry.workshopName,
      },
      at,
    );
    void recordVehicleService(enquiry, at);
  }
  return saved;
}

export type PickupPenaltyState = {
  active: boolean;
  phase: "ready" | "grace" | "penalty" | null;
  notice: string | null;
  penaltyDays: number;
  penaltyAmount: number;
  waived: boolean;
  deadlineAt: string | null;
  graceEndsAt: string | null;
  penaltyPerDay: number;
};

/** Live state of the pickup deadline and late pickup penalty (Part 8). */
export function pickupPenaltyState(
  enquiry: Pick<WorkshopEnquiry, "pickup">,
  now = Date.now(),
): PickupPenaltyState {
  const pickup = enquiry.pickup;
  if (!pickup) {
    return {
      active: false,
      phase: null,
      notice: null,
      penaltyDays: 0,
      penaltyAmount: 0,
      waived: false,
      deadlineAt: null,
      graceEndsAt: null,
      penaltyPerDay: 0,
    };
  }
  const waived = Boolean(pickup.penaltyWaived);
  const graceEnds = Date.parse(pickup.graceEndsAt);
  if (pickup.pickedUpAt) {
    return {
      active: false,
      phase: null,
      notice: null,
      penaltyDays: pickup.penaltyDays,
      penaltyAmount: waived ? 0 : Math.max(0, Math.round(pickup.penaltyCharged)),
      waived,
      deadlineAt: pickup.deadlineAt,
      graceEndsAt: pickup.graceEndsAt,
      penaltyPerDay: pickup.penaltyPerDay,
    };
  }
  const graceActive = Number.isFinite(graceEnds) && now > graceEnds;
  if (graceActive) {
    const penaltyDays = Math.max(1, Math.ceil((now - graceEnds) / 86_400_000));
    return {
      active: true,
      phase: "penalty",
      notice: `Your vehicle is pending pickup. If not collected today, a penalty of ₹${pickup.penaltyPerDay} per day will apply.`,
      penaltyDays,
      penaltyAmount: waived ? 0 : penaltyDays * pickup.penaltyPerDay,
      waived,
      deadlineAt: pickup.deadlineAt,
      graceEndsAt: pickup.graceEndsAt,
      penaltyPerDay: pickup.penaltyPerDay,
    };
  }
  const deadlinePassed = Number.isFinite(Date.parse(pickup.deadlineAt)) && now > Date.parse(pickup.deadlineAt);
  return {
    active: true,
    phase: deadlinePassed ? "grace" : "ready",
    notice: `Your vehicle is ready. Please pick up within ${pickup.pickupHours} hours.`,
    penaltyDays: 0,
    penaltyAmount: 0,
    waived,
    deadlineAt: pickup.deadlineAt,
    graceEndsAt: pickup.graceEndsAt,
    penaltyPerDay: pickup.penaltyPerDay,
  };
}

/** Award points / waive the late pickup penalty. */
export function waivePickupPenalty(enquiryId: string): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry) return { ok: false, error: "That enquiry could not be found." };
  if (!enquiry.pickup) return { ok: false, error: "This job has no pickup deadline yet." };
  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    pickup: { ...enquiry.pickup, penaltyWaived: true, penaltyWaivedAt: now },
    updatedAt: now,
  });
}

/** Update the live tracking status (Customer Coming / Workshop Picking Up / Vehicle Received). */
export function setEnquiryTrackingStatus(input: {
  enquiryId: string;
  status: TrackingStatus;
  by: "customer" | "workshop";
  partnerId?: string;
  mobile?: string;
}): EnquiryResult {
  if (!TRACKING_STATUSES.includes(input.status)) {
    return { ok: false, error: "Choose a valid tracking status." };
  }
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === input.enquiryId);
  if (!enquiry) return { ok: false, error: "That enquiry could not be found." };
  if (!enquiry.partnerId) {
    return { ok: false, error: "The workshop has not accepted this enquiry yet." };
  }
  if (input.by === "workshop" && enquiry.partnerId !== input.partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (
    input.by === "customer" &&
    enquiry.mobile.replace(/\s+/g, "") !== (input.mobile ?? "").replace(/\s+/g, "")
  ) {
    return { ok: false, error: "This booking could not be found." };
  }
  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    tracking: { status: input.status, updatedAt: now, updatedBy: input.by },
    vehicleReceivedAt:
      input.status === "Vehicle Received" ? (enquiry.vehicleReceivedAt ?? now) : enquiry.vehicleReceivedAt,
    updatedAt: now,
  });
}

function customerEnquiryRows(enquiryId: string, mobile: string) {
  const rows = readAll();
  const enquiry = rows.find(
    (row) =>
      row.id === enquiryId &&
      row.mobile.replace(/\s+/g, "") === mobile.replace(/\s+/g, ""),
  );
  if (!enquiry) return { rows, enquiry: null as WorkshopEnquiry | null };
  return { rows, enquiry };
}

/** Customer cancels the enquiry (allowed while not yet in progress). */
export function cancelEnquiryByCustomer(enquiryId: string, mobile: string): EnquiryResult {
  const { rows, enquiry } = customerEnquiryRows(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This booking could not be found." };
  if (enquiry.status !== "New" && enquiry.status !== "Accepted") {
    return {
      ok: false,
      error: "This job is already in progress and cannot be cancelled online. Call the workshop instead.",
    };
  }
  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "Cancelled",
    partnerId: enquiry.partnerId,
    routing: enquiry.routing
      ? { ...enquiry.routing, exhausted: true, currentPartnerId: null, currentWorkshopName: null }
      : null,
    tracking: { status: null, updatedAt: now, updatedBy: null },
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Cancelled", at: now }],
  });
}

/** Customer asks for another set of workshops; previous ones are excluded. */
export function changeEnquiryWorkshop(enquiryId: string, mobile: string): EnquiryResult {
  const { rows, enquiry } = customerEnquiryRows(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This booking could not be found." };
  if (enquiry.status !== "New" && enquiry.status !== "Accepted") {
    return {
      ok: false,
      error: "The job is already in progress. Change workshop is available only before work starts.",
    };
  }
  const now = Date.now();
  const previous = enquiry.routing;
  const excluded = new Set<string>([
    ...(previous?.declinedBy ?? []),
    ...(previous?.offeredTo ?? []),
    ...(enquiry.partnerId ? [enquiry.partnerId] : []),
  ]);
  const routing = broadcastTargets(
    enquiry,
    rows,
    excluded,
    null,
  );
  const nextRouting: LeadRouting = {
    currentPartnerId: null,
    currentWorkshopName: null,
    offeredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + LEAD_OFFER_MS).toISOString(),
    offeredTo: routing.targets.map((profile) => profile.partnerId),
    declinedBy: Array.from(excluded),
    exhausted: routing.targets.length === 0,
    radiusKm: routing.radiusKm,
    radiusNote: routing.radiusNote,
  };
  const at = new Date(now).toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "New",
    partnerId: null,
    workshopName: null,
    workshopMobile: null,
    assignment: null,
    pickupAssignment: null,
    routing: nextRouting,
    matchRadiusKm: nextRouting.radiusKm ?? null,
    matchNote: nextRouting.radiusNote ?? null,
    tracking: { status: null, updatedAt: null, updatedBy: null },
    updatedAt: at,
    timeline: [...enquiry.timeline, { status: "New", at }],
  });
}

/* ----------------------------------------------------- vehicle received */

export function markVehicleReceived(partnerId: string, enquiryId: string): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Accepted") {
    return { ok: false, error: "Accept the enquiry before receiving the vehicle." };
  }
  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "Vehicle Received",
    vehicleReceivedAt: now,
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Vehicle Received", at: now }],
  });
}

/* ------------------------------------------- pickup assignment + tracking */

/** Travel time the live pickup map assumes from workshop to customer. */
export const PICKUP_TRAVEL_MS = 15 * 60 * 1000;

/**
 * Rapido-style pickup assign after a job is accepted.
 * "self" = main khud jaunga (workshop owner goes), "employee" = an employee
 * from the workshop team, chosen from the dropdown. Stored on the booking.
 */
export function assignPickup({
  partnerId,
  enquiryId,
  mode,
  employeeId,
  selfName,
  selfMobile,
}: {
  partnerId: string;
  enquiryId: string;
  mode: "self" | "employee";
  employeeId?: string | undefined;
  selfName?: string | undefined;
  selfMobile?: string | undefined;
}): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status === "Cancelled" || enquiry.status === "Rejected") {
    return { ok: false, error: "This job is closed, so a pickup cannot be assigned." };
  }
  if (mode !== "self" && mode !== "employee") {
    return { ok: false, error: "Choose who will pick up the vehicle." };
  }
  let employeeName = (selfName ?? enquiry.workshopName ?? "Workshop owner").trim();
  let employeeMobile = (selfMobile ?? enquiry.workshopMobile ?? "").trim();
  let pickedId: string | null = null;
  if (mode === "employee") {
    const member = employeeId
      ? (workshopEmployees(partnerId).find((item) => item.id === employeeId) ??
        WORKSHOP_TEAM.find((item) => item.id === employeeId))
      : null;
    if (!member) return { ok: false, error: "Choose the employee who will pick up the vehicle." };
    employeeName = member.name;
    employeeMobile = member.mobile;
    pickedId = member.id;
  }
  const now = new Date().toISOString();
  const previous = enquiry.pickupAssignment;
  if (previous && previous.mode === mode && previous.employeeId === pickedId && !previous.arrivedAt) {
    return { ok: true };
  }
  const pickupAssignment: PickupAssignment = {
    mode,
    employeeId: pickedId,
    employeeName,
    employeeMobile,
    assignedAt: now,
    arrivedAt: previous?.arrivedAt ?? null,
    arrivedLat: previous?.arrivedLat ?? null,
    arrivedLng: previous?.arrivedLng ?? null,
  };
  return replaceEnquiry(rows, {
    ...enquiry,
    pickupAssignment,
    tracking:
      enquiry.tracking?.status === "Vehicle Received"
        ? enquiry.tracking
        : { status: "Workshop Picking Up", updatedAt: now, updatedBy: "workshop" },
    updatedAt: now,
  });
}

export const PICKUP_ARRIVED_NOTICE = "Aapka pickup aagaya hai.";

/** The pickup person taps Arrived on the swipe button. */
export function markPickupArrived(
  partnerId: string,
  enquiryId: string,
  coords?: { lat?: number; lng?: number },
): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (!enquiry.pickupAssignment) {
    return { ok: false, error: "Assign a pickup person before marking arrival." };
  }
  if (enquiry.pickupAssignment.arrivedAt) return { ok: true };
  const now = new Date().toISOString();
  const customer = enquiryCoords(enquiry);
  const lat =
    typeof coords?.lat === "number" && Number.isFinite(coords.lat)
      ? coords.lat
      : (customer?.lat ?? null);
  const lng =
    typeof coords?.lng === "number" && Number.isFinite(coords.lng)
      ? coords.lng
      : (customer?.lng ?? null);
  return replaceEnquiry(rows, {
    ...enquiry,
    pickupAssignment: {
      ...enquiry.pickupAssignment,
      arrivedAt: now,
      arrivedLat: lat,
      arrivedLng: lng,
    },
    tracking:
      enquiry.tracking?.status === "Vehicle Received"
        ? enquiry.tracking
        : { status: "Workshop Picking Up", updatedAt: now, updatedBy: "workshop" },
    updatedAt: now,
  });
}

export type PickupLiveState = {
  /** Pickup person's current map point. */
  lat: number;
  lng: number;
  customerLat: number;
  customerLng: number;
  /** Straight-line km still to go. */
  remainingKm: number;
  arrived: boolean;
  progress: number;
  etaMinutes: number;
};

/**
 * Live position of the pickup person between the workshop and the customer.
 * Before arrival the position moves along the line over 15 minutes, so the
 * customer sees "Workshop aa raha hai — X km door" counting down. Once the
 * pickup person taps Arrived the position is the customer's own point.
 */
export function pickupLiveState(
  enquiry: WorkshopsEnquiryLike,
  now = Date.now(),
): PickupLiveState | null {
  const assignment = normalisePickupAssignment(enquiry.pickupAssignment);
  if (!assignment) return null;
  const customer = enquiryCoords(enquiry);
  if (!customer) return null;
  const shop = profileCoords(
    enquiry.partnerId ? (workshopProfile(enquiry.partnerId) ?? {}) : {},
  ) ?? customer;
  const arrived = Boolean(assignment.arrivedAt);
  const started = Date.parse(assignment.assignedAt);
  const progress = arrived
    ? 1
    : Math.min(1, Math.max(0, Number.isFinite(started) ? (now - started) / PICKUP_TRAVEL_MS : 0));
  const lat = arrived ? customer.lat : shop.lat + (customer.lat - shop.lat) * progress;
  const lng = arrived ? customer.lng : shop.lng + (customer.lng - shop.lng) * progress;
  const remainingKm = arrived ? 0 : Math.round(haversineKm({ lat, lng }, customer) * 10) / 10;
  return {
    lat,
    lng,
    customerLat: customer.lat,
    customerLng: customer.lng,
    remainingKm,
    arrived,
    progress,
    etaMinutes: arrived ? 0 : Math.max(1, Math.ceil((1 - progress) * 15)),
  };
}

type WorkshopsEnquiryLike = Pick<
  WorkshopEnquiry,
  "lat" | "lng" | "city" | "pincode" | "partnerId" | "pickupAssignment"
>;

/* ------------------------------------------------------- handover OTP */

/**
 * Step 1: "Take Vehicle". The server issues a fresh 4-digit handover code to
 * the customer. The vehicle is not locked until the workshop enters it.
 */
export async function requestHandoverOtp(
  partnerId: string,
  enquiryId: string,
): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Accepted") {
    return {
      ok: false,
      error:
        enquiry.handover.lockedAt || enquiry.handover.otpVerifiedAt
          ? "The vehicle is already locked for this job."
          : "Accept the enquiry before taking the vehicle.",
    };
  }

  const { registerWorkshopBooking, requestWorkshopOtp } = await import("@/lib/otp-client");
  const registered = await registerWorkshopBooking(enquiry.id, enquiry.trackingId, enquiry.mobile);
  if (!registered.ok) return { ok: false, error: registered.error };
  const issued = await requestWorkshopOtp(enquiry.id, "handover", enquiry.mobile);
  if (!issued.ok) return { ok: false, error: issued.error };

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    handover: {
      ...emptyHandover(),
      ...enquiry.handover,
      otpCode: issued.previewCode ?? OTP_SENT_MARKER,
      otpSentAt: now,
    },
    updatedAt: now,
  });
}

/** Step 1: the workshop enters the customer's code. The vehicle is locked. */
export async function verifyHandoverOtp(
  partnerId: string,
  enquiryId: string,
  otp: string,
): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Accepted") {
    return { ok: false, error: "This job is not waiting for a handover OTP." };
  }
  if (!enquiry.handover.otpSentAt) {
    return { ok: false, error: "Take the vehicle first, so the customer gets the OTP." };
  }

  const { confirmWorkshopOtp } = await import("@/lib/otp-client");
  const checked = await confirmWorkshopOtp(enquiry.id, "handover", otp);
  if (!checked.ok) return { ok: false, error: checked.error };

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "Vehicle Received",
    vehicleReceivedAt: now,
    handover: {
      ...enquiry.handover,
      otpVerifiedAt: now,
      lockedAt: now,
    },
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Vehicle Received", at: now }],
  });
}

/** Chassis number is optional and stays editable on the job card. */
export function setChassisNumber(
  partnerId: string,
  enquiryId: string,
  chassisNumber: string,
): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  return replaceEnquiry(rows, {
    ...enquiry,
    chassisNumber: chassisNumber.trim().toUpperCase().slice(0, 30),
    updatedAt: new Date().toISOString(),
  });
}

/** Inspection notes added by the workshop during the job. */
export function setInspectionNotes(
  partnerId: string,
  enquiryId: string,
  notes: string,
): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  return replaceEnquiry(rows, {
    ...enquiry,
    inspectionNotes: notes.trim().slice(0, 1000),
    updatedAt: new Date().toISOString(),
  });
}

/** Odometer reading recorded during the job. */
export function setOdometer(
  partnerId: string,
  enquiryId: string,
  km: number,
): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (!Number.isFinite(km) || km < 0) {
    return { ok: false, error: "Enter a valid odometer reading." };
  }
  return replaceEnquiry(rows, {
    ...enquiry,
    odometerKm: Math.round(km),
    updatedAt: new Date().toISOString(),
  });
}

/** Labour charges recorded during the job. */
export function setLabourCharges(
  partnerId: string,
  enquiryId: string,
  amount: number,
): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: "Enter a valid labour charge." };
  }
  return replaceEnquiry(rows, {
    ...enquiry,
    labourCharges: Math.round(amount),
    updatedAt: new Date().toISOString(),
  });
}

function editableEnquiry(
  partnerId: string,
  enquiryId: string,
): { rows: WorkshopEnquiry[]; enquiry: WorkshopEnquiry } | { error: string } {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Vehicle Received" && enquiry.status !== "Estimate Sent") {
    return { error: "Receive the vehicle before building the checklist." };
  }
  if (enquiry.approval.approvedAt || enquiry.approval.rejectedAt) {
    return {
      error:
        "The customer has already responded, so this estimate is locked. It can no longer be edited.",
    };
  }
  return { rows, enquiry };
}

const lineId = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/* -------------------------------------------------------- repair items */

export function addRepairItem(
  partnerId: string,
  enquiryId: string,
  input: { name: string; qty: number; cost: number },
): EnquiryResult {
  const state = editableEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };

  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: "Enter the repair item." };
  if (!Number.isFinite(input.qty) || input.qty < 1) {
    return { ok: false, error: "Quantity must be at least 1." };
  }
  if (!Number.isFinite(input.cost) || input.cost < 0) {
    return { ok: false, error: "Enter a valid labour cost." };
  }

  const line: EnquiryLine = {
    id: lineId("repair"),
    name,
    qty: Math.round(input.qty),
    cost: Math.round(input.cost),
  };
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist: {
      ...state.enquiry.checklist,
      repairItems: [...state.enquiry.checklist.repairItems, line],
    },
    updatedAt: new Date().toISOString(),
  });
}

/* ------------------------------------------------------- replace items */

export function addReplaceItem(
  partnerId: string,
  enquiryId: string,
  input: { partId: string; qty: number },
): EnquiryResult {
  const state = editableEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };

  const part = MW_AUTO_PARTS.find((item) => item.id === input.partId);
  if (!part) return { ok: false, error: "Choose a part from MW Auto Parts." };
  if (!Number.isFinite(input.qty) || input.qty < 1) {
    return { ok: false, error: "Quantity must be at least 1." };
  }

  const line: EnquiryLine = {
    id: lineId("replace"),
    name: part.name,
    qty: Math.round(input.qty),
    cost: part.price,
    partId: part.id,
  };
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist: {
      ...state.enquiry.checklist,
      replaceItems: [...state.enquiry.checklist.replaceItems, line],
    },
    updatedAt: new Date().toISOString(),
  });
}

export function removeEnquiryLine(
  partnerId: string,
  enquiryId: string,
  kind: "repair" | "replace",
  lineItemId: string,
): EnquiryResult {
  const state = editableEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  const checklist =
    kind === "repair"
      ? {
          ...state.enquiry.checklist,
          repairItems: state.enquiry.checklist.repairItems.filter((item) => item.id !== lineItemId),
        }
      : {
          ...state.enquiry.checklist,
          replaceItems: state.enquiry.checklist.replaceItems.filter(
            (item) => item.id !== lineItemId,
          ),
        };
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * "Repaired" action: save the labour + material cost and the proof media for
 * one part. The repair price replaces the old price on the final bill, so the
 * grand total counts it once.
 */
export function markLineRepaired(
  partnerId: string,
  enquiryId: string,
  kind: "repair" | "replace",
  lineItemId: string,
  input: {
    labour: number;
    material?: number;
    beforePhoto?: string | null;
    afterPhoto?: string | null;
    video?: string | null;
    videoName?: string;
  },
): EnquiryResult {
  const state = ownedEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  if (
    state.enquiry.status !== "Vehicle Received" &&
    state.enquiry.status !== "Estimate Sent" &&
    state.enquiry.status !== "Paid" &&
    state.enquiry.status !== "Ready for Delivery"
  ) {
    return { ok: false, error: "The job is closed, so repair charges cannot be changed." };
  }
  const lines =
    kind === "repair"
      ? state.enquiry.checklist.repairItems
      : state.enquiry.checklist.replaceItems;
  const line = lines.find((item) => item.id === lineItemId);
  if (!line) return { ok: false, error: "That part could not be found on this job." };

  if (!Number.isFinite(input.labour) || input.labour < 0) {
    return { ok: false, error: "Enter a valid repair labour cost." };
  }
  const material = input.material ?? 0;
  if (!Number.isFinite(material) || material < 0) {
    return { ok: false, error: "Enter a valid material cost, or leave it blank." };
  }
  const labour = Math.round(input.labour);
  const materialCost = Math.round(material);
  if (labour + materialCost < 1) {
    return { ok: false, error: "Enter the repair labour cost or the material cost." };
  }

  const now = new Date().toISOString();
  const repair: LineRepair = {
    status: "Repaired",
    labour,
    material: materialCost,
    beforePhoto:
      input.beforePhoto !== undefined ? input.beforePhoto : (line.repair?.beforePhoto ?? null),
    afterPhoto:
      input.afterPhoto !== undefined ? input.afterPhoto : (line.repair?.afterPhoto ?? null),
    video: input.video !== undefined ? input.video : (line.repair?.video ?? null),
    videoName: input.videoName ?? line.repair?.videoName ?? "",
    repairedAt: line.repair?.repairedAt ?? now,
  };
  // A part is either repaired or replaced, never both, so the bill counts it once.
  const nextLine: EnquiryLine = { ...line, repair, replacement: null };
  const checklist =
    kind === "repair"
      ? {
          ...state.enquiry.checklist,
          repairItems: state.enquiry.checklist.repairItems.map((item) =>
            item.id === lineItemId ? nextLine : item,
          ),
        }
      : {
          ...state.enquiry.checklist,
          replaceItems: state.enquiry.checklist.replaceItems.map((item) =>
            item.id === lineItemId ? nextLine : item,
          ),
        };

  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist,
    updatedAt: now,
  });
}

/**
 * "Replaced" action: save the part type and the proof photos for one part.
 * Both photos are required, and a used part stays marked as used on the bill.
 */
export function markLineReplaced(
  partnerId: string,
  enquiryId: string,
  kind: "repair" | "replace",
  lineItemId: string,
  input: {
    type: ReplacementType;
    beforePhoto?: string | null;
    afterPhoto?: string | null;
    note?: string;
  },
): EnquiryResult {
  const state = ownedEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  if (
    state.enquiry.status !== "Vehicle Received" &&
    state.enquiry.status !== "Estimate Sent" &&
    state.enquiry.status !== "Paid" &&
    state.enquiry.status !== "Ready for Delivery"
  ) {
    return { ok: false, error: "The job is closed, so replacement proof cannot be changed." };
  }
  const lines =
    kind === "repair"
      ? state.enquiry.checklist.repairItems
      : state.enquiry.checklist.replaceItems;
  const line = lines.find((item) => item.id === lineItemId);
  if (!line) return { ok: false, error: "That part could not be found on this job." };

  if (input.type !== "New" && input.type !== "Used") {
    return { ok: false, error: "Choose New or Used for the replacement type." };
  }
  const beforePhoto = (input.beforePhoto ?? "").trim();
  if (!beforePhoto) {
    return { ok: false, error: "Add the before photo of the old part. It is required." };
  }
  const afterPhoto = (input.afterPhoto ?? "").trim();
  if (!afterPhoto) {
    return { ok: false, error: "Add the after photo of the installed part. It is required." };
  }

  const now = new Date().toISOString();
  const replacement: LineReplacement = {
    status: "Replaced",
    type: input.type,
    beforePhoto,
    afterPhoto,
    note: (input.note ?? "").trim().slice(0, 300),
    replacedAt: line.replacement?.replacedAt ?? now,
  };
  // Replacement proof replaces a repair on the same line, so nothing is billed twice.
  const nextLine: EnquiryLine = { ...line, replacement, repair: null };
  const checklist =
    kind === "repair"
      ? {
          ...state.enquiry.checklist,
          repairItems: state.enquiry.checklist.repairItems.map((item) =>
            item.id === lineItemId ? nextLine : item,
          ),
        }
      : {
          ...state.enquiry.checklist,
          replaceItems: state.enquiry.checklist.replaceItems.map((item) =>
            item.id === lineItemId ? nextLine : item,
          ),
        };

  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist,
    updatedAt: now,
  });
}

/* ------------------------------------------------------------- totals */

/** Repair labour for one line: the saved repair cost wins over the old price. */
export const lineLabour = (item: EnquiryLine) =>
  item.repair ? Math.max(0, Math.round(item.repair.labour)) : item.qty * item.cost;

/** Material or spare used on one repaired line. */
export const lineMaterial = (item: EnquiryLine) =>
  item.repair ? Math.max(0, Math.round(item.repair.material)) : 0;

/** Full value of a line: repair labour + material once it is repaired. */
export const lineTotal = (item: EnquiryLine) => lineLabour(item) + lineMaterial(item);

/** Engine work gets a short video too, as the customer asked to see it. */
export const isEnginePart = (enquiry: WorkshopEnquiry, item: EnquiryLine) =>
  enquiry.department === "mechanical" || /engine|motor|silencer|exhaust|turbo/i.test(item.name);

export function estimateTotals(enquiry: WorkshopEnquiry) {
  const labour = enquiry.checklist.repairItems.reduce((sum, item) => sum + lineLabour(item), 0);
  const material = enquiry.checklist.repairItems.reduce((sum, item) => sum + lineMaterial(item), 0);
  const replacements = enquiry.checklist.replaceItems.reduce((sum, item) => sum + lineTotal(item), 0);
  const parts = replacements + material;
  const discount = Math.min(Math.max(0, Math.round(enquiry.checklist.discount)), labour);
  return { labour, material, parts, discount, total: labour - discount + parts };
}

/* ------------------------------------------- extra parts & labour discount */

/**
 * The final bill adds approved extra parts to the last 20%. The discount is
 * taken from labour only, so the parts money never changes.
 */
export function finalBill(enquiry: WorkshopEnquiry) {
  const base = estimateTotals(enquiry);
  const approved = (enquiry.extraParts ?? []).filter((item) => item.status === "Approved");
  const extraPartsCost = approved.reduce((sum, item) => sum + Math.max(0, Math.round(item.cost)), 0);
  const extraLabour = approved.reduce((sum, item) => sum + Math.max(0, Math.round(item.labour)), 0);
  const originalLabour = base.labour + extraLabour;
  const request = enquiry.discountRequest?.status === "Accepted" ? enquiry.discountRequest : null;
  const discount = Math.min(
    originalLabour,
    Math.max(0, Math.round(request ? request.amount : base.discount)),
  );
  const newLabour = originalLabour - discount;
  const parts = base.parts;
  // Late pickup penalty (Part 8) joins the final bill after the grace period.
  const pickupPenalty = pickupPenaltyState(enquiry).penaltyAmount;
  const total = newLabour + parts + extraPartsCost + pickupPenalty;
  // Replaced parts go on the final bill with their New / Used type, and the
  // proof photos stay in the saved job record for future reference.
  const replaced = [
    ...enquiry.checklist.repairItems,
    ...enquiry.checklist.replaceItems,
  ]
    .filter((item) => item.replacement)
    .map((item) => ({
      id: item.id,
      name: item.name,
      qty: item.qty,
      type: item.replacement!.type,
      total: lineTotal(item),
      note: item.replacement!.note,
      beforePhoto: item.replacement!.beforePhoto,
      afterPhoto: item.replacement!.afterPhoto,
    }));
  return {
    originalLabour,
    baseLabour: base.labour,
    extraLabour,
    discount,
    discountSource: request ? ("customer" as const) : base.discount > 0 ? ("workshop" as const) : null,
    newLabour,
    parts,
    material: base.material,
    extraPartsCost,
    total,
    /** Final bill breakdown for display: Parts, Labour, Discounts, Total. */
    summary: { parts: parts + extraPartsCost, labour: originalLabour, discount, total, pickupPenalty },
    pendingExtraParts: (enquiry.extraParts ?? []).filter((item) => item.status === "Pending").length,
    pendingDiscount: enquiry.discountRequest?.status === "Pending",
    replaced,
  };
}

/** Rupees still to collect: the bill total minus the advance already paid. */
export function balanceDue(enquiry: WorkshopEnquiry): number {
  if (enquiry.payment.balanceStatus === "Paid" && enquiry.payment.balanceAmount !== null) {
    return Math.round(enquiry.payment.balanceAmount);
  }
  const total = finalBill(enquiry).total;
  if (enquiry.payment.advanceAmount !== null) {
    return Math.max(0, total - Math.round(enquiry.payment.advanceAmount));
  }
  return paymentSplit(total).balance;
}

/** Extra parts and discount asks are open only while the job is live. */
const liveJob = (enquiry: WorkshopEnquiry) =>
  enquiry.payment.status === "Paid" &&
  enquiry.payment.balanceStatus !== "Paid" &&
  (enquiry.status === "Paid" || enquiry.status === "Ready for Delivery");

const ownedEnquiry = (
  partnerId: string,
  enquiryId: string,
): { rows: WorkshopEnquiry[]; enquiry: WorkshopEnquiry } | { error: string } => {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { error: "That enquiry is not assigned to this workshop." };
  }
  return { rows, enquiry };
};

/** Step 5: the workshop asks for an extra part found during the repair. */
export function requestExtraPart(
  partnerId: string,
  enquiryId: string,
  input: { name: string; cost: number; labour: number; reason: string },
): EnquiryResult {
  const state = ownedEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  if (!liveJob(state.enquiry)) {
    return { ok: false, error: "Extra parts can be requested only after the 80% advance is paid." };
  }
  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: "Enter the part name." };
  if (!Number.isFinite(input.cost) || input.cost < 0) {
    return { ok: false, error: "Enter a valid part cost." };
  }
  if (!Number.isFinite(input.labour) || input.labour < 0) {
    return { ok: false, error: "Enter a valid labour charge." };
  }
  if (Math.round(input.cost) + Math.round(input.labour) < 1) {
    return { ok: false, error: "The part cost and labour cannot both be zero." };
  }
  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false, error: "Write why this extra part is needed." };

  const now = new Date().toISOString();
  const record: ExtraPartRequest = {
    id: lineId("extra"),
    name,
    cost: Math.round(input.cost),
    labour: Math.round(input.labour),
    reason: reason.slice(0, 300),
    status: "Pending",
    requestedAt: now,
    respondedAt: null,
    rejectionReason: "",
    explanation: "",
    reRequestCount: 0,
  };
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    extraParts: [...state.enquiry.extraParts, record],
    updatedAt: now,
  });
}

/** After a rejection the workshop can ask again with an explanation. */
export function reRequestExtraPart(
  partnerId: string,
  enquiryId: string,
  partId: string,
  explanation: string,
): EnquiryResult {
  const state = ownedEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  if (!liveJob(state.enquiry)) {
    return { ok: false, error: "This job is closed, so the rate can no longer be changed." };
  }
  const part = state.enquiry.extraParts.find((item) => item.id === partId);
  if (!part) return { ok: false, error: "That extra part could not be found." };
  if (part.status !== "Rejected") {
    return { ok: false, error: "Ask again only after the customer rejects the request." };
  }
  const why = explanation.trim();
  if (why.length < 5) {
    return { ok: false, error: "Write why this part is important before asking again." };
  }

  const now = new Date().toISOString();
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    extraParts: state.enquiry.extraParts.map((item) =>
      item.id === partId
        ? {
            ...item,
            status: "Pending" as const,
            explanation: why.slice(0, 300),
            requestedAt: now,
            respondedAt: null,
            reRequestCount: item.reRequestCount + 1,
          }
        : item,
    ),
    updatedAt: now,
  });
}

/** Customer answers an extra part request. Nothing is charged right now. */
export function respondExtraPart(
  enquiryId: string,
  mobile: string,
  partId: string,
  decision: "approve" | "reject",
  note?: string,
): EnquiryResult {
  const rows = readAll();
  const enquiry = customerEnquiry(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This booking could not be found." };
  if (enquiry.status === "Completed" || enquiry.status === "Cancelled") {
    return { ok: false, error: "This job is closed." };
  }
  const part = enquiry.extraParts.find((item) => item.id === partId);
  if (!part) return { ok: false, error: "That extra part could not be found." };
  if (part.status !== "Pending") {
    return { ok: false, error: "The workshop must ask again before you can answer." };
  }

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    extraParts: enquiry.extraParts.map((item) =>
      item.id === partId
        ? {
            ...item,
            status: decision === "approve" ? "Approved" : "Rejected",
            respondedAt: now,
            rejectionReason:
              decision === "reject"
                ? (note ?? "Customer rejected the extra part.").trim().slice(0, 300)
                : "",
          }
        : item,
    ),
    updatedAt: now,
  });
}

/** Customer asks for a discount on labour only, before the final payment. */
export function requestLabourDiscount(
  enquiryId: string,
  mobile: string,
  input: { mode: DiscountMode; value: number; note?: string },
): EnquiryResult {
  const rows = readAll();
  const enquiry = customerEnquiry(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This booking could not be found." };
  if (enquiry.payment.balanceStatus === "Paid") {
    return { ok: false, error: "The final bill is already paid." };
  }
  if (
    enquiry.status === "New" ||
    enquiry.status === "Accepted" ||
    enquiry.status === "Vehicle Received" ||
    enquiry.status === "Rejected" ||
    enquiry.status === "Cancelled"
  ) {
    return { ok: false, error: "You can ask for a discount after the workshop sends the estimate." };
  }
  if (enquiry.discountRequest?.status === "Pending") {
    return { ok: false, error: "Your discount request is already with the workshop." };
  }

  const labour = finalBill(enquiry).originalLabour;
  if (labour < 1) return { ok: false, error: "This job has no labour charges to discount." };
  if (input.mode !== "percent" && input.mode !== "fixed") {
    return { ok: false, error: "Choose percent or fixed rupees." };
  }
  if (!Number.isFinite(input.value) || input.value <= 0) {
    return { ok: false, error: "Enter the discount you want." };
  }
  if (input.mode === "percent" && input.value > 100) {
    return { ok: false, error: "A percentage discount cannot be more than 100%." };
  }
  const amount =
    input.mode === "percent"
      ? Math.round((labour * input.value) / 100)
      : Math.round(input.value);
  if (amount < 1) return { ok: false, error: "The discount is too small." };
  if (amount > labour) {
    return { ok: false, error: "The discount cannot be more than the labour charges." };
  }

  const now = new Date().toISOString();
  const request: DiscountRequest = {
    mode: input.mode,
    value: Math.round(input.value * 100) / 100,
    amount,
    note: (input.note ?? "").trim().slice(0, 300),
    requestedAt: now,
    status: "Pending",
    respondedAt: null,
    responseNote: "",
  };
  return replaceEnquiry(rows, { ...enquiry, discountRequest: request, updatedAt: now });
}

/** Workshop answers the labour-only discount ask. Parts stay untouched. */
export function respondLabourDiscount(
  partnerId: string,
  enquiryId: string,
  decision: "accept" | "reject",
  note?: string,
): EnquiryResult {
  const state = ownedEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  const request = state.enquiry.discountRequest;
  if (!request || request.status !== "Pending") {
    return { ok: false, error: "There is no discount request waiting for an answer." };
  }
  const now = new Date().toISOString();
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    discountRequest: {
      ...request,
      status: decision === "accept" ? "Accepted" : "Rejected",
      respondedAt: now,
      responseNote: (note ?? "").trim().slice(0, 300),
    },
    updatedAt: now,
  });
}

/* ------------------------------------------------------- discount/notes */

export function setEnquiryDiscount(
  partnerId: string,
  enquiryId: string,
  discount: number,
): EnquiryResult {
  const state = editableEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  if (!Number.isFinite(discount) || discount < 0) {
    return { ok: false, error: "Enter a valid discount." };
  }
  const { labour } = estimateTotals(state.enquiry);
  if (Math.round(discount) > labour) {
    return { ok: false, error: "The discount cannot be more than the labour total." };
  }
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist: { ...state.enquiry.checklist, discount: Math.round(discount) },
    updatedAt: new Date().toISOString(),
  });
}

export function setEnquiryNotes(
  partnerId: string,
  enquiryId: string,
  notes: string,
): EnquiryResult {
  const state = editableEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    checklist: {
      ...state.enquiry.checklist,
      notes: notes.trim().slice(0, 600),
    },
    updatedAt: new Date().toISOString(),
  });
}

/* --------------------------------------------------------- send estimate */

export function sendEstimate(partnerId: string, enquiryId: string): EnquiryResult {
  const state = editableEnquiry(partnerId, enquiryId);
  if ("error" in state) return { ok: false, error: state.error };
  if (
    state.enquiry.checklist.repairItems.length === 0 &&
    state.enquiry.checklist.replaceItems.length === 0
  ) {
    return { ok: false, error: "Add at least one repair or replacement item first." };
  }
  const totals = estimateTotals(state.enquiry);
  if (state.enquiry.checklist.discount > totals.labour) {
    return { ok: false, error: "The discount cannot be more than the labour total." };
  }

  const now = new Date().toISOString();
  return replaceEnquiry(state.rows, {
    ...state.enquiry,
    status: "Estimate Sent",
    checklist: {
      ...state.enquiry.checklist,
      sentAt: now,
      sentVersion: state.enquiry.checklist.sentVersion + 1,
    },
    approval: emptyApproval(),
    payment: emptyPayment(),
    delivery: emptyDelivery(),
    updatedAt: now,
    timeline: [...state.enquiry.timeline, { status: "Estimate Sent", at: now }],
  });
}

/* ------------------------------------------------------ customer approval */

function customerEnquiry(enquiryId: string, mobile: string): WorkshopEnquiry | null {
  return (
    readAll().find(
      (row) =>
        row.id === enquiryId &&
        row.mobile.replace(/\s+/g, "") === mobile.trim().replace(/\s+/g, ""),
    ) ?? null
  );
}

/**
 * Customer accepts the estimate. The server issues a random 4-digit approval
 * code (30-minute expiry, hashed on the server). With no SMS provider the
 * customer's own tracking page shows a preview of that code.
 */
export async function approveEnquiryEstimate(
  enquiryId: string,
  mobile: string,
): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = customerEnquiry(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This estimate could not be found for your booking." };
  if (enquiry.status !== "Estimate Sent") {
    return { ok: false, error: "This estimate is not waiting for your approval." };
  }

  const totals = estimateTotals(enquiry);
  if (totals.total < 1) {
    return { ok: false, error: "The workshop estimate has no payable amount." };
  }

  const { registerWorkshopBooking, requestWorkshopOtp } = await import("@/lib/otp-client");
  const registered = await registerWorkshopBooking(enquiry.id, enquiry.trackingId, enquiry.mobile);
  if (!registered.ok) return { ok: false, error: registered.error };
  const issued = await requestWorkshopOtp(enquiry.id, "approval", enquiry.mobile);
  if (!issued.ok) return { ok: false, error: issued.error };

  // Auto payment calculation: 80% advance is fixed at approval and a Razorpay
  // payment link is generated for it right away. A preview link is generated
  // on the development server when Razorpay keys are absent.
  const split = paymentSplit(totals.total);
  const { createPaymentLink } = await import("@/lib/razorpay-checkout");
  const advanceLink = await createPaymentLink({
    kind: "advance",
    amount: split.advance,
    referenceId: enquiry.id,
    trackingId: enquiry.trackingId,
    vehicleNumber: enquiry.vehicleNumber,
    description: `80% advance · ${enquiry.vehicleNumber}`,
    customer: { name: enquiry.customerName, mobile: enquiry.mobile, city: enquiry.location },
  });

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "Approved",
    approval: {
      ...emptyApproval(),
      approvedAt: now,
      otpCode: issued.previewCode ?? OTP_SENT_MARKER,
      otpSentAt: now,
      lockedTotal: totals.total,
    },
    payment: { ...emptyPayment(), advanceLink },
    delivery: emptyDelivery(),
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Approved", at: now }],
  });
}

/** Rejection is allowed until the workshop verifies the OTP and locks the job. */
export function rejectEnquiryEstimate(
  enquiryId: string,
  mobile: string,
  reason?: string | undefined,
): EnquiryResult {
  const rows = readAll();
  const enquiry = customerEnquiry(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This estimate could not be found for your booking." };
  if (enquiry.status !== "Estimate Sent" && enquiry.status !== "Approved") {
    return { ok: false, error: "This estimate can no longer be rejected online." };
  }

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "Rejected",
    approval: {
      ...emptyApproval(),
      rejectedAt: now,
      rejectionReason: (reason ?? "Customer rejected the estimate.").trim().slice(0, 300),
    },
    payment: emptyPayment(),
    delivery: emptyDelivery(),
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Rejected", at: now }],
  });
}

/* ---------------------------------------------------------- OTP + payment */

/** Workshop checks the OTP the customer shared, then the amount is locked. */
export async function verifyEnquiryOtp(
  partnerId: string,
  enquiryId: string,
  otp: string,
): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Approved" || !enquiry.approval.otpCode) {
    return { ok: false, error: "The customer has not approved this estimate yet." };
  }

  const { confirmWorkshopOtp } = await import("@/lib/otp-client");
  const checked = await confirmWorkshopOtp(enquiry.id, "approval", otp);
  if (!checked.ok) return { ok: false, error: checked.error };

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    status: "Estimate Locked",
    approval: {
      ...enquiry.approval,
      otpVerifiedAt: now,
      lockedTotal: enquiry.approval.lockedTotal ?? estimateTotals(enquiry).total,
    },
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Estimate Locked", at: now }],
  });
}

/**
 * Called only after Razorpay confirms the signature on the server.
 *
 * `advance` is the 80% payment that starts the job. `balance` is the last 20%,
 * paid after the completion OTP, and it closes the job.
 */
export function confirmEnquiryPayment(
  enquiryId: string,
  mobile: string,
  paid: {
    orderId: string;
    paymentId: string;
    amount: number;
    provider?: "Razorpay" | "Preview" | undefined;
  },
  kind: "advance" | "balance" = "advance",
): EnquiryResult {
  const rows = readAll();
  const enquiry = customerEnquiry(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This booking could not be found." };
  const now = new Date().toISOString();

  if (kind === "balance") {
    if (enquiry.payment.balanceStatus === "Paid") return { ok: true };
    if (enquiry.payment.status !== "Paid") {
      return { ok: false, error: "The 80% advance has not been paid for this job." };
    }
    if (
      enquiry.status !== "Delivered" &&
      enquiry.status !== "Completed" &&
      enquiry.status !== "Ready for Delivery"
    ) {
      return {
        ok: false,
        error: "The workshop must mark the vehicle Ready for Delivery before the final payment.",
      };
    }

    const bill = finalBill(enquiry);
    if (bill.pendingExtraParts > 0) {
      return {
        ok: false,
        error: "Answer the extra part request on this page before the final payment.",
      };
    }
    if (bill.pendingDiscount) {
      return {
        ok: false,
        error: "The workshop must answer your discount request before the final payment.",
      };
    }

    const expected =
      enquiry.payment.advanceAmount !== null
        ? Math.max(0, bill.total - Math.round(enquiry.payment.advanceAmount))
        : paymentSplit(bill.total).balance;
    if (Math.round(paid.amount) !== Math.round(expected)) {
      return {
        ok: false,
        error:
          "The paid amount does not match the remaining balance. Contact support with your payment ID.",
      };
    }

    // Paying at "Ready for Delivery" does not skip the handover OTP: the job
    // stays Ready until the workshop verifies the final OTP and delivers it.
    const readyOnly = enquiry.status === "Ready for Delivery";
    const saved = replaceEnquiry(rows, {
      ...enquiry,
      status: readyOnly ? "Ready for Delivery" : "Completed",
      payment: {
        ...enquiry.payment,
        balanceStatus: "Paid",
        balanceAmount: Math.round(expected),
        balancePaidAt: now,
        balanceLink: enquiry.payment.balanceLink
          ? { ...enquiry.payment.balanceLink, status: "Paid" }
          : null,
      },
      updatedAt: now,
      timeline: readyOnly
        ? enquiry.timeline
        : [...enquiry.timeline, { status: "Completed", at: now }],
    });
    if (saved.ok) {
      void pushCustomerPaymentConfirmed({
        mobile: enquiry.mobile,
        trackingId: enquiry.trackingId,
      });
    }
    return saved;
  }

  if (enquiry.status !== "Estimate Locked") {
    return { ok: false, error: "The workshop must verify the OTP before payment." };
  }
  const lockedTotal = enquiry.approval.lockedTotal ?? estimateTotals(enquiry).total;
  const split = paymentSplit(lockedTotal);
  if (Math.round(paid.amount) !== split.advance) {
    return {
      ok: false,
      error:
        "The paid amount does not match the 80% advance. Contact support with your payment ID.",
    };
  }

  const next: WorkshopEnquiry = {
    ...enquiry,
    status: "Paid",
    payment: {
      ...emptyPayment(),
      status: "Paid",
      provider: paid.provider ?? "Razorpay",
      orderId: paid.orderId,
      paymentId: paid.paymentId,
      amount: split.advance,
      paidAt: now,
      advanceAmount: split.advance,
      advancePaidAt: now,
      balanceAmount: split.balance,
      advanceLink: enquiry.payment.advanceLink
        ? { ...enquiry.payment.advanceLink, status: "Paid" }
        : null,
    },
    delivery: emptyDelivery(),
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Paid", at: now }],
  };
  const saved = replaceEnquiry(rows, next);
  if (!saved.ok) return saved;

  // Phase 4: a paid estimate with replacement parts immediately becomes a
  // fulfilment order in the Parts Portal. The helper is idempotent, so a
  // retried confirmation can never create a duplicate order.
  ensureWorkshopPartsOrder({
    id: next.id,
    workshopName: next.workshopName,
    workshopMobile: next.workshopMobile,
    vehicle: next.vehicle,
    vehicleNumber: next.vehicleNumber,
    location: next.location,
    parts: next.checklist.replaceItems.map((item) => ({
      name: item.name,
      qty: item.qty,
      cost: item.cost,
    })),
  });
  void pushCustomerPaymentConfirmed({
    mobile: next.mobile,
    trackingId: next.trackingId,
  });
  return saved;
}

/**
 * Confirm a payment made through a generated Razorpay payment link. The link
 * id identifies the booking and the instalment (advance or balance); the
 * caller only calls this after the server verified the link signature.
 */
export function confirmEnquiryLinkPayment(linkId: string, paymentId: string): EnquiryResult {
  const rows = readAll();
  const enquiry = rows.find(
    (row) =>
      row.payment.advanceLink?.id === linkId || row.payment.balanceLink?.id === linkId,
  );
  if (!enquiry) return { ok: false, error: "This payment link does not match any booking." };
  const isAdvance = enquiry.payment.advanceLink?.id === linkId;
  const link = isAdvance ? enquiry.payment.advanceLink! : enquiry.payment.balanceLink!;
  return confirmEnquiryPayment(
    enquiry.id,
    enquiry.mobile,
    { orderId: linkId, paymentId, amount: link.amount },
    isAdvance ? "advance" : "balance",
  );
}

/* --------------------------------------------------- phase 4 · delivery */

/**
 * The workshop can declare the work complete only after every replacement
 * part has arrived. The Parts Portal marks its auto order Delivered first; the
 * workshop reads that status and the courier tracking ID from the same order.
 */
export async function markReadyForDelivery(
  partnerId: string,
  enquiryId: string,
): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Paid") {
    return { ok: false, error: "The vehicle must be paid and received before delivery." };
  }

  if (enquiry.checklist.replaceItems.length > 0) {
    const order = partsOrderForEnquiry(enquiry.id);
    if (!order) {
      return {
        ok: false,
        error: "The automatic MW Auto Parts order is missing. Ask the parts desk to re-check it.",
      };
    }
    if (order.status !== "Delivered") {
      const tracking = order.trackingId ? ` Tracking ID ${order.trackingId}.` : "";
      return {
        ok: false,
        error: `The parts order is still ${order.status}.${tracking} The parts shop must mark it Delivered first.`,
      };
    }
  }

  const now = new Date().toISOString();
  const ready: WorkshopEnquiry = {
    ...enquiry,
    status: "Ready for Delivery",
    delivery: { ...emptyDelivery(), ...enquiry.delivery, readyAt: now },
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Ready for Delivery", at: now }],
  };

  // Auto payment calculation: the final bill includes approved extra parts and
  // any accepted discount; the remaining 20% is the total minus the advance
  // already paid. A Razorpay payment link is generated for that balance.
  const bill = finalBill(ready);
  const advancePaid = enquiry.payment.advanceAmount ?? paymentSplit(bill.total).advance;
  const balance = Math.max(0, bill.total - Math.round(advancePaid));
  const { createPaymentLink } = await import("@/lib/razorpay-checkout");
  const balanceLink =
    balance > 0
      ? await createPaymentLink({
          kind: "balance",
          amount: balance,
          referenceId: ready.id,
          trackingId: ready.trackingId,
          vehicleNumber: ready.vehicleNumber,
          description: `20% final payment · ${ready.vehicleNumber}`,
          customer: { name: ready.customerName, mobile: ready.mobile, city: ready.location },
        })
      : null;

  const saved = replaceEnquiry(rows, {
    ...ready,
    payment: {
      ...enquiry.payment,
      balanceAmount: balance,
      balanceLink,
    },
  });
  if (saved.ok) {
    void pushCustomerVehicleReady({
      mobile: ready.mobile,
      trackingId: ready.trackingId,
    });
  }
  return saved;
}

/**
 * Customer confirms they inspected the vehicle. The server issues a random
 * 4-digit handover code (30-minute expiry); the workshop can only clear it by
 * asking the server to verify it.
 */
export async function shareFinalOtp(enquiryId: string, mobile: string): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = customerEnquiry(enquiryId, mobile);
  if (!enquiry) return { ok: false, error: "This booking could not be found." };
  if (enquiry.status !== "Ready for Delivery") {
    return { ok: false, error: "The workshop has not marked this vehicle ready for delivery yet." };
  }

  const { registerWorkshopBooking, requestWorkshopOtp } = await import("@/lib/otp-client");
  const registered = await registerWorkshopBooking(enquiry.id, enquiry.trackingId, enquiry.mobile);
  if (!registered.ok) return { ok: false, error: registered.error };
  const issued = await requestWorkshopOtp(enquiry.id, "final", enquiry.mobile);
  if (!issued.ok) return { ok: false, error: issued.error };

  const now = new Date().toISOString();
  return replaceEnquiry(rows, {
    ...enquiry,
    delivery: {
      ...emptyDelivery(),
      ...enquiry.delivery,
      finalOtpCode: issued.previewCode ?? OTP_SENT_MARKER,
      finalOtpSentAt: now,
    },
    updatedAt: now,
  });
}

/** Workshop verifies the customer's final handover OTP and closes the job. */
export async function verifyFinalOtp(
  partnerId: string,
  enquiryId: string,
  otp: string,
): Promise<EnquiryResult> {
  const rows = readAll();
  const enquiry = rows.find((row) => row.id === enquiryId);
  if (!enquiry || enquiry.partnerId !== partnerId) {
    return { ok: false, error: "That enquiry is not assigned to this workshop." };
  }
  if (enquiry.status !== "Ready for Delivery") {
    return { ok: false, error: "This job is not waiting for a final delivery OTP." };
  }
  if (!enquiry.delivery.finalOtpCode || !enquiry.delivery.finalOtpSentAt) {
    return { ok: false, error: "The customer has not shared the final OTP yet." };
  }

  const { confirmWorkshopOtp } = await import("@/lib/otp-client");
  const checked = await confirmWorkshopOtp(enquiry.id, "final", otp);
  if (!checked.ok) return { ok: false, error: checked.error };

  const now = new Date().toISOString();
  // Customer picks up the vehicle: freeze the late pickup penalty on the bill.
  const pickupNow = pickupPenaltyState(enquiry, Date.parse(now));
  const pickup = enquiry.pickup
    ? {
        ...enquiry.pickup,
        pickedUpAt: now,
        penaltyDays: pickupNow.penaltyDays,
        penaltyCharged: pickupNow.penaltyAmount,
      }
    : enquiry.pickup;
  const saved = replaceEnquiry(rows, {
    ...enquiry,
    status: "Delivered",
    pickup,
    delivery: {
      ...emptyDelivery(),
      ...enquiry.delivery,
      finalOtpVerifiedAt: now,
      deliveredAt: now,
    },
    updatedAt: now,
    timeline: [...enquiry.timeline, { status: "Delivered", at: now }],
  });
  if (saved.ok) {
    recordServiceDone(
      {
        mobile: enquiry.mobile,
        customerName: enquiry.customerName,
        vehicleNumber: enquiry.vehicleNumber,
        vehicle: enquiry.vehicle,
        serviceType: enquiry.serviceType,
        partnerId: enquiry.partnerId,
        workshopName: enquiry.workshopName,
      },
      now,
    );
    void recordVehicleService(enquiry, now);
  }
  return saved;
}
