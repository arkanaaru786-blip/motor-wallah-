/**
 * Workshop desk: the reviews on this workshop's own public profile. The desk
 * can hide a review from the profile or delete it. The public page updates on
 * the next load, because both read the same record.
 */
import { useMemo, useState } from "react";
import { Eye, EyeOff, Star, Trash2 } from "lucide-react";

import { relativeTime } from "@/lib/dealer-format";
import type { PartnerSession } from "@/lib/partner-session";
import {
  allWorkshopReviews,
  deleteWorkshopReview,
  hideWorkshopReview,
  reviewStats,
} from "@/lib/workshop-reviews";

export function WorkshopReviews({
  session,
  onChanged,
}: {
  session: PartnerSession;
  onChanged?: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(
    () => allWorkshopReviews(session.partnerId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.partnerId, version],
  );
  const stats = useMemo(
    () => reviewStats(session.partnerId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.partnerId, version],
  );

  const apply = (result: { ok: true } | { ok: false; error: string }, message: string) => {
    if (!result.ok) {
      setError(result.error);
      setFlash(null);
      return;
    }
    setVersion((value) => value + 1);
    setError(null);
    setFlash(message);
    onChanged?.();
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Reviews</h1>
          <p>
            Reviews from your workshop profile. A live review is visible to everyone. Hide one to
            take it off the profile, or delete it from your record.
          </p>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="review-desk-flash">
          {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="review-desk-error">
          {error}
        </p>
      ) : null}

      <section className="mw-dealer-kpis mw-enq-kpis">
        <article className="mw-dealer-kpi is-hero">
          <header>
            <span className="mw-dealer-kpi-icon">
              <Star size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Live rating</span>
          </header>
          <strong className="mw-dealer-kpi-value" data-testid="review-desk-rating">
            {stats.count > 0 ? `${stats.rating.toFixed(1)}/5` : "—"}
          </strong>
          <footer>{stats.count} live review{stats.count === 1 ? "" : "s"} on your profile.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <EyeOff size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Hidden</span>
          </header>
          <strong className="mw-dealer-kpi-value">
            {rows.filter((row) => row.hidden).length}
          </strong>
          <footer>Hidden reviews are not shown on the public profile.</footer>
        </article>
      </section>

      <section className="mw-dealer-panel is-wide">
        {rows.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="review-desk-empty">
            No reviews yet. Customers can review you from your workshop profile at any time.
          </p>
        ) : (
          <ul className="mw-rv-desk-list" data-testid="review-desk-list">
            {rows.map((review) => (
              <li
                key={review.id}
                className={review.hidden ? "is-hidden" : ""}
                data-testid={`review-desk-row-${review.id}`}
              >
                <div className="mw-rv-desk-head">
                  <div>
                    <strong>{review.author}</strong>
                    <span className="mw-rv-desk-stars">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <Star
                          key={value}
                          size={12}
                          aria-hidden="true"
                          className={value <= review.rating ? "is-on" : ""}
                        />
                      ))}
                      <span>{review.rating}/5</span>
                    </span>
                  </div>
                  <span className={`mw-dealer-chip ${review.hidden ? "is-cancelled" : "is-delivered"}`}>
                    {review.hidden ? "Hidden" : "Live"}
                  </span>
                </div>
                <p>{review.text}</p>
                <p className="mw-rv-desk-meta">
                  {[review.serviceType, review.vehicle].filter(Boolean).join(" · ") || "Workshop service"}
                  {" · "}
                  {review.verified ? "Verified job" : "Customer review"} · {relativeTime(review.createdAt)}
                </p>
                {review.media.length > 0 ? (
                  <ul className="mw-rv-desk-media">
                    {review.media.map((item) => (
                      <li key={item.id}>
                        {item.type === "video" ? (
                          <video src={item.dataUrl} muted playsInline controls />
                        ) : (
                          <img src={item.dataUrl} alt={item.name} loading="lazy" />
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mw-rv-desk-actions">
                  <button
                    type="button"
                    className="mw-dealer-btn is-small"
                    onClick={() =>
                      apply(
                        hideWorkshopReview(session.partnerId, review.id, !review.hidden),
                        review.hidden ? "Review is live on your profile again." : "Review hidden.",
                      )
                    }
                    data-testid={`review-desk-hide-${review.id}`}
                  >
                    {review.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    {review.hidden ? "Show on profile" : "Hide"}
                  </button>
                  <button
                    type="button"
                    className="mw-dealer-btn is-small is-danger"
                    onClick={() =>
                      apply(
                        deleteWorkshopReview(session.partnerId, review.id),
                        "Review deleted from your profile.",
                      )
                    }
                    data-testid={`review-desk-delete-${review.id}`}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
