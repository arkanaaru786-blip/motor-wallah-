import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowRight,
  Calculator,
  FileText,
  GitCompareArrows,
  IndianRupee,
  LifeBuoy,
  Package,
  Recycle,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Wrench,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";

const TITLE = "All Services — Buy, Sell, Service, Parts, Finance & RTO | Motor Wallah";
const DESCRIPTION =
  "Every Motor Wallah service in one place: buy, sell, exchange, value and compare vehicles, book a service, shop new and used parts, scrap, finance, insurance, RTO and warranty.";

export const Route = createFileRoute("/all-services")({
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

const SERVICES = [
  {
    label: "Buy Vehicle",
    text: "Cars, bikes, 3-wheelers, trucks, buses and tractors.",
    to: "/buy",
    icon: ShoppingBag,
  },
  {
    label: "Sell Vehicle",
    text: "List your vehicle and reach buyers across India.",
    to: "/sell-your-car",
    icon: Tag,
  },
  {
    label: "Exchange",
    text: "Trade in your old vehicle for your next one.",
    to: "/exchange",
    icon: ArrowLeftRight,
  },
  {
    label: "Vehicle Value",
    text: "Know the resale value before you sell.",
    to: "/value",
    icon: Calculator,
  },
  {
    label: "Compare",
    text: "Compare two vehicles side by side.",
    to: "/compare",
    icon: GitCompareArrows,
  },
  {
    label: "Vehicle Service",
    text: "Book a verified workshop for any vehicle type.",
    to: "/services",
    icon: Wrench,
  },
  {
    label: "New Parts",
    text: "Genuine new spare parts and accessories.",
    to: "/accessories",
    search: { type: "new" as const },
    icon: Package,
  },
  {
    label: "Used Parts",
    text: "Verified second-hand spare parts.",
    to: "/accessories",
    search: { type: "used" as const },
    icon: Recycle,
  },
  {
    label: "Scrap",
    text: "Turn an old vehicle into value.",
    to: "/scrap",
    icon: Trash2,
  },
  {
    label: "Finance",
    text: "Vehicle loans through lending partners.",
    to: "/finance",
    icon: IndianRupee,
  },
  {
    label: "Insurance",
    text: "Cover that fits your vehicle and budget.",
    to: "/insurance",
    icon: ShieldCheck,
  },
  {
    label: "RTO Work",
    text: "Transfer, registration and paperwork.",
    to: "/rto",
    icon: FileText,
  },
  {
    label: "Warranty / RSA",
    text: "Warranty cover and roadside assistance.",
    to: "/warranty-rsa",
    icon: LifeBuoy,
  },
] as const;

function Page() {
  return (
    <div id="top" className="mwh-all min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        <section className="mwh-all-hero">
          <div className="home-container">
            <p className="mwh-all-kicker">
              <Sparkles size={14} aria-hidden="true" /> All services
            </p>
            <h1>
              Every service. <span>One place.</span>
            </h1>
            <p>
              Buy and sell vehicles, book a workshop, shop parts, or finish the paperwork. Pick a
              service below and continue on its page.
            </p>
          </div>
        </section>

        <section className="home-container mwh-all-body" aria-label="All Motor Wallah services">
          <div className="mwh-all-grid">
            {SERVICES.map(({ label, text, to, icon: Icon, ...rest }) => {
              const body = (
                <>
                  <span className="mwh-all-icon">
                    <Icon size={22} aria-hidden="true" />
                  </span>
                  <strong>{label}</strong>
                  <span className="mwh-all-text">{text}</span>
                  <span className="mwh-all-cta">
                    Open <ArrowRight size={13} aria-hidden="true" />
                  </span>
                </>
              );
              if ("search" in rest) {
                return (
                  <Link key={label} to={to} search={rest.search} className="mwh-all-card">
                    {body}
                  </Link>
                );
              }
              return (
                <Link key={label} to={to} className="mwh-all-card">
                  {body}
                </Link>
              );
            })}
          </div>
        </section>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
