import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ImagePlus,
  Loader2,
  MessageCircle,
  Phone,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { VideoWalkaroundField } from "@/components/site/VideoWalkaroundField";
import { BrandArt } from "@/components/buy/BrandArt";
import {
  BUY_CATEGORY_LIST,
  BUY_YEAR_MAX,
  BUY_YEAR_MIN,
  brandTilesFor,
  catalogModelsFor,
  type BuyCategoryId,
} from "@/lib/buy-catalog";
import { useCustomerSession } from "@/lib/account-store";
import { submitLead } from "@/lib/leads";
import { estimateValue, formatINR, type Valuation as Estimate } from "@/lib/valuation";
import {
  MAX_VALUE_PHOTOS,
  photoConditionAdjustment,
  uploadValuePhotos,
  valuePhotoProblem,
} from "@/lib/valuation-photos";
import { photoConditionNotes } from "@/lib/sell-valuation";
import {
  resolveVehicleVideoDraft,
  videoEmbedUrl,
  videoSourceLabel,
  videoThumbnailUrl,
} from "@/lib/vehicle-video";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";

const TITLE = "Vehicle Valuation — Know What Your Vehicle Is Worth | Motor Wallah";
const DESCRIPTION =
  "Enter vehicle category, brand, model, year, kilometres driven and condition to get an instant indicative valuation for your car, bike or commercial vehicle.";

export const Route = createFileRoute("/value")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});

/** The three conditions the Value page asks about (src/lib/valuation.ts). */
const CONDITIONS = ["Good", "Average", "Needs Work"] as const;
type Condition = (typeof CONDITIONS)[number];

const isCondition = (value: string): value is Condition =>
  CONDITIONS.some((condition) => condition === value);

const YEARS = Array.from({ length: BUY_YEAR_MAX - BUY_YEAR_MIN + 1 }, (_, i) =>
  String(BUY_YEAR_MAX - i),
);

type Photo = { id: string; file: File; preview: string };

type Result = {
  category: BuyCategoryId;
  categoryLabel: string;
  brand: string;
  model: string;
  vehicleName: string;
  year: string;
  kilometres: string;
  condition: Condition;
  estimate: Estimate;
  photos: number;
  photoWarning?: string;
  photoNotes: string[];
  videoUrl: string;
  videoSummary: string;
  videoHighlights: string[];
  videoWarning?: string;
};

function Page() {
  return (
    <div id="top" className="mw-sell min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        <ValuationForm />
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}

function ValuationForm() {
  const { customer } = useCustomerSession();

  const [category, setCategory] = useState<BuyCategoryId>("cars");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [kilometres, setKilometres] = useState("");
  const [condition, setCondition] = useState<Condition>("Good");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoNotes, setPhotoNotes] = useState<string[]>([]);
  const [photoChecking, setPhotoChecking] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoLink, setVideoLink] = useState("");
  const [videoError, setVideoError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  // Basic on-device AI condition notes from the added photos.
  useEffect(() => {
    if (photos.length === 0) {
      setPhotoNotes([]);
      setPhotoChecking(false);
      return;
    }
    let alive = true;
    setPhotoChecking(true);
    void photoConditionNotes(photos.map((photo) => photo.file)).then((notes) => {
      if (!alive) return;
      setPhotoNotes(notes);
      setPhotoChecking(false);
    });
    return () => {
      alive = false;
    };
  }, [photos]);

  // Object URLs are released when the page unmounts, not on every render.
  useEffect(() => {
    return () => {
      for (const photo of photosRef.current) URL.revokeObjectURL(photo.preview);
    };
  }, []);

  // Escape closes the estimate popup, wherever focus happens to be.
  useEffect(() => {
    if (!result) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setResult(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [result]);

  const categoryLabel =
    BUY_CATEGORY_LIST.find((entry) => entry.id === category)?.label ?? "Vehicle";
  const brandTiles = brandTilesFor(category);
  const models = brand ? catalogModelsFor(category, brand) : [];

  const pickCategory = (next: BuyCategoryId) => {
    setCategory(next);
    setBrand("");
    setModel("");
  };

  const pickBrand = (next: string) => {
    setBrand(next);
    setModel("");
  };

  const addPhotos = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const room = MAX_VALUE_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`You can attach up to ${MAX_VALUE_PHOTOS} photos.`);
      return;
    }
    const accepted: Photo[] = [];
    let problem: string | null = null;
    for (const file of Array.from(files).slice(0, room)) {
      const issue = valuePhotoProblem(file);
      if (issue) {
        problem ??= issue;
        continue;
      }
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        preview: URL.createObjectURL(file),
      });
    }
    if (accepted.length > 0)
      setPhotos((current) => [...current, ...accepted].slice(0, MAX_VALUE_PHOTOS));
    setError(problem);
  };

  const removePhoto = (id: string) => {
    setPhotos((current) => {
      const target = current.find((photo) => photo.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return current.filter((photo) => photo.id !== id);
    });
  };

  const reset = () => {
    for (const photo of photos) URL.revokeObjectURL(photo.preview);
    setPhotos([]);
    setPhotoNotes([]);
    setVideoFile(null);
    setVideoLink("");
    setVideoError(null);
    setCopied(false);
    setBrand("");
    setModel("");
    setYear("");
    setKilometres("");
    setCondition("Good");
    setError(null);
    setResult(null);
  };

  const copyQuote = async (message: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
      } else {
        const area = document.createElement("textarea");
        area.value = message;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked — nothing else to do */
    }
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const km = Number(kilometres);
    if (!brand) return setError("Choose the vehicle brand.");
    if (!model.trim()) return setError("Choose the vehicle model.");
    if (!year) return setError("Choose the manufacturing year.");
    if (!kilometres.trim() || !Number.isFinite(km) || km < 0 || km > 2_000_000) {
      return setError("Enter the kilometres driven as a number between 0 and 20,00,000.");
    }
    if (!isCondition(condition)) return setError("Choose the vehicle condition.");

    setError(null);
    setBusy(true);

    // The category decides the price base, so a bike is never priced from the
    // car bands (src/lib/valuation.ts). Document verification is not part of a
    // valuation, so it is marked as not outstanding here.
    const baseEstimate = estimateValue({
      category,
      brand,
      model,
      year,
      currentKm: String(km),
      condition,
      hasInsuranceDoc: true,
    });

    // Basic on-device photo check: notes plus a small range adjustment.
    const notes = await photoConditionNotes(photos.map((photo) => photo.file));
    const adjustment = photoConditionAdjustment(notes);
    const roundAdjusted = (n: number) =>
      Math.max(1000, Math.round((n * adjustment.factor) / 1000) * 1000);
    const estimate =
      adjustment.factor === 1
        ? baseEstimate
        : {
            ...baseEstimate,
            low: roundAdjusted(baseEstimate.low),
            high: roundAdjusted(baseEstimate.high),
            notes: [...baseEstimate.notes, adjustment.note],
          };

    // Photos are optional and only evidence for the estimate: a storage
    // problem must never stop the valuation from being shown.
    const { urls, failed } = photos.length
      ? await uploadValuePhotos(photos.map((photo) => photo.file))
      : { urls: [], failed: [] };

    const vehicleName = `${year} ${brand} ${model}`.trim();

    // Video Walkaround is optional too: save the clip/link and store its URL
    // with the quote. A video problem never blocks the estimate.
    let videoUrl = "";
    let videoSummary = "";
    let videoHighlights: string[] = [];
    let videoWarning: string | undefined;
    if (videoFile || videoLink.trim()) {
      const resolved = await resolveVehicleVideoDraft(
        { file: videoFile, link: videoLink },
        { title: vehicleName, brand, model, year: Number(year), km },
      );
      if (resolved.ok) {
        if (resolved.url) {
          videoUrl = resolved.url;
          videoSummary = resolved.summary ?? "";
          videoHighlights = resolved.highlights ?? [];
        }
      } else {
        videoWarning = `Video not saved: ${resolved.error} Your estimate is still shown — our team can collect the video on call.`;
      }
    }

    await submitLead({
      type: "vehicle_valuation",
      source: "value",
      vehicleName,
      ...(customer?.mobile ? { mobile: customer.mobile } : {}),
      ...(customer?.name ? { name: customer.name } : {}),
      fields: {
        category: categoryLabel,
        brand,
        model,
        year,
        kilometres: String(km),
        condition,
        photoCount: String(urls.length),
        ...(urls.length > 0 ? { photoUrls: urls.join(" ") } : {}),
        ...(notes.length > 0 ? { photoNotes: notes.join(" ") } : {}),
        ...(videoUrl ? { videoUrl, videoSummary } : {}),
        estimateLow: String(estimate.low),
        estimateHigh: String(estimate.high),
        confidence: estimate.confidence,
      },
      estimate: {
        low: estimate.low,
        high: estimate.high,
        confidence: estimate.confidence,
        notes: estimate.notes,
      },
    });

    setBusy(false);
    setResult({
      category,
      categoryLabel,
      brand,
      model,
      vehicleName: `${brand} ${model}`.trim(),
      year,
      kilometres: String(km),
      condition,
      estimate,
      photos: urls.length,
      ...(failed.length > 0
        ? {
            photoWarning: `${failed.length} photo${failed.length === 1 ? "" : "s"} could not be uploaded (${failed[0]}). Your estimate is still accurate — our team can collect the photos on call.`,
          }
        : {}),
      photoNotes: notes,
      videoUrl,
      videoSummary,
      videoHighlights,
      ...(videoWarning ? { videoWarning } : {}),
    });
  };

  const whatsapp = whatsappLink(
    result
      ? `Hi Motor Wallah, my ${result.year} ${result.vehicleName} was valued at ${formatINR(result.estimate.low)}–${formatINR(result.estimate.high)}. I would like an inspection.`
      : "Hi Motor Wallah, I want a valuation for my vehicle.",
  );

  // Part 3 — Share Quote message and link. Part 4 — Get Dealer Offers link.
  const shareLink =
    typeof window !== "undefined" ? `${window.location.origin}/value` : "/value";
  const shareMessage = result
    ? `My vehicle is worth ${formatINR(result.estimate.low)} – ${formatINR(result.estimate.high)} on Motor Wallah! Check yours: ${shareLink}`
    : "";
  const shareWhatsapp = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
  const dealerOffersHref = result
    ? `/exchange?${new URLSearchParams({
        view: "form",
        cat: result.category,
        brand: result.brand,
        model: result.model,
        year: result.year,
        km: result.kilometres,
        condition: result.condition,
        ...(result.videoUrl ? { video: result.videoUrl } : {}),
      }).toString()}`
    : "/exchange";

  return (
    <>
      <section className="mw-sell-hero">
        <div className="home-container">
          <p className="mw-sell-hero-kicker">
            <span aria-hidden="true" /> Value · Know your worth
          </p>
          <h1 className="mw-sell-hero-title">
            What is your vehicle <em>worth today?</em>
          </h1>
          <p className="mw-sell-hero-text">
            Pick the category, brand and model, add the year, kilometres and condition, and attach a
            few photos if you have them. You get an instant indicative price range — then book an
            inspection for the final number.
          </p>
          <div className="mw-sell-hero-actions">
            <a
              className="mw-sell-ghost-btn"
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={14} /> WhatsApp Us
            </a>
            <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
              <Phone size={14} /> Call {PHONE_DISPLAY}
            </a>
          </div>
        </div>
      </section>

      <section className="mw-sell-form-section" aria-labelledby="value-form-title">
        <div className="home-container">
          <form className="mw-sell-form" onSubmit={onSubmit} noValidate>
            <h2 id="value-form-title" className="mw-sell-form-title">
              Vehicle <span>valuation</span>
            </h2>
            <p className="mw-sell-form-sub">
              Fields marked * are required. Nothing is posted as a listing — this only calculates an
              estimated value.
            </p>

            <p className="mw-sell-sub-title">
              1. Vehicle <span>category</span>
            </p>
            <div className="mw-sell-type-grid" role="group" aria-label="Vehicle category">
              {BUY_CATEGORY_LIST.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`mw-sell-type${category === entry.id ? " is-selected" : ""}`}
                  aria-pressed={category === entry.id}
                  onClick={() => pickCategory(entry.id)}
                >
                  <span className="mw-sell-type-media">
                    <img src={entry.image} alt="" loading="lazy" />
                  </span>
                  <span className="mw-sell-type-name">{entry.label}</span>
                </button>
              ))}
            </div>

            <p className="mw-sell-sub-title">
              2. Brand <span>· {categoryLabel}</span>
            </p>
            {brandTiles.length === 0 ? (
              <label className="mw-sell-field">
                <span className="mw-sell-field-label">Brand *</span>
                <input
                  className="mw-sell-input"
                  type="text"
                  required
                  maxLength={40}
                  placeholder="e.g. Maruti Suzuki"
                  value={brand}
                  onChange={(event) => pickBrand(event.target.value)}
                />
              </label>
            ) : (
              <div className="mw-sell-brand-grid" role="group" aria-label="Vehicle brand">
                {brandTiles.map((tile) => (
                  <button
                    key={tile.brand}
                    type="button"
                    className={`mw-sell-brand${brand === tile.brand ? " is-selected" : ""}`}
                    aria-pressed={brand === tile.brand}
                    title={tile.brand}
                    onClick={() => pickBrand(tile.brand)}
                  >
                    <span className="mw-sell-brand-logo-wrap">
                      <BrandArt brand={tile.brand} className="mw-sell-brand-logo" />
                    </span>
                    <span className="mw-sell-brand-name">{tile.brand}</span>
                  </button>
                ))}
              </div>
            )}

            <p className="mw-sell-sub-title">
              3. Model, year <span>&amp; usage</span>
            </p>
            <div className="mw-sell-fields">
              <label className="mw-sell-field">
                <span className="mw-sell-field-label">Model *</span>
                {models.length > 0 ? (
                  <select
                    className="mw-sell-input"
                    required
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    disabled={!brand}
                  >
                    <option value="">{brand ? "Select model" : "Select a brand first"}</option>
                    {models.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="mw-sell-input"
                    type="text"
                    required
                    maxLength={40}
                    placeholder={brand ? "e.g. Swift VXi" : "Select a brand first"}
                    value={model}
                    disabled={!brand}
                    onChange={(event) => setModel(event.target.value)}
                  />
                )}
              </label>

              <label className="mw-sell-field">
                <span className="mw-sell-field-label">
                  Year{" "}
                  <small>
                    ({BUY_YEAR_MIN}–{BUY_YEAR_MAX})
                  </small>{" "}
                  *
                </span>
                <select
                  className="mw-sell-input"
                  required
                  value={year}
                  onChange={(event) => setYear(event.target.value)}
                >
                  <option value="">Select year</option>
                  {YEARS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>

              <label className="mw-sell-field">
                <span className="mw-sell-field-label">Km Driven *</span>
                <input
                  className="mw-sell-input"
                  type="number"
                  min={0}
                  max={2000000}
                  required
                  inputMode="numeric"
                  placeholder="e.g. 42000"
                  value={kilometres}
                  onChange={(event) => setKilometres(event.target.value)}
                />
              </label>

              <label className="mw-sell-field">
                <span className="mw-sell-field-label">Condition *</span>
                <select
                  className="mw-sell-input"
                  required
                  value={condition}
                  onChange={(event) => {
                    if (isCondition(event.target.value)) setCondition(event.target.value);
                  }}
                >
                  {CONDITIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>

              <div className="mw-sell-photos">
                <div className="mw-sell-photo-actions">
                  <button
                    type="button"
                    className="mw-sell-photo-add"
                    onClick={() => fileInput.current?.click()}
                    disabled={photos.length >= MAX_VALUE_PHOTOS}
                  >
                    <ImagePlus size={15} /> Add photos
                  </button>
                  <span className="mw-sell-photo-hint">
                    Optional · up to {MAX_VALUE_PHOTOS} photos. Condition photos help the estimate.
                  </span>
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  hidden
                  onChange={(event) => {
                    addPhotos(event.target.files);
                    event.target.value = "";
                  }}
                />
                {photos.length > 0 && (
                  <div className="mw-sell-photo-list">
                    {photos.map((photo) => (
                      <div key={photo.id} className="mw-sell-photo">
                        <img src={photo.preview} alt={photo.file.name} />
                        <button
                          type="button"
                          className="mw-sell-photo-remove"
                          aria-label={`Remove ${photo.file.name}`}
                          onClick={() => removePhoto(photo.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Part 1 — basic AI Condition Notes from the uploaded photos */}
              {photos.length > 0 && (
                <div className="mw-sell-condition-check mw-value-photo-check" data-testid="value-photo-notes">
                  <h4 className="mw-sell-condition-title">
                    <Camera size={14} aria-hidden="true" /> AI Condition Notes
                  </h4>
                  {photoChecking ? (
                    <p className="mw-sell-condition-hint" role="status">
                      Checking your photos…
                    </p>
                  ) : (
                    <ul className="mw-sell-condition-notes">
                      {photoNotes
                        .filter((note) => !/not a physical inspection/i.test(note))
                        .map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                    </ul>
                  )}
                  <p className="mw-sell-condition-hint">
                    This is a basic on-device photo check, not a physical inspection.
                  </p>
                </div>
              )}

              {/* Part 2 — optional Video Walkaround (max 60 s / 50 MB or YouTube link) */}
              <VideoWalkaroundField
                file={videoFile}
                onFileChange={setVideoFile}
                link={videoLink}
                onLinkChange={setVideoLink}
                error={videoError}
                onError={setVideoError}
                testId="value-video"
                hint="1 short video · max 60 seconds · max 50 MB — or paste a YouTube / Instagram link. The video is saved with your quote."
              />
            </div>

            {error && (
              <p className="mw-sell-error" role="alert">
                {error}
              </p>
            )}

            <div className="mw-sell-form-foot">
              <button type="submit" className="mw-sell-submit" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 size={15} className="mw-sell-spin" /> Calculating…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} /> Get Estimated Value
                  </>
                )}
              </button>
              <p className="mw-sell-form-note">
                Your valuation is saved as a valuation enquiry, never as a vehicle listing.
              </p>
            </div>
          </form>
        </div>
      </section>

      {result && (
        <div
          className="mw-value-overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setResult(null);
          }}
        >
          <div
            className="mw-value-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="value-estimate-title"
          >
            <button
              type="button"
              className="mw-value-close"
              aria-label="Close estimate"
              onClick={() => setResult(null)}
            >
              <X size={16} />
            </button>
            <p className="mw-sell-hero-kicker mw-value-kicker">
              <span aria-hidden="true" /> AI estimate · {result.categoryLabel}
            </p>
            <h2 id="value-estimate-title" className="mw-sell-done-title">
              Estimated Value
            </h2>
            <p className="mw-sell-done-text">
              {result.year} {result.vehicleName} ·{" "}
              {Number(result.kilometres).toLocaleString("en-IN")} km · {result.condition} condition
            </p>
            <div className="mw-value-badges">
              <span className="mw-value-badge" data-testid="value-badge-instant">
                <Sparkles size={12} aria-hidden="true" /> Instant Quote
              </span>
              {(result.photos > 0 || result.videoUrl) && (
                <span className="mw-value-badge mw-value-badge--ai" data-testid="value-badge-ai">
                  <CheckCircle2 size={12} aria-hidden="true" /> AI Analyzed
                </span>
              )}
            </div>
            <p className="mw-value-amount" data-testid="value-estimate">
              {formatINR(result.estimate.low)} – {formatINR(result.estimate.high)}
            </p>
            <p className="mw-value-chip">
              <CheckCircle2 size={13} aria-hidden="true" /> {result.estimate.label} · confidence{" "}
              {result.estimate.confidence}
            </p>
            {result.estimate.notes.length > 0 && (
              <ul className="mw-sell-form-note mw-value-notes">
                {result.estimate.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
            {result.photoNotes.length > 0 && (
              <div className="mw-value-photo-notes" data-testid="value-ai-condition-notes">
                <h3 className="mw-value-block-title">
                  <Camera size={14} aria-hidden="true" /> AI Condition Notes
                </h3>
                <ul className="mw-value-notes">
                  {result.photoNotes
                    .filter((note) => !/not a physical inspection/i.test(note))
                    .map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                </ul>
                <p className="mw-sell-form-note">
                  This is a basic on-device photo check, not a physical inspection.
                </p>
              </div>
            )}
            {result.videoUrl && (
              <div
                className="mw-value-video"
                data-testid="value-video-preview"
                aria-label="Video Walkaround"
              >
                <h3 className="mw-value-block-title">
                  <Video size={14} aria-hidden="true" /> Video Walkaround ·{" "}
                  {videoSourceLabel(result.videoUrl)}
                </h3>
                <div className="mw-value-video-frame">
                  {videoEmbedUrl(result.videoUrl) ? (
                    <iframe
                      src={videoEmbedUrl(result.videoUrl) ?? ""}
                      title="Vehicle walkaround video"
                      loading="lazy"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : videoThumbnailUrl(result.videoUrl) ? (
                    <a href={result.videoUrl} target="_blank" rel="noopener noreferrer">
                      <img
                        src={videoThumbnailUrl(result.videoUrl) ?? ""}
                        alt="Video walkaround thumbnail"
                      />
                    </a>
                  ) : (
                    <video src={result.videoUrl} controls playsInline preload="metadata" />
                  )}
                </div>
                {result.videoHighlights.length > 0 && (
                  <ul className="mw-value-notes">
                    {result.videoHighlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
                <a
                  className="mw-value-video-link"
                  href={result.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open video
                </a>
              </div>
            )}
            {result.photoWarning && (
              <p className="mw-sell-form-note" role="status">
                {result.photoWarning}
              </p>
            )}
            {result.videoWarning && (
              <p className="mw-sell-form-note" role="status" data-testid="value-video-warning">
                {result.videoWarning}
              </p>
            )}
            <p className="mw-sell-done-note">
              This is an indicative range from{" "}
              {result.photos > 0
                ? `${result.photos} photo${result.photos === 1 ? "" : "s"} and the details`
                : "the details"}{" "}
              you shared — not a purchase offer. A short physical inspection confirms the exact
              price.
            </p>
            <div className="mw-sell-done-actions">
              <a
                className="mw-sell-submit"
                href={shareWhatsapp}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="value-share-quote"
              >
                <Share2 size={15} aria-hidden="true" /> Share Quote
              </a>
              <button
                type="button"
                className="mw-sell-ghost-btn"
                onClick={() => void copyQuote(shareMessage)}
                data-testid="value-copy-quote"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                {copied ? "Copied!" : "Copy Quote"}
              </button>
              <a
                className="mw-sell-ghost-btn"
                href={dealerOffersHref}
                data-testid="value-get-dealer-offers"
              >
                <ArrowRight size={14} aria-hidden="true" /> Get Dealer Offers
              </a>
              <a
                className="mw-sell-ghost-btn"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={15} /> Get the exact price
              </a>
              <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                <Phone size={14} /> Call {PHONE_DISPLAY}
              </a>
              <button type="button" className="mw-sell-ghost-btn" onClick={reset}>
                <RotateCcw size={14} /> Value another vehicle
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
