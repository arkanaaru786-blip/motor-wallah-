/**
 * AI Mechanic — mock photo / video / audio diagnosis.
 *
 * There is no machine-learning model behind this feature yet: the "diagnosis"
 * is a deterministic rule set that reads the words in the customer's
 * description (brake, clutch, smoke, battery…) and returns a plausible repair
 * with a cost range, a workshop level and the skill needed. The record is then
 * saved exactly where a real model's answer would be saved, so the rest of the
 * app does not have to change when the model is wired in.
 *
 * Storage: the Supabase-backed `app_records` collection
 * (`mw_ai_diagnoses_v1`) plus a best-effort row in public.ai_diagnoses
 * (supabase/ai-diagnoses.sql) for reporting.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";
import type { BuyCategoryId } from "@/lib/buy-catalog";
import type { WorkshopDepartmentId } from "@/lib/workshop-enquiries";

const KEY = "mw_ai_diagnoses_v1";
const TABLE = "ai_diagnoses";

/* ------------------------------------------------------------------- types */

export type DiagnosisVehicleType =
  | "car"
  | "bike"
  | "three-wheeler"
  | "truck"
  | "bus"
  | "tractor";

/** Human label for every vehicle type, shared by the wizard and the admin list. */
export const VEHICLE_TYPE_LABEL: Record<DiagnosisVehicleType, string> = {
  car: "Car",
  bike: "Bike",
  "three-wheeler": "3-Wheeler",
  truck: "Truck",
  bus: "Bus",
  tractor: "Tractor",
};

export type DiagnosisMediaKind = "photo" | "video" | "audio";

export type DiagnosisMedia = {
  kind: DiagnosisMediaKind;
  name: string;
  type: string;
  size: number;
  /** Data URL for a small photo or clip; empty when it was too large to keep. */
  url: string;
};

export type DiagnosisSkill = "Mechanical" | "Electrical" | "Denting";

export type DiagnosisResult = {
  issue: string;
  costLow: number;
  costHigh: number;
  workshopLevel: 1 | 2 | 3;
  skill: DiagnosisSkill;
  summary: string;
  category: BuyCategoryId;
  department: WorkshopDepartmentId;
};

export type AiDiagnosis = {
  id: string;
  vehicleType: DiagnosisVehicleType;
  brand: string;
  model: string;
  issue: string;
  media: DiagnosisMedia[];
  result: DiagnosisResult;
  customerName: string;
  customerMobile: string;
  createdAt: string;
};

/* --------------------------------------------------------- media validation */

const MB = 1024 * 1024;

export type MediaRule = {
  /** Human label used in the error message. */
  label: string;
  maxMb: number;
  /** `accept` value for the file input. */
  accept: string;
  types: readonly string[];
};

export const MEDIA_RULES: Record<DiagnosisMediaKind, MediaRule> = {
  photo: {
    label: "photo",
    maxMb: 8,
    accept: "image/jpeg,image/png,image/webp,image/heic,image/avif,image/gif",
    types: ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif", "image/gif"],
  },
  video: {
    label: "video",
    maxMb: 40,
    accept: "video/mp4,video/webm,video/quicktime,video/x-matroska",
    types: ["video/mp4", "video/webm", "video/quicktime", "video/x-matroska", "video/3gpp"],
  },
  audio: {
    label: "audio",
    maxMb: 15,
    accept: "audio/webm,audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/m4a,audio/ogg,audio/aac",
    types: ["audio/webm", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/ogg", "audio/aac"],
  },
};

/** Extension fallback: some Android pickers hand over an empty MIME type. */
const EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  "3gp": "video/3gpp",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  aac: "audio/aac",
};

export function mediaTypeOf(file: File): string {
  const reported = (file.type || "").toLowerCase();
  if (reported) return reported;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[extension] ?? "";
}

/** Returns an error message, or null when the file may be used. */
export function validateMedia(kind: DiagnosisMediaKind, file: File): string | null {
  const rule = MEDIA_RULES[kind];
  const type = mediaTypeOf(file);
  if (!type) {
    return `This ${rule.label} file is not a supported format.`;
  }
  if (!rule.types.includes(type)) {
    return `This ${rule.label} file is not a supported format.`;
  }
  if (file.size > rule.maxMb * MB) {
    return `This ${rule.label} is larger than ${rule.maxMb} MB. Please choose a smaller file.`;
  }
  return null;
}

const KEEP_URL_LIMIT = 1.5 * MB;

export function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}

/* ---------------------------------------------------------- mock diagnosis */

type Rule = {
  test: RegExp;
  issue: string;
  skill: DiagnosisSkill;
  department: WorkshopDepartmentId;
  level: 1 | 2 | 3;
  range: { car: [number, number]; bike: [number, number] };
  summary: string;
  /** Rules that only apply to one vehicle type. */
  vehicles?: readonly DiagnosisVehicleType[];
};

const RULES: Rule[] = [
  {
    test: /brake|pad|braking|abs/i,
    issue: "Brake Pad / Disc Wear",
    skill: "Mechanical",
    department: "mechanical",
    level: 1,
    range: { car: [1800, 4200], bike: [700, 1900] },
    summary: "Worn brake pads with light disc scoring. Replace the pads and check fluid.",
  },
  {
    test: /clutch|gear|slipping|shift/i,
    issue: "Clutch Plate Wear",
    skill: "Mechanical",
    department: "mechanical",
    level: 2,
    range: { car: [4500, 9800], bike: [1400, 3600] },
    summary: "Clutch slip under load. Replace the clutch plate and release bearing.",
  },
  {
    test: /smoke|exhaust|burning oil|oil loss/i,
    issue: "Piston Ring / Oil Burning",
    skill: "Mechanical",
    department: "mechanical",
    level: 3,
    range: { car: [9000, 24000], bike: [3200, 8500] },
    summary: "Blue smoke points to oil passing the piston rings. A top-end overhaul is expected.",
  },
  {
    test: /overheat|radiator|coolant|temperature/i,
    issue: "Coolant Leak / Overheating",
    skill: "Mechanical",
    department: "mechanical",
    level: 3,
    range: { car: [3200, 12000], bike: [900, 2800] },
    summary: "Cooling circuit leak. Pressure-test the radiator, hoses and water pump.",
  },
  {
    test: /noise|rattle|sound|vibration|knock|chain/i,
    issue: "Bearing / Chain Noise",
    skill: "Mechanical",
    department: "mechanical",
    level: 2,
    range: { car: [2200, 6800], bike: [900, 2600] },
    summary: "Rhythmic noise from a worn bearing or slack drive chain. Inspect and replace.",
  },
  {
    test: /battery|start|self|alternator|charging|jump/i,
    issue: "Battery / Alternator Fault",
    skill: "Electrical",
    department: "electrical",
    level: 1,
    range: { car: [2600, 6800], bike: [1200, 3200] },
    summary: "Low charging voltage. Test the battery, alternator and earth straps.",
  },
  {
    test: /ac|cooling|air condition|blower|cabin/i,
    issue: "AC Cooling / Gas Leak",
    skill: "Electrical",
    department: "electrical",
    level: 2,
    range: { car: [2400, 8200], bike: [0, 0] },
    summary: "Weak cooling. Leak-test the circuit, refill gas and check the compressor clutch.",
    vehicles: ["car", "three-wheeler", "truck", "bus"],
  },
  {
    test: /light|wiring|horn|meter|indicator|fuse|short/i,
    issue: "Wiring / Light Fault",
    skill: "Electrical",
    department: "electrical",
    level: 1,
    range: { car: [900, 3800], bike: [400, 1600] },
    summary: "Open circuit in a light or accessory line. Trace the wiring and replace the fuse.",
  },
  {
    test: /engine|tuning|idle|pickup|power|misfire/i,
    issue: "Engine Tuning Required",
    skill: "Mechanical",
    department: "mechanical",
    level: 3,
    range: { car: [2400, 7800], bike: [800, 2700] },
    summary: "Rough idle and poor pickup. Clean the fuel system and re-tune the engine.",
  },
  {
    test: /dent|scratch|paint|bumper|rust|panel|crash|accident/i,
    issue: "Dent & Panel Damage",
    skill: "Denting",
    department: "denting",
    level: 1,
    range: { car: [2000, 9500], bike: [800, 3000] },
    summary: "Panel dent with paint loss. Pull the dent, fill and repaint the panel.",
  },
];

const FALLBACK: Rule = {
  test: /.^/,
  issue: "General Service & Inspection",
  skill: "Mechanical",
  department: "mechanical",
  level: 1,
  range: { car: [1500, 4500], bike: [600, 1800] },
  summary: "No clear fault pattern in the description. A full inspection will confirm the cause.",
};

/** Text that reaches the result card, so the mechanic knows what was reported. */
function describeMedia(media: DiagnosisMedia[]): string {
  const labels = media.map((item) =>
    item.kind === "photo" ? "photo" : item.kind === "video" ? "video" : "engine sound clip",
  );
  if (labels.length === 0) return "No media was attached.";
  return `Checked with ${labels.join(", ")}.`;
}

/* The rule ranges are written for a car and a bike. Larger vehicles scale the
   car range with these factors, rounded to the nearest ₹100. */
const VEHICLE_COST_FACTOR: Record<DiagnosisVehicleType, number> = {
  car: 1,
  bike: 1,
  "three-wheeler": 0.8,
  truck: 1.7,
  bus: 2,
  tractor: 1.1,
};

const VEHICLE_CATEGORY: Record<DiagnosisVehicleType, BuyCategoryId> = {
  car: "cars",
  bike: "bikes",
  "three-wheeler": "three-wheelers",
  truck: "trucks",
  bus: "buses",
  tractor: "tractors",
};

/**
 * Turn the wizard answers into a mock diagnosis.
 * Deterministic: the same words always give the same answer.
 */
export function diagnose(input: {
  vehicleType: DiagnosisVehicleType;
  issue: string;
  media: DiagnosisMedia[];
}): DiagnosisResult {
  const text = input.issue.trim();
  const rule =
    RULES.find(
      (item) =>
        item.test.test(text) && (!item.vehicles || item.vehicles.includes(input.vehicleType)),
    ) ?? FALLBACK;
  const base = input.vehicleType === "bike" ? rule.range.bike : rule.range.car;
  const factor = VEHICLE_COST_FACTOR[input.vehicleType];
  const scaled = (value: number) => Math.round((value * factor) / 100) * 100;
  return {
    issue: rule.issue,
    costLow: scaled(base[0]),
    costHigh: scaled(base[1]),
    workshopLevel: rule.level,
    skill: rule.skill,
    summary: `${rule.summary} ${describeMedia(input.media)}`.trim(),
    category: VEHICLE_CATEGORY[input.vehicleType],
    department: rule.department,
  };
}

/** Workshop link that opens the booking form with this job already chosen. */
export function workshopHref(result: DiagnosisResult): string {
  return `/services?view=form&cat=${result.category}&dept=${result.department}`;
}

/** Only names, types and sizes travel to the structured table — no base64. */
export function printableMedia(media: DiagnosisMedia[]) {
  return media.map((item) => ({
    kind: item.kind,
    name: item.name,
    type: item.type,
    size: item.size,
  }));
}

/* ------------------------------------------------------------------ storage */

export const AI_DIAGNOSES_KEY = KEY;

export function listDiagnoses(): AiDiagnosis[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is AiDiagnosis =>
      typeof item === "object" && item !== null && typeof (item as { id?: unknown }).id === "string",
  );
}

/** Best-effort structured row; the replica already holds the diagnosis. */
async function insertDiagnosisRow(record: AiDiagnosis): Promise<void> {
  const client = supabaseClient();
  if (!client || typeof window === "undefined") return;
  try {
    await client.from(TABLE).insert({
      vehicle_type: record.vehicleType,
      brand: record.brand,
      model: record.model,
      issue: record.issue,
      media: printableMedia(record.media),
      detected_issue: record.result.issue,
      cost_low: record.result.costLow,
      cost_high: record.result.costHigh,
      workshop_level: record.result.workshopLevel,
      required_skill: record.result.skill,
      customer_name: record.customerName || null,
      customer_mobile: record.customerMobile || null,
      created_at: record.createdAt,
    });
  } catch {
    /* the table may not be migrated yet — the replica still has the record */
  }
}

export function saveDiagnosis(input: {
  vehicleType: DiagnosisVehicleType;
  brand: string;
  model: string;
  issue: string;
  media: DiagnosisMedia[];
  result: DiagnosisResult;
  customerName?: string | undefined;
  customerMobile?: string | undefined;
}): AiDiagnosis {
  const record: AiDiagnosis = {
    id: `MW-AI-${Date.now().toString(36).toUpperCase()}`,
    vehicleType: input.vehicleType,
    brand: input.brand.trim(),
    model: input.model.trim(),
    issue: input.issue.trim(),
    media: input.media,
    result: input.result,
    customerName: (input.customerName ?? "").trim(),
    customerMobile: (input.customerMobile ?? "").trim(),
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      const previous = listDiagnoses();
      replicaWrite(KEY, [record, ...previous].slice(0, 200));
    } catch {
      /* storage unavailable — the result card is still shown */
    }
  }
  void insertDiagnosisRow(record);
  return record;
}

/** True when a data URL is worth keeping in the record (keeps storage small). */
export const keepMediaUrl = (file: File): boolean => file.size <= KEEP_URL_LIMIT;

export function inr(value: number): string {
  return `₹${value.toLocaleString("en-IN")}`;
}
