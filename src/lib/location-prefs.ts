import { useSyncExternalStore } from "react";

/**
 * Customer location preference — city + optional pincode, saved on this device.
 *
 * Listing pages use the saved city as their default filter. When the selected
 * city has no results, the customer may switch on a nearby filter limited to
 * 10 km or 20 km. There is no 50 km option.
 *
 * Nearby is pincode based (same first 3 digits = nearby) or city-to-city
 * distance, whichever matches.
 */

export type NearbyRadius = 10 | 20 | null;

export type LocationPrefs = {
  city: string;
  pincode: string;
  radius: NearbyRadius;
};

export type CityInfo = {
  name: string;
  /** Representative pincode prefix for the city, used when a listing has no pincode. */
  pincode: string;
  lat: number;
  lng: number;
};

export const CITY_OPTIONS: CityInfo[] = [
  { name: "Indore", pincode: "452001", lat: 22.7196, lng: 75.8577 },
  { name: "Bhopal", pincode: "462001", lat: 23.2599, lng: 77.4126 },
  { name: "Ujjain", pincode: "456001", lat: 23.1765, lng: 75.7885 },
  { name: "Dewas", pincode: "455001", lat: 22.9676, lng: 76.0553 },
  { name: "Jabalpur", pincode: "482001", lat: 23.1815, lng: 79.9864 },
  { name: "Gwalior", pincode: "474001", lat: 26.2183, lng: 78.1828 },
];

export const CITY_NAMES: string[] = CITY_OPTIONS.map((item) => item.name);
export const DEFAULT_CITY = "Indore";
export const MAX_NEARBY_KM = 20;

const KEY = "mw_location_prefs_v1";
const EMPTY: LocationPrefs = { city: "", pincode: "", radius: null };

export function normalizeCity(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  const match = CITY_NAMES.find((name) => name.toLowerCase() === text.toLowerCase());
  if (match) return match;
  return text.replace(/\s+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function sameCity(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeCity(a).toLowerCase();
  const right = normalizeCity(b).toLowerCase();
  return Boolean(left) && left === right;
}

export function cityInfo(city: string | null | undefined): CityInfo | null {
  return CITY_OPTIONS.find((item) => sameCity(item.name, city)) ?? null;
}

export function cityPincode(city: string | null | undefined): string {
  return cityInfo(city)?.pincode ?? "";
}

/** First 3 digits of two pincodes match → treat the places as nearby. */
export function pincodePrefixMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = (a ?? "").replace(/\D+/g, "");
  const right = (b ?? "").replace(/\D+/g, "");
  return left.length >= 3 && right.length >= 3 && left.slice(0, 3) === right.slice(0, 3);
}

function toRad(value: number): number {
  return (value * Math.PI) / 180;
}

/** Straight-line distance between two known cities in kilometres. */
export function cityDistanceKm(
  fromCity: string | null | undefined,
  toCity: string | null | undefined,
): number | null {
  const a = cityInfo(fromCity);
  const b = cityInfo(toCity);
  if (!a || !b) return null;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export type LocationItem = {
  city?: string | null;
  pincode?: string | null;
};

/**
 * Distance from the saved location to one listing or partner, in kilometres.
 * Returns null when the item has no city (it is then hidden from a filtered
 * view). Same city = 0. A matching pincode prefix counts as 8 km.
 */
export function distanceFromPrefs(
  item: LocationItem,
  prefs: Pick<LocationPrefs, "city" | "pincode">,
): number | null {
  const itemCity = (item.city ?? "").trim();
  if (!itemCity) return null;
  if (sameCity(itemCity, prefs.city)) return 0;
  const itemPin = item.pincode?.trim() || cityPincode(itemCity);
  if (prefs.pincode && itemPin && pincodePrefixMatch(prefs.pincode, itemPin)) return 8;
  return cityDistanceKm(prefs.city, itemCity);
}

/** True when the item sits inside the chosen radius of the saved location. */
export function withinNearbyRadius(
  item: LocationItem,
  prefs: Pick<LocationPrefs, "city" | "pincode">,
  radiusKm: number,
): boolean {
  if (!prefs.city) return false;
  const safeRadius = Math.min(radiusKm, MAX_NEARBY_KM);
  const distance = distanceFromPrefs(item, prefs);
  return distance !== null && distance <= safeRadius;
}

/** Find a known city name inside free text such as a pickup address. */
export function detectCity(text: string | null | undefined): string {
  const value = (text ?? "").toLowerCase();
  if (!value) return "";
  for (const city of CITY_NAMES) {
    if (new RegExp(`(^|[^a-z])${city.toLowerCase()}([^a-z]|$)`).test(value)) return city;
  }
  return "";
}

/* ------------------------------------------------------------------ store */

function parsePrefs(raw: unknown): LocationPrefs {
  if (!raw || typeof raw !== "object") return EMPTY;
  const value = raw as Partial<Record<keyof LocationPrefs, unknown>>;
  const city = normalizeCity(typeof value.city === "string" ? value.city : "");
  const pincode =
    typeof value.pincode === "string" ? value.pincode.replace(/\D+/g, "").slice(0, 6) : "";
  const radius =
    value.radius === 10 || value.radius === 20 ? value.radius : null;
  return { city, pincode, radius };
}

function readFromStorage(): LocationPrefs {
  if (typeof window === "undefined") return EMPTY;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    return parsePrefs(parsed);
  } catch {
    return EMPTY;
  }
}

let snapshot: LocationPrefs = readFromStorage();
const listeners = new Set<() => void>();

function refresh() {
  snapshot = readFromStorage();
  listeners.forEach((listener) => listener());
}

function write(patch: Partial<LocationPrefs>) {
  snapshot = { ...snapshot, ...patch };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(snapshot));
    } catch {
      /* storage blocked — the in-memory value still applies for this visit */
    }
  }
  listeners.forEach((listener) => listener());
}

export function subscribeLocationPrefs(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }
  return () => {
    listeners.delete(listener);
  };
}

export const getLocationPrefs = (): LocationPrefs => snapshot;

export function useLocationPrefs(): LocationPrefs {
  return useSyncExternalStore(
    subscribeLocationPrefs,
    getLocationPrefs,
    () => EMPTY,
  );
}

/** Save the selected city. Changing city clears any nearby radius. */
export function setPreferredCity(city: string | null | undefined) {
  const nextCity = normalizeCity(city);
  const changing = !sameCity(nextCity, snapshot.city);
  write({
    city: nextCity,
    radius: changing ? null : snapshot.radius,
  });
}

export function setPreferredPincode(pincode: string) {
  write({ pincode: pincode.replace(/\D+/g, "").slice(0, 6) });
}

export function setNearbyRadius(radius: NearbyRadius) {
  write({ radius });
}
