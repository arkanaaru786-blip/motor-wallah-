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
import { allWorkshopReviews, listWorkshopReviews } from "@/lib/workshop-reviews";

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
  denting: PHOTO("denting", "Door panel dent pulled and levelled — Maruti Swift"),
  paint: PHOTO("paint", "Colour match in the paint booth — Hyundai i20"),
  engine: PHOTO("engine", "Engine bay strip-down and rebuild — Honda City"),
  wash: PHOTO("wash", "Foam wash and interior detail — Tata Nexon"),
  floor: PHOTO("cover", "Our floor: lifts, paint bay and parts counter"),
};

const ADDRESS: Record<string, { line: string; locality: string }> = {
  "MW-WRK-2001": { line: "Plot 14, Industrial Estate, Pimpri", locality: "Pune" },
  "MW-WRK-2002": { line: "8, Scheme 54, Vijay Nagar", locality: "Indore" },
  "MW-WRK-2003": { line: "Shop 3, Ring Road, Bicholi Mardana", locality: "Indore" },
};

const REVIEW_POOL: Omit<ShowcaseReview, "id">[] = [
  {
    author: "Rohit Sharma",
    rating: 5,
    date: "2026-11-18",
    serviceType: "Denting & Painting",
    vehicle: "Maruti Swift",
    text: "Denting and painting came out clean. Panel gaps are even and the colour match is exact. They shared photos before starting the work.",
    media: [GALLERY_CATALOG["denting"]!, GALLERY_CATALOG["paint"]!],
  },
  {
    author: "Neha Patil",
    rating: 5,
    date: "2026-11-02",
    serviceType: "Brakes & Tyres",
    vehicle: "Hyundai i20",
    text: "Brake pads and discs were changed the same day. The bill matched the estimate and they showed me the worn parts.",
    media: [GALLERY_CATALOG["floor"]!],
  },
  {
    author: "Imran Qureshi",
    rating: 4,
    date: "2026-10-21",
    serviceType: "Engine & Transmission Work",
    vehicle: "Honda City",
    text: "Engine work took one day more than promised, but the estimate did not change and the car runs smooth now.",
    media: [GALLERY_CATALOG["engine"]!],
  },
  {
    author: "Aditya Rane",
    rating: 5,
    date: "2026-10-09",
    serviceType: "Foam Wash & Detailing",
    vehicle: "Royal Enfield Classic 350",
    text: "Foam wash and interior cleaning were spotless. Pickup and drop were on time and the bike came back dry.",
    media: [GALLERY_CATALOG["wash"]!],
  },
  {
    author: "Priya Menon",
    rating: 4,
    date: "2026-09-27",
    serviceType: "AC Repair & Gas Refill",
    vehicle: "Tata Nexon",
    text: "AC gas refill and cooling check were done in a few hours. Fair bill and a clear explanation of what was replaced.",
    media: [GALLERY_CATALOG["wash"]!, GALLERY_CATALOG["floor"]!],
  },
  {
    author: "Vikram Singh",
    rating: 5,
    date: "2026-09-12",
    serviceType: "Suspension & Steering",
    vehicle: "Mahindra Scorpio",
    text: "The suspension noise is gone. They explained each part they replaced and gave a written warranty on the work.",
    media: [GALLERY_CATALOG["denting"]!],
  },
];

/** Stable small hash, so a workshop always gets the same photo and review set. */
function hash(value: string): number {
  let out = 0;
  for (let i = 0; i < value.length; i += 1) out = (out * 31 + value.charCodeAt(i)) % 100_003;
  return out;
}

const has = (profile: WorkshopProfile, ...words: string[]) => {
  const haystack = [...profile.skills, ...profile.serviceTypes, profile.type]
    .join(" ")
    .toLowerCase();
  return words.some((word) => haystack.includes(word));
};

/** Gallery: the photo set follows the work the workshop actually offers. */
function galleryFor(profile: WorkshopProfile): ShowcaseMedia[] {
  const items: ShowcaseMedia[] = [GALLERY_CATALOG["floor"]!];
  if (has(profile, "dent", "paint", "body")) {
    items.push(GALLERY_CATALOG["denting"]!, GALLERY_CATALOG["paint"]!);
  }
  if (has(profile, "engine", "transmission", "mechanical", "clutch", "suspension", "brake")) {
    items.push(GALLERY_CATALOG["engine"]!);
  }
  if (has(profile, "wash", "detail", "spa", "polish")) {
    items.push(GALLERY_CATALOG["wash"]!);
  }
  // Never show an empty grid: a Level 1 wash desk still gets the bay and wash shots.
  if (items.length < 3) items.push(GALLERY_CATALOG["wash"]!, GALLERY_CATALOG["denting"]!);
  return items.slice(0, 6);
}

function reviewsFor(profile: WorkshopProfile): ShowcaseReview[] {
  const start = hash(profile.partnerId) % REVIEW_POOL.length;
  return [0, 1, 2].map((offset) => {
    const review = REVIEW_POOL[(start + offset) % REVIEW_POOL.length]!;
    return { ...review, id: `${profile.partnerId}-review-${offset + 1}` };
  });
}

/** The full public page data for one workshop, or null when the ID is unknown. */
export function workshopShowcase(partnerId: string): {
  profile: WorkshopProfile;
  showcase: WorkshopShowcase;
} | null {
  const profile = workshopProfile(partnerId);
  if (!profile) return null;

  // Live reviews come first. Until a workshop has one, the seeded reviews keep
  // the page readable; the badge on each card says which kind it is.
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
      src: item.dataUrl,
      type: item.type,
      caption: item.name || `${review.author} review media`,
    })),
  }));
  // Once a workshop has a review record, the page shows only real reviews —
  // hidden ones included in the count, so hiding never brings samples back.
  const hasReviewRecords = allWorkshopReviews(profile.partnerId).length > 0;
  const reviews = hasReviewRecords ? live : reviewsFor(profile);
  const address = ADDRESS[profile.partnerId] ?? {
    line: "Service Road, Main Market",
    locality: profile.city,
  };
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
