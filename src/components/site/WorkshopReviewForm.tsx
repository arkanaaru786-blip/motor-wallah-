/**
 * Customer review form for a workshop profile. It is used on the public
 * workshop page (anyone may write a review) and on Track Service after the
 * final 20% payment, where the customer already has a completed booking.
 */
import { useState } from "react";
import { Camera, CheckCircle2, Loader2, Star, X } from "lucide-react";
import { addWorkshopReview, prepareReviewMedia, type ReviewMedia } from "@/lib/workshop-reviews";

export function WorkshopReviewForm({
  partnerId,
  workshopName,
  defaultName = "",
  defaultMobile = "",
  serviceType = "",
  vehicle = "",
  enquiryId = null,
  verified = false,
  onSaved,
  compact = false,
}: {
  partnerId: string;
  workshopName: string;
  defaultName?: string;
  defaultMobile?: string;
  serviceType?: string;
  vehicle?: string;
  enquiryId?: string | null;
  verified?: boolean;
  onSaved?: () => void;
  compact?: boolean;
}) {
  const [rating, setRating] = useState(5);
  const [author, setAuthor] = useState(defaultName);
  const [mobile, setMobile] = useState(defaultMobile);
  const [text, setText] = useState("");
  const [media, setMedia] = useState<ReviewMedia[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    setReading(true);
    try {
      const next = await prepareReviewMedia(files);
      setMedia((prev) => [...prev, ...next].slice(0, 4));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file could not be added.");
    }
    setReading(false);
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const result = addWorkshopReview({
      partnerId,
      author,
      mobile,
      rating,
      text,
      serviceType,
      vehicle,
      enquiryId,
      verified,
      media,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setSaved(true);
    setText("");
    setMedia([]);
    onSaved?.();
  };

  if (saved) {
    return (
      <div className="mw-rv-done" data-testid="review-saved">
        <CheckCircle2 size={26} aria-hidden="true" />
        <strong>Your review is live</strong>
        <p>
          It is on the {workshopName} profile now, with your photos. The workshop can hide or
          delete it from its own desk.
        </p>
        <button type="button" className="mw-rv-ghost" onClick={() => setSaved(false)}>
          Write another review
        </button>
      </div>
    );
  }

  return (
    <form
      className={compact ? "mw-rv-form is-compact" : "mw-rv-form"}
      onSubmit={submit}
      data-testid="review-form"
    >
      <div className="mw-rv-form-head">
        <span className="mw-rv-form-kicker">
          {verified ? "Verified job · your booking" : "Review this workshop"}
        </span>
        <h3>Rate {workshopName}</h3>
      </div>

      <div className="mw-rv-stars" role="radiogroup" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} star${value === 1 ? "" : "s"}`}
            className={value <= rating ? "is-on" : ""}
            onClick={() => setRating(value)}
            data-testid={`review-star-${value}`}
          >
            <Star size={22} aria-hidden="true" />
          </button>
        ))}
        <span>{rating}/5</span>
      </div>

      <div className="mw-rv-fields">
        <label>
          <span>Your name *</span>
          <input
            value={author}
            onChange={(event) => setAuthor(event.target.value)}
            maxLength={60}
            placeholder="Your name"
            required
            data-testid="review-author"
          />
        </label>
        <label>
          <span>Mobile (optional)</span>
          <input
            value={mobile}
            onChange={(event) => setMobile(event.target.value)}
            maxLength={15}
            placeholder="10-digit mobile"
            inputMode="tel"
            data-testid="review-mobile"
          />
        </label>
      </div>

      <label className="mw-rv-text">
        <span>Your review *</span>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={compact ? 3 : 4}
          maxLength={600}
          placeholder="What work was done, and how was the service?"
          required
          data-testid="review-text"
        />
      </label>

      <div className="mw-rv-media">
        <label className="mw-rv-add">
          <input
            type="file"
            accept="image/*,video/*"
            multiple
            onChange={(event) => {
              void addFiles(event.target.files);
              event.target.value = "";
            }}
            data-testid="review-file"
          />
          {reading ? <Loader2 className="mw-spin" size={15} /> : <Camera size={15} />}
          {reading ? "Adding…" : "Add photos or videos"}
        </label>
        <span className="mw-rv-hint">Up to 4 files · photos are resized, videos up to 4 MB</span>
        {media.length > 0 ? (
          <ul className="mw-rv-thumbs">
            {media.map((item) => (
              <li key={item.id}>
                {item.type === "video" ? (
                  <video src={item.dataUrl} muted playsInline />
                ) : (
                  <img src={item.dataUrl} alt={item.name} />
                )}
                <button
                  type="button"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => setMedia((prev) => prev.filter((x) => x.id !== item.id))}
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {error ? (
        <p className="mw-rv-error" role="alert" data-testid="review-error">
          {error}
        </p>
      ) : null}

      <button type="submit" className="mw-rv-submit" disabled={busy || reading}>
        {busy ? "Posting…" : "Post review"}
      </button>
      <p className="mw-rv-note">
        Your review and photos go live on this profile at once. The workshop can delete or hide a
        review on its own profile.
      </p>
    </form>
  );
}
