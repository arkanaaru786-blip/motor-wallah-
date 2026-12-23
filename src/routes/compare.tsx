import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  Clapperboard,
  Copy,
  GitCompareArrows,
  MessageCircle,
  Phone,
  Share2,
  Sparkles,
  Video,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import {
  BUY_CATEGORY_LIST,
  buyListingName,
  getBuyCategory,
  listingsInCategory,
  registerApprovedListings,
  rupees,
  type BuyCategoryId,
  type BuyListing,
} from "@/lib/buy-catalog";
import { loadApprovedListings } from "@/lib/vehicle-approvals";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";
import { photoConditionNotes } from "@/lib/sell-valuation";
import { videoEmbedUrl } from "@/lib/vehicle-video";

const TITLE = "Compare Vehicles — Side-by-Side Car & Bike Comparison | Motor Wallah";
const DESCRIPTION =
  "Pick any two Motor Wallah listings from one category and compare price, year, kilometres, fuel, transmission and location side by side, with a clear verdict.";

export const Route = createFileRoute("/compare")({
  validateSearch: (search: Record<string, unknown>): CompareSearch => {
    const view = search["view"];
    const cat = search["cat"];
    return {
      view: view === "compare" ? view : undefined,
      cat: isCategoryId(cat) ? cat : undefined,
    };
  },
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

type CompareSearch = {
  /** URL-driven steps: /compare = category grid, ?view=compare = compare form. */
  view?: "compare" | undefined;
  cat?: BuyCategoryId | undefined;
};

const isCategoryId = (value: unknown): value is BuyCategoryId =>
  typeof value === "string" && BUY_CATEGORY_LIST.some((c) => c.id === value);

/* -------------------------------------------------------------------------- */
/* Verdict logic — simple deterministic rules, NO AI.                          */
/* Price (lower wins), Year (newer wins) and Km Driven (lower wins) each award */
/* one win. A vehicle is "clearly better" only when it wins at least 2 of the  */
/* valid criteria AND strictly more than the other; otherwise both are decent. */
/* -------------------------------------------------------------------------- */
type Verdict = {
  winner: "a" | "b" | "none";
  aWins: number;
  bWins: number;
  reasons: string[];
};

const compareVerdict = (a: BuyListing, b: BuyListing, priceA: number, priceB: number): Verdict => {
  const kmValid = a.kilometres !== null && b.kilometres !== null;
  const criteria: { key: string; aBetter: boolean; bBetter: boolean; reason: string }[] = [
    {
      key: "price",
      aBetter: priceA < priceB,
      bBetter: priceB < priceA,
      reason: "lower price",
    },
    { key: "year", aBetter: a.year > b.year, bBetter: b.year > a.year, reason: "newer year" },
    {
      key: "km",
      aBetter: kmValid && (a.kilometres ?? 0) < (b.kilometres ?? 0),
      bBetter: kmValid && (b.kilometres ?? 0) < (a.kilometres ?? 0),
      reason: "lower kilometres",
    },
  ];
  const aWins = criteria.filter((c) => c.aBetter).length;
  const bWins = criteria.filter((c) => c.bBetter).length;
  const clear = (wins: number, other: number) => wins >= 2 && wins > other;

  if (clear(aWins, bWins)) {
    return { winner: "a", aWins, bWins, reasons: criteria.filter((c) => c.aBetter).map((c) => c.reason) };
  }
  if (clear(bWins, aWins)) {
    return { winner: "b", aWins, bWins, reasons: criteria.filter((c) => c.bBetter).map((c) => c.reason) };
  }
  return { winner: "none", aWins, bWins, reasons: [] };
};

const VERDICT_ROWS: { key: string; label: string; value: (l: BuyListing, price: number) => string }[] = [
  { key: "price", label: "Price", value: (_l, price) => rupees(price) },
  { key: "year", label: "Year", value: (l) => String(l.year) },
  { key: "km", label: "Km Driven", value: (l) => (l.kilometres === null ? "Not listed" : `${l.kilometres.toLocaleString("en-IN")} km`) },
  { key: "fuel", label: "Fuel Type", value: (l) => l.fuel },
  { key: "transmission", label: "Transmission", value: (l) => l.transmission ?? "Not listed" },
  { key: "location", label: "Location", value: (l) => l.city },
];

/* -------------------------------------------------------------------------- */
/* Purple Cow additions — all rule-based, no real AI.                          */
/* -------------------------------------------------------------------------- */
const NOT_LISTED = "Not listed";

type Side = "a" | "b";
type Winner = Side | null;

const compareBy = (a: number | null, b: number | null, higherIsBetter: boolean): Winner => {
  if (a === null || b === null || a === b) return null;
  if (higherIsBetter) return a > b ? "a" : "b";
  return a < b ? "a" : "b";
};

const ownerRank = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const text = value.toLowerCase();
  if (/first/.test(text)) return 1;
  if (/second/.test(text)) return 2;
  if (/third/.test(text)) return 3;
  return null;
};

const firstNumber = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const match = value.replace(/,/g, "").match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
};

const safetyRank = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const text = value.toLowerCase();
  if (/pass/.test(text)) return 2;
  if (/attention|fail/.test(text)) return 0;
  return null;
};

/** Detailed specs rows for Part 3 — each row knows how to pick the better value. */
const SPEC_ROWS: {
  key: string;
  label: string;
  value: (l: BuyListing, price: number) => string;
  better: (a: BuyListing, b: BuyListing, priceA: number, priceB: number) => Winner;
}[] = [
  {
    key: "price",
    label: "Price",
    value: (_l, price) => rupees(price),
    better: (_a, _b, priceA, priceB) => compareBy(priceA, priceB, false),
  },
  {
    key: "year",
    label: "Year",
    value: (l) => String(l.year),
    better: (a, b) => compareBy(a.year, b.year, true),
  },
  {
    key: "km",
    label: "KM",
    value: (l) => (l.kilometres === null ? NOT_LISTED : `${l.kilometres.toLocaleString("en-IN")} km`),
    better: (a, b) => compareBy(a.kilometres, b.kilometres, false),
  },
  {
    key: "fuel",
    label: "Fuel",
    value: (l) => l.fuel,
    better: () => null,
  },
  {
    key: "transmission",
    label: "Transmission",
    value: (l) => l.transmission ?? NOT_LISTED,
    better: () => null,
  },
  {
    key: "engine",
    label: "Engine",
    value: (l) => l.engine ?? NOT_LISTED,
    better: (a, b) => compareBy(firstNumber(a.engine), firstNumber(b.engine), true),
  },
  {
    key: "mileage",
    label: "Mileage",
    value: (l) => l.mileage ?? NOT_LISTED,
    better: (a, b) => compareBy(firstNumber(a.mileage), firstNumber(b.mileage), true),
  },
  {
    key: "ownership",
    label: "Ownership",
    value: (l) => l.ownership ?? NOT_LISTED,
    better: (a, b) => compareBy(ownerRank(a.ownership), ownerRank(b.ownership), false),
  },
  {
    key: "features",
    label: "Features",
    value: (l) =>
      l.features && l.features.length > 0
        ? `${l.features.length} features: ${l.features.join(", ")}`
        : NOT_LISTED,
    better: (a, b) => compareBy(a.features?.length ?? null, b.features?.length ?? null, true),
  },
  {
    key: "safety",
    label: "Safety",
    value: (l) => l.safety ?? NOT_LISTED,
    better: (a, b) => compareBy(safetyRank(a.safety), safetyRank(b.safety), true),
  },
];

/* ---------------- Condition check (basic on-device photo check) ---------------- */
type ConditionCheck = { notes: string[]; score: number | null; loading: boolean };
const EMPTY_CHECK: ConditionCheck = { notes: [], score: null, loading: false };

async function checkListingPhotos(listing: BuyListing): Promise<string[]> {
  const urls = listing.images.slice(0, 5);
  if (urls.length === 0) return [];
  const files: File[] = [];
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const blob = await response.blob();
      files.push(
        new File([blob], `photo-${files.length + 1}.jpg`, { type: blob.type || "image/jpeg" }),
      );
    } catch {
      /* offline or blocked: skip this photo and keep the rest */
    }
  }
  if (files.length === 0) {
    return [
      `${urls.length} photo${urls.length === 1 ? "" : "s"} on the listing — photo details could not be checked on this device.`,
    ];
  }
  const notes = await photoConditionNotes(files);
  // The disclaimer is shown once below the comparison, not as a bullet.
  return notes.filter((note) => !/not a physical inspection/i.test(note));
}

function conditionScore(listing: BuyListing, notes: string[]): number | null {
  if (notes.length === 0 && !listing.verified && !listing.valuationCondition) return null;
  let score = 0;
  const text = notes.join(" ").toLowerCase();
  if (/photos look clean/.test(text)) score += 2;
  else if (/add more angles/.test(text)) score += 0.5;
  if (/low resolution/.test(text)) score -= 1;
  if (/looks small/.test(text)) score -= 0.5;
  if (/clear and well-sized/.test(text)) score += 1;
  if (listing.verified) score += 1;
  const condition = (listing.valuationCondition ?? "").toLowerCase();
  if (condition === "good") score += 2;
  else if (condition === "average") score += 1;
  return score;
}

const isDirectVideo = (url: string) => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url);

function Page() {
  const navigate = useNavigate();
  const { view, cat } = Route.useSearch();

  const [vehicle1, setVehicle1] = useState("");
  const [vehicle2, setVehicle2] = useState("");
  const [checkA, setCheckA] = useState<ConditionCheck>(EMPTY_CHECK);
  const [checkB, setCheckB] = useState<ConditionCheck>(EMPTY_CHECK);
  const [copied, setCopied] = useState(false);
  // Bumped after approved dealer listings load, so their videos/photos appear here.
  const [, setApprovedTick] = useState(0);

  useEffect(() => {
    let alive = true;
    void loadApprovedListings().then((listings) => {
      if (!alive || listings.length === 0) return;
      registerApprovedListings(listings);
      setApprovedTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  const category = getBuyCategory(cat) ?? null;
  const step: "category" | "compare" = view === "compare" && category ? "compare" : "category";
  const pendingScroll = useRef<string | null>(null);

  // Deferred scroll: runs only after the step change has actually rendered.
  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [step]);

  // Defensive fallback for stale compare URLs — returns to the category grid.
  useEffect(() => {
    if (view !== "compare" || category) return;
    const timer = window.setTimeout(() => {
      navigate({ to: "/compare", search: {}, replace: true });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [view, category, navigate]);

  /* Same-category options only — both dropdowns are closed lists of real
     Motor Wallah listings, so nothing custom can be typed in. */
  const options = category ? listingsInCategory(category.id) : [];
  const listingA = options.find((l) => l.id === vehicle1) ?? null;
  const listingB = options.find((l) => l.id === vehicle2) ?? null;
  const sameVehicle = Boolean(vehicle1 && vehicle1 === vehicle2);
  const showResult = Boolean(category && listingA && listingB && !sameVehicle);

  const priceA = listingA ? Math.round(listingA.priceLakh * 100000) : 0;
  const priceB = listingB ? Math.round(listingB.priceLakh * 100000) : 0;
  const verdict = showResult && listingA && listingB ? compareVerdict(listingA, listingB, priceA, priceB) : null;

  const nameA = listingA ? buyListingName(listingA) : "";
  const nameB = listingB ? buyListingName(listingB) : "";

  const imagesKeyA = listingA ? listingA.images.join("|") : "";
  const imagesKeyB = listingB ? listingB.images.join("|") : "";

  // Part 2 — basic on-device photo check for each selected listing.
  useEffect(() => {
    if (!showResult || !listingA || !listingB) {
      setCheckA(EMPTY_CHECK);
      setCheckB(EMPTY_CHECK);
      return;
    }
    let alive = true;
    setCheckA({ notes: [], score: null, loading: true });
    setCheckB({ notes: [], score: null, loading: true });
    void checkListingPhotos(listingA).then((notes) => {
      if (!alive) return;
      setCheckA({ notes, score: conditionScore(listingA, notes), loading: false });
    });
    void checkListingPhotos(listingB).then((notes) => {
      if (!alive) return;
      setCheckB({ notes, score: conditionScore(listingB, notes), loading: false });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResult, listingA?.id, listingB?.id, imagesKeyA, imagesKeyB]);

  // Part 4 — rule-based AI Recommendation card from price, condition, features (and more).
  const recommendation = (() => {
    if (!showResult || !listingA || !listingB) return null;
    const winsA: string[] = [];
    const winsB: string[] = [];
    const add = (winner: Winner, label: string) => {
      if (winner === "a") winsA.push(label);
      if (winner === "b") winsB.push(label);
    };
    add(compareBy(priceA, priceB, false), "Lower price");
    add(compareBy(listingA.year, listingB.year, true), "Newer year");
    add(compareBy(listingA.kilometres, listingB.kilometres, false), "Lower KM");
    add(
      compareBy(listingA.features?.length ?? null, listingB.features?.length ?? null, true),
      "More features",
    );
    add(
      compareBy(ownerRank(listingA.ownership), ownerRank(listingB.ownership), false),
      "Better ownership",
    );
    add(compareBy(safetyRank(listingA.safety), safetyRank(listingB.safety), true), "Better safety");
    if (checkA.score !== null && checkB.score !== null && checkA.score !== checkB.score) {
      add(checkA.score > checkB.score ? "a" : "b", "Better condition");
    }
    if (winsA.length === winsB.length) return { side: "none" as Side | "none", reasons: [] as string[] };
    return winsA.length > winsB.length
      ? { side: "a" as const, reasons: winsA }
      : { side: "b" as const, reasons: winsB };
  })();

  const conditionWinner: Winner =
    checkA.score !== null && checkB.score !== null && checkA.score !== checkB.score
      ? checkA.score > checkB.score
        ? "a"
        : "b"
      : null;

  // Part 5 — Share Comparison message and link.
  const shareLink =
    showResult && typeof window !== "undefined" ? window.location.href : "/compare";
  const shareMessage = showResult
    ? `Comparing ${nameA} vs ${nameB} on Motor Wallah! Check: ${shareLink}`
    : "";
  const shareWhatsapp = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;

  const copyComparison = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareMessage);
      } else {
        const area = document.createElement("textarea");
        area.value = shareMessage;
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

  const pickCategory = (id: BuyCategoryId) => {
    setVehicle1("");
    setVehicle2("");
    setCopied(false);
    pendingScroll.current = "compare-form";
    navigate({ to: "/compare", search: { view: "compare", cat: id } });
  };

  const backToCategories = () => {
    setVehicle1("");
    setVehicle2("");
    setCopied(false);
    pendingScroll.current = "compare-categories";
    navigate({ to: "/compare", search: {} });
  };

  const whatsapp = whatsappLink("Hi Motor Wallah, I want to compare two vehicles.");
  const stepIndex = step === "category" ? 0 : showResult ? 2 : 1;

  const sideBadge = (side: "a" | "b") => {
    if (!verdict) return null;
    if (verdict.winner === "none") {
      return (
        <span className="mw-cmp-badge" data-side={side} data-badge="good">
          Good Choice
        </span>
      );
    }
    return verdict.winner === side ? (
      <span className="mw-cmp-badge" data-side={side} data-badge="excellent">
        Excellent Vehicle
      </span>
    ) : (
      <span className="mw-cmp-badge" data-side={side} data-badge="good">
        Good Choice
      </span>
    );
  };

  /** True when `side` wins this criterion outright (ties and n/a never win). */
  const winsRow = (rowKey: string, side: "a" | "b"): boolean => {
    if (!listingA || !listingB) return false;
    if (rowKey === "price") return side === "a" ? priceA < priceB : priceB < priceA;
    if (rowKey === "year") return side === "a" ? listingA.year > listingB.year : listingB.year > listingA.year;
    if (rowKey === "km") {
      if (listingA.kilometres === null || listingB.kilometres === null) return false;
      return side === "a"
        ? listingA.kilometres < listingB.kilometres
        : listingB.kilometres < listingA.kilometres;
    }
    return false;
  };

  /** Highlight only the clear winner's winning values — never both sides. */
  const cellClass = (rowKey: string, side: "a" | "b") =>
    verdict && verdict.winner !== "none" && verdict.winner === side && winsRow(rowKey, side)
      ? "mw-cmp-cell mw-cmp-cell--better"
      : "mw-cmp-cell";

  return (
    <div id="top" className="mw-sell mw-cmp min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        {/* ---------------- Hero + step strip ---------------- */}
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Compare · Motor Wallah marketplace
            </p>
            <h1 className="mw-sell-hero-title">
              Compare Vehicles <em>Side by Side</em>
            </h1>
            <p className="mw-sell-hero-text">
              Pick any two vehicles from one category and see price, year, kilometres, fuel,
              transmission and location together — with a clear, honest verdict on top.
            </p>
            <div className="mw-sell-hero-actions">
              <a className="mw-sell-ghost-btn" href={whatsapp} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={14} /> WhatsApp Us
              </a>
              <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                <Phone size={14} /> Call {PHONE_DISPLAY}
              </a>
            </div>
            <div className="mw-sell-steps" aria-label="Compare flow steps">
              {["Choose Category", "Pick Two Vehicles", "Comparison"].map((label, i) => (
                <span
                  key={label}
                  className={`mw-sell-step${i === stepIndex ? " mw-sell-step--active" : ""}`}
                >
                  {i + 1}. {label}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- Step 1: category grid ---------------- */}
        {step === "category" && (
          <section
            id="compare-categories"
            className="mw-sell-section"
            aria-labelledby="compare-cats-title"
          >
            <div className="home-container">
              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Choose vehicle category
              </p>
              <h2 id="compare-cats-title" className="mw-sell-title">
                What do you want to <span>compare?</span>
              </h2>
              <p className="mw-sell-text">
                Cars are compared with cars and bikes with bikes — pick a category to open the
                comparison form with two pickers from our listings.
              </p>

              <div className="mw-sell-grid">
                {BUY_CATEGORY_LIST.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-category={item.id}
                    className="mw-sell-cat"
                    onClick={() => pickCategory(item.id)}
                    aria-label={`Compare ${item.singular}s`}
                  >
                    <span className="mw-sell-cat-media">
                      <img
                        src={item.image}
                        alt={`${item.label} illustrative vehicle photograph`}
                        width={720}
                        height={450}
                        loading="lazy"
                      />
                    </span>
                    <span className="mw-sell-cat-body">
                      <span className="mw-sell-cat-name">{item.label}</span>
                      <span className="mw-sell-cat-blurb">{item.blurb}</span>
                    </span>
                    <span className="mw-sell-cat-arrow" aria-hidden="true">
                      <ArrowRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 2+3: pickers + comparison ---------------- */}
        {step === "compare" && category && (
          <section id="compare-form" className="mw-sell-form-section" aria-labelledby="compare-form-title">
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button type="button" className="mw-sell-back" onClick={backToCategories}>
                  <ArrowLeft size={14} /> Change category
                </button>
                <span className="mw-sell-chip">
                  <img src={category.image} alt="" aria-hidden="true" width={34} height={24} />
                  <span>
                    Comparing <small>{category.label}</small>
                  </span>
                </span>
              </div>

              <div className="mw-sell-form">
                <h2 id="compare-form-title" className="mw-sell-form-title">
                  Pick two <span>{category.label}</span> to compare
                </h2>
                <p className="mw-sell-form-sub">
                  Both dropdowns only contain our existing {category.label} listings — pick two
                  different vehicles to see them side by side.
                </p>

                <div className="mw-sell-fields">
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Vehicle 1 *</span>
                    <select
                      className="mw-sell-input"
                      name="vehicle1"
                      required
                      value={vehicle1}
                      onChange={(event) => setVehicle1(event.target.value)}
                    >
                      <option value="">Select first vehicle</option>
                      {options.map((listing) => (
                        <option key={listing.id} value={listing.id}>
                          {buyListingName(listing)} · {rupees(Math.round(listing.priceLakh * 100000))}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Vehicle 2 *</span>
                    <select
                      className="mw-sell-input"
                      name="vehicle2"
                      required
                      value={vehicle2}
                      onChange={(event) => setVehicle2(event.target.value)}
                    >
                      <option value="">Select second vehicle</option>
                      {options.map((listing) => (
                        <option key={listing.id} value={listing.id}>
                          {buyListingName(listing)} · {rupees(Math.round(listing.priceLakh * 100000))}
                        </option>
                      ))}
                    </select>
                  </label>

                  {sameVehicle && (
                    <p className="mw-cmp-hint" role="alert">
                      You picked the same vehicle twice — choose a different second vehicle to
                      compare.
                    </p>
                  )}
                </div>

                {showResult && listingA && listingB && verdict && (
                  <div
                    className="mw-cmp-result"
                    id="compare-result"
                    data-winner={verdict.winner}
                    aria-live="polite"
                  >
                    {/* Part 4 — AI Recommendation card (simple rule-based logic) */}
                    {recommendation && (
                      <div
                        className="mw-cmp-ai"
                        data-testid="ai-recommendation"
                        data-winner={recommendation.side}
                      >
                        <span className="mw-cmp-ai-icon" aria-hidden="true">
                          <Sparkles size={18} />
                        </span>
                        <div>
                          <p className="mw-cmp-ai-kicker">AI Recommendation</p>
                          <p className="mw-cmp-ai-title" data-testid="ai-recommendation-title">
                            {recommendation.side === "none"
                              ? "Both vehicles are close on price, condition and features — either is a good pick."
                              : `Based on price, condition, and features, ${
                                  recommendation.side === "a" ? nameA : nameB
                                } is recommended.`}
                          </p>
                          {recommendation.reasons.length > 0 && (
                            <>
                              <p className="mw-cmp-ai-sub">Reasons:</p>
                              <ul className="mw-cmp-ai-reasons" data-testid="ai-recommendation-reasons">
                                {recommendation.reasons.map((reason) => (
                                  <li key={reason}>
                                    <Check size={12} aria-hidden="true" /> {reason}
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                          <p className="mw-cmp-ai-note">
                            Simple rule-based check on listing data and photos — not a physical
                            inspection.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Part 5 — Share Comparison / Copy Comparison */}
                    <div className="mw-cmp-share">
                      <a
                        className="mw-sell-submit"
                        href={shareWhatsapp}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="compare-share"
                      >
                        <Share2 size={15} aria-hidden="true" /> Share Comparison
                      </a>
                      <button
                        type="button"
                        className="mw-sell-ghost-btn"
                        onClick={() => void copyComparison()}
                        data-testid="compare-copy"
                      >
                        {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                        {copied ? "Copied!" : "Copy Comparison"}
                      </button>
                    </div>

                    {/* Step 4 — smart recommendation (rule-based, no AI) */}
                    <div className="mw-cmp-verdict" data-winner={verdict.winner}>
                      <span className="mw-cmp-verdict-icon" aria-hidden="true">
                        <GitCompareArrows size={18} />
                      </span>
                      <div>
                        <p className="mw-cmp-verdict-title">
                          {verdict.winner === "none"
                            ? "Good Choice — both are decent"
                            : verdict.winner === "a"
                              ? `Excellent Vehicle — ${nameA}`
                              : `Excellent Vehicle — ${nameB}`}
                        </p>
                        <p className="mw-cmp-verdict-text">
                          {verdict.winner === "none"
                            ? `Neither is clearly ahead on the numbers (${verdict.aWins}–${verdict.bWins} on price, year and kilometres) — either is a good pick.`
                            : `${verdict.winner === "a" ? nameA : nameB} wins on ${verdict.reasons.join(", ")} (${verdict.aWins}–${verdict.bWins} on price, year and kilometres).`}
                        </p>
                      </div>
                    </div>

                    {/* Side-by-side bento comparison table */}
                    <div className="mw-cmp-table" role="table" aria-label={`${nameA} versus ${nameB}`}>
                      <div className="mw-cmp-headrow" role="row">
                        <span className="mw-cmp-headcell mw-cmp-headcell--label" role="columnheader">
                          Vehicle
                        </span>
                        {(
                          [
                            { side: "a" as const, listing: listingA, price: priceA, name: nameA },
                            { side: "b" as const, listing: listingB, price: priceB, name: nameB },
                          ]
                        ).map((col) => (
                          <span
                            key={col.side}
                            className="mw-cmp-headcell"
                            role="columnheader"
                            data-side={col.side}
                            data-winner={verdict.winner === col.side ? col.side : undefined}
                          >
                            {sideBadge(col.side)}
                            <span className="mw-cmp-card">
                              <img
                                src={col.listing.images[0]}
                                alt={col.listing.photoAlt}
                                width={320}
                                height={200}
                                loading="lazy"
                              />
                              <span className="mw-cmp-card-name">{col.name}</span>
                              <span className="mw-cmp-card-price">{rupees(col.price)}</span>
                              {(col.listing.videoUrl && col.listing.videoVerified) ||
                              Boolean(col.listing.videoSummary) ||
                              (col.side === "a" ? checkA.notes : checkB.notes).length > 0 ? (
                                <span className="mw-cmp-trust">
                                  {col.listing.videoUrl && col.listing.videoVerified && (
                                    <span
                                      className="mw-cmp-trust-badge"
                                      data-testid={`compare-badge-video-verified-${col.side}`}
                                    >
                                      <BadgeCheck size={11} aria-hidden="true" /> Video Verified
                                    </span>
                                  )}
                                  {Boolean(col.listing.videoSummary) ||
                                  (col.side === "a" ? checkA.notes : checkB.notes).length > 0 ? (
                                    <span
                                      className="mw-cmp-trust-badge mw-cmp-trust-badge--ai"
                                      data-testid={`compare-badge-ai-${col.side}`}
                                    >
                                      <Sparkles size={11} aria-hidden="true" /> AI Analyzed
                                    </span>
                                  ) : null}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        ))}
                      </div>

                      {VERDICT_ROWS.map((row) => (
                        <div className="mw-cmp-row" role="row" key={row.key}>
                          <span className="mw-cmp-label" role="rowheader">
                            {row.label}
                          </span>
                          <span className={cellClass(row.key, "a")} role="cell" data-side="a">
                            {row.value(listingA, priceA)}
                          </span>
                          <span className={cellClass(row.key, "b")} role="cell" data-side="b">
                            {row.value(listingB, priceB)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Part 1 — Video side-by-side comparison */}
                    <div className="mw-cmp-block" data-testid="compare-videos">
                      <h3 className="mw-cmp-block-title">
                        <Clapperboard size={15} aria-hidden="true" /> Video Side-by-Side
                      </h3>
                      <div className="mw-cmp-videos">
                        {([
                          { side: "a" as const, listing: listingA, name: nameA },
                          { side: "b" as const, listing: listingB, name: nameB },
                        ]).map((col) => {
                          const url = (col.listing.videoUrl ?? "").trim();
                          const embed = url ? videoEmbedUrl(url) : null;
                          return (
                            <div
                              key={col.side}
                              className="mw-cmp-video-col"
                              data-testid={`compare-video-${col.side}`}
                            >
                              <p className="mw-cmp-video-title">
                                Vehicle {col.side.toUpperCase()} · {col.name}
                              </p>
                              {url ? (
                                <>
                                  <div className="mw-cmp-video-frame">
                                    {embed ? (
                                      <iframe
                                        src={embed}
                                        title={`${col.name} video walkaround`}
                                        loading="lazy"
                                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                        allowFullScreen
                                      />
                                    ) : isDirectVideo(url) ? (
                                      <video
                                        src={url}
                                        controls
                                        playsInline
                                        preload="metadata"
                                        poster={col.listing.images[0]}
                                        data-testid={`compare-video-element-${col.side}`}
                                      />
                                    ) : (
                                      <a
                                        className="mw-cmp-video-link"
                                        href={url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <Video size={15} aria-hidden="true" /> Open video
                                        walkaround
                                      </a>
                                    )}
                                  </div>
                                  {col.listing.videoSummary ? (
                                    <p className="mw-cmp-video-summary">
                                      {col.listing.videoSummary}
                                    </p>
                                  ) : null}
                                </>
                              ) : (
                                <div
                                  className="mw-cmp-video-empty"
                                  data-testid={`compare-video-empty-${col.side}`}
                                >
                                  <Video size={20} aria-hidden="true" />
                                  <span>No video uploaded for this vehicle.</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Part 2 — AI Condition Comparison */}
                    <div className="mw-cmp-block" data-testid="compare-condition">
                      <h3 className="mw-cmp-block-title">
                        <Camera size={15} aria-hidden="true" /> AI Condition Comparison
                      </h3>
                      <div className="mw-cmp-condition-grid">
                        {([
                          { side: "a" as const, listing: listingA, name: nameA, check: checkA },
                          { side: "b" as const, listing: listingB, name: nameB, check: checkB },
                        ]).map((col) => (
                          <div
                            key={col.side}
                            className={`mw-cmp-condition-col${
                              conditionWinner === col.side ? " is-better" : ""
                            }`}
                            data-testid={`compare-condition-${col.side}`}
                          >
                            <p className="mw-cmp-condition-name">
                              Vehicle {col.side.toUpperCase()}: {col.name}
                              {conditionWinner === col.side && (
                                <span
                                  className="mw-cmp-condition-win"
                                  data-testid={`compare-condition-winner-${col.side}`}
                                >
                                  <Check size={11} aria-hidden="true" /> Better condition
                                </span>
                              )}
                            </p>
                            {col.check.loading ? (
                              <p className="mw-cmp-condition-hint" role="status">
                                Checking photos…
                              </p>
                            ) : col.check.notes.length === 0 ? (
                              <p className="mw-cmp-condition-hint">
                                No photos on this listing yet.
                              </p>
                            ) : (
                              <ul className="mw-cmp-condition-notes">
                                {col.check.notes.map((note) => (
                                  <li key={note}>{note}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                      <p className="mw-cmp-note">
                        This is a basic on-device photo check, not a physical inspection.
                      </p>
                    </div>

                    {/* Part 3 — Detailed specs comparison table */}
                    <div className="mw-cmp-specs" data-testid="compare-specs-table">
                      <h3 className="mw-cmp-block-title">
                        <GitCompareArrows size={15} aria-hidden="true" /> Detailed Specs
                        Comparison
                      </h3>
                      <div
                        className="mw-cmp-table"
                        role="table"
                        aria-label={`Detailed specifications: ${nameA} versus ${nameB}`}
                      >
                        <div className="mw-cmp-headrow" role="row">
                          <span
                            className="mw-cmp-headcell mw-cmp-headcell--label"
                            role="columnheader"
                          >
                            Spec
                          </span>
                          <span className="mw-cmp-headcell mw-cmp-spec-head" role="columnheader">
                            Vehicle A · {nameA}
                          </span>
                          <span className="mw-cmp-headcell mw-cmp-spec-head" role="columnheader">
                            Vehicle B · {nameB}
                          </span>
                        </div>
                        {SPEC_ROWS.map((row) => {
                          const winner = row.better(listingA, listingB, priceA, priceB);
                          return (
                            <div
                              className="mw-cmp-row"
                              role="row"
                              key={row.key}
                              data-testid={`spec-row-${row.key}`}
                            >
                              <span className="mw-cmp-label" role="rowheader">
                                {row.label}
                              </span>
                              <span
                                className={`mw-cmp-cell${
                                  winner === "a" ? " mw-cmp-cell--better mw-cmp-spec-better" : ""
                                }`}
                                role="cell"
                                data-side="a"
                                data-better={winner === "a" ? "true" : undefined}
                              >
                                {row.value(listingA, priceA)}
                              </span>
                              <span
                                className={`mw-cmp-cell${
                                  winner === "b" ? " mw-cmp-cell--better mw-cmp-spec-better" : ""
                                }`}
                                role="cell"
                                data-side="b"
                                data-better={winner === "b" ? "true" : undefined}
                              >
                                {row.value(listingB, priceB)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <p className="mw-cmp-note">
                      Verdict is a simple comparison of price, year and kilometres on our live
                      listing data — no AI involved, and an in-person inspection always decides
                      the final call.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
