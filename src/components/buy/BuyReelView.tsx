import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Heart, MapPin, Play, Sparkles, Volume2 } from "lucide-react";
import { fuelLabel, rupees, type BuyListing } from "@/lib/buy-catalog";
import { videoProvider, videoThumbnailUrl } from "@/lib/vehicle-video-core";

/**
 * Reel View for /buy — tall vertical cards, one vehicle per card.
 *
 * The media is lazy in two ways: the <img> carries loading="lazy" and the photo
 * is not given a src until the card is near the viewport (IntersectionObserver).
 * Until then the card shows its tinted skeleton, so a long reel list costs
 * almost nothing on first paint.
 */
function LazyReelMedia({ listing }: { listing: BuyListing }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const videoUrl = (listing.videoUrl ?? "").trim();
  const provider = videoUrl ? videoProvider(videoUrl) : null;

  return (
    <div className="mw-reel-media" ref={ref} aria-hidden={visible ? undefined : true}>
      {visible ? (
        videoUrl ? (
          provider === "direct" ? (
            <video
              src={videoUrl}
              poster={listing.images[0]}
              muted
              playsInline
              preload="metadata"
              data-testid={`reel-video-thumb-${listing.id}`}
            />
          ) : videoThumbnailUrl(videoUrl) ? (
            <img
              src={videoThumbnailUrl(videoUrl) ?? listing.images[0]}
              alt={`${listing.photoAlt} — video walkaround thumbnail`}
              loading="lazy"
              decoding="async"
              width={720}
              height={1280}
              data-testid={`reel-video-thumb-${listing.id}`}
            />
          ) : (
            <img
              src={listing.images[0]}
              alt={`${listing.photoAlt} — video walkaround thumbnail`}
              loading="lazy"
              decoding="async"
              width={720}
              height={1280}
              data-testid={`reel-video-thumb-${listing.id}`}
            />
          )
        ) : (
          <img
            src={listing.images[0]}
            alt={listing.photoAlt}
            loading="lazy"
            decoding="async"
            width={720}
            height={1280}
          />
        )
      ) : (
        <span className="mw-reel-skeleton" aria-hidden="true" />
      )}
      <span className="mw-reel-badge">
        {videoUrl ? (
          <>
            <Play size={12} aria-hidden="true" /> Video walkaround
          </>
        ) : (
          <>
            <Volume2 size={12} aria-hidden="true" />
            {listing.images.length > 1 ? `${listing.images.length} photos` : "Showcase"}
          </>
        )}
      </span>
      {videoUrl || (listing.valuationHigh ?? 0) > 0 ? (
        <span className="mw-reel-video-tags">
          {videoUrl && listing.videoVerified ? (
            <span className="mw-tag mw-tag--video" data-testid={`reel-video-verified-${listing.id}`}>
              <BadgeCheck size={11} aria-hidden="true" /> Video Verified
            </span>
          ) : null}
          {listing.videoSummary ? (
            <span className="mw-tag mw-tag--ai" data-testid={`reel-ai-analyzed-${listing.id}`}>
              <Sparkles size={11} aria-hidden="true" /> AI Analyzed
            </span>
          ) : null}
          {(listing.valuationHigh ?? 0) > 0 ? (
            <span className="mw-tag mw-tag--quote" data-testid={`reel-instant-quote-${listing.id}`}>
              <Sparkles size={11} aria-hidden="true" /> Instant Quote
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export function BuyReelView({
  listings,
  shortlistIds,
  onToggleShortlist,
  onMakeOffer,
}: {
  listings: BuyListing[];
  shortlistIds: string[];
  onToggleShortlist: (id: string) => void;
  onMakeOffer: (listing: BuyListing) => void;
}) {
  return (
    <div className="mw-reels" data-testid="buy-reel-view">
      {listings.map((listing) => {
        const name = [listing.brand, listing.model, listing.variant].filter(Boolean).join(" ");
        const shortlisted = shortlistIds.includes(listing.id);
        return (
          <article className="mw-reel" key={listing.id} data-testid={`reel-${listing.id}`}>
            <LazyReelMedia listing={listing} />

            {listing.videoUrl ? (
              <Link
                to="/buy/vehicle/$id"
                params={{ id: listing.id }}
                className="mw-reel-play"
                aria-label={`Play video walkaround of ${name}`}
                data-testid={`reel-video-play-${listing.id}`}
              >
                <Play size={22} fill="currentColor" aria-hidden="true" />
              </Link>
            ) : null}

            <button
              type="button"
              className="mw-reel-heart"
              aria-pressed={shortlisted}
              data-active={shortlisted || undefined}
              aria-label={shortlisted ? `Remove ${name} from shortlist` : `Shortlist ${name}`}
              onClick={() => onToggleShortlist(listing.id)}
            >
              <Heart size={17} fill={shortlisted ? "currentColor" : "none"} aria-hidden="true" />
            </button>

            <div className="mw-reel-body">
              <p className="mw-reel-year">
                {listing.year} · {fuelLabel(listing.fuel)}
                {listing.kilometres !== null
                  ? ` · ${listing.kilometres.toLocaleString("en-IN")} km`
                  : ""}
              </p>
              <h3 className="mw-reel-title">{name}</h3>
              <p className="mw-reel-price">{rupees(Math.round(listing.priceLakh * 100000))}</p>
              <p className="mw-reel-city">
                <MapPin size={12} aria-hidden="true" /> {listing.city}
              </p>
              <div className="mw-reel-actions">
                <Link
                  to="/buy/vehicle/$id"
                  params={{ id: listing.id }}
                  className="mw-reel-btn mw-reel-btn--primary"
                >
                  View details
                </Link>
                <button
                  type="button"
                  className="mw-reel-btn"
                  onClick={() => onMakeOffer(listing)}
                >
                  Make an offer
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
