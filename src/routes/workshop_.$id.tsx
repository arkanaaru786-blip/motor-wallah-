import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  Car,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Play,
  Ruler,
  ShieldCheck,
  Star,
  Wrench,
  X,
} from "lucide-react";

import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { WorkshopReviewForm } from "@/components/site/WorkshopReviewForm";
import { TrustScoreBadge, WorkshopStatusBadge } from "@/components/site/WorkshopBadges";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";
import {
  directionsUrl,
  initialsOf,
  workshopShowcase,
  type ShowcaseMedia,
} from "@/lib/workshop-showcase";

export const Route = createFileRoute("/workshop_/$id")({
  head: ({ params }) => {
    const title = `Workshop Profile ${params.id} — Verified Workshop | Motor Wallah`;
    const description =
      "Workshop profile on Motor Wallah: verified badge, rating, address, workshop area, parking space, specialist skills, work gallery and customer reviews.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "business.business" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: Page,
});

function Stars({ rating, size = 14 }: { rating: number; size?: number }) {
  return (
    <span className="mw-wp-stars" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((index) => (
        <Star
          key={index}
          size={size}
          aria-hidden="true"
          className={index <= Math.round(rating) ? "is-on" : ""}
        />
      ))}
    </span>
  );
}

function Page() {
  const { id } = Route.useParams();
  // Workshop records live on the device replica, so the page reads them after mount.
  const [data, setData] = useState<ReturnType<typeof workshopShowcase> | undefined>(undefined);
  const [lightbox, setLightbox] = useState<ShowcaseMedia | null>(null);

  useEffect(() => {
    setData(workshopShowcase(id));
  }, [id]);

  if (data === undefined) {
    return (
      <div className="mw-wp">
        <SiteHeader />
        <div className="home-container mw-wp-loading" aria-busy="true">
          <span className="mw-wp-loading-dot" /> Loading workshop profile…
        </div>
        <SiteFooter />
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="mw-wp">
        <SiteHeader />
        <div className="home-container mw-wp-missing">
          <h1>Workshop not found</h1>
          <p>
            This workshop profile does not exist or is no longer listed on Motor Wallah.
          </p>
          <Link to="/services" className="mw-wp-book">
            Find a workshop
          </Link>
        </div>
        <SiteFooter />
      </div>
    );
  }

  const { profile, showcase } = data;
  const verified = profile.verificationStatus === "verified";
  const address = showcase.address;
  const maps = directionsUrl(profile.name, address);
  const chat = whatsappLink(
    `Hi ${profile.name}, I found your workshop on Motor Wallah. I want to ask about a service.`,
  );

  return (
    <div className="mw-wp pb-16 md:pb-0" data-testid="workshop-profile">
      <SiteHeader />
      <main>
        {/* Cover photo */}
        <section className="mw-wp-hero">
          <img
            className="mw-wp-cover"
            src={showcase.cover}
            alt={`${profile.name} workshop floor`}
            width={1280}
            height={691}
          />
          <div className="mw-wp-cover-fade" aria-hidden="true" />
          <div className="home-container mw-wp-hero-inner">
            <Link to="/services" className="mw-wp-back">
              <ArrowLeft size={14} aria-hidden="true" /> All workshops
            </Link>
          </div>
        </section>

        {/* Identity card */}
        <div className="home-container mw-wp-head-wrap">
          <div className="mw-wp-head">
            <span className="mw-wp-logo" aria-hidden="true">
              {initialsOf(profile.name)}
            </span>
            <div className="mw-wp-head-main">
              <div className="mw-wp-title-row">
                <h1 className="mw-wp-name" data-testid="workshop-profile-name">
                  {profile.name}
                </h1>
                {verified ? (
                  <span className="mw-wp-verified" data-testid="workshop-verified">
                    <BadgeCheck size={14} aria-hidden="true" /> Verified
                  </span>
                ) : (
                  <span className="mw-wp-pending">Verification pending</span>
                )}
              </div>
              <p className="mw-wp-sub">
                {profile.skills.slice(0, 3).join(" · ") || "Vehicle service"} · {profile.city} ·{" "}
                {profile.type} workshop
              </p>
              <div className="mw-wp-rating">
                <Stars rating={showcase.rating} />
                {showcase.reviewCount > 0 ? (
                  <b>{showcase.rating.toFixed(1)}</b>
                ) : (
                  <b>New</b>
                )}
                <span data-testid="workshop-review-count">
                  {showcase.reviewCount} review{showcase.reviewCount === 1 ? "" : "s"}
                </span>
                <span className="mw-wp-dot" aria-hidden="true" />
                <span>{profile.serviceTypes.length} services offered</span>
              </div>
              <div className="mw-wp-badges">
                <WorkshopStatusBadge partnerId={profile.partnerId} />
                <TrustScoreBadge partnerId={profile.partnerId} />
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="mw-wp-actions">
            <a className="mw-wp-action" href={PHONE_HREF} data-testid="workshop-call">
              <Phone size={15} aria-hidden="true" /> Call Now
            </a>
            <a
              className="mw-wp-action"
              href={chat}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="workshop-chat"
            >
              <MessageCircle size={15} aria-hidden="true" /> Chat with Workshop
            </a>
            <a
              className="mw-wp-action"
              href={maps}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="workshop-directions"
            >
              <MapPin size={15} aria-hidden="true" /> Get Directions
            </a>
            <Link
              to="/services"
              search={{ workshop: profile.partnerId }}
              className="mw-wp-book"
              data-testid="workshop-book"
            >
              Book Service
            </Link>
          </div>
        </div>

        {/* Body */}
        <div className="home-container mw-wp-body">
          <section className="mw-wp-panel mw-wp-info" aria-labelledby="mw-wp-info-title">
            <h2 id="mw-wp-info-title" className="mw-wp-panel-title">
              Workshop details
            </h2>
            <dl className="mw-wp-facts">
              <div>
                <dt>
                  <MapPin size={13} aria-hidden="true" /> Address
                </dt>
                <dd data-testid="workshop-address">{address}</dd>
              </div>
              <div>
                <dt>
                  <Ruler size={13} aria-hidden="true" /> Area
                </dt>
                <dd data-testid="workshop-area">
                  {profile.areaSqft.toLocaleString("en-IN")} sqft
                </dd>
              </div>
              <div>
                <dt>
                  <Car size={13} aria-hidden="true" /> Parking space
                </dt>
                <dd data-testid="workshop-parking">
                  {profile.parkingCapacity} vehicle{profile.parkingCapacity === 1 ? "" : "s"}
                </dd>
              </div>
              <div>
                <dt>
                  <Clock size={13} aria-hidden="true" /> Open hours
                </dt>
                <dd>{showcase.timings}</dd>
              </div>
              <div>
                <dt>
                  <ShieldCheck size={13} aria-hidden="true" /> Motor Wallah desk
                </dt>
                <dd>{PHONE_DISPLAY}</dd>
              </div>
            </dl>

            <h3 className="mw-wp-sub-title">Specialist skills</h3>
            <div className="mw-wp-chips" data-testid="workshop-skills">
              {profile.skills.map((skill) => (
                <span key={skill} className="mw-wp-chip">
                  {skill}
                </span>
              ))}
            </div>

            <h3 className="mw-wp-sub-title">Services offered</h3>
            <ul className="mw-wp-service-list">
              {profile.serviceTypes.map((service) => (
                <li key={service}>
                  <Wrench size={13} aria-hidden="true" /> {service}
                </li>
              ))}
            </ul>

            <h3 className="mw-wp-sub-title">Vehicle categories</h3>
            <div className="mw-wp-chips">
              {profile.vehicleCategories.map((category) => (
                <span key={category} className="mw-wp-chip mw-wp-chip--soft">
                  {category}
                </span>
              ))}
            </div>
          </section>

          <div className="mw-wp-main">
            <section className="mw-wp-panel" aria-labelledby="mw-wp-about-title">
              <h2 id="mw-wp-about-title" className="mw-wp-panel-title">
                About this workshop
              </h2>
              <p className="mw-wp-text">
                {profile.name} is a {profile.type.toLowerCase()} workshop in{" "}
                {showcase.locality}. The floor has {profile.areaSqft.toLocaleString("en-IN")} sqft of
                working space and parking for {profile.parkingCapacity} vehicle
                {profile.parkingCapacity === 1 ? "" : "s"}. The team works on{" "}
                {profile.skills.slice(0, 4).join(", ")}. Every job booked through Motor Wallah
                carries the same delivery time, set by the service, not by the workshop.
              </p>
            </section>

            <section className="mw-wp-panel" aria-labelledby="mw-wp-gallery-title">
              <h2 id="mw-wp-gallery-title" className="mw-wp-panel-title">
                Work gallery
              </h2>
              {showcase.gallery.length === 0 && (
                <p className="mw-wp-text" data-testid="workshop-no-gallery">
                  No work photos yet. Photos added with customer reviews appear here.
                </p>
              )}
              <div className="mw-wp-gallery" data-testid="workshop-gallery">
                {showcase.gallery.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="mw-wp-tile"
                    onClick={() => setLightbox(item)}
                    data-testid="workshop-gallery-item"
                    aria-label={`Open ${item.caption}`}
                  >
                    <img src={item.src} alt={item.caption} loading="lazy" />
                    {item.type === "video" ? (
                      <span className="mw-wp-play" aria-hidden="true">
                        <Play size={16} />
                      </span>
                    ) : null}
                    <span className="mw-wp-tile-caption">{item.caption}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="mw-wp-panel" aria-labelledby="mw-wp-reviews-title">
              <div className="mw-wp-reviews-head">
                <h2 id="mw-wp-reviews-title" className="mw-wp-panel-title">
                  Customer reviews
                </h2>
                <div className="mw-wp-score">
                  {showcase.reviewCount > 0 ? (
                    <>
                      <b>{showcase.rating.toFixed(1)}</b>
                      <Stars rating={showcase.rating} size={13} />
                    </>
                  ) : null}
                  <span>{showcase.reviewCount} reviews</span>
                </div>
              </div>

              <ul className="mw-wp-reviews">
                {showcase.reviews.map((review) => (
                  <li key={review.id} className="mw-wp-review" data-testid="workshop-review">
                    <div className="mw-wp-review-head">
                      <span className="mw-wp-avatar" aria-hidden="true">
                        {initialsOf(review.author)}
                      </span>
                      <div>
                        <strong>{review.author}</strong>
                        <p>
                          <Stars rating={review.rating} size={12} />
                          <span>
                            {new Date(review.date).toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                          {review.live ? (
                            <span className="mw-rv-tag">
                              {review.verified ? "Verified job" : "Customer review"}
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <p className="mw-wp-review-text">{review.text}</p>
                    <p className="mw-wp-review-meta">
                      {review.serviceType} · {review.vehicle}
                    </p>
                    {review.media.length > 0 ? (
                      <div className="mw-wp-review-media">
                        {review.media.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="mw-wp-review-thumb"
                            onClick={() => setLightbox(item)}
                            aria-label={`Open photo from ${review.author}'s review`}
                          >
                            <img src={item.src} alt={item.caption} loading="lazy" />
                            {item.type === "video" ? (
                              <span className="mw-wp-play" aria-hidden="true">
                                <Play size={13} />
                              </span>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>

              {showcase.reviews.length === 0 ? (
                <p className="mw-wp-text" data-testid="workshop-no-reviews">
                  No reviews yet. Be the first to review this workshop.
                </p>
              ) : null}

              <WorkshopReviewForm
                partnerId={profile.partnerId}
                workshopName={profile.name}
                onSaved={() => setData(workshopShowcase(id))}
              />
            </section>
          </div>
        </div>

      </main>
      <SiteFooter />
      <StickyActions />

      {lightbox ? (
        <div
          className="mw-wp-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.caption}
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            className="mw-wp-lightbox-close"
            onClick={() => setLightbox(null)}
            aria-label="Close photo"
          >
            <X size={18} />
          </button>
          {lightbox.type === "video" ? (
            <video src={lightbox.src} controls autoPlay playsInline />
          ) : (
            <img src={lightbox.src} alt={lightbox.caption} />
          )}
          <p>{lightbox.caption}</p>
        </div>
      ) : null}
    </div>
  );
}
