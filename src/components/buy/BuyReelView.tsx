import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Heart, MapPin, Volume2 } from "lucide-react";
import { fuelLabel, rupees, type BuyListing } from "@/lib/buy-catalog";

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

  return (
    <div className="mw-reel-media" ref={ref} aria-hidden={visible ? undefined : true}>
      {visible ? (
        <img
          src={listing.images[0]}
          alt={listing.photoAlt}
          loading="lazy"
          decoding="async"
          width={720}
          height={1280}
        />
      ) : (
        <span className="mw-reel-skeleton" aria-hidden="true" />
      )}
      <span className="mw-reel-badge">
        <Volume2 size={12} aria-hidden="true" />
        {listing.images.length > 1 ? `${listing.images.length} photos` : "Showcase"}
      </span>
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
