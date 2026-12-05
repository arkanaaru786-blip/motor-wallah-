/**
 * Preliminary, rules-based market estimate for the Value and Sell journeys.
 *
 * This is deliberately an INDICATIVE estimate: it never claims live market
 * data. When inputs are thin, the range widens and the confidence drops so
 * the customer is told plainly that the number is not a purchase offer.
 *
 * A bike and a car must never share a price base: a Bajaj Pulsar 150 with a
 * car-tier base was quoting ₹4–5 lakh, more than the bike costs brand new.
 * Every category therefore owns its own reference-price band, depreciation
 * rate, mileage expectation and rounding step.
 */

export type ValuationInput = {
  /** BUY category id ("cars", "bikes", "trucks"…) or its label ("SCV / Mini Trucks"). */
  category?: string | undefined;
  brand: string;
  model: string;
  variant?: string | undefined;
  year?: string | undefined;
  fuel?: string | undefined;
  transmission?: string | undefined;
  location?: string | undefined;
  currentKm?: string | undefined;
  ownership?: string | undefined;
  condition?: string | undefined;
  accidentHistory?: string | undefined;
  serviceHistory?: string | undefined;
  tyreCondition?: string | undefined;
  insuranceStatus?: string | undefined;
  hasInsuranceDoc?: boolean;
};

export type Valuation = {
  /** Lower bound in rupees. */
  low: number;
  /** Upper bound in rupees. */
  high: number;
  label: string;
  confidence: "Low" | "Moderate" | "Indicative";
  notes: string[];
};

type CategoryKey =
  "cars" | "bikes" | "three-wheelers" | "scv" | "trucks" | "buses" | "tractors" | "taxi";

type CategoryRule = {
  /** Reference ex-showroom price band for a NEW vehicle in this category (₹). */
  baseMin: number;
  baseMax: number;
  /** Typical distance covered per year, for the mileage adjustment (km). */
  kmPerYear: number;
  /** Annual depreciation as a fraction (0.12 = 12% a year). */
  yearlyDepreciation: number;
  /** Quoted amounts are rounded to this step (₹). */
  roundTo: number;
  /** Reference price when neither the model nor the brand is known (₹). */
  fallbackBase: number;
};

const CATEGORY_RULES: Record<CategoryKey, CategoryRule> = {
  // ₹1.5 lakh – ₹20 lakh reference band, as specified for cars.
  cars: {
    baseMin: 150000,
    baseMax: 2000000,
    kmPerYear: 10000,
    yearlyDepreciation: 0.1,
    roundTo: 5000,
    fallbackBase: 900000,
  },
  // ₹30,000 – ₹2.5 lakh reference band, as specified for bikes.
  bikes: {
    baseMin: 30000,
    baseMax: 250000,
    kmPerYear: 8000,
    yearlyDepreciation: 0.1,
    roundTo: 1000,
    fallbackBase: 100000,
  },
  "three-wheelers": {
    baseMin: 120000,
    baseMax: 450000,
    kmPerYear: 20000,
    yearlyDepreciation: 0.13,
    roundTo: 1000,
    fallbackBase: 240000,
  },
  scv: {
    baseMin: 300000,
    baseMax: 1200000,
    kmPerYear: 30000,
    yearlyDepreciation: 0.13,
    roundTo: 5000,
    fallbackBase: 550000,
  },
  trucks: {
    baseMin: 500000,
    baseMax: 4500000,
    kmPerYear: 45000,
    yearlyDepreciation: 0.14,
    roundTo: 5000,
    fallbackBase: 2000000,
  },
  buses: {
    baseMin: 800000,
    baseMax: 4500000,
    kmPerYear: 40000,
    yearlyDepreciation: 0.14,
    roundTo: 5000,
    fallbackBase: 1500000,
  },
  tractors: {
    baseMin: 250000,
    baseMax: 1200000,
    kmPerYear: 4000,
    yearlyDepreciation: 0.09,
    roundTo: 5000,
    fallbackBase: 520000,
  },
  taxi: {
    baseMin: 350000,
    baseMax: 1500000,
    kmPerYear: 30000,
    yearlyDepreciation: 0.13,
    roundTo: 5000,
    fallbackBase: 800000,
  },
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Resolves a category id or label to the pricing rule that applies. */
const resolveCategory = (raw?: string): CategoryKey => {
  const v = (raw ?? "").trim().toLowerCase();
  if (/scv|small commercial|mini truck|pickup/.test(v)) return "scv";
  if (/three|3-?\s?wheel|auto.?rickshaw/.test(v)) return "three-wheelers";
  if (/truck|lorry|tipper/.test(v)) return "trucks";
  if (/bus|coach/.test(v)) return "buses";
  if (/tractor/.test(v)) return "tractors";
  if (/taxi|commercial car|yellow plate/.test(v)) return "taxi";
  if (/bike|motorcycle|two.?wheel|2.?wheel|scooter/.test(v)) return "bikes";
  return "cars";
};

/** Case-insensitive brand lookup that also tolerates "(SCV)"-style suffixes. */
const lookupBrand = (table: Record<string, number>, brand: string) => {
  const wanted = brand.trim().toLowerCase();
  if (!wanted) return undefined;
  for (const [key, price] of Object.entries(table)) {
    if (key.toLowerCase() === wanted) return price;
  }
  const bare = wanted.replace(/\s*\([^)]*\)\s*$/, "").trim();
  for (const [key, price] of Object.entries(table)) {
    if (key.toLowerCase() === bare) return price;
  }
  return undefined;
};

const matchModel = (table: [RegExp, number][], model: string) => {
  const m = model.trim().toLowerCase();
  if (!m) return undefined;
  for (const [pattern, price] of table) if (pattern.test(m)) return price;
  return undefined;
};

/* ------------------------------------------------------------------ cars */

/** New-car reference price by brand, ₹ lakh. Only ever a starting point. */
const CAR_BRAND_NEW_LAKH: Record<string, number> = {
  Maruti: 7.5,
  "Maruti Suzuki": 7.5,
  Tata: 9,
  Hyundai: 9.5,
  Renault: 8,
  Nissan: 8.5,
  Datsun: 5.5,
  Honda: 10.5,
  Kia: 12,
  MG: 14,
  Toyota: 14,
  Skoda: 15,
  Volkswagen: 14,
  Ford: 10,
  Chevrolet: 6.5,
  Mahindra: 12,
  Jeep: 20,
  Citroen: 11,
  Fiat: 6.5,
  BMW: 20,
  "Mercedes-Benz": 20,
  Audi: 20,
  Volvo: 20,
  "Land Rover": 20,
  Jaguar: 20,
  Lexus: 20,
  Porsche: 20,
  Mini: 20,
  Isuzu: 18,
  Force: 12,
  Ashok: 12,
};

/** New-car reference price by model family, ₹ lakh. Wins over the brand tier. */
const CAR_MODEL_NEW_LAKH: [RegExp, number][] = [
  // Full-size SUVs / lifestyle 4x4s.
  [/(fortuner|endeavour|gloster|land cruiser|defender|pajero)/, 20],
  // Mid-size SUVs and MPVs.
  [
    /(creta|seltos|harrier|safari|hector|compass|xuv700|scorpio|innova|hycross|alcazar|thar|tucson|kodiaq|tiguan|karoq|kamiq)/,
    18,
  ],
  // Compact SUVs.
  [
    /(nexon|venue|sonet|brezza|magnite|kiger|punch|xuv3|xuv300|fronx|hyryder|grand vitara|kushaq|taigun|jimny|astor|wrv|ecosport|duster|terrano|bolero neo|bolero)/,
    10.5,
  ],
  // Sedans.
  [
    /(city|verna|slavia|virtus|ciaz|octavia|camry|elantra|corolla|superb|civic|accord|rapid|vento)/,
    14,
  ],
  // Premium hatchbacks.
  [
    /(i20|baleno|glanza|altroz|jazz|amaze|dzire|aura|tigor|figo|aspire|polo|freestyle|yaris|prius)/,
    8.5,
  ],
  // Budget hatchbacks.
  [
    /(alto|kwid|s-presso|eon|santro|redi-go|celerio|\b800\b|omni|wagon r|tiago|ignis|brio|tuv|kuv|eeco|verito|logan)/,
    5.5,
  ],
  // Best-selling hatchbacks whose new price sits above the budget band.
  [/(swift|i10|nios|exter)/, 8],
  // Older / discontinued hatchbacks and sedans.
  [
    /(ritz|a-star|zen|esteem|indica|indigo|vista|manza|spark|beat|etios|liva|micra|sunny|pulse|scala|mobilio|br-v|aria|hexa|xylo)/,
    6.8,
  ],
];

const SEGMENT_BUMP = (model: string) => {
  const m = model.toLowerCase();
  if (/(fortuner|endeavour|gloster|land cruiser|defender)/.test(m)) return 2.4;
  if (/(creta|seltos|harrier|safari|hector|compass|xuv7|scorpio|innova|hycross|alcazar)/.test(m))
    return 1.6;
  if (/(nexon|venue|sonet|brezza|magnite|kiger|punch|xuv3)/.test(m)) return 1.15;
  if (/(city|verna|slavia|virtus|ciaz|octavia|camry)/.test(m)) return 1.2;
  if (/(alto|kwid|s-presso|eon|santro|redi-go|celerio)/.test(m)) return 0.7;
  return 1;
};

/* ----------------------------------------------------------------- bikes */

/** New-bike reference price by brand, ₹. */
const BIKE_BRAND_NEW: Record<string, number> = {
  Hero: 85000,
  Honda: 95000,
  Bajaj: 110000,
  TVS: 100000,
  "Royal Enfield": 200000,
  Yamaha: 125000,
  Suzuki: 100000,
  "Ola Electric": 130000,
  Ather: 140000,
  KTM: 200000,
  Jawa: 190000,
  Yezdi: 180000,
  Keeway: 130000,
};

/** New-bike reference price by model family, ₹ (Pulsar 150 ≈ ₹1 lakh). */
const BIKE_MODEL_NEW: [RegExp, number][] = [
  [/(dominar|rd 350|interceptor|continental gt|duke 390|rc 390|rr 310)/, 250000],
  [/(himalayan|meteor|classic 350|scram|bullet 350|duke 250|rc 200|r15|mt-15)/, 205000],
  [
    /(thunderbird|x-pulse|xpulse|karizma|pulsar ns|pulsar rs|avenger|apache rtr|gixxer|hornet|s1 pro|chetak|450)/,
    140000,
  ],
  [/(pulsar 150|pulsar 180)/, 105000],
  [/(unicorn|fz|mt-15|access|ntorq|glamour|activa|shine|jupiter|star city|fascino)/, 100000],
  [
    /(pulsar 150|pulsar|s1 air|discover|platina|passion|splendor|hf deluxe|xl100|dio|rx 100)/,
    85000,
  ],
];

/* ------------------------------------------------- non-car commercial bands */

const THREE_WHEELER_BRAND_NEW: Record<string, number> = {
  Bajaj: 260000,
  Piaggio: 240000,
  "Mahindra (3W)": 240000,
  "TVS (3W)": 180000,
  Atul: 160000,
  "Khalsa EV": 140000,
  "All Fine EV": 140000,
};

const SCV_BRAND_NEW: Record<string, number> = {
  "Tata (SCV)": 550000,
  "Mahindra (SCV)": 580000,
  "Maruti Suzuki (SCV)": 550000,
  "Ashok Leyland (SCV)": 620000,
  "Piaggio (SCV)": 380000,
};

const TRUCK_BRAND_NEW: Record<string, number> = {
  "Tata Motors": 2200000,
  "Ashok Leyland": 2300000,
  "Eicher Trucks": 2100000,
  BharatBenz: 2700000,
  "Mahindra Trucks": 1600000,
};

/** Multi-haul trucks cost more than a 407-type light truck. */
const TRUCK_MODEL_BUMP: [RegExp, number][] = [
  [/(signa|prima|2820|3528|2823|2818|tipper|haulage)/, 1.8],
  [/(407|ace|dost|furio|11\.10|14\.5)/, 0.45],
];

const BUS_BRAND_NEW: Record<string, number> = {
  "Tata Buses": 2000000,
  "Ashok Leyland Buses": 2200000,
  "Eicher Buses": 2000000,
  "Force Motors": 1400000,
  "BharatBenz Buses": 2500000,
};

const TRACTOR_BRAND_NEW: Record<string, number> = {
  Mahindra: 550000,
  Swaraj: 520000,
  Sonalika: 550000,
  "John Deere": 700000,
  "Massey Ferguson": 500000,
  "New Holland": 650000,
  Eicher: 400000,
};

const TAXI_BRAND_NEW: Record<string, number> = {
  "Maruti Suzuki (Taxi)": 750000,
  "Hyundai (Taxi)": 850000,
  "Toyota (Taxi)": 1500000,
  "Tata (Taxi)": 800000,
};

/** Reference ex-showroom price for a NEW vehicle, held inside its category band. */
const baseNewPrice = (category: CategoryKey, brand: string, model: string) => {
  const rules = CATEGORY_RULES[category];
  let base: number;

  switch (category) {
    case "bikes":
      base =
        matchModel(BIKE_MODEL_NEW, model) ??
        lookupBrand(BIKE_BRAND_NEW, brand) ??
        rules.fallbackBase;
      break;
    case "three-wheelers":
      base = lookupBrand(THREE_WHEELER_BRAND_NEW, brand) ?? rules.fallbackBase;
      break;
    case "scv":
      base = lookupBrand(SCV_BRAND_NEW, brand) ?? rules.fallbackBase;
      break;
    case "trucks": {
      const bump =
        TRUCK_MODEL_BUMP.find(([pattern]) => pattern.test(model.toLowerCase()))?.[1] ?? 1;
      base = (lookupBrand(TRUCK_BRAND_NEW, brand) ?? rules.fallbackBase) * bump;
      break;
    }
    case "buses":
      base = lookupBrand(BUS_BRAND_NEW, brand) ?? rules.fallbackBase;
      break;
    case "tractors":
      base = lookupBrand(TRACTOR_BRAND_NEW, brand) ?? rules.fallbackBase;
      break;
    case "taxi":
      base = lookupBrand(TAXI_BRAND_NEW, brand) ?? rules.fallbackBase;
      break;
    default: {
      const lakh =
        matchModel(CAR_MODEL_NEW_LAKH, model) ??
        (lookupBrand(CAR_BRAND_NEW_LAKH, brand) ?? 9) * SEGMENT_BUMP(model);
      base = lakh * 100000;
    }
  }

  return clamp(base, rules.baseMin, rules.baseMax);
};

const KM_FROM_LABEL = (v?: string) => {
  if (!v) return undefined;
  const n = Number(String(v).replace(/[^\d]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export function estimateValue(input: ValuationInput): Valuation {
  const notes: string[] = [];
  const category = resolveCategory(input.category);
  const rules = CATEGORY_RULES[category];
  const base = baseNewPrice(category, input.brand ?? "", input.model ?? "");

  const currentYear = new Date().getFullYear();
  const year = Number(input.year);
  const knownYear = Number.isFinite(year) && year > 1980 && year <= currentYear + 1;
  if (!knownYear) notes.push("Manufacturing year not provided — a wider range is shown.");
  const age = knownYear ? Math.max(0, currentYear - year) : 8;

  // Drive-off loss (0.94) plus the category's own annual depreciation, so a
  // 2023 model always prices above a 2015 model of the same vehicle.
  let value = base * 0.94 * Math.pow(1 - rules.yearlyDepreciation, age);

  const km = KM_FROM_LABEL(input.currentKm);
  if (km === undefined) {
    notes.push("Kilometres not provided — mileage adjustment could not be applied.");
  } else {
    // Expected distance scales with the category (a truck does far more than a bike).
    const expected = Math.max(age, 1) * rules.kmPerYear;
    const delta = (expected - km) / Math.max(expected, 1);
    value *= clamp(1 + delta * 0.15, 0.8, 1.08);
  }

  const ownerFactor: Record<string, number> = {
    "First Owner": 1.03,
    "Second Owner": 0.96,
    "Third Owner": 0.9,
    "Fourth Owner or more": 0.84,
  };
  value *= ownerFactor[input.ownership ?? ""] ?? 1;

  // Condition is a small percentage adjustment, as asked.
  const conditionFactor: Record<string, number> = {
    Excellent: 1.04,
    Good: 1,
    Average: 0.94,
    "Needs Work": 0.85,
  };
  value *= conditionFactor[input.condition ?? ""] ?? 1;

  const accidentFactor: Record<string, number> = {
    "No Accident": 1.02,
    "Minor Repair": 0.95,
    "Major Repair": 0.84,
    "Not Sure": 0.95,
  };
  value *= accidentFactor[input.accidentHistory ?? ""] ?? 1;

  const serviceFactor: Record<string, number> = {
    "Full Authorised Service": 1.04,
    "Partial Records": 0.99,
    "Local Workshop": 0.95,
    "No Records": 0.91,
  };
  value *= serviceFactor[input.serviceHistory ?? ""] ?? 1;

  const tyreFactor: Record<string, number> = {
    New: 1.02,
    Good: 1,
    Average: 0.98,
    "Replacement Needed": 0.95,
  };
  value *= tyreFactor[input.tyreCondition ?? ""] ?? 1;

  if (input.fuel === "Diesel") value *= 1.02;
  if (input.fuel === "Electric") value *= 0.95;
  if (input.transmission === "Automatic") value *= 1.03;

  if (input.insuranceStatus === "Valid Comprehensive") value *= 1.01;
  if (input.insuranceStatus === "Expired") value *= 0.98;
  if (!input.hasInsuranceDoc) {
    notes.push(
      "Insurance document not provided. The estimate can still be generated, but document verification may be required before the final purchase offer.",
    );
  }

  // A used vehicle is never worth more than a new one of the same model.
  value = Math.min(value, base * 0.99);

  // Range width grows when information is missing.
  const missing = notes.length;
  const spread = Math.min(0.06 + missing * 0.02, 0.12);
  const roundTo = rules.roundTo;
  const round = (n: number) => Math.max(roundTo, Math.round(n / roundTo) * roundTo);

  return {
    low: round(value * (1 - spread)),
    high: round(value * (1 + spread)),
    label: "Indicative Market Estimate",
    confidence: missing === 0 ? "Moderate" : missing === 1 ? "Indicative" : "Low",
    notes,
  };
}

export const formatINR = (n: number) => `₹${n.toLocaleString("en-IN")}`;
