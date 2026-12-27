import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowRight,
  Calculator,
  ChevronDown,
  Clapperboard,
  Crown,
  FileText,
  GitCompareArrows,
  Heart,
  IndianRupee,
  MapPin,
  Package,
  Paintbrush,
  Recycle,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Stethoscope,
  Tag,
  Timer,
  TrendingDown,
  UserRound,
  Users,
  Video,
  Wrench,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/site/BrandLogo";
import { SmartSearch } from "@/components/site/SmartSearch";
import { BannerMedia, bannerLinkProps } from "@/components/site/BannerAd";
import { useAdLeadDialog } from "@/components/site/AdLeadDialog";
import { StoryQuickAdd } from "@/components/site/StoryQuickAdd";
import { activeBanner, useBanners } from "@/lib/banners";
import {
  BRAND_CATEGORIES,
  canonicalBrandName,
  type BrandCategoryId,
} from "@/lib/brand-list";
import { logoForBrand } from "@/lib/brand-logos";
import { BrandFallback } from "@/components/buy/BrandArt";
import { approvedStories, type Story } from "@/lib/stories";
import { MAIN_NAV, PARTS_NAV_SEARCH } from "@/lib/site";
import { MobileNav } from "@/components/site/MobileNavDrawer";
import { useShortlist } from "@/lib/shortlist";
import { deleteAccount, signOut, useCustomerSession } from "@/lib/account-store";
import {
  CITY_OPTIONS,
  DEFAULT_CITY,
  setPreferredCity,
  setPreferredPincode,
  useLocationPrefs,
} from "@/lib/location-prefs";
import { HOME_POPULAR_LISTINGS, lakhLabel, type BuyListing } from "@/lib/buy-catalog";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import {
  fastestServiceLeaderboard,
  listWorkshopProfiles,
  serviceDefinition,
} from "@/lib/workshop-services";

import heroImage from "@/assets/homepage/hero-refresh.jpg";
import robotImage from "@/assets/homepage/ai-robot.jpg";
import wheelImage from "@/assets/homepage/spin-wheel.jpg";
import handshakeImage from "@/assets/homepage/franchise-handshake.jpg";
import carImage from "@/assets/homepage/Car.png";
import bikeImage from "@/assets/homepage/Bike.png";
import threeWheelerImage from "@/assets/homepage/3 wheeler.png";
import truckImage from "@/assets/homepage/Truck.png";
import busImage from "@/assets/homepage/Bus.png";
import taxiImage from "@/assets/homepage/Taxi.png";
import scvImage from "@/assets/homepage/SCV.png";
import tractorImage from "@/assets/homepage/Tractor.png";

/* ------------------------------------------------------------------ */
/* Header: logo left, location + search middle, login right.           */
/* ------------------------------------------------------------------ */

const CITIES = CITY_OPTIONS.map((item) => item.name);

/* Every service stays in the open navbar — nothing important hides in a menu. */
const HOME_NAV_ICONS: Record<string, typeof ShoppingBag> = {
  Buy: ShoppingBag,
  Sell: Tag,
  Service: Wrench,
  "New Parts": Package,
  "Used Parts": Recycle,
  Finance: IndianRupee,
  Insurance: ShieldCheck,
  "AI Mechanic": Stethoscope,
  Exchange: ArrowLeftRight,
  Value: Calculator,
  Compare: GitCompareArrows,
  Scrap: Recycle,
  RTO: FileText,
  Decor: Paintbrush,
  Stories: Clapperboard,
  "Resale Value": TrendingDown,
};

export function HomeHeader() {
  const { signedIn, customer } = useCustomerSession();
  const customerName = customer?.name?.trim();
  const prefs = useLocationPrefs();
  const cityLabel = prefs.city || DEFAULT_CITY;
  const navigate = useNavigate();

  // A signed-in customer starts with their profile city when no city is saved.
  useEffect(() => {
    if (signedIn && customer?.city && !prefs.city) setPreferredCity(customer.city);
  }, [signedIn, customer?.city, prefs.city]);

  const handleLogout = () => {
    signOut();
    void navigate({ to: "/login" });
  };

  const handleDeleteAccount = () => {
    if (typeof window !== "undefined" && !window.confirm("Delete your account?")) return;
    deleteAccount();
    void navigate({ to: "/login" });
  };

  return (
    <div className="mwh-header" role="banner">
      <div className="home-container">
        <div className="mwh-header-row">
          <BrandLogo homepage onLight />

          <details className="mwh-loc">
            <summary aria-label={`Choose your city, currently ${cityLabel}`}>
              <MapPin size={15} aria-hidden="true" />
              <span>{cityLabel}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </summary>
            <div className="mwh-loc-menu">
              {CITIES.map((city) => (
                <button
                  key={city}
                  type="button"
                  className={city === prefs.city ? "is-active" : undefined}
                  data-testid={`header-city-${city.toLowerCase()}`}
                  onClick={(event) => {
                    setPreferredCity(city);
                    event.currentTarget.closest("details")?.removeAttribute("open");
                  }}
                >
                  {city}
                </button>
              ))}
              <label className="mwh-loc-pin">
                <span>Pincode</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={prefs.pincode}
                  placeholder="e.g. 456001"
                  aria-label="Your pincode for nearby listings"
                  data-testid="header-pincode"
                  onChange={(event) => setPreferredPincode(event.target.value)}
                />
              </label>
              <Link to="/locations" className="mwh-loc-all">
                All locations
              </Link>
            </div>
          </details>

          <div className="mwh-search">
            <SmartSearch placeholder="Search for cars, bikes, trucks..." />
          </div>

          {signedIn && customerName ? (
            <details className="mwh-auth-menu">
              <summary
                className="mwh-auth"
                aria-label={`Welcome, ${customerName}`}
                data-testid="header-customer-name"
              >
                <UserRound size={16} aria-hidden="true" />
                <span>Welcome, {customerName}</span>
                <ChevronDown className="mwh-auth-chev" size={13} aria-hidden="true" />
              </summary>
              <div className="mwh-auth-dropdown">
                <Link to="/account">My Account</Link>
                <button type="button" onClick={handleLogout}>
                  Logout
                </button>
                <button
                  type="button"
                  className="mwh-auth-danger"
                  onClick={handleDeleteAccount}
                >
                  Delete Account
                </button>
              </div>
            </details>
          ) : (
            <Link
              to="/login"
              className="mwh-auth"
              aria-label="Login or sign up"
              data-testid="header-login-link"
            >
              <UserRound size={16} aria-hidden="true" />
              <span>Login / Signup</span>
            </Link>
          )}

          <span className="mwh-menu">
            <MobileNav tone="light" />
          </span>
        </div>

        <nav className="mwh-nav" aria-label="Homepage navigation">
          {MAIN_NAV.map((item) => {
            const Icon = HOME_NAV_ICONS[item.label] ?? ShoppingBag;
            const className = `mwh-nav-pill mw-nav-link${item.label === "Buy" ? " mwh-nav-pill--active" : ""}`;
            const body = (
              <>
                <Icon size={13} aria-hidden="true" />
                <span>{item.label}</span>
              </>
            );
            const partsSearch = PARTS_NAV_SEARCH[item.label];
            return partsSearch ? (
              <Link
                key={item.label}
                to="/accessories"
                search={partsSearch}
                className={className}
              >
                {body}
              </Link>
            ) : (
              <Link key={item.label} to={item.to} className={className}>
                {body}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

export function PrestigeHero() {
  return (
    <section className="mwh-hero" aria-labelledby="mwh-hero-title">
      <img
        className="mwh-hero-image"
        src={heroImage}
        alt="Black SUV, red sport bike and a white truck on a city road"
        width={1392}
        height={752}
        fetchPriority="high"
      />
      <div className="mwh-hero-scrim" />
      <div className="home-container mwh-hero-inner">
        <div className="mwh-hero-copy">
          <p className="mwh-hero-kicker">Drive Trust. Drive Quality.</p>
          <h1 id="mwh-hero-title">
            Every vehicle.
            <span>One marketplace.</span>
          </h1>
          <p className="mwh-hero-pipes">Buy | Sell | Exchange | Service | Finance</p>
          <div className="mwh-hero-cta">
            <Link to="/buy" className="mwh-btn mwh-btn--red">
              Browse Vehicles <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link to="/sell-your-car" className="mwh-btn mwh-btn--white">
              Sell Your Vehicle
            </Link>
          </div>
        </div>
        <div className="mwh-hero-dots" aria-hidden="true">
          <span className="is-active" />
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Brand logos                                                         */
/* ------------------------------------------------------------------ */

export function PristineBrands() {
  const [active, setActive] = useState<BrandCategoryId>("cars");
  const category = BRAND_CATEGORIES.find((item) => item.id === active) ?? BRAND_CATEGORIES[0]!;

  return (
    <section className="mwh-brands" aria-label="Vehicle brands by category">
      <div className="home-container">
        <div className="mwh-brand-tabs" role="tablist" aria-label="Brand categories">
          {BRAND_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active === item.id}
              className={`mwh-brand-tab${active === item.id ? " is-active" : ""}`}
              onClick={() => setActive(item.id)}
              data-testid={`brand-tab-${item.id}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div
          className="mwh-brands-rail"
          role="tabpanel"
          aria-label={`${category.label} brands`}
        >
          {category.brands.map((name) => {
            const logo = logoForBrand(name);
            const canonical = canonicalBrandName(category.id, name);
            return (
              <Link
                key={name}
                to="/buy"
                search={{ category: category.buyCategory, brand: canonical }}
                className="mwh-brand"
                aria-label={`Browse ${name} ${category.label}`}
              >
                {logo ? (
                  <img src={logo} alt={`${name} logo`} loading="lazy" />
                ) : (
                  <BrandFallback brand={name} className="mwh-brand-fallback" />
                )}
                <small>{category.label}</small>
              </Link>
            );
          })}
          <Link to="/all-brands" className="mwh-brand mwh-brand--all">
            &amp; More Brands <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

const CATEGORIES = [
  { label: "Cars", slug: "cars", image: carImage },
  { label: "Bikes", slug: "bikes", image: bikeImage },
  { label: "3-Wheelers", slug: "three-wheelers", image: threeWheelerImage },
  { label: "Trucks", slug: "trucks", image: truckImage },
  { label: "Buses", slug: "buses", image: busImage },
  { label: "Taxi / Commercial Cars", slug: "taxi", image: taxiImage },
  { label: "SCV / Mini Trucks", slug: "scv", image: scvImage },
  { label: "Tractors", slug: "tractors", image: tractorImage },
] as const;

export function PristineCategories() {
  return (
    <section className="mwh-section" aria-labelledby="mwh-vehicles-title">
      <div className="home-container">
        <div className="mwh-head">
          <h2 id="mwh-vehicles-title">Explore Categories</h2>
          <Link to="/buy">
            View All <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <div className="mwh-cat-grid">
          {CATEGORIES.map((category) => (
            <Link
              key={category.slug}
              to="/buy"
              search={{ category: category.slug as never }}
              className="mwh-cat"
            >
              <span className="mwh-cat-media">
                <img src={category.image} alt={`${category.label} illustration`} loading="lazy" />
              </span>
              <span className="mwh-cat-label">{category.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Stories + quick action cards                                        */
/* ------------------------------------------------------------------ */

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "MW";

const STORY_TOPICS = [
  { label: "Delivery", icon: Package },
  { label: "Reviews", icon: Star },
  { label: "Workshop", icon: Wrench },
  { label: "Partners", icon: Users },
] as const;

export function StoriesAndActions() {
  const [stories, setStories] = useState<Story[]>([]);
  const [viewing, setViewing] = useState<Story | null>(null);

  useEffect(() => {
    setStories(approvedStories().slice(0, 5));
  }, []);

  return (
    <section className="mwh-section" aria-label="Community stories and quick actions">
      <div className="home-container mwh-story-actions">
        <div className="mwh-stories">
          <div className="mwh-head">
            <h2>MW Stories</h2>
            <Link to="/stories">
              View All <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          <div className="mwh-story-rail">
            <StoryQuickAdd
              variant="home"
              testId="home-story-add"
              onPublished={(story) => setStories((current) => [story, ...current].slice(0, 5))}
            />

            {stories.map((story) => (
              <button
                key={story.id}
                type="button"
                className="mwh-story"
                onClick={() => setViewing(story)}
              >
                <span className="mwh-story-ring">
                  {story.media.kind === "photo" && story.media.url ? (
                    <img src={story.media.url} alt={story.caption || story.name} loading="lazy" />
                  ) : (
                    <span className="mwh-story-initials">{initials(story.name)}</span>
                  )}
                </span>
                <span className="mwh-story-name">{story.name.split(" ")[0]}</span>
              </button>
            ))}

            {stories.length === 0
              ? STORY_TOPICS.map(({ label, icon: Icon }) => (
                  <Link key={label} to="/stories" className="mwh-story">
                    <span className="mwh-story-ring mwh-story-ring--topic">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    <span className="mwh-story-name">{label}</span>
                  </Link>
                ))
              : null}
          </div>
        </div>

        <Link to="/ai-mechanic" className="mwh-quick">
          <span className="mwh-quick-media">
            <img src={robotImage} alt="AI Mechanic robot" loading="lazy" />
          </span>
          <span className="mwh-quick-body">
            <strong>AI Mechanic</strong>
            <small>Diagnose your vehicle issue instantly.</small>
          </span>
          <span className="mwh-quick-arrow" aria-hidden="true">
            <ArrowRight size={16} />
          </span>
        </Link>

        <Link to="/spin-win" className="mwh-quick">
          <span className="mwh-quick-media">
            <img src={wheelImage} alt="Prize wheel" loading="lazy" />
          </span>
          <span className="mwh-quick-body">
            <strong>Spin &amp; Win</strong>
            <small>Win exciting rewards.</small>
          </span>
          <span className="mwh-quick-arrow" aria-hidden="true">
            <ArrowRight size={16} />
          </span>
        </Link>
      </div>

      {viewing ? (
        <div className="mwh-story-modal" role="dialog" aria-modal="true" aria-label="Story">
          <div className="mwh-story-viewer">
            <button
              type="button"
              className="mwh-story-close"
              onClick={() => setViewing(null)}
              aria-label="Close story"
            >
              <X size={16} aria-hidden="true" />
            </button>
            {viewing.media.url ? (
              viewing.media.kind === "video" ? (
                <video src={viewing.media.url} controls playsInline />
              ) : (
                <img src={viewing.media.url} alt={viewing.caption || viewing.name} />
              )
            ) : (
              <div className="mwh-story-fallback">
                <Video size={26} aria-hidden="true" />
                <p>{viewing.media.name}</p>
              </div>
            )}
            <div className="mwh-story-foot">
              <strong>{viewing.name}</strong>
              <p>{viewing.caption || "Motor Wallah community story"}</p>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Popular vehicles                                                    */
/* ------------------------------------------------------------------ */

const POPULAR_IMAGE: Record<string, string> = {
  cars: carImage,
  bikes: bikeImage,
  "three-wheelers": threeWheelerImage,
  trucks: truckImage,
  buses: busImage,
  taxi: taxiImage,
  scv: scvImage,
  tractors: tractorImage,
};

const POPULAR: BuyListing[] = HOME_POPULAR_LISTINGS.slice(0, 4);

export function PopularVehicles2026() {
  const shortlist = useShortlist();

  return (
    <section className="mwh-section" aria-labelledby="mwh-popular-title">
      <div className="home-container">
        <div className="mwh-head">
          <h2 id="mwh-popular-title">Popular Vehicles</h2>
          <Link to="/buy">
            View All <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>

        {POPULAR.length === 0 ? (
          <div className="mwh-empty">
            <span className="mwh-empty-icon">
              <Heart size={18} aria-hidden="true" />
            </span>
            <div>
              <strong>No vehicles listed yet.</strong>
              <p>List your vehicle and reach buyers across the marketplace.</p>
            </div>
            <Link to="/sell-your-car" className="mwh-btn mwh-btn--red">
              Sell Your Vehicle <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="mwh-pop-grid">
            {POPULAR.map((listing) => {
              const name = `${listing.brand} ${listing.model}`;
              const saved = shortlist.has(listing.id);
              return (
                <article key={listing.id} className="mwh-pop">
                  <Link
                    to="/buy/vehicle/$id"
                    params={{ id: listing.id }}
                    className="mwh-pop-hit"
                    aria-label={`Open details for ${name}`}
                  />
                  <div className="mwh-pop-media">
                    <img
                      src={POPULAR_IMAGE[listing.categoryId] ?? carImage}
                      alt={`${name} photograph`}
                      loading="lazy"
                    />
                    <button
                      type="button"
                      className="mwh-pop-fav"
                      aria-label={saved ? `Remove ${name} from shortlist` : `Shortlist ${name}`}
                      aria-pressed={saved}
                      onClick={() => shortlist.toggle(listing.id)}
                    >
                      <Heart size={16} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mwh-pop-body">
                    <h3>{name}</h3>
                    <p className="mwh-pop-price">{lakhLabel(listing.priceLakh)}</p>
                    <p className="mwh-pop-meta">{listing.fuel}</p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Explore services                                                    */
/* ------------------------------------------------------------------ */

const SERVICES = [
  { label: "Finance", to: "/finance", icon: IndianRupee },
  { label: "Insurance", to: "/insurance", icon: ShieldCheck },
  { label: "Service", to: "/services", icon: Wrench },
  { label: "New Parts", to: "/accessories", icon: Package },
  { label: "Used Parts", to: "/accessories", icon: Recycle },
  { label: "Scrap", to: "/scrap", icon: Recycle },
  { label: "RTO", to: "/rto", icon: FileText },
] as const;

export function ExploreServices() {
  return (
    <section className="mwh-section" aria-labelledby="mwh-services-title">
      <div className="home-container">
        <div className="mwh-head">
          <h2 id="mwh-services-title">Explore Services</h2>
          <Link to="/all-services">
            View All <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <div className="mwh-svc-grid">
          {SERVICES.map(({ label, to, icon: Icon }) => {
            const body = (
              <>
                <span className="mwh-svc-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span>{label}</span>
              </>
            );
            if (label === "New Parts") {
              return (
                <Link key={label} to="/accessories" search={{ type: "new" }} className="mwh-svc">
                  {body}
                </Link>
              );
            }
            if (label === "Used Parts") {
              return (
                <Link key={label} to="/accessories" search={{ type: "used" }} className="mwh-svc">
                  {body}
                </Link>
              );
            }
            return (
              <Link key={label} to={to} className="mwh-svc">
                {body}
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Slim advertisement banner                                           */
/* ------------------------------------------------------------------ */

/**
 * Slim homepage ad (80–100 px). The live artwork from the control room is
 * shown with object-fit: cover and an ADVERTISEMENT label. When no banner is
 * live, the house ad keeps the slot in place.
 */
export function SlimAdBanner() {
  const { banners } = useBanners();
  const banner = activeBanner("home_top", banners);
  const { captureAdLead, adLeadDialog } = useAdLeadDialog();
  const link = banner ? bannerLinkProps(banner, captureAdLead) : null;

  return (
    <section className="mwh-section" aria-label="Advertisement">
      <div className="home-container">
        {banner ? (
          <div className="mwh-ad mwh-ad--live" data-testid="ad-home_top">
            {link ? (
              <a className="mwh-ad-link" {...link}>
                <BannerMedia banner={banner} className="mwh-ad-image" />
              </a>
            ) : (
              <div className="mwh-ad-link">
                <BannerMedia banner={banner} className="mwh-ad-image" />
              </div>
            )}
          </div>
        ) : (
          <Link to="/contact" className="mwh-ad mwh-ad--cta" data-testid="ad-advertise-cta">
            <span>Advertise Here</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        )}
      </div>
      {adLeadDialog}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Service ranking — top three                                         */
/* ------------------------------------------------------------------ */

type RankRow = {
  id: string;
  name: string;
  specialty: string;
  service: string;
  tat: string;
  onTime: string;
};

function topThree(): RankRow[] {
  const board = fastestServiceLeaderboard(allWorkshopEnquiries(), 3);
  const profiles = listWorkshopProfiles();
  const rows: RankRow[] = [];

  for (const list of Object.values(board)) {
    for (const row of list) {
      if (rows.some((entry) => entry.id === row.partnerId)) continue;
      const profile = profiles.find((item) => item.partnerId === row.partnerId);
      rows.push({
        id: row.partnerId,
        name: row.name,
        specialty: profile?.skills.length
          ? profile.skills.slice(0, 2).join(" · ")
          : row.serviceType,
        service: row.serviceType,
        tat: row.standardTat,
        onTime: `${row.onTimeShare}% on time`,
      });
    }
  }

  if (rows.length >= 3) return rows.slice(0, 3);

  for (const profile of profiles) {
    if (rows.length >= 3) break;
    if (rows.some((entry) => entry.id === profile.partnerId)) continue;
    if (profile.serviceTypes.length === 0) continue;
    const service = serviceDefinition(profile.serviceTypes[0]!);
    rows.push({
      id: profile.partnerId,
      name: profile.name,
      specialty: profile.skills.length
        ? profile.skills.slice(0, 2).join(" · ")
        : service.name,
      service: service.name,
      tat: service.standardTat,
      onTime: "Starter",
    });
  }

  return rows;
}

export function ServiceRanking() {
  const [rows, setRows] = useState<RankRow[]>([]);

  useEffect(() => {
    setRows(topThree());
  }, []);

  if (rows.length === 0) return null;

  return (
    <section className="mwh-section" aria-labelledby="mwh-ranking-title">
      <div className="home-container">
        <div className="mwh-head">
          <h2 id="mwh-ranking-title">Motor Wallah Fastest Service Ranking</h2>
          <Link to="/services">
            View All <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <div className="mwh-rank-grid">
          {rows.map((row, index) => (
            <article
              key={row.id}
              className={`mwh-rank${index === 0 ? " is-first" : ""}`}
              data-testid="mwh-rank-entry"
            >
              <span className="mwh-rank-no">
                {index === 0 ? <Crown size={16} aria-hidden="true" /> : null}
                {index + 1}
              </span>
              <div className="mwh-rank-body">
                <strong>{row.name}</strong>
                <small>{row.specialty}</small>
                <span className="mwh-rank-meta">
                  <Timer size={11} aria-hidden="true" /> {row.tat} · {row.onTime}
                </span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Franchise banner                                                    */
/* ------------------------------------------------------------------ */

export function FranchisePartnerBanner() {
  return (
    <section className="mwh-section" aria-labelledby="mwh-franchise-title">
      <div className="home-container">
        <div className="mwh-franchise">
          <img src={handshakeImage} alt="" aria-hidden="true" loading="lazy" />
          <div className="mwh-franchise-copy">
            <p>Grow together. Drive success.</p>
            <h2 id="mwh-franchise-title">
              Become a Motor Wallah <span>Franchise Partner</span>
            </h2>
          </div>
          <Link to="/franchise/apply" className="mwh-btn mwh-btn--white">
            Apply Now <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Small helpers reused by the route                                   */
/* ------------------------------------------------------------------ */

export function HomeContactBar() {
  return (
    <section className="mwh-contact-bar" aria-label="Contact Motor Wallah">
      <div className="home-container">
        <p>
          <Sparkles size={15} aria-hidden="true" /> Questions about buying, selling or a service?
        </p>
        <Link to="/contact" className="mwh-btn mwh-btn--red mwh-btn--sm">
          Contact Us <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

