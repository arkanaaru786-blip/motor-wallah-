/**
 * Workshop Trust Score (Part 7).
 *
 * Trust Score = rating + on-time share + verified badge:
 *   - Rating (60%): average of the workshop's public customer reviews. When
 *     there are no reviews yet, the job-book rating is used (every late job
 *     costs 0.2 stars, same rule as `workshopRating`).
 *   - On-time share (30%): share of delivered jobs finished inside the
 *     service's standard TAT. No delivered jobs yet = 100%.
 *   - Verified badge (10%): +10 points when the workshop is KYC verified.
 *
 * The score is computed from records only, so it can never be typed in.
 */
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import { listWorkshopReviews } from "@/lib/workshop-reviews";
import { serviceDefinition, workshopProfile } from "@/lib/workshop-services";

export type WorkshopTrust = {
  partnerId: string;
  /** 0–5 stars. */
  rating: number;
  /** 0–100 percent. */
  onTimePct: number;
  verified: boolean;
  /** Delivered jobs measured for on-time share. */
  jobs: number;
  reviews: number;
  /** 0–100 overall trust score. */
  score: number;
};

export function workshopTrust(partnerId: string): WorkshopTrust {
  const profile = workshopProfile(partnerId);
  const reviews = listWorkshopReviews(partnerId).filter((review) => !review.hidden);
  const delivered = allWorkshopEnquiries().filter(
    (row) =>
      row.partnerId === partnerId &&
      (row.status === "Delivered" || row.status === "Completed"),
  );

  let measured = 0;
  let onTime = 0;
  for (const job of delivered) {
    const start = Date.parse(job.assignment?.acceptedAt ?? job.createdAt);
    const end = Date.parse(job.delivery?.deliveredAt ?? "");
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    measured += 1;
    const hours = (end - start) / 3_600_000;
    if (hours <= serviceDefinition(job.serviceType).tatHours) onTime += 1;
  }

  const onTimePct = measured > 0 ? Math.round((onTime / measured) * 100) : 100;
  const reviewRating =
    reviews.length > 0
      ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
      : 0;
  const jobRating = Math.max(1, Math.round((5 - (measured - onTime) * 0.2) * 10) / 10);
  const rating = Math.round((reviewRating > 0 ? reviewRating : jobRating) * 10) / 10;
  const verified = profile?.verificationStatus === "verified";
  const score = Math.round((rating * 20 * 0.6 + onTimePct * 0.3 + (verified ? 10 : 0)) * 10) / 10;

  return {
    partnerId,
    rating,
    onTimePct,
    verified,
    jobs: measured,
    reviews: reviews.length,
    score,
  };
}

/** Trust score line shown on workshop cards and the profile page. */
export function trustBadgeText(trust: WorkshopTrust): string {
  return `⭐ ${trust.rating.toFixed(1)} | ${trust.onTimePct}% On-Time | ${trust.verified ? "✅ Verified" : "Verification pending"}`;
}

/** Sort workshops by Trust Score, highest first. */
export function sortByTrust<T extends { partnerId: string }>(
  rows: T[],
): (T & { trust: WorkshopTrust })[] {
  return rows
    .map((row) => ({ ...row, trust: workshopTrust(row.partnerId) }))
    .sort((a, b) => b.trust.score - a.trust.score || a.partnerId.localeCompare(b.partnerId));
}
