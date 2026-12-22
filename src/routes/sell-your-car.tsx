import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MessageCircle,
  Phone,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { RequireLogin } from "@/components/site/RequireLogin";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { BrandArt } from "@/components/buy/BrandArt";
import {
  BUY_CATEGORY_LIST,
  BUY_YEAR_MAX,
  BUY_YEAR_MIN,
  brandTilesFor,
  catalogModelsFor,
  citiesInCategory,
  type BuyCategoryId,
} from "@/lib/buy-catalog";
import { LOCATIONS } from "@/lib/cars-data";
import { FUEL_TYPES } from "@/lib/vehicle-catalog";
import { useCustomerSession } from "@/lib/account-store";
import {
  MAX_SELL_PHOTOS,
  sellPhotoProblem,
  submitSellListing,
  type SellListingResult,
} from "@/lib/sell-listings";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";
import { VideoWalkaroundField } from "@/components/site/VideoWalkaroundField";
import { SellValuationCard } from "@/components/sell/SellValuationCard";
import { formatINR } from "@/lib/valuation";
import {
  isSellCondition,
  photoConditionNotes,
  SELL_CONDITIONS,
  sellValuation,
} from "@/lib/sell-valuation";

const TITLE = "Sell Your Vehicle — Post a Free Listing | Motor Wallah";
const DESCRIPTION =
  "Post your car, bike, truck, 3-wheeler or tractor as a Motor Wallah listing in four simple steps — brand, model and year, details with photos, then your contact number.";

export const Route = createFileRoute("/sell-your-car")({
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

const YEARS = Array.from({ length: BUY_YEAR_MAX - BUY_YEAR_MIN + 1 }, (_, i) =>
  String(BUY_YEAR_MAX - i),
);

const TRANSMISSION_OPTIONS: Record<BuyCategoryId, readonly string[]> = {
  cars: ["Manual", "Automatic"],
  ev: ["Manual", "Automatic"],
  bikes: ["Manual", "Automatic"],
  "three-wheelers": ["Manual", "Automatic"],
  scv: ["Manual", "Automatic"],
  trucks: ["Manual", "Automatic"],
  buses: ["Manual", "Automatic"],
  tractors: ["Manual"],
  taxi: ["Manual", "Automatic"],
};

const STEP_LABELS = ["Type & Brand", "Model & Year", "Details & Photos", "Contact"] as const;

type Photo = { id: string; file: File; preview: string };

type Posted = {
  vehicleName: string;
  count: number;
  price: number;
  mobile: string;
};

/** The sell wizard is customer-only: sign in first, then post the vehicle. */
function Page() {
  return (
    <RequireLogin>
      <SellWizard />
    </RequireLogin>
  );
}

function SellWizard() {
  const { customer } = useCustomerSession();

  const [step, setStep] = useState(1);
  const [categoryId, setCategoryId] = useState<BuyCategoryId | null>(null);
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [km, setKm] = useState("");
  const [fuel, setFuel] = useState("");
  const [transmission, setTransmission] = useState("");
  const [condition, setCondition] = useState("Good");
  const [price, setPrice] = useState("");
  const [city, setCity] = useState("");
  const [caption, setCaption] = useState("");
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoLink, setVideoLink] = useState("");
  const [videoError, setVideoError] = useState<string | null>(null);
  const [photoNotes, setPhotoNotes] = useState<string[]>([]);
  const [photoChecking, setPhotoChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState<
    (Posted & {
      photoWarning?: string;
      videoWarning?: string;
      valuationWarning?: string;
      quote?: string;
    }) | null
  >(null);

  const photoRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const photosRef = useRef<Photo[]>([]);
  photosRef.current = photos;

  const category = useMemo(
    () => BUY_CATEGORY_LIST.find((entry) => entry.id === categoryId) ?? null,
    [categoryId],
  );
  const brands = useMemo(() => (category ? brandTilesFor(category.id) : []), [category]);
  const models = useMemo(
    () => (category && brand ? catalogModelsFor(category.id, brand) : []),
    [category, brand],
  );
  const cities = useMemo(() => {
    if (!category) return [...LOCATIONS];
    const inCategory = citiesInCategory(category.id);
    return inCategory.length ? inCategory : [...LOCATIONS];
  }, [category]);
  const transmissions = category ? TRANSMISSION_OPTIONS[category.id] : ["Manual", "Automatic"];

  // Instant AI valuation: appears once brand, model, year, kilometres and
  // condition are usable. Rule-based, same estimator as the /value page.
  const valuation = useMemo(() => {
    if (!category || !brand || !model || !year || km.trim() === "") return null;
    return sellValuation({
      category: category.id,
      brand,
      model,
      year,
      km,
      condition,
      fuel,
      transmission,
    });
  }, [category, brand, model, year, km, condition, fuel, transmission]);

  // Optional AI condition check: basic notes from the photos the seller added.
  useEffect(() => {
    let alive = true;
    if (photos.length === 0) {
      setPhotoNotes([]);
      setPhotoChecking(false);
      return;
    }
    setPhotoChecking(true);
    void photoConditionNotes(photos).then((notes) => {
      if (!alive) return;
      setPhotoNotes(notes);
      setPhotoChecking(false);
    });
    return () => {
      alive = false;
    };
  }, [photos]);

  // A signed-in customer should not have to retype their own name and number.
  useEffect(() => {
    if (!customer) return;
    setName((current) => current || customer.name);
    setMobile((current) => current || customer.mobile);
  }, [customer]);

  // Object URLs are released when the wizard unmounts.
  useEffect(
    () => () => {
      photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.preview));
    },
    [],
  );

  const goTo = (next: number) => {
    setError(null);
    setStep(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const pickCategory = (id: BuyCategoryId) => {
    if (id === categoryId) return;
    setCategoryId(id);
    setBrand("");
    setModel("");
    setFuel("");
    setTransmission("");
    setCity("");
    setError(null);
  };

  const pickBrand = (value: string) => {
    setBrand(value);
    setModel("");
    setError(null);
  };

  const next = () => {
    if (step === 1) {
      if (!category) return setError("Choose what you are selling first.");
      if (!brand) return setError("Pick the brand of your vehicle.");
    }
    if (step === 2) {
      if (!model) return setError("Choose the model of your vehicle.");
      if (!year) return setError("Choose the manufacturing year.");
    }
    if (step === 3) {
      if (km.trim() === "") return setError("Enter how many kilometres the vehicle has driven.");
      if (!fuel) return setError("Choose the fuel type.");
      if (!transmission) return setError("Choose the transmission.");
      if (!isSellCondition(condition)) return setError("Choose the vehicle condition.");
      if (price.trim() === "" || Number(price) <= 0)
        return setError("Enter the price you expect for your vehicle.");
      if (!city) return setError("Choose your city.");
    }
    if (step < 4) goTo(step + 1);
  };

  const addPhotos = (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_SELL_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`You can add up to ${MAX_SELL_PHOTOS} photos.`);
      return;
    }
    const added: Photo[] = [];
    for (const file of Array.from(files)) {
      if (added.length >= room) break;
      const problem = sellPhotoProblem(file);
      if (problem) {
        setError(problem);
        continue;
      }
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        preview: URL.createObjectURL(file),
      });
    }
    if (added.length) {
      setError(null);
      setPhotos((current) => [...current, ...added]);
    }
  };

  const removePhoto = (id: string) => {
    setPhotos((current) => {
      const target = current.find((photo) => photo.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return current.filter((photo) => photo.id !== id);
    });
  };

  const post = async () => {
    if (!category) return;
    if (videoError) return setError(videoError);
    if (!name.trim()) return setError("Enter your name so buyers know who they are talking to.");
    if (!/^[6-9]\d{9}$/.test(mobile.replace(/\D/g, "").slice(-10))) {
      return setError("Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.");
    }

    setBusy(true);
    setError(null);

    let result: SellListingResult;
    try {
      result = await submitSellListing({
        category: category.id,
        categoryLabel: category.label,
        brand,
        model,
        year: Number(year),
        km: Number(km),
        fuel,
        transmission,
        expectedPrice: Number(price),
        city,
        caption,
        name: name.trim(),
        mobile: mobile.replace(/\D/g, "").slice(-10),
        photos: photos.map((photo) => photo.file),
        video: { file: videoFile, link: videoLink.trim() },
        ...(valuation
          ? {
              valuation: {
                low: valuation.low,
                high: valuation.high,
                condition,
                notes: photoNotes,
              },
            }
          : {}),
      });
    } catch (thrown) {
      result = {
        ok: false,
        error: thrown instanceof Error ? thrown.message : "Could not save your listing.",
      };
    }

    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save your listing. Please try again.");
      return;
    }

    setPosted({
      vehicleName: [year, brand, model].filter(Boolean).join(" "),
      count: photos.length,
      price: Number(price),
      mobile: mobile.replace(/\D/g, "").slice(-10),
      ...(result.photoWarning ? { photoWarning: result.photoWarning } : {}),
      ...(result.videoWarning ? { videoWarning: result.videoWarning } : {}),
      ...(result.valuationWarning ? { valuationWarning: result.valuationWarning } : {}),
      ...(valuation
        ? { quote: `${formatINR(valuation.low)} – ${formatINR(valuation.high)}` }
        : {}),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const postAnother = () => {
    photos.forEach((photo) => URL.revokeObjectURL(photo.preview));
    setPhotos([]);
    setVideoFile(null);
    setVideoLink("");
    setVideoError(null);
    setPhotoNotes([]);
    setPhotoChecking(false);
    setCategoryId(null);
    setBrand("");
    setModel("");
    setYear("");
    setKm("");
    setFuel("");
    setTransmission("");
    setCondition("Good");
    setPrice("");
    setCity("");
    setCaption("");
    setPosted(null);
    setError(null);
    goTo(1);
  };

  const whatsapp = whatsappLink("Hi Motor Wallah, I need help posting my vehicle.");

  return (
    <div id="top" className="mw-sell min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Sell · Post your vehicle
            </p>
            <h1 className="mw-sell-hero-title">
              Post Your Vehicle <em>in 4 Easy Steps</em>
            </h1>
            <p className="mw-sell-hero-text">
              Pick the brand, add the model and photos, and your vehicle goes to our team for a
              quick review. Free, no hidden charges.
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

        <section className="mw-sell-section" ref={topRef}>
          <div className="home-container">
            {posted ? (
              <div className="mw-sell-done" id="sell-done">
                <CheckCircle2
                  className="mw-sell-done-icon"
                  size={46}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <h2 className="mw-sell-done-title">Listing Submitted</h2>
                <p className="mw-sell-done-text">
                  Thanks {name.trim().split(" ")[0] || "there"} — your {posted.vehicleName} is saved
                  with the Motor Wallah team. It is marked <strong>“Pending Approval”</strong> and
                  appears on the BUY marketplace as soon as we approve it. We will call you on{" "}
                  {posted.mobile} if we need anything.
                </p>
                <div className="mw-sell-done-summary">
                  <span>{posted.vehicleName}</span>
                  <span>₹{posted.price.toLocaleString("en-IN")}</span>
                  <span>
                    {posted.count} photo{posted.count === 1 ? "" : "s"}
                  </span>
                  <span>
                    {videoFile || videoLink.trim() ? "Video walkaround" : "No video"}
                  </span>
                  {posted.quote ? (
                    <span className="mw-sell-pending-chip" data-testid="sell-done-quote">
                      Instant quote {posted.quote}
                    </span>
                  ) : null}
                  <span className="mw-sell-pending-chip">
                    <ShieldCheck size={11} /> Pending Approval
                  </span>
                </div>
                {posted.photoWarning ? (
                  <p className="mw-sell-done-note" role="status">
                    {posted.photoWarning}
                  </p>
                ) : null}
                {posted.videoWarning ? (
                  <p className="mw-sell-done-note" role="status" data-testid="sell-video-warning">
                    {posted.videoWarning}
                  </p>
                ) : null}
                {posted.valuationWarning ? (
                  <p
                    className="mw-sell-done-note"
                    role="status"
                    data-testid="sell-valuation-warning"
                  >
                    {posted.valuationWarning}
                  </p>
                ) : null}
                <div className="mw-sell-done-actions">
                  <button type="button" className="mw-sell-submit" onClick={postAnother}>
                    Post Another Vehicle
                  </button>
                  <a
                    className="mw-sell-ghost-btn"
                    href={whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                </div>
              </div>
            ) : (
              <div className="mw-sell-wizard">
                <ol className="mw-sell-progress" aria-label="Listing steps">
                  {STEP_LABELS.map((label, index) => {
                    const number = index + 1;
                    const state =
                      number === step ? "is-active" : number < step ? "is-done" : "is-todo";
                    return (
                      <li key={label} className={`mw-sell-progress-item ${state}`}>
                        <span className="mw-sell-progress-dot" aria-hidden="true">
                          {number < step ? <Check size={12} /> : number}
                        </span>
                        <span className="mw-sell-progress-label">{label}</span>
                      </li>
                    );
                  })}
                </ol>

                <div className="mw-sell-step-panel">
                  <p className="mw-sell-step-count">Step {step} of 4</p>

                  {/* -------------------- Step 1: type + brand -------------------- */}
                  {step === 1 && (
                    <div id="sell-step-1">
                      <h2 className="mw-sell-form-title">
                        What are you <span>selling?</span>
                      </h2>
                      <p className="mw-sell-form-sub">Choose the vehicle type, then the brand.</p>

                      <div className="mw-sell-type-grid">
                        {BUY_CATEGORY_LIST.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            className={`mw-sell-type${
                              categoryId === entry.id ? " is-selected" : ""
                            }`}
                            onClick={() => pickCategory(entry.id)}
                            aria-pressed={categoryId === entry.id}
                          >
                            <span className="mw-sell-type-media">
                              <img
                                src={entry.image}
                                alt={`${entry.label} illustrative photograph`}
                                width={720}
                                height={450}
                                loading="lazy"
                              />
                            </span>
                            <span className="mw-sell-type-name">{entry.label}</span>
                          </button>
                        ))}
                      </div>

                      {category ? (
                        <div className="mw-sell-brand-block">
                          <h3 className="mw-sell-sub-title">
                            Select <span>{category.singular}</span> brand
                          </h3>
                          <div className="mw-sell-brand-grid">
                            {brands.map((entry) => (
                              <button
                                key={entry.brand}
                                type="button"
                                className={`mw-sell-brand${
                                  brand === entry.brand ? " is-selected" : ""
                                }`}
                                onClick={() => pickBrand(entry.brand)}
                                aria-pressed={brand === entry.brand}
                              >
                                <span className="mw-sell-brand-logo-wrap">
                                  <BrandArt brand={entry.brand} className="mw-sell-brand-logo" />
                                </span>
                                <span className="mw-sell-brand-name">{entry.brand}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="mw-sell-hint">Pick a vehicle type above to see its brands.</p>
                      )}
                    </div>
                  )}

                  {/* -------------------- Step 2: model + year ------------------- */}
                  {step === 2 && category && (
                    <div id="sell-step-2">
                      <h2 className="mw-sell-form-title">
                        Model & <span>Year</span>
                      </h2>
                      <p className="mw-sell-form-sub">
                        {brand} · {category.label} — discontinued models are listed too.
                      </p>

                      <div className="mw-sell-fields">
                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Model *</span>
                          <select
                            className="mw-sell-input"
                            value={model}
                            onChange={(event) => setModel(event.target.value)}
                          >
                            <option value="">Select model</option>
                            {models.map((entry) => (
                              <option key={entry} value={entry}>
                                {entry}
                              </option>
                            ))}
                          </select>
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
                            value={year}
                            onChange={(event) => setYear(event.target.value)}
                          >
                            <option value="">Select year</option>
                            {YEARS.map((entry) => (
                              <option key={entry} value={entry}>
                                {entry}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  )}

                  {/* ---------------- Step 3: details + photos ------------------ */}
                  {step === 3 && category && (
                    <div id="sell-step-3">
                      <h2 className="mw-sell-form-title">
                        Details & <span>Photos</span>
                      </h2>
                      <p className="mw-sell-form-sub">
                        {year} {brand} {model}
                      </p>

                      <div className="mw-sell-fields">
                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Km Driven *</span>
                          <input
                            className="mw-sell-input"
                            type="number"
                            min={0}
                            max={2000000}
                            inputMode="numeric"
                            placeholder="e.g. 18500"
                            value={km}
                            onChange={(event) => setKm(event.target.value)}
                          />
                        </label>

                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Fuel Type *</span>
                          <select
                            className="mw-sell-input"
                            value={fuel}
                            onChange={(event) => setFuel(event.target.value)}
                          >
                            <option value="">Select fuel</option>
                            {FUEL_TYPES.map((entry) => (
                              <option key={entry} value={entry}>
                                {entry === "Electric" ? "Electric (EV)" : entry}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Transmission *</span>
                          <select
                            className="mw-sell-input"
                            value={transmission}
                            onChange={(event) => setTransmission(event.target.value)}
                          >
                            <option value="">Select transmission</option>
                            {transmissions.map((entry) => (
                              <option key={entry} value={entry}>
                                {entry}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Condition *</span>
                          <select
                            className="mw-sell-input"
                            value={condition}
                            onChange={(event) => setCondition(event.target.value)}
                            data-testid="sell-condition"
                          >
                            {SELL_CONDITIONS.map((entry) => (
                              <option key={entry} value={entry}>
                                {entry}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Expected Price (₹) *</span>
                          <input
                            className="mw-sell-input"
                            type="number"
                            min={1}
                            inputMode="numeric"
                            placeholder="e.g. 650000"
                            value={price}
                            onChange={(event) => setPrice(event.target.value)}
                          />
                        </label>

                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">City *</span>
                          <select
                            className="mw-sell-input"
                            value={city}
                            onChange={(event) => setCity(event.target.value)}
                          >
                            <option value="">Select city</option>
                            {cities.map((entry) => (
                              <option key={entry} value={entry}>
                                {entry}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="mw-sell-field mw-sell-field--full">
                          <span className="mw-sell-field-label">
                            Description <small>— a few lines in your own words</small>
                          </span>
                          <textarea
                            className="mw-sell-input mw-sell-caption"
                            rows={3}
                            maxLength={600}
                            placeholder="Single owner, good condition, new tyres, all papers clear…"
                            value={caption}
                            onChange={(event) => setCaption(event.target.value)}
                          />
                        </label>

                        {valuation ? (
                          <div className="mw-sell-field mw-sell-field--full">
                            <SellValuationCard
                              valuation={valuation}
                              categoryLabel={category.label}
                              year={year}
                              km={km}
                              condition={condition}
                              photoCount={photos.length}
                              photoNotes={photoNotes}
                              photoChecking={photoChecking}
                            />
                          </div>
                        ) : null}

                        <div className="mw-sell-photos">
                          <span className="mw-sell-field-label">
                            Photos <small>— up to {MAX_SELL_PHOTOS}, JPG/PNG/WebP</small>
                          </span>
                          <div className="mw-sell-photo-actions">
                            <button
                              type="button"
                              className="mw-sell-photo-add"
                              onClick={() => photoRef.current?.click()}
                              disabled={photos.length >= MAX_SELL_PHOTOS}
                            >
                              <ImagePlus size={15} /> Add Photos
                            </button>
                            <span className="mw-sell-photo-hint">
                              {photos.length}/{MAX_SELL_PHOTOS} added — clear photos sell faster.
                            </span>
                          </div>
                          <input
                            ref={photoRef}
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
                                <figure key={photo.id} className="mw-sell-photo">
                                  <img src={photo.preview} alt={photo.file.name} />
                                  <button
                                    type="button"
                                    className="mw-sell-photo-remove"
                                    aria-label={`Remove photo ${photo.file.name}`}
                                    onClick={() => removePhoto(photo.id)}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </figure>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="mw-sell-field mw-sell-field--full">
                          <VideoWalkaroundField
                            file={videoFile}
                            onFileChange={setVideoFile}
                            link={videoLink}
                            onLinkChange={setVideoLink}
                            error={videoError}
                            onError={setVideoError}
                            testId="sell-video"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ------------------- Step 4: contact + post ------------------ */}
                  {step === 4 && category && (
                    <div id="sell-step-4">
                      <h2 className="mw-sell-form-title">
                        Your <span>Contact</span>
                      </h2>
                      <p className="mw-sell-form-sub">
                        Buyers and our team reach you on this number.
                      </p>

                      <div className="mw-sell-fields">
                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Name *</span>
                          <input
                            className="mw-sell-input"
                            type="text"
                            maxLength={80}
                            placeholder="Your full name"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                          />
                        </label>

                        <label className="mw-sell-field">
                          <span className="mw-sell-field-label">Mobile Number *</span>
                          <input
                            className="mw-sell-input"
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="10-digit mobile"
                            value={mobile}
                            onChange={(event) => setMobile(event.target.value)}
                          />
                        </label>
                      </div>

                      <div className="mw-sell-review">
                        <h3 className="mw-sell-sub-title">Your listing</h3>
                        <p className="mw-sell-review-name">
                          {[year, brand, model].filter(Boolean).join(" ")}
                        </p>
                        <div className="mw-sell-review-tags">
                          <span>{category.label}</span>
                          <span>{Number(km || 0).toLocaleString("en-IN")} km</span>
                          <span>{fuel}</span>
                          <span>{transmission}</span>
                          <span>{condition}</span>
                          <span>{city}</span>
                          <span>₹{Number(price || 0).toLocaleString("en-IN")}</span>
                          <span>
                            {photos.length} photo{photos.length === 1 ? "" : "s"}
                          </span>
                          <span>
                            {videoFile || videoLink.trim() ? "Video walkaround" : "No video"}
                          </span>
                          {valuation ? (
                            <span data-testid="sell-review-quote">
                              Instant quote {formatINR(valuation.low)} – {formatINR(valuation.high)}
                            </span>
                          ) : null}
                        </div>
                        {caption.trim() ? (
                          <p className="mw-sell-review-caption">{caption.trim()}</p>
                        ) : null}
                      </div>

                      <p className="mw-sell-pending-note">
                        <ShieldCheck size={14} /> Your listing is saved as{" "}
                        <strong>Pending Approval</strong>. Our team checks it and publishes it on
                        the BUY marketplace.
                      </p>
                    </div>
                  )}

                  {error && (
                    <p className="mw-sell-error" role="alert">
                      {error}
                    </p>
                  )}

                  <div className="mw-sell-nav">
                    {step > 1 ? (
                      <button
                        type="button"
                        className="mw-sell-nav-back"
                        onClick={() => goTo(step - 1)}
                      >
                        <ArrowLeft size={16} /> Back
                      </button>
                    ) : (
                      <span />
                    )}
                    {step < 4 ? (
                      <button type="button" className="mw-sell-nav-next" onClick={next}>
                        Next <ArrowRight size={16} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="mw-sell-nav-next"
                        onClick={() => void post()}
                        disabled={busy}
                      >
                        {busy ? (
                          <>
                            <Loader2 size={16} className="mw-sell-spin" /> Posting…
                          </>
                        ) : (
                          "Post My Vehicle"
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
