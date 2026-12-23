/**
 * Location helpers for the workshop booking flow.
 *
 * The customer location comes from the browser GPS (with a manual address /
 * pincode fallback). Workshop coordinates come from the workshop profile
 * (set once from the Workshop Portal → Profile), or a stable approximate point
 * for the workshop's city + pincode when the profile has no GPS point yet.
 *
 * All distances are straight-line kilometres (haversine), so the same code
 * drives the 3–5 km / 10 km nearby search and the live pickup map.
 */
import { CITY_OPTIONS, cityInfo } from "@/lib/location-prefs";

export type LatLng = { lat: number; lng: number };

const DEFAULT_CENTER: LatLng = { lat: 22.7196, lng: 75.8577 };

export function validCoords(lat: unknown, lng: unknown): LatLng | null {
  const a = typeof lat === "number" ? lat : Number(lat);
  const b = typeof lng === "number" ? lng : Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  if (a === 0 && b === 0) return null;
  return { lat: a, lng: b };
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function hashText(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/** Nearest known city from the city table, or null when nothing is close. */
export function nearestCity(lat: number, lng: number): string {
  let best = CITY_OPTIONS[0]!;
  let bestKm = Infinity;
  for (const city of CITY_OPTIONS) {
    const km = haversineKm({ lat, lng }, { lat: city.lat, lng: city.lng });
    if (km < bestKm) {
      bestKm = km;
      best = city;
    }
  }
  return best.name;
}

function cityForPincode(pincode: string): string {
  if (pincode.length < 3) return "";
  const match = CITY_OPTIONS.find((city) => city.pincode.slice(0, 3) === pincode.slice(0, 3));
  return match?.name ?? "";
}

/**
 * Approximate coordinates for a city + pincode pair. A small stable offset
 * (within about 3 km) keeps different pincodes in the same city apart on the
 * map instead of stacking every pin on one point.
 */
export function locationCoords(
  city: string | null | undefined,
  pincode: string | null | undefined,
): LatLng | null {
  const pin = (pincode ?? "").replace(/\D/g, "");
  const name = (city ?? "").trim() || cityForPincode(pin);
  if (!name) return null;
  const info = cityInfo(name);
  if (!info) return null;
  if (pin.length < 3) return { lat: info.lat, lng: info.lng };
  const seed = hashText(`${name}|${pin}`);
  const dLat = (((seed % 61) - 30) / 1000) * 0.05;
  const dLng = ((((seed >> 5) % 61) - 30) / 1000) * 0.05;
  const lngScale = Math.max(0.2, Math.cos((info.lat * Math.PI) / 180));
  return { lat: info.lat + dLat, lng: info.lng + dLng / lngScale };
}

/** A workshop's map point: its own saved GPS point first, else city + pincode. */
export function profileCoords(profile: {
  lat?: number | null | undefined;
  lng?: number | null | undefined;
  city?: string | null | undefined;
  pincode?: string | null | undefined;
}): LatLng | null {
  return validCoords(profile.lat, profile.lng) ?? locationCoords(profile.city, profile.pincode);
}

/** Customer point from the booking record: GPS first, else city + pincode. */
export function enquiryCoords(job: {
  lat?: number | null | undefined;
  lng?: number | null | undefined;
  city?: string | null | undefined;
  pincode?: string | null | undefined;
}): LatLng | null {
  return validCoords(job.lat, job.lng) ?? locationCoords(job.city, job.pincode);
}

/**
 * Road distance in km from the customer to a workshop.
 *
 * GPS points win when both sides have coordinates. Without them the older
 * pincode-prefix heuristic is kept, so existing bookings route exactly as
 * before.
 */
export function workshopDistanceKm(
  job: {
    city?: string | null | undefined;
    pincode?: string | null | undefined;
    lat?: number | null | undefined;
    lng?: number | null | undefined;
  },
  profile: {
    city: string;
    pincode: string;
    lat?: number | null | undefined;
    lng?: number | null | undefined;
  },
): number | null {
  const customer = enquiryCoords(job);
  const shop = profileCoords(profile);
  if (customer && shop) {
    return Math.round(haversineKm(customer, shop) * 10) / 10;
  }
  const jobPin = (job.pincode ?? "").replace(/\D/g, "");
  const shopPin = (profile.pincode ?? "").replace(/\D/g, "");
  if (jobPin.length >= 6 && shopPin.length >= 6) {
    if (jobPin === shopPin) return 2;
    if (jobPin.slice(0, 4) === shopPin.slice(0, 4)) return 4;
    if (jobPin.slice(0, 3) === shopPin.slice(0, 3)) return 8;
    if (jobPin.slice(0, 2) === shopPin.slice(0, 2)) return 12;
    return 60;
  }
  const sameCity =
    (job.city ?? "").trim().toLowerCase() === profile.city.trim().toLowerCase() &&
    Boolean((job.city ?? "").trim());
  if (sameCity) return 5;
  return null;
}

/** Format a distance for display: "1.2 km" or "800 m". */
export function formatKm(km: number): string {
  if (!Number.isFinite(km)) return "";
  if (km < 1) return `${Math.max(50, Math.round(km * 1000))} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/* ------------------------------------------------------------ browser GPS */

export type BrowserLocation = LatLng & {
  /** Human-readable label from reverse geocoding, or a short fallback. */
  label: string;
  city: string;
  pincode: string;
};

export function getBrowserPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("This browser cannot read your location. Enter the address instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Enter the address or pincode instead."
            : error.code === error.POSITION_UNAVAILABLE
              ? "Your location is not available right now. Enter the address or pincode instead."
              : "Location request timed out. Enter the address or pincode instead.";
        reject(new Error(message));
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60_000 },
    );
  });
}

type ReverseResult = { label: string; city: string; pincode: string };

/** Free OpenStreetMap reverse geocoding. Falls back to the nearest city. */
async function reverseGeocode(point: LatLng): Promise<ReverseResult | null> {
  if (typeof fetch === "undefined") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${point.lat}&lon=${point.lng}`,
      { signal: controller.signal, headers: { Accept: "application/json" } },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      display_name?: string;
      address?: {
        road?: string;
        neighbourhood?: string;
        suburb?: string;
        city?: string;
        town?: string;
        village?: string;
        state_district?: string;
        state?: string;
        postcode?: string;
      };
    };
    const address = data.address ?? {};
    const city =
      address.city ?? address.town ?? address.village ?? address.state_district ?? "";
    const parts = [
      address.road ?? address.neighbourhood ?? address.suburb,
      city,
      address.state,
      address.postcode,
    ].filter(Boolean);
    const label = parts.length ? parts.join(", ") : (data.display_name ?? "");
    if (!label) return null;
    return { label: label.slice(0, 140), city, pincode: (address.postcode ?? "").replace(/\D/g, "").slice(0, 6) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** GPS fix plus a readable label, city and pincode when available. */
export async function detectBrowserLocation(): Promise<BrowserLocation> {
  const point = await getBrowserPosition();
  const geocoded = await reverseGeocode(point);
  const nearest = nearestCity(point.lat, point.lng);
  const city = geocoded?.city?.trim() || nearest;
  const pincode = geocoded?.pincode ?? "";
  const label =
    geocoded?.label ||
    `Near ${nearest}${pincode ? ` ${pincode}` : ""} (${point.lat.toFixed(3)}, ${point.lng.toFixed(3)})`;
  return { ...point, label, city, pincode };
}

export { DEFAULT_CENTER };
