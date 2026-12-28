import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Droplets,
  Hammer,
  ImagePlus,
  MapPin,
  MessageCircle,
  Mic,
  Paintbrush,
  Phone,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wrench,
  Zap,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { LiveLeaderboard } from "@/components/site/LiveLeaderboard";
import { AuthorizedWorkshopCta } from "@/components/site/AuthorizedWorkshopCta";
import { StickyActions } from "@/components/site/StickyActions";
import {
  BUY_CATEGORY_LIST,
  BUY_YEAR_MAX,
  BUY_YEAR_MIN,
  brandTilesFor,
  catalogModelsFor,
  fuelOptionsFor,
  getBuyCategory,
  type BuyCategoryId,
} from "@/lib/buy-catalog";
import { submitLead } from "@/lib/leads";
import { listDiagnoses, type AiDiagnosis } from "@/lib/ai-diagnoses";
import {
  allWorkshopEnquiries,
  createWorkshopEnquiry,
  getWorkshopDepartment,
  isWorkshopDepartment,
  WORKSHOP_DEPARTMENTS,
  type WorkshopDepartmentId,
} from "@/lib/workshop-enquiries";
import {
  fastestServiceLeaderboard,
  isSameDay,
  listWorkshopProfiles,
  serviceDefinition,
  workshopProfile,
  workshopsForService,
  type LeaderboardRow,
} from "@/lib/workshop-services";
import {
  detectBrowserLocation,
  enquiryCoords,
  type BrowserLocation,
  type LatLng,
} from "@/lib/workshop-geo";
import { nearbyWorkshopsFor } from "@/lib/workshop-nearby";
import { NearbyWorkshopsMap } from "@/components/site/NearbyWorkshopsMap";
import { useLiveTick } from "@/components/site/WorkshopBadges";
import {
  bookingCategoryToServiceCategory,
  loadServicesMaster,
  listServices,
  serviceMatch,
} from "@/lib/service-master";
import {
  approvedWorkshopServices,
  loadWorkshopRates,
  workshopAddOns,
  workshopServiceMatch,
} from "@/lib/workshop-rates";
import { readFileAsDataUrl, toUploadedFile, type UploadedFile } from "@/lib/uploads";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";
import {
  CITY_OPTIONS,
  MAX_NEARBY_KM,
  distanceFromPrefs,
  sameCity,
  useLocationPrefs,
} from "@/lib/location-prefs";
import { clearFormStart, evaluateBotSignals, markFormStart } from "@/lib/analytics";
import { FormShield, useRecaptchaToken } from "@/components/site/FormShield";
import {
  LeadLoginNotice,
  leadAccountFields,
  useLeadLoginGate,
} from "@/components/site/LeadLoginGate";

const TITLE = "Book a Vehicle Service — Car, Bike & Truck Service | Motor Wallah";
const DESCRIPTION =
  "Pick your vehicle category, choose the service it needs, share vehicle details, pickup location and a preferred slot — the Motor Wallah team contacts you to confirm the booking.";

export const Route = createFileRoute("/services")({
  validateSearch: (search: Record<string, unknown>): ServiceSearch => {
    const view = search["view"];
    const cat = search["cat"];
    const dept = search["dept"];
    const diagnosis = search["diagnosis"];
    const workshop = search["workshop"];
    return {
      view: view === "departments" || view === "form" || view === "done" ? view : undefined,
      cat: isCategoryId(cat) ? cat : undefined,
      dept: isWorkshopDepartment(dept) ? dept : undefined,
      diagnosis: typeof diagnosis === "string" && diagnosis.trim() ? diagnosis.trim() : undefined,
      // A booking started from a workshop profile carries that workshop along.
      workshop:
        typeof workshop === "string" && workshop.trim() ? workshop.trim().slice(0, 40) : undefined,
    };
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Service",
          serviceType: "Vehicle repair and maintenance",
          name: "Motor Wallah vehicle service",
          description:
            "Book a car, bike, three-wheeler, commercial vehicle or tractor service with a verified workshop. Delivery time is set by the service, from same-day jobs to 3-7 day engine work.",
          provider: { "@id": "https://motorwallahindia.com/#business" },
          areaServed: "IN",
          offers: {
            "@type": "Offer",
            priceCurrency: "INR",
            availability: "https://schema.org/InStock",
            url: "https://motorwallahindia.com/services",
          },
        }),
      },
    ],
  }),
  component: Page,
});

type ServiceSearch = {
  /** /services = category grid → department grid → form → success. */
  view?: "departments" | "form" | "done" | undefined;
  cat?: BuyCategoryId | undefined;
  dept?: WorkshopDepartmentId | undefined;
  diagnosis?: string | undefined;
  /** Set by the Book Service button on a workshop profile. */
  workshop?: string | undefined;
};

const DEPARTMENT_ICON = {
  denting: Hammer,
  painting: Paintbrush,
  mechanical: Wrench,
  electrical: Zap,
  detailing: Sparkles,
  "car-wash": Droplets,
} as const;

const isCategoryId = (value: unknown): value is BuyCategoryId =>
  typeof value === "string" && BUY_CATEGORY_LIST.some((c) => c.id === value);

/* -------------------------------------------------------------------------- */
/* CRITICAL: Service Type options are category-specific, exactly as specified. */
/* Trucks / SCV / Buses share one commercial-vehicle list. Taxi (commercial    */
/* cars) has no list of its own in the brief, so it uses the Cars list.        */
/* -------------------------------------------------------------------------- */
const CAR_SERVICES = [
  "Periodic/General Service",
  "AC Repair & Gas Refill",
  "Denting & Painting",
  "Engine & Transmission Work",
  "Suspension & Steering",
  "Brakes & Tyres",
  "Electrical & Battery",
  "Detailing & Car Spa",
] as const;

const EV_SERVICES = [
  "Battery Health Check & Repair",
  "Motor & Controller Repair (EV)",
  "Charging Port & Cable Repair",
  "Brakes & Tyres (EV)",
  "Coolant & Thermal System Check",
  "Electrical & Software Diagnostics",
  "General Service (EV)",
  "Denting & Painting",
] as const;

const BIKE_SERVICES = [
  "General Service",
  "Engine Tuning & Overhauling",
  "Clutch & Chain Sprocket",
  "Brakes & Tyres",
  "Electrical & Battery",
  "Denting & Painting",
  "Customization",
] as const;

const THREE_WHEELER_SERVICES = [
  "Motor & Controller Repair (EV)",
  "General Service & Greasing",
  "Suspension & Leaf Spring Work",
  "Brakes & Clutch",
  "Battery Replacement (EV)",
  "Body & Canopy Repair",
] as const;

const COMMERCIAL_SERVICES = [
  "Engine & Turbo Repair",
  "Air Brake System",
  "Suspension & Spring",
  "Gearbox & Differential",
  "Clutch & Pressure Plate",
  "AC & Cabin Cooling",
  "Tyre & Wheel Alignment",
  "Fabrication & Body Repair",
] as const;

const TRACTOR_SERVICES = [
  "Engine Overhauling",
  "Hydraulics Repair",
  "Clutch & Transmission",
  "Steering & Brakes",
  "Electrical & Alternator",
  "Implement Repair",
] as const;

const SERVICE_TYPES: Record<BuyCategoryId, readonly string[]> = {
  cars: CAR_SERVICES,
  ev: EV_SERVICES,
  bikes: BIKE_SERVICES,
  "three-wheelers": THREE_WHEELER_SERVICES,
  scv: COMMERCIAL_SERVICES,
  trucks: COMMERCIAL_SERVICES,
  buses: COMMERCIAL_SERVICES,
  tractors: TRACTOR_SERVICES,
  taxi: CAR_SERVICES,
};

/** Preferred time slots — a dropdown, not a free-text box. */
const TIME_SLOTS = [
  "09:00 AM – 11:00 AM",
  "11:00 AM – 01:00 PM",
  "01:00 PM – 03:00 PM",
  "03:00 PM – 05:00 PM",
  "05:00 PM – 07:00 PM",
];

const YEARS = Array.from({ length: BUY_YEAR_MAX - BUY_YEAR_MIN + 1 }, (_, i) =>
  String(BUY_YEAR_MAX - i),
);

type Submission = {
  categoryLabel: string;
  departmentLabel: string;
  serviceType: string;
  vehicle: string;
  vehicleNumber: string;
  slot: string;
  name: string;
  mobile: string;
  trackingId: string;
  enquiryId: string;
  routingNote?: string | undefined;
};

function Page() {
  const navigate = useNavigate();
  const { view, cat, dept, diagnosis, workshop } = Route.useSearch();
  const prefs = useLocationPrefs();
  const bookedWorkshop = workshop ? workshopProfile(workshop) : null;
  /** Keep the profile booking attached across every step of the flow. */
  const withWorkshop = (search: ServiceSearch): ServiceSearch =>
    workshop ? { ...search, workshop } : search;
  const aiDiagnosis: AiDiagnosis | null = diagnosis
    ? listDiagnoses().find((item) => item.id === diagnosis) ?? null
    : null;
  const { containerRef: recaptchaRef, getToken } = useRecaptchaToken();
  // A workshop booking carries vehicle and contact details, so only a
  // signed-in customer may send it.
  const leadGate = useLeadLoginGate();

  const [brand, setBrand] = useState("");
  const [serviceCity, setServiceCity] = useState(prefs.city);
  const [servicePincode, setServicePincode] = useState(prefs.pincode);
  const [nearbyOptIn, setNearbyOptIn] = useState(false);
  const [selectedService, setSelectedService] = useState("");

  // The saved header city is the default booking city.
  useEffect(() => {
    if (prefs.city) setServiceCity(prefs.city);
  }, [prefs.city]);
  useEffect(() => {
    if (prefs.pincode) setServicePincode(prefs.pincode);
  }, [prefs.pincode]);
  const [selectedAddOns, setSelectedAddOns] = useState<string[]>([]);
  const [masterVersion, setMasterVersion] = useState(0);
  const [ratesVersion, setRatesVersion] = useState(0);
  const [leaderboard, setLeaderboard] = useState<Record<string, LeaderboardRow[]>>({});
  const [photos, setPhotos] = useState<UploadedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const pendingScroll = useRef<string | null>(null);

  // Part 1 — auto location fetch with a manual address / pincode option.
  const [locationMode, setLocationMode] = useState<"auto" | "manual">("auto");
  const [geoStatus, setGeoStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [geo, setGeo] = useState<BrowserLocation | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [locationText, setLocationText] = useState("");
  // Part 2 — nearby workshops map focus.
  const [mapSelectedId, setMapSelectedId] = useState<string | null>(null);
  const liveTick = useLiveTick(5000);
  // Part 5 — voice note (record up to 30 seconds, or upload).
  const [voiceNote, setVoiceNote] = useState<{
    name: string;
    type: string;
    dataUrl: string;
    durationSec: number;
  } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const voiceInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunks = useRef<Blob[]>([]);
  const recordStartedAt = useRef(0);
  const recordTimers = useRef<number[]>([]);

  const fetchMyLocation = async () => {
    setGeoStatus("loading");
    setGeoError(null);
    try {
      const found = await detectBrowserLocation();
      setGeo(found);
      setGeoStatus("ready");
      setLocationMode("auto");
      setLocationText(found.label);
      if (found.city) setServiceCity(found.city);
      if (found.pincode) setServicePincode(found.pincode);
    } catch (e) {
      setGeoStatus("error");
      setGeoError(e instanceof Error ? e.message : "Could not read your location.");
      setLocationMode("manual");
    }
  };

  // Ask for the GPS fix as soon as the booking form opens (browser permission).
  useEffect(() => {
    if (view === "form" && locationMode === "auto" && geoStatus === "idle") {
      void fetchMyLocation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, locationMode, geoStatus]);

  // Stop the recorder and timers when leaving the page.
  useEffect(() => {
    return () => {
      recordTimers.current.forEach((timer) => window.clearInterval(timer));
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const category = getBuyCategory(cat) ?? null;
  const department = getWorkshopDepartment(dept);
  const step: "category" | "departments" | "form" | "done" =
    view === "departments" && category
      ? "departments"
      : view === "form" && category && department
        ? "form"
        : view === "done" && category && submission
          ? "done"
          : "category";
  const stepIndex = step === "category" ? 0 : step === "departments" ? 1 : step === "form" ? 2 : 3;

  // Deferred scroll: runs only after the step change has actually rendered.
  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [step]);

  // Defensive fallback for stale step URLs — returns to the category grid.
  useEffect(() => {
    const invalid =
      (view === "departments" && !category) ||
      (view === "form" && (!category || !department)) ||
      (view === "done" && !submission);
    if (!invalid) return;
    const timer = window.setTimeout(() => {
      navigate({ to: "/services", search: {}, replace: true });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [view, category, department, submission, navigate]);

  useEffect(() => {
    if (step === "form" && category && department) {
      markFormStart("services_form");
    }
  }, [step, category, department]);

  // The leaderboard reads the local job book, so it is filled in after mount.
  useEffect(() => {
    setLeaderboard(fastestServiceLeaderboard(allWorkshopEnquiries()));
  }, []);

  // Load the admin Service Master list, so typed services show in the dropdown.
  useEffect(() => {
    let alive = true;
    void loadServicesMaster().then(() => {
      if (alive) setMasterVersion((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Load workshop-specific rates, so a selected workshop shows its own rates.
  useEffect(() => {
    let alive = true;
    void loadWorkshopRates().then(() => {
      if (alive) setRatesVersion((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  const brands = category ? brandTilesFor(category.id) : [];
  const safeBrand = brands.some((b) => b.brand === brand) ? brand : "";
  const modelSuggestions = safeBrand && category ? catalogModelsFor(category.id, safeBrand) : [];
  const fuels = category ? fuelOptionsFor(category.id, safeBrand || undefined, undefined) : [];
  const baseServiceTypes = category ? SERVICE_TYPES[category.id] : [];
  // Service Master: every service the master admin typed for this category.
  void masterVersion;
  void ratesVersion;
  const serviceCategory = category ? bookingCategoryToServiceCategory(category.id) : null;
  const masterServices = serviceCategory
    ? listServices()
        .filter((row) => row.category === serviceCategory)
        .sort((a, b) => a.serviceName.localeCompare(b.serviceName))
    : [];
  // Workshop-specific services & rates for the selected workshop.
  const bookedWorkshopRates = bookedWorkshop
    ? approvedWorkshopServices(bookedWorkshop.partnerId)
    : [];
  const bookedWorkshopAddOns = bookedWorkshop ? workshopAddOns(bookedWorkshop.partnerId) : [];
  const serviceTypes = Array.from(
    new Set(
      bookedWorkshop
        ? [...baseServiceTypes, ...bookedWorkshopRates.map((row) => row.serviceName)]
        : [...baseServiceTypes, ...masterServices.map((row) => row.serviceName)],
    ),
  ).filter(
    (name, index, list) =>
      list.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index,
  );
  const serviceInfo = selectedService ? serviceDefinition(selectedService) : null;
  const masterService =
    !bookedWorkshop && selectedService && serviceCategory
      ? serviceMatch(serviceCategory, selectedService)
      : null;
  const workshopRateEntry =
    bookedWorkshop && selectedService
      ? workshopServiceMatch(bookedWorkshop.partnerId, selectedService)
      : null;
  const workshopRate = workshopRateEntry && workshopRateEntry.rate > 0 ? workshopRateEntry.rate : 0;
  const activeAddOns = bookedWorkshop
    ? bookedWorkshopAddOns
    : masterService
      ? masterService.addOns
      : [];
  const pickedAddOns = activeAddOns.filter((item) => selectedAddOns.includes(item.name));
  const bookingBasePrice = bookedWorkshop
    ? workshopRate
    : masterService
      ? masterService.basePrice
      : 0;
  const bookingTotal =
    bookingBasePrice + pickedAddOns.reduce((sum, item) => sum + item.price, 0);
  const allMatchedWorkshops =
    selectedService && category
      ? workshopsForService(selectedService, category.label, department?.id)
      : [];
  const cityMatchedWorkshops = serviceCity
    ? allMatchedWorkshops.filter((profile) => sameCity(profile.city, serviceCity))
    : allMatchedWorkshops;
  const nearbyMatchedWorkshops = serviceCity
    ? allMatchedWorkshops
        .filter((profile) => {
          const distance = distanceFromPrefs(
            { city: profile.city, pincode: profile.pincode },
            { city: serviceCity, pincode: servicePincode },
          );
          return distance !== null && distance > 0 && distance <= MAX_NEARBY_KM;
        })
        .sort((a, b) => {
          const da = distanceFromPrefs(
            { city: a.city, pincode: a.pincode },
            { city: serviceCity, pincode: servicePincode },
          ) ?? 0;
          const db = distanceFromPrefs(
            { city: b.city, pincode: b.pincode },
            { city: serviceCity, pincode: servicePincode },
          ) ?? 0;
          return da - db || b.level - a.level;
        })
    : [];
  // Same city first. Nearby (max 20 km) only when the customer opts in.
  const matchedWorkshops = !serviceCity
    ? allMatchedWorkshops
    : cityMatchedWorkshops.length > 0
      ? cityMatchedWorkshops
      : nearbyOptIn
        ? nearbyMatchedWorkshops
        : [];
  const selectableWorkshops = selectedService
    ? matchedWorkshops
    : listWorkshopProfiles().filter((profile) => profile.approvalStatus === "approved");
  // Part 2 — nearby map: customer point first (GPS), else city + pincode.
  void liveTick;
  const mapCenter: LatLng | null =
    geo ??
    enquiryCoords({ city: serviceCity, pincode: servicePincode });
  const mapProfiles =
    selectedService && allMatchedWorkshops.length > 0
      ? allMatchedWorkshops
      : listWorkshopProfiles().filter((profile) => profile.approvalStatus === "approved");
  const nearbyResult = mapCenter
    ? nearbyWorkshopsFor(
        { ...mapCenter, city: serviceCity, pincode: servicePincode },
        mapProfiles,
      )
    : null;
  const cityOptions = CITY_OPTIONS.map((item) => item.name);
  const cityInOptions = cityOptions.some((name) => sameCity(name, serviceCity));

  const resetFlowState = () => {
    setBrand("");
    setPhotos([]);
    setError(null);
  };

  const pickCategory = (id: BuyCategoryId) => {
    resetFlowState();
    pendingScroll.current = "service-departments";
    navigate({ to: "/services", search: withWorkshop({ view: "departments", cat: id }) });
  };

  const pickDepartment = (id: WorkshopDepartmentId) => {
    if (!category) return;
    pendingScroll.current = "service-form";
    navigate({
      to: "/services",
      search: withWorkshop({ view: "form", cat: category.id, dept: id }),
    });
  };

  const backToCategories = () => {
    resetFlowState();
    pendingScroll.current = "service-categories";
    navigate({ to: "/services", search: {} });
  };

  const backToDepartments = () => {
    setError(null);
    if (!category) return;
    pendingScroll.current = "service-departments";
    navigate({
      to: "/services",
      search: withWorkshop({ view: "departments", cat: category.id }),
    });
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const added: UploadedFile[] = [];
    for (const file of Array.from(files).slice(0, 20)) {
      if (!file.type.startsWith("image/")) {
        setError("Only image files can be uploaded as vehicle photos.");
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError(`${file.name} is larger than 5 MB. Choose a smaller photo.`);
        continue;
      }
      try {
        added.push(await toUploadedFile(file, "Vehicle photo"));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      }
    }
    if (added.length) setPhotos((prev) => [...prev, ...added].slice(0, 20));
  };

  const clearRecordTimers = () => {
    recordTimers.current.forEach((timer) => window.clearInterval(timer));
    recordTimers.current = [];
  };

  const stopVoiceRecording = () => {
    clearRecordTimers();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const startVoiceRecording = async () => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot record audio. Upload a voice note file instead.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio. Upload a voice note file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordChunks.current = [];
      recordStartedAt.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordChunks.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const seconds = Math.max(
          1,
          Math.min(30, Math.round((Date.now() - recordStartedAt.current) / 1000)),
        );
        const blob = new Blob(recordChunks.current, {
          type: recorder.mimeType || "audio/webm",
        });
        recordChunks.current = [];
        const reader = new FileReader();
        reader.onload = () => {
          setVoiceNote({
            name: `voice-note-${Date.now()}.webm`,
            type: blob.type || "audio/webm",
            dataUrl: String(reader.result),
            durationSec: seconds,
          });
        };
        reader.onerror = () => setError("Could not save the voice note. Try again.");
        reader.readAsDataURL(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      const ticker = window.setInterval(() => {
        setRecordSeconds(Math.min(30, Math.round((Date.now() - recordStartedAt.current) / 1000)));
      }, 250);
      const autoStop = window.setTimeout(() => stopVoiceRecording(), 30_000);
      recordTimers.current = [ticker, autoStop];
    } catch (e) {
      setError(
        e instanceof Error && e.name === "NotAllowedError"
          ? "Microphone permission was denied. Allow it, or upload a voice note file instead."
          : "Could not start recording. Upload a voice note file instead.",
      );
    }
  };

  const addVoiceFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("audio/")) {
      setError("Only audio files can be added as a voice note.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Voice note is larger than 5 MB. Choose a shorter clip.");
      return;
    }
    const duration = await new Promise<number>((resolve) => {
      try {
        const url = URL.createObjectURL(file);
        const audio = new Audio();
        audio.preload = "metadata";
        audio.onloadedmetadata = () => {
          const value = Number.isFinite(audio.duration) ? audio.duration : 0;
          URL.revokeObjectURL(url);
          resolve(value);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(0);
        };
        audio.src = url;
      } catch {
        resolve(0);
      }
    });
    if (duration > 30.5) {
      setError("Voice note must be 30 seconds or shorter.");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setVoiceNote({
        name: file.name.slice(0, 120),
        type: file.type,
        dataUrl,
        durationSec: Math.min(30, Math.round(duration || 0)),
      });
    } catch {
      setError("Could not read the voice note file.");
    }
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const activeCategory = category;
    if (!activeCategory) return;
    // Stop the submit for a visitor with no account and send them to /login.
    if (!leadGate.requireLogin()) return;

    const data = new FormData(event.currentTarget);
    const value = (key: string) =>
      String(data.get(key) ?? "")
        .trim()
        .slice(0, 500);
    if (!department) {
      setError("Choose a workshop department before submitting.");
      return;
    }
    const serviceType = value("serviceType");
    const vehicleNumber = value("vehicleNumber").toUpperCase();
    const model = value("model");
    const year = value("year");
    const fuel = value("fuel");
    const location = locationText.trim() || value("location");
    const city = value("city") || serviceCity;
    const pincode = value("pincode") || servicePincode;
    const date = value("date");
    const time = value("time");
    const name = value("name") || leadGate.customer?.name || "";
    const mobile = value("mobile") || leadGate.mobile || "";
    const description = value("description");
    // Add-ons and total from the admin Service Master, if a master service is picked.
    const addOnNames = pickedAddOns.map((item) =>
      item.price > 0 ? `${item.name} (₹${item.price})` : item.name,
    );
    const quotedTotal = bookingTotal > 0 ? bookingTotal : undefined;

    if (
      !serviceType ||
      !vehicleNumber ||
      !safeBrand ||
      !model ||
      !year ||
      !fuel ||
      !location ||
      !city ||
      !date ||
      !time ||
      !name
    ) {
      setError("Please fill in every required field before submitting.");
      return;
    }
    if (pincode && !/^\d{6}$/.test(pincode)) {
      setError("Enter a 6-digit pincode, or leave the pincode blank.");
      return;
    }
    if (!/^[A-Z0-9 -]{6,15}$/.test(vehicleNumber)) {
      setError("Enter a valid vehicle number, for example MH12AB4521.");
      return;
    }
    if (!/^[0-9+ ]{10,15}$/.test(mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    setError(null);

    const vehicle = `${year} ${safeBrand} ${model}`.trim();
    // The workshop enquiry is the durable record the partner portal works on.
    // It starts unclaimed so the first workshop that accepts it owns it.
    const created = createWorkshopEnquiry({
      customerName: name,
      mobile,
      category: activeCategory.label,
      department: department.id,
      serviceType,
      vehicleNumber,
      chassisNumber: value("chassisNumber"),
      partnerId: bookedWorkshop?.partnerId,
      workshopName: bookedWorkshop?.name,
      workshopMobile: undefined,
      vehicle,
      brand: safeBrand,
      model,
      year,
      fuel,
      issue: description,
      location,
      lat: geo?.lat,
      lng: geo?.lng,
      city,
      pincode,
      nearbyOptIn: nearbyOptIn && cityMatchedWorkshops.length === 0,
      preferredDate: date,
      preferredTime: time,
      photoCount: photos.length,
      photos: photos.map((photo) => ({
        id: photo.id,
        name: photo.name,
        type: photo.type,
        dataUrl: photo.dataUrl,
      })),
      voiceNote: voiceNote ?? null,
      aiDiagnosisId: aiDiagnosis?.id,
      aiDetectedIssue: aiDiagnosis?.result.issue,
      aiCostLow: aiDiagnosis?.result.costLow,
      aiCostHigh: aiDiagnosis?.result.costHigh,
      selectedAddOns: addOnNames,
      quotedTotal,
    });
    if (!created.ok) {
      setError(created.error);
      return;
    }

    // The same intent is written to the structured Supabase lead log so the
    // CRM, email alert and dashboard keep one shared reference.
    const botCheck = evaluateBotSignals("services_form", getToken());
    await submitLead({
      type: "workshop_enquiry",
      source: "services",
      name,
      mobile: leadGate.mobile || mobile,
      location,
      isSuspicious: botCheck.suspicious,
      suspicionReason: botCheck.reason ?? undefined,
      submitDurationMs: botCheck.durationMs,
      recaptchaTokenPresent: Boolean(getToken()),
      fields: {
        category: activeCategory.label,
        department: department.label,
        departmentId: department.id,
        serviceType,
        vehicleNumber,
        brand: safeBrand,
        model,
        year,
        fuel,
        location,
        date,
        time,
        description,
        city,
        pincode,
        nearbyOptIn: String(nearbyOptIn),
        aiDiagnosisId: aiDiagnosis?.id ?? "",
        aiDetectedIssue: aiDiagnosis?.result.issue ?? "",
        aiEstimatedCostLow: aiDiagnosis ? String(aiDiagnosis.result.costLow) : "",
        aiEstimatedCostHigh: aiDiagnosis ? String(aiDiagnosis.result.costHigh) : "",
        selectedAddOns: addOnNames.join(", "),
        quotedTotal: quotedTotal ? String(quotedTotal) : "",
        trackingId: created.enquiry.trackingId,
        enquiryId: created.enquiry.id,
        name,
        mobile,
        ...leadAccountFields(leadGate.customer),
      },
      photos,
    });
    clearFormStart("services_form");

    const routing = created.enquiry.routing;
    const matchCount = routing?.offeredTo.length ?? 0;
    const routingNote =
      routing?.exhausted || matchCount === 0
        ? (created.enquiry.matchNote ?? "No workshop available. Try again or change city.")
        : `${matchCount} matching workshop${matchCount === 1 ? "" : "s"} near you received this enquiry at the same time. First workshop to accept within 15 minutes gets the job.${
            created.enquiry.matchNote ? ` ${created.enquiry.matchNote}` : ""
          }`;

    setSubmission({
      categoryLabel: activeCategory.label,
      departmentLabel: department.label,
      serviceType,
      routingNote,
      vehicle,
      vehicleNumber,
      slot: `${date} · ${time}`,
      name,
      mobile,
      trackingId: created.enquiry.trackingId,
      enquiryId: created.enquiry.id,
    });
    pendingScroll.current = "service-done";
    navigate({
      to: "/services",
      search: withWorkshop({ view: "done", cat: activeCategory.id, dept: department.id }),
    });
  };

  const restart = () => {
    resetFlowState();
    setSubmission(null);
    pendingScroll.current = "service-categories";
    navigate({ to: "/services", search: {} });
  };

  const whatsapp = whatsappLink("Hi Motor Wallah, I want to book a vehicle service.");
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div id="top" className="mw-sell mw-srv min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        {/* ---------------- Hero + step strip ---------------- */}
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Service · Motor Wallah marketplace
            </p>
            <h1 className="mw-sell-hero-title">
              Book Your Vehicle <em>Service</em>
            </h1>
            <p className="mw-sell-hero-text">
              Pick your vehicle category, choose exactly the service it needs, share the details and
              a preferred slot — our team contacts you shortly to confirm the booking.
            </p>
            <div className="mw-sell-hero-actions">
              <a
                className="mw-sell-ghost-btn"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> WhatsApp Us
              </a>
              <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                <Phone size={14} /> Call {PHONE_DISPLAY}
              </a>
              <Link className="mw-sell-ghost-btn" to="/track">
                Track Service
              </Link>
            </div>
            <div className="mw-sell-steps" aria-label="Service flow steps">
              {["Choose Category", "Workshop Department", "Service Details", "Submitted"].map(
                (label, i) => (
                  <span
                    key={label}
                    className={`mw-sell-step${i === stepIndex ? " mw-sell-step--active" : ""}`}
                  >
                    {i + 1}. {label}
                  </span>
                ),
              )}
            </div>
          </div>
        </section>

        {/* ---------------- Step 1: category grid ---------------- */}
        {step === "category" && (
          <section
            id="service-categories"
            className="mw-sell-section"
            aria-labelledby="service-cats-title"
          >
            <div className="home-container">
              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Choose vehicle category
              </p>
              <h2 id="service-cats-title" className="mw-sell-title">
                What needs <span>servicing?</span>
              </h2>
              <p className="mw-sell-text">
                Every category has its own service menu — pick yours to open the booking form with
                the right services, brands and models.
              </p>

              <div className="mw-sell-grid">
                {BUY_CATEGORY_LIST.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-category={item.id}
                    className="mw-sell-cat"
                    onClick={() => pickCategory(item.id)}
                    aria-label={`Service ${item.singular}`}
                  >
                    <span className="mw-sell-cat-media">
                      <img
                        src={item.image}
                        alt={`${item.label} illustrative vehicle photograph`}
                        width={720}
                        height={450}
                        loading="lazy"
                      />
                    </span>
                    <span className="mw-sell-cat-body">
                      <span className="mw-sell-cat-name">{item.label}</span>
                      <span className="mw-sell-cat-blurb">{item.blurb}</span>
                    </span>
                    <span className="mw-sell-cat-arrow" aria-hidden="true">
                      <ArrowRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Live leaderboard (premium glass cards) ---------------- */}
        {step === "category" && <LiveLeaderboard id="service-live-leaderboard-title" />}

        {/* Workshop owners: the authorized workshop lead form. */}
        {step === "category" && <AuthorizedWorkshopCta />}

        {/* ---------------- Fastest Service leaderboard ---------------- */}
        {step === "category" && Object.keys(leaderboard).length > 0 && (
          <section className="mw-sell-section" aria-labelledby="service-leaderboard-title">
            <div className="home-container">
              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Fastest service
              </p>
              <h2 id="service-leaderboard-title" className="mw-sell-title">
                Workshops ranked by <span>delivery time</span>
              </h2>
              <p className="mw-sell-text">
                Each service has one standard TAT. A workshop is ranked by its average completion
                time against that TAT, so the list compares like with like.
              </p>
              <div className="mw-sell-grid">
                {Object.entries(leaderboard).map(([serviceName, rows]) => (
                  <article key={serviceName} className="mw-sell-cat" data-testid="leaderboard-card">
                    <span className="mw-sell-cat-body">
                      <span className="mw-sell-cat-name">{serviceName}</span>
                      <span className="mw-sell-cat-blurb">{rows[0]?.standardTat} standard</span>
                      {rows.map((row) => (
                        <span key={row.partnerId} className="mw-sell-cat-blurb">
                          <Link
                            to="/workshop/$id"
                            params={{ id: row.partnerId }}
                            className="mw-srv-shop-link"
                          >
                            {row.name}
                          </Link>{" "}
                          · avg {row.averageHours}h · {row.onTimeShare}% on time · {row.jobs} job
                          {row.jobs === 1 ? "" : "s"}
                        </span>
                      ))}
                    </span>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 2: workshop department grid ---------------- */}
        {step === "departments" && category && (
          <section
            id="service-departments"
            className="mw-sell-section mw-srv-depts"
            aria-labelledby="service-depts-title"
          >
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button type="button" className="mw-sell-back" onClick={backToCategories}>
                  <ArrowLeft size={14} /> Change category
                </button>
                <span className="mw-sell-chip">
                  <img src={category.image} alt="" aria-hidden="true" width={34} height={24} />
                  <span>
                    Servicing <small>{category.label}</small>
                  </span>
                </span>
              </div>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Choose workshop department
              </p>
              <h2 id="service-depts-title" className="mw-sell-title">
                What kind of <span>work?</span>
              </h2>
              <p className="mw-sell-text">
                Pick the department closest to the job. Your enquiry goes to the workshop desk with
                this choice, so the right team can accept it and plan the visit.
              </p>

              <div className="mw-srv-dept-grid">
                {WORKSHOP_DEPARTMENTS.map((item) => {
                  const Icon = DEPARTMENT_ICON[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="mw-srv-dept"
                      data-department={item.id}
                      onClick={() => pickDepartment(item.id)}
                      aria-label={`${item.label} workshop department`}
                    >
                      <span className="mw-srv-dept-icon" aria-hidden="true">
                        <Icon size={20} />
                      </span>
                      <span className="mw-srv-dept-body">
                        <strong>{item.label}</strong>
                        <span>{item.blurb}</span>
                        <small>{item.examples}</small>
                      </span>
                      <span className="mw-srv-dept-foot">
                        From ₹{item.from.toLocaleString("en-IN")}
                        <ArrowRight size={15} aria-hidden="true" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 3: dynamic glass booking form ---------------- */}
        {step === "form" && category && department && (
          <section
            id="service-form"
            className="mw-sell-form-section"
            aria-labelledby="service-form-title"
          >
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button type="button" className="mw-sell-back" onClick={backToDepartments}>
                  <ArrowLeft size={14} /> Change department
                </button>
                <span className="mw-sell-chip">
                  <img src={category.image} alt="" aria-hidden="true" width={34} height={24} />
                  <span>
                    {department.label} <small>{category.label}</small>
                  </span>
                </span>
              </div>

              <form className="mw-sell-form" onSubmit={onSubmit}>
                <h2 id="service-form-title" className="mw-sell-form-title">
                  Book <span>{department.label}</span> Service
                </h2>
                <p className="mw-sell-form-sub">
                  {department.blurb} — options below are scoped to {category.label}. Fields marked *
                  are required.
                </p>

                {aiDiagnosis ? (
                  <div className="mw-sell-field mw-sell-field--full" data-testid="ai-diagnosis-banner">
                    <span className="mw-sell-field-label">AI Detected Issue</span>
                    <p className="mw-sell-form-note">
                      <strong>{aiDiagnosis.result.issue}</strong> — estimated{" "}
                      {`₹${aiDiagnosis.result.costLow.toLocaleString("en-IN")}`} to{" "}
                      {`₹${aiDiagnosis.result.costHigh.toLocaleString("en-IN")}`}. Reference{" "}
                      {aiDiagnosis.id}.
                    </p>
                  </div>
                ) : null}

                <div className="mw-sell-fields">
                  {bookedWorkshop ? (
                    <div className="mw-sell-field mw-sell-field--full" data-testid="booking-workshop">
                      <span className="mw-sell-field-label">Booking with</span>
                      <p className="mw-sell-form-note">
                        <strong>{bookedWorkshop.name}</strong> ({bookedWorkshop.city}). This job goes
                        straight to their desk after you submit.
                      </p>
                    </div>
                  ) : null}

                  {selectableWorkshops.length > 0 || bookedWorkshop ? (
                    <label className="mw-sell-field mw-sell-field--full">
                      <span className="mw-sell-field-label">
                        Choose workshop <small>— optional, shows their own rates</small>
                      </span>
                      <select
                        className="mw-sell-input"
                        value={bookedWorkshop?.partnerId ?? ""}
                        data-testid="booking-workshop-select"
                        onChange={(event) => {
                          const id = event.target.value;
                          setSelectedAddOns([]);
                          navigate({
                            to: "/services",
                            search: {
                              view: "form",
                              cat: category.id,
                              dept: department.id,
                              ...(id ? { workshop: id } : {}),
                            },
                          });
                        }}
                      >
                        <option value="">Any matching workshop</option>
                        {selectableWorkshops.map((shop) => (
                          <option key={shop.partnerId} value={shop.partnerId}>
                            {shop.name}
                          </option>
                        ))}
                        {bookedWorkshop &&
                        !selectableWorkshops.some(
                          (shop) => shop.partnerId === bookedWorkshop.partnerId,
                        ) ? (
                          <option value={bookedWorkshop.partnerId}>{bookedWorkshop.name}</option>
                        ) : null}
                      </select>
                    </label>
                  ) : null}

                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">Vehicle Number *</span>
                    <input
                      className="mw-sell-input mw-srv-plate-input"
                      type="text"
                      name="vehicleNumber"
                      required
                      maxLength={15}
                      placeholder="MH12AB4521"
                      data-testid="service-vehicle-number"
                    />
                  </label>

                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">
                      Chassis Number <small>— optional</small>
                    </span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="chassisNumber"
                      maxLength={30}
                      placeholder="Leave blank if you do not have it"
                      data-testid="service-chassis-number"
                    />
                  </label>

                  {/* CRITICAL — service type changes with the picked category */}
                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">Service Type *</span>
                    <select
                      name="serviceType"
                      required
                      defaultValue=""
                      className="mw-sell-input"
                      data-testid="service-type"
                      value={selectedService}
                      onChange={(event) => {
                        setSelectedService(event.target.value);
                        setSelectedAddOns([]);
                      }}
                    >
                      <option value="">Select service type</option>
                      {serviceTypes.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>

                  {/* TAT comes from the service, never from the workshop. */}
                  {serviceInfo && (
                    <div className="mw-sell-field mw-sell-field--full" data-testid="service-tat">
                      <span className="mw-sell-field-label">Delivery time</span>
                      <p className="mw-sell-form-note">
                        <strong>{serviceInfo.standardTat}</strong> for {serviceInfo.name} — this
                        time is set by the service and is the same at every workshop.
                        {isSameDay(serviceInfo.name) ? (
                          <span className="mw-sell-chip" data-testid="same-day-badge">
                            Same-Day Delivery
                          </span>
                        ) : null}
                      </p>
                      {serviceCity && cityMatchedWorkshops.length === 0 ? (
                        <div data-testid="workshop-city-routing">
                          <p className="mw-sell-form-note" data-testid="no-workshop-city">
                            No workshop available in {serviceCity} yet.
                          </p>
                          <label
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              marginTop: 6,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={nearbyOptIn}
                              onChange={(event) => setNearbyOptIn(event.target.checked)}
                              data-testid="service-nearby-optin"
                            />
                            <span>
                              Show nearby workshops within {MAX_NEARBY_KM} km (optional)
                            </span>
                          </label>
                          {nearbyOptIn ? (
                            nearbyMatchedWorkshops.length === 0 ? (
                              <p
                                className="mw-sell-form-note"
                                data-testid="no-workshop-nearby"
                              >
                                No workshop available nearby.
                              </p>
                            ) : (
                              <p
                                className="mw-sell-form-note"
                                data-testid="matching-workshops"
                              >
                                Nearby workshops within {MAX_NEARBY_KM} km:{" "}
                                {nearbyMatchedWorkshops.map((shop) => shop.name).join(", ")}.
                              </p>
                            )
                          ) : null}
                        </div>
                      ) : (
                        <p className="mw-sell-form-note" data-testid="matching-workshops">
                          {matchedWorkshops.length === 0
                            ? `No verified workshop can take this job yet. Send the enquiry and the desk will arrange one.`
                            : `Workshops that can take this job: ${matchedWorkshops
                                .map((shop) => shop.name)
                                .join(", ")}.`}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Selected workshop's own rate, add-ons and live total. */}
                  {bookedWorkshop && selectedService ? (
                    <div className="mw-sell-field mw-sell-field--full" data-testid="workshop-rate-quote">
                      <span className="mw-sell-field-label">
                        Workshop rate — {bookedWorkshop.name}
                      </span>
                      <p className="mw-sell-form-note">
                        <strong data-testid="workshop-rate-price">
                          {workshopRate > 0
                            ? `₹${workshopRate.toLocaleString("en-IN")}`
                            : "Rate on request"}
                        </strong>{" "}
                        for {workshopRateEntry?.serviceName ?? selectedService}
                        {workshopRate > 0
                          ? ` at ${bookedWorkshop.name}.`
                          : `. ${bookedWorkshop.name} has not listed a rate for this service, so the workshop will confirm the rate.`}
                      </p>
                      {bookedWorkshopAddOns.length > 0 ? (
                        <div data-testid="workshop-rate-addons">
                          <span className="mw-sell-field-label">
                            Optional add-ons <small>— tick the ones you want</small>
                          </span>
                          {bookedWorkshopAddOns.map((item) => (
                            <label
                              key={item.name}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                marginTop: 6,
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={selectedAddOns.includes(item.name)}
                                onChange={(event) =>
                                  setSelectedAddOns((prev) =>
                                    event.target.checked
                                      ? [...prev, item.name]
                                      : prev.filter((name) => name !== item.name),
                                  )
                                }
                                data-testid={`workshop-addon-${item.name
                                  .toLowerCase()
                                  .replace(/[^a-z0-9]+/g, "-")}`}
                              />
                              <span>
                                {item.name}{" "}
                                {item.price > 0
                                  ? `+ ₹${item.price.toLocaleString("en-IN")}`
                                  : "(price on request)"}
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : null}
                      <p className="mw-sell-form-note">
                        Estimated total:{" "}
                        <strong data-testid="booking-total">
                          {bookingTotal > 0
                            ? `₹${bookingTotal.toLocaleString("en-IN")}`
                            : "Rate on request"}
                        </strong>
                        {pickedAddOns.length > 0
                          ? ` (workshop rate${pickedAddOns.length === 1 ? " + 1 add-on" : ` + ${pickedAddOns.length} add-ons`})`
                          : " (workshop rate)"}
                      </p>
                    </div>
                  ) : null}

                  {/* Service Master price, add-on checkboxes and live total. */}
                  {masterService ? (
                    <div className="mw-sell-field mw-sell-field--full" data-testid="service-master-quote">
                      <span className="mw-sell-field-label">Service price</span>
                      <p className="mw-sell-form-note">
                        <strong data-testid="service-master-price">
                          {masterService.basePrice > 0
                            ? `₹${masterService.basePrice.toLocaleString("en-IN")}`
                            : "Price on request"}
                        </strong>{" "}
                        for {masterService.serviceName} ({masterService.category}) ·{" "}
                        {masterService.pricingType} pricing. The workshop confirms the final amount
                        after inspection.
                      </p>
                      {masterService.addOns.length > 0 ? (
                        <div data-testid="service-addons">
                          <span className="mw-sell-field-label">
                            Optional add-ons <small>— tick the ones you want</small>
                          </span>
                          {masterService.addOns.map((item) => (
                            <label
                              key={item.name}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                marginTop: 6,
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={selectedAddOns.includes(item.name)}
                                onChange={(event) =>
                                  setSelectedAddOns((prev) =>
                                    event.target.checked
                                      ? [...prev, item.name]
                                      : prev.filter((name) => name !== item.name),
                                  )
                                }
                                data-testid={`service-addon-${item.name
                                  .toLowerCase()
                                  .replace(/[^a-z0-9]+/g, "-")}`}
                              />
                              <span>
                                {item.name}{" "}
                                {item.price > 0
                                  ? `+ ₹${item.price.toLocaleString("en-IN")}`
                                  : "(price on request)"}
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : null}
                      <p className="mw-sell-form-note">
                        Estimated total:{" "}
                        <strong data-testid="booking-total">
                          {bookingTotal > 0
                            ? `₹${bookingTotal.toLocaleString("en-IN")}`
                            : "Price on request"}
                        </strong>
                        {pickedAddOns.length > 0
                          ? ` (base price${pickedAddOns.length === 1 ? " + 1 add-on" : ` + ${pickedAddOns.length} add-ons`})`
                          : " (base price)"}
                      </p>
                    </div>
                  ) : null}

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Brand *</span>
                    <select
                      name="brand"
                      required
                      className="mw-sell-input"
                      value={safeBrand}
                      onChange={(event) => setBrand(event.target.value)}
                    >
                      <option value="">Select brand</option>
                      {brands.map((b) => (
                        <option key={b.brand} value={b.brand}>
                          {b.brand}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Model *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="model"
                      required
                      maxLength={60}
                      list="service-models"
                      placeholder={
                        safeBrand
                          ? `e.g. ${modelSuggestions[0] ?? "Model"}`
                          : "Select a brand first"
                      }
                      disabled={!safeBrand}
                    />
                    <datalist id="service-models">
                      {modelSuggestions.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">
                      Year{" "}
                      <small>
                        ({BUY_YEAR_MIN}–{BUY_YEAR_MAX})
                      </small>{" "}
                      *
                    </span>
                    <select name="year" required defaultValue="" className="mw-sell-input">
                      <option value="">Select year</option>
                      {YEARS.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Fuel Type *</span>
                    <select name="fuel" required defaultValue="" className="mw-sell-input">
                      <option value="">Select fuel</option>
                      {fuels.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">City *</span>
                    <select
                      className="mw-sell-input"
                      name="city"
                      required
                      value={serviceCity}
                      onChange={(event) => {
                        setServiceCity(event.target.value);
                        setNearbyOptIn(false);
                      }}
                      data-testid="service-city"
                    >
                      <option value="">Select city</option>
                      {!cityInOptions && serviceCity ? (
                        <option value={serviceCity}>{serviceCity}</option>
                      ) : null}
                      {cityOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">
                      Pincode <small>— optional, for nearby workshops</small>
                    </span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      inputMode="numeric"
                      name="pincode"
                      maxLength={6}
                      value={servicePincode}
                      onChange={(event) =>
                        setServicePincode(event.target.value.replace(/\D+/g, "").slice(0, 6))
                      }
                      placeholder="e.g. 456001"
                      data-testid="service-pincode"
                    />
                  </label>

                  {/* Part 1 — auto GPS location with a manual address / pincode option */}
                  <div className="mw-geo-card mw-sell-field--full" data-testid="booking-location">
                    <div className="mw-geo-head">
                      <span className="mw-geo-title">
                        <MapPin size={15} /> Pickup location
                      </span>
                      <span className="mw-geo-mode" data-testid="location-mode">
                        {locationMode === "auto" ? "Auto GPS" : "Manual address / pincode"}
                      </span>
                    </div>

                    {locationMode === "auto" ? (
                      geoStatus === "loading" ? (
                        <p className="mw-sell-form-note" data-testid="location-loading">
                          <Crosshair size={14} /> Detecting your current location… Allow location
                          access in the browser prompt.
                        </p>
                      ) : geoStatus === "ready" && geo ? (
                        <div className="mw-geo-detected" data-testid="detected-location">
                          <div>
                            <strong>{geo.label}</strong>
                            <small>
                              GPS {geo.lat.toFixed(4)}, {geo.lng.toFixed(4)}
                              {serviceCity ? ` · ${serviceCity}` : ""}
                              {servicePincode ? ` · ${servicePincode}` : ""}
                            </small>
                          </div>
                          <button
                            type="button"
                            className="mw-sell-ghost-btn"
                            onClick={() => setLocationMode("manual")}
                            data-testid="location-change"
                          >
                            Change
                          </button>
                        </div>
                      ) : (
                        <div className="mw-geo-detected" data-testid="location-error-card">
                          <div>
                            <strong>Location not detected</strong>
                            <small>{geoError ?? "Enter the address or pincode below."}</small>
                          </div>
                          <div className="mw-geo-actions">
                            <button
                              type="button"
                              className="mw-sell-ghost-btn"
                              onClick={() => void fetchMyLocation()}
                              data-testid="location-retry"
                            >
                              <Crosshair size={13} /> Use my current location
                            </button>
                            <button
                              type="button"
                              className="mw-sell-ghost-btn"
                              onClick={() => setLocationMode("manual")}
                              data-testid="location-enter-manual"
                            >
                              Enter Address / Pincode
                            </button>
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="mw-geo-manual" data-testid="location-manual">
                        <p className="mw-sell-form-note">
                          Enter your pickup address, city and pincode below — or go back to the
                          auto detected location.
                        </p>
                        <button
                          type="button"
                          className="mw-sell-ghost-btn"
                          onClick={() => void fetchMyLocation()}
                          data-testid="location-use-gps"
                        >
                          <Crosshair size={13} /> Use my current location
                        </button>
                      </div>
                    )}
                  </div>

                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">
                      Pickup address / landmark <small>— pickup address or city</small> *
                    </span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="location"
                      required
                      maxLength={140}
                      placeholder="Pickup address or city"
                      value={locationText}
                      onChange={(event) => setLocationText(event.target.value)}
                      data-testid="service-location"
                    />
                  </label>

                  {/* Part 2 — live nearby workshops map (before booking) */}
                  {mapCenter && nearbyResult ? (
                    <div className="mw-sell-field mw-sell-field--full">
                      <NearbyWorkshopsMap
                        center={mapCenter}
                        result={nearbyResult}
                        selectedId={mapSelectedId}
                        onSelect={setMapSelectedId}
                        onBook={(partnerId) => {
                          navigate({
                            to: "/services",
                            search: {
                              view: "form",
                              cat: category.id,
                              dept: department.id,
                              workshop: partnerId,
                            },
                          });
                        }}
                      />
                    </div>
                  ) : null}

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Preferred Date *</span>
                    <input className="mw-sell-input" type="date" name="date" required min={today} />
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Preferred Time Slot *</span>
                    <select name="time" required defaultValue="" className="mw-sell-input">
                      <option value="">Select time slot</option>
                      {TIME_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="mw-sell-fields">
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Customer Name *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="name"
                      required
                      maxLength={80}
                      placeholder="Your full name"
                      defaultValue={leadGate.customer?.name ?? ""}
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Mobile Number *</span>
                    <input
                      className="mw-sell-input"
                      type="tel"
                      name="mobile"
                      required
                      maxLength={15}
                      pattern="[0-9+ ]{10,15}"
                      placeholder="10-digit mobile"
                      defaultValue={leadGate.mobile ?? ""}
                    />
                  </label>
                </div>

                <div className="mw-sell-fields">
                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">
                      Describe the issue <small>— optional</small>
                    </span>
                    <textarea
                      className="mw-sell-input"
                      name="description"
                      rows={3}
                      maxLength={600}
                      defaultValue={
                        aiDiagnosis
                          ? `${aiDiagnosis.result.issue} — ${aiDiagnosis.result.summary}`
                          : ""
                      }
                      placeholder="e.g. AC not cooling at idle, noise over speed breakers…"
                      data-testid="service-description"
                    />
                  </label>

                  <div className="mw-sell-photos">
                    <span className="mw-sell-field-label">
                      Photo Upload <small>— optional, helps us prepare</small>
                    </span>
                    <div className="mw-sell-photo-actions">
                      <button
                        type="button"
                        className="mw-sell-photo-add"
                        onClick={() => photoRef.current?.click()}
                      >
                        <ImagePlus size={15} /> Add Photos
                      </button>
                      <span className="mw-sell-photo-hint">
                        {photos.length > 0
                          ? `${photos.length} photo${photos.length === 1 ? "" : "s"} attached`
                          : "No photos yet — photos of the issue help us prepare."}
                      </span>
                    </div>
                    <input
                      ref={photoRef}
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(event) => {
                        void addPhotos(event.target.files);
                        event.target.value = "";
                      }}
                    />
                    {photos.length > 0 && (
                      <div className="mw-sell-photo-list">
                        {photos.map((photo) => (
                          <figure key={photo.id} className="mw-sell-photo">
                            <img src={photo.dataUrl} alt={photo.label} />
                            <button
                              type="button"
                              className="mw-sell-photo-remove"
                              aria-label={`Remove photo ${photo.name}`}
                              onClick={() =>
                                setPhotos((prev) => prev.filter((x) => x.id !== photo.id))
                              }
                            >
                              <Trash2 size={13} />
                            </button>
                          </figure>
                        ))}
                      </div>
                    )}

                    {/* Part 5 — optional voice note, record (max 30 s) or upload */}
                    <div className="mw-voice-box" data-testid="voice-note-box">
                      <span className="mw-sell-field-label">
                        Voice Note <small>— optional, max 30 seconds</small>
                      </span>
                      <div className="mw-voice-actions">
                        {recording ? (
                          <button
                            type="button"
                            className="mw-sell-photo-add is-recording"
                            onClick={stopVoiceRecording}
                            data-testid="voice-stop"
                          >
                            <Square size={13} /> Stop recording · {recordSeconds}s / 30s
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="mw-sell-photo-add"
                            onClick={() => void startVoiceRecording()}
                            data-testid="voice-record"
                          >
                            <Mic size={15} /> Record voice note
                          </button>
                        )}
                        <button
                          type="button"
                          className="mw-sell-photo-add"
                          onClick={() => voiceInputRef.current?.click()}
                          data-testid="voice-upload"
                        >
                          <Volume2 size={15} /> Upload voice note
                        </button>
                        <input
                          ref={voiceInputRef}
                          type="file"
                          accept="audio/*"
                          hidden
                          onChange={(event) => {
                            void addVoiceFile(event.target.files?.[0]);
                            event.target.value = "";
                          }}
                          data-testid="voice-file-input"
                        />
                      </div>
                      {voiceNote ? (
                        <div className="mw-voice-player" data-testid="voice-note-attached">
                          <Volume2 size={15} />
                          <audio controls src={voiceNote.dataUrl} data-testid="voice-note-audio" />
                          <small>
                            {voiceNote.name} · {voiceNote.durationSec}s
                          </small>
                          <button
                            type="button"
                            className="mw-sell-photo-remove"
                            aria-label="Remove voice note"
                            onClick={() => setVoiceNote(null)}
                            data-testid="voice-remove"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ) : (
                        <span className="mw-sell-photo-hint">
                          {recording
                            ? "Recording… tap stop when done."
                            : "No voice note yet — describe the issue in your own voice."}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {error && (
                  <p className="mw-sell-error" role="alert">
                    {error}
                  </p>
                )}

                <FormShield containerRef={recaptchaRef} ready={true} />

                <div className="mw-sell-form-foot">
                  <button type="submit" className="mw-sell-submit">
                    Send Workshop Enquiry
                  </button>
                  <LeadLoginNotice
                    signedIn={leadGate.signedIn}
                    blocked={leadGate.blocked}
                  />
                  <p className="mw-sell-form-note">
                    Your enquiry — {department.label}, vehicle, issue, pickup location and preferred
                    slot — is sent to the workshop desk. Protected with reCAPTCHA and bot checks.
                  </p>
                </div>
              </form>
            </div>
          </section>
        )}

        {/* ---------------- Step 4: success ---------------- */}
        {step === "done" && category && submission && (
          <section id="service-done" className="home-container">
            <div className="mw-sell-done">
              <CheckCircle2
                className="mw-sell-done-icon"
                size={44}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h2 className="mw-sell-done-title">
                Workshop Enquiry Received — a partner will accept it shortly.
              </h2>
              <p className="mw-sell-done-text">
                Thanks {submission.name} — your {submission.departmentLabel} enquiry for{" "}
                {submission.vehicle} ({submission.vehicleNumber}) is now in the workshop portal. The
                workshop will accept it and either arrange a pickup or ask you to visit. Track this
                page for the final estimate.
              </p>
              {submission.routingNote ? (
                <p className="mw-srv-enquiry-ref" data-testid="routing-note">
                  {submission.routingNote}
                </p>
              ) : null}
              <div className="mw-sell-done-summary">
                <span>{submission.categoryLabel}</span>
                <span>{submission.departmentLabel}</span>
                <span>{submission.serviceType}</span>
                <span>{submission.vehicle}</span>
                <span>{submission.vehicleNumber}</span>
                <span>{submission.slot}</span>
              </div>
              <p className="mw-srv-enquiry-ref" data-testid="enquiry-reference">
                Workshop enquiry <strong>{submission.enquiryId}</strong>
              </p>

              {/* Live tracking — unique ID for this booking. */}
              <div className="mw-srv-trackid" data-testid="tracking-id">
                <span className="mw-srv-trackid-label">Your Tracking ID</span>
                <strong className="mw-srv-trackid-value">{submission.trackingId}</strong>
                <p className="mw-srv-trackid-note">Save this ID to track your service.</p>
              </div>

              <p className="mw-sell-done-note">
                Your enquiry is stored in the Supabase-backed workshop record and shared with the
                workshop desk. The checklist and final estimate appear here on Track Service once
                the vehicle is received.
              </p>
              <div className="mw-sell-done-actions">
                <Link className="mw-sell-submit" to="/track" search={{ id: submission.trackingId }}>
                  Track My Service
                </Link>
                <button type="button" className="mw-sell-submit" onClick={restart}>
                  Book Another Service
                </button>
                <a
                  className="mw-sell-ghost-btn"
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>
                <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                  <Phone size={14} /> Call {PHONE_DISPLAY}
                </a>
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
