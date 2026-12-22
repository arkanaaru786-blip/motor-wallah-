import { BadgeCheck, Clapperboard, Play, Sparkles } from "lucide-react";
import type { BuyListing } from "@/lib/buy-catalog";
import { videoEmbedUrl, videoProvider } from "@/lib/vehicle-video-core";

/**
 * Video walkaround + AI summary on the listing detail page.
 * Key Highlights and the AI summary sit ABOVE the player, as requested.
 * Renders nothing when the listing has no video.
 */
export function VehicleVideoSection({ listing }: { listing: BuyListing }) {
  const url = (listing.videoUrl ?? "").trim();
  if (!url) return null;

  const embed = videoEmbedUrl(url);
  const provider = videoProvider(url);
  const highlights = listing.videoHighlights ?? [];
  const summary = (listing.videoSummary ?? "").trim();
  const name = [listing.brand, listing.model, listing.variant].filter(Boolean).join(" ");

  return (
    <section
      className="buy-panel buy-video-panel"
      aria-labelledby="buy-video-title"
      data-testid="buy-video-section"
    >
      <div className="buy-video-head">
        <h2 id="buy-video-title" className="buy-panel-title">
          <Clapperboard size={16} aria-hidden="true" /> Video Walkaround
        </h2>
        <span className="buy-video-badges">
          {listing.videoVerified ? (
            <span
              className="buy-tag buy-video-tag buy-video-tag--verified"
              data-testid="badge-video-verified"
            >
              <BadgeCheck size={12} aria-hidden="true" /> Video Verified
            </span>
          ) : (
            <span className="buy-tag buy-video-tag" data-testid="badge-video">
              <Play size={11} aria-hidden="true" /> Video
            </span>
          )}
          {summary ? (
            <span className="buy-tag buy-video-tag buy-video-tag--ai" data-testid="badge-ai-analyzed">
              <Sparkles size={12} aria-hidden="true" /> AI Analyzed
            </span>
          ) : null}
        </span>
      </div>

      {highlights.length > 0 || summary ? (
        <div className="buy-video-ai" data-testid="buy-video-summary">
          {highlights.length > 0 ? (
            <>
              <h3 className="buy-video-ai-title">Key Highlights</h3>
              <ul className="buy-video-highlights" data-testid="buy-video-highlights">
                {highlights.map((item, index) => (
                  <li key={`${item}-${index}`}>{item}</li>
                ))}
              </ul>
            </>
          ) : null}
          {summary ? <p className="buy-video-summary-text">{summary}</p> : null}
          <p className="buy-video-ai-note">
            Generated automatically from the video walkaround and listing details. Check the
            vehicle in person before you pay.
          </p>
        </div>
      ) : null}

      <div className="buy-video-player" data-testid="buy-video-player">
        {embed ? (
          <iframe
            src={embed}
            title={`${name} video walkaround`}
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        ) : provider === "direct" ? (
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            poster={listing.images[0]}
            data-testid="buy-video-element"
          />
        ) : (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="buy-video-link"
            data-testid="buy-video-link"
          >
            <Play size={15} aria-hidden="true" /> Watch the video walkaround
          </a>
        )}
      </div>
    </section>
  );
}
