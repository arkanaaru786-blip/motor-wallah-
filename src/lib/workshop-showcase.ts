/**
 * Public workshop profile content (the Google-My-Business style page).
 *
 * The workshop records themselves live in `workshop-services.ts` (level, skills,
 * area, parking, verification). This file adds only the public-facing showcase
 * around a record: the address line, cover and gallery photos, and customer
 * reviews. Nothing here changes how a workshop is ranked or matched for a job.
 *
 * Photos are local files under /images/workshop so the page works offline.
 */
import { workshopProfile, type WorkshopProfile } from "@/lib/workshop-services";
import { listWorkshopReviews } from "@/lib/workshop-reviews";

export type ShowcaseMedia = {
  id: string;
  src: string;
  /** `video` entries play in the lightbox; no video is seeded yet. */
  type: "photo" | "video";
  caption: string;
};

export type ShowcaseReview = {
  id: string;
  author: string;
  rating: number;
  date: string;
  serviceType: string;
  vehicle: string;
  text: string;
  media: ShowcaseMedia[];
  /** Live reviews say whether the customer had a booking on record. */
  live?: boolean;
  verified?: boolean;
};

export type WorkshopShowcase = {
  address: string;
  locality: string;
  timings: string;
  cover: string;
  gallery: ShowcaseMedia[];
  reviews: ShowcaseReview[];
  rating: number;
  reviewCount: number;
};

const PHOTO = (name: string, caption: string): ShowcaseMedia => ({
  id: name,
  src: `/images/workshop/${name}.jpg`,
  type: "photo",
  caption,
});

const COVER = "/images/workshop/cover.jpg";

const GALLERY_CATALOG: Record<string, ShowcaseMedia> = {
  floor: PHOTO("cover", "Workshop floor"),
};

/** Gallery photos come from real customer reviews only. */
function galleryFor(profile: WorkshopProfile): ShowcaseMedia[] {
  const seen = new Set<string>();
  const items: ShowcaseMedia[] = [];
  for (const review of listWorkshopReviews(profile.partnerId)) {
    for (const item of review.media) {
      if (seen.has(item.src)) continue;
      seen.add(item.src);
      items.push({ id: item.id, src: item.src, type: item.type, caption: item.name || "Customer work photo" });
    }
  }
  return items.slice(0, 6);
}

/** The full public page data for one workshop, or null when the ID is unknown. */
export function workshopShowcase(partnerId: string): {
  profile: WorkshopProfile;
  showcase: WorkshopShowcase;
} | null {
  const profile = workshopProfile(partnerId);
  if (!profile) return null;

  // Each card says whether the customer had a booking on record.
  const live: ShowcaseReview[] = listWorkshopReviews(profile.partnerId).map((review) => ({
    id: review.id,
    author: review.author,
    rating: review.rating,
    date: review.createdAt.slice(0, 10),
    serviceType: review.serviceType || "Workshop service",
    vehicle: review.vehicle,
    text: review.text,
    live: true,
    verified: review.verified,
    media: review.media.map((item) => ({
      id: item.id,
      src: item.src,
      type: item.type,
      caption: item.name || `${review.author} review media`,
    })),
  }));
  // Once a workshop has a review record, the page shows only real reviews —
  // hidden ones included in the count, so hiding never brings samples back.
  // Only real customer reviews are shown: no sample review is generated.
  const reviews = live;
  const address = { line: "Service Road, Main Market", locality: profile.city };
  const rating =
    reviews.length > 0
      ? Math.round((reviews.reduce((sum, row) => sum + row.rating, 0) / reviews.length) * 10) / 10
      : 0;

  return {
    profile,
    showcase: {
      address: `${address.line}, ${profile.city} ${profile.pincode}`.replace(/\s+/g, " ").trim(),
      locality: address.locality,
      timings: "Mon–Sat, 9:30 AM – 7:30 PM",
      cover: COVER,
      gallery: galleryFor(profile),
      reviews,
      rating,
      reviewCount: reviews.length,
    },
  };
}

/** Google Maps directions for the workshop address. */
export function directionsUrl(workshopName: string, address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${workshopName}, ${address}`)}`;
}

/** Two-letter mark for the logo tile when a workshop has no uploaded logo. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "MW";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
}
