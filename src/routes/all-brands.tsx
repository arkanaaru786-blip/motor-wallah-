import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { BRANDS, BRAND_GROUPS } from "@/lib/brand-directory";
import { BrandFallback } from "@/components/buy/BrandArt";

const TITLE = "All Vehicle Brands — Cars, Bikes, Trucks & Tractors | Motor Wallah";
const DESCRIPTION =
  "Browse every car, bike, scooter, truck, bus, 3-wheeler and tractor brand on Motor Wallah, from Maruti Suzuki and Honda to Ashok Leyland, Royal Enfield and Swaraj.";

export const Route = createFileRoute("/all-brands")({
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

function Page() {
  return (
    <div id="top" className="mwh-all min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        <section className="mwh-all-hero">
          <div className="home-container">
            <p className="mwh-all-kicker">
              <Sparkles size={14} aria-hidden="true" /> All brands
            </p>
            <h1>
              Every brand. <span>Every vehicle.</span>
            </h1>
            <p>
              Cars, bikes, scooters, trucks, buses, 3-wheelers and tractors. Pick a brand to open
              its listings.
            </p>
          </div>
        </section>

        <div className="home-container mwh-all-body">
          {BRAND_GROUPS.map((group) => {
            const brands = BRANDS.filter((brand) => brand.group === group.id);
            if (brands.length === 0) return null;
            return (
              <section
                key={group.id}
                className="mwh-all-group"
                aria-labelledby={`brands-${group.id}`}
              >
                <div className="mwh-all-group-head">
                  <h2 id={`brands-${group.id}`}>{group.label}</h2>
                  <p>{group.blurb}</p>
                </div>
                <div className="mwh-brand-grid">
                  {brands.map((brand) => (
                    <Link
                      key={`${group.id}-${brand.name}`}
                      to="/buy"
                      search={{ category: brand.category, brand: brand.name }}
                      className="mwh-brand-card"
                      aria-label={`Browse ${brand.name} ${group.label.toLowerCase()}`}
                    >
                      <span className="mwh-brand-tile">
                        {brand.logo ? (
                          <img src={brand.logo} alt={`${brand.name} logo`} loading="lazy" />
                        ) : (
                          <BrandFallback brand={brand.name} className="mwh-brand-fallback" />
                        )}
                      </span>
                      <strong>{brand.name}</strong>
                      <span className="mwh-brand-go">
                        View listings <ArrowRight size={12} aria-hidden="true" />
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
