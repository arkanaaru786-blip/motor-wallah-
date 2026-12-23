/**
 * Nearby workshops for the live map (Part 2).
 *
 * First looks for workshops within 5 km. When none are that close, the search
 * expands to 10 km and adds the note "No workshop within 5 km — expanded
 * search to 10 km.". Results are sorted by Trust Score, highest first (Part 7).
 */
import { workshopLiveStatus, type WorkshopLiveStatus } from "@/lib/workshop-live";
import { workshopTrust, type WorkshopTrust } from "@/lib/workshop-trust";
import { profileCoords, workshopDistanceKm, type LatLng } from "@/lib/workshop-geo";

export const NEARBY_FIRST_RADIUS_KM = 5;
export const NEARBY_SECOND_RADIUS_KM = 10;
export const EXPANDED_RADIUS_NOTE = "No workshop within 5 km — expanded search to 10 km.";
export const NO_NEARBY_NOTE = "No workshop available nearby.";

export type NearbyWorkshop = {
  partnerId: string;
  name: string;
  city: string;
  pincode: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number;
  trust: WorkshopTrust;
  live: WorkshopLiveStatus;
};

export type NearbyResult = {
  items: NearbyWorkshop[];
  radiusKm: number | null;
  note: string | null;
  expanded: boolean;
};

type NearbyProfile = {
  partnerId: string;
  name: string;
  city: string;
  pincode: string;
  addressLine?: string | undefined;
  landmark?: string | undefined;
  lat?: number | undefined;
  lng?: number | undefined;
};

export function nearbyWorkshopsFor(
  job: LatLng & { city?: string | undefined; pincode?: string | undefined },
  profiles: NearbyProfile[],
): NearbyResult {
  const withDistance: NearbyWorkshop[] = [];
  for (const profile of profiles) {
    const point = profileCoords(profile);
    if (!point) continue;
    const distance = workshopDistanceKm(job, profile);
    if (distance === null || !Number.isFinite(distance)) continue;
    withDistance.push({
      partnerId: profile.partnerId,
      name: profile.name,
      city: profile.city,
      pincode: profile.pincode,
      address: [profile.addressLine, profile.landmark, profile.city]
        .filter(Boolean)
        .join(", "),
      lat: point.lat,
      lng: point.lng,
      distanceKm: Math.round(distance * 10) / 10,
      trust: workshopTrust(profile.partnerId),
      live: workshopLiveStatus(profile.partnerId),
    });
  }

  const byTrust = (a: NearbyWorkshop, b: NearbyWorkshop) =>
    b.trust.score - a.trust.score || a.distanceKm - b.distanceKm;

  const within5 = withDistance
    .filter((item) => item.distanceKm <= NEARBY_FIRST_RADIUS_KM)
    .sort(byTrust);
  if (within5.length > 0) {
    return { items: within5, radiusKm: NEARBY_FIRST_RADIUS_KM, note: null, expanded: false };
  }
  const within10 = withDistance
    .filter((item) => item.distanceKm <= NEARBY_SECOND_RADIUS_KM)
    .sort(byTrust);
  if (within10.length > 0) {
    return {
      items: within10,
      radiusKm: NEARBY_SECOND_RADIUS_KM,
      note: EXPANDED_RADIUS_NOTE,
      expanded: true,
    };
  }
  return { items: [], radiusKm: null, note: NO_NEARBY_NOTE, expanded: false };
}
