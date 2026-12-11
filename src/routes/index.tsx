import { createFileRoute } from "@tanstack/react-router";
import { StickyActions } from "@/components/site/StickyActions";
import { SiteFooter } from "@/components/site/SiteFooter";
import { TrustStrip, HomeTopAd } from "@/components/site/HomeMarketplaceSections";
import {
  ExploreServices,
  FranchisePartnerBanner,
  HomeContactBar,
  HomeHeader,
  PopularVehicles2026,
  PrestigeHero,
  PristineBrands,
  PristineCategories,
  ServiceRanking,
  SlimAdBanner,
  StoriesAndActions,
} from "@/components/site/HomeRefresh";

const TITLE = "Motor Wallah | Every Vehicle. One Marketplace.";
const DESCRIPTION =
  "Discover, buy, sell, exchange, value and service cars, bikes, 3-wheelers, commercial vehicles and tractors with Motor Wallah.";

export const Route = createFileRoute("/")({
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
  component: Index,
});

function Index() {
  return (
    <div id="top" className="mw-home min-h-screen bg-background pb-16 md:pb-0">
      <HomeHeader />
      <main>
        <PrestigeHero />
        <PristineBrands />
        <PristineCategories />
        <StoriesAndActions />
        <PopularVehicles2026 />
        <ExploreServices />
        {/* The single full-width homepage banner slot. Silent until live. */}
        <HomeTopAd />
        <SlimAdBanner />
        <ServiceRanking />
        <FranchisePartnerBanner />
        <TrustStrip />
        <HomeContactBar />
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
