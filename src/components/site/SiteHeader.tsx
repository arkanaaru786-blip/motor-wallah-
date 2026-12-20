import { Link } from "@tanstack/react-router";
import {
  Heart,
  MapPin,
  UserRound,
  ShoppingBag,
  Store,
  ArrowLeftRight,
  Calculator,
  GitCompareArrows,
  Wrench,
  Recycle,
  Package,
  IndianRupee,
  ShieldCheck,
  Stethoscope,
  TrendingDown,
  Clapperboard,
  FileText,
  Paintbrush,
} from "lucide-react";
import { BUY_CATEGORIES, MAIN_NAV, PARTS_NAV_SEARCH } from "@/lib/site";
import { BrandLogo } from "@/components/site/BrandLogo";
import { Button } from "@/components/ui/button";
import { useCustomerSession } from "@/lib/account-store";
import { MobileNav } from "@/components/site/MobileNavDrawer";

const NAV_ICONS: Record<string, typeof ShoppingBag> = {
  Buy: ShoppingBag,
  Sell: Store,
  Exchange: ArrowLeftRight,
  Value: Calculator,
  Compare: GitCompareArrows,
  "New Parts": Package,
  "Used Parts": Recycle,
  Finance: IndianRupee,
  Insurance: ShieldCheck,
  Service: Wrench,
  Scrap: Recycle,
  RTO: FileText,
  Decor: Paintbrush,
  "AI Mechanic": Stethoscope,
  "Resale Value": TrendingDown,
  Stories: Clapperboard,
};

type NavItem = (typeof MAIN_NAV)[number];

/**
 * One nav link. The two parts entries share /accessories, so their New or
 * Used shelf travels in the URL (`?type=new` / `?type=used`).
 */
function NavLink({
  item,
  className,
  ariaCurrent,
  children,
}: {
  item: NavItem;
  className?: string | undefined;
  ariaCurrent?: "page" | undefined;
  children?: React.ReactNode;
}) {
  const partsSearch = PARTS_NAV_SEARCH[item.label];
  if (partsSearch) {
    return (
      <Link
        to="/accessories"
        search={partsSearch}
        className={className}
        aria-current={ariaCurrent}
      >
        {children ?? item.label}
      </Link>
    );
  }
  return (
    <Link to={item.to} className={className} aria-current={ariaCurrent}>
      {children ?? item.label}
    </Link>
  );
}

/**
 * Marketplace header: light bar with pill navigation. Shown on BUY routes and
 * account/story pages — all 16 services stay in one row on desktop and scroll
 * horizontally on mobile.
 */
function BuyPillHeader() {
  const { signedIn, customer } = useCustomerSession();
  const customerName = customer?.name?.trim();
  return (
    <header className="mw-buy-nav sticky top-0 z-50 border-b border-border bg-card/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-3 py-2.5 lg:px-8">
        <BrandLogo onLight />
        <div className="mw-buy-header-actions">
          <Link to="/locations" aria-label="Choose location" className="mw-buy-header-action">
            <MapPin className="mb-0.5 h-4 w-4" /> Location
          </Link>
          <Link
            to="/account"
            search={{ tab: "favorites" }}
            aria-label="View favorites"
            className="mw-buy-header-action"
          >
            <Heart className="mb-0.5 h-4 w-4" /> Favorites
          </Link>
          <Link to="/account" aria-label="My account" className="mw-buy-header-action">
            <UserRound className="mb-0.5 h-4 w-4" />{" "}
            {signedIn && customerName ? customerName : "My Account"}
          </Link>
          <Button
            asChild
            size="sm"
            className="hidden rounded-full text-[0.6rem] font-bold uppercase 2xl:inline-flex"
          >
            <Link to="/franchise">Become a Franchise Partner</Link>
          </Button>
        </div>
        <span className="mw-hamburger-wrap">
          <MobileNav tone="light" />
        </span>
      </div>
      <nav aria-label="Marketplace" className="mw-nav-rail mw-buy-pill-rail">
        {MAIN_NAV.map((item) => (
          <NavLink
            key={item.label}
            item={item}
            className={`mw-nav-link mw-buy-pill${item.label === "Buy" ? " mw-buy-pill--active" : ""}`}
            ariaCurrent={item.label === "Buy" ? "page" : undefined}
          />
        ))}
      </nav>
    </header>
  );
}

export function SiteHeader({
  homepage = false,
  pills = false,
}: {
  homepage?: boolean;
  pills?: boolean;
}) {
  const { signedIn, customer } = useCustomerSession();
  const customerName = customer?.name?.trim();
  if (pills) return <BuyPillHeader />;
  return (
    <header className="mw-header-dark sticky top-0 z-50 border-b border-ink-foreground/10 bg-ink text-ink-foreground">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-3 py-2.5 lg:px-8">
        <BrandLogo homepage={homepage} />

        <div className="ml-auto flex shrink-0 items-center gap-3">
          <Link
            to="/locations"
            aria-label="Choose location"
            className="hidden flex-col items-center text-[0.55rem] text-ink-foreground/70 hover:text-primary sm:flex"
          >
            <MapPin className="mb-0.5 h-4 w-4" /> Location
          </Link>
          <Link
            to="/account"
            search={{ tab: "favorites" }}
            aria-label="View favorites"
            className="hidden flex-col items-center text-[0.55rem] text-ink-foreground/70 hover:text-primary sm:flex"
          >
            <Heart className="mb-0.5 h-4 w-4" /> Favorites
          </Link>
          <Link
            to="/account"
            aria-label="My account"
            className="flex flex-col items-center text-[0.55rem] text-ink-foreground/70 hover:text-primary"
            data-testid="site-header-account"
          >
            <UserRound className="mb-0.5 h-4 w-4" />{" "}
            {signedIn && customerName ? customerName : "My Account"}
          </Link>
          <Button
            asChild
            size="sm"
            className="hidden rounded-sm text-[0.6rem] font-bold uppercase 2xl:inline-flex"
          >
            <Link to="/franchise">Become a Franchise Partner</Link>
          </Button>
          <span className="mw-hamburger-wrap">
            <MobileNav tone="dark" />
          </span>
        </div>
      </div>

      <nav
        aria-label="Primary navigation"
        className={`mw-nav-rail mw-primary-nav ${homepage ? "home-primary-rail" : ""}`}
      >
        {MAIN_NAV.map((item) =>
          item.label === "Buy" ? (
            <div key="buy" className="group relative mw-nav-item">
              <Link to="/buy" className="mw-nav-link">
                <ShoppingBag className="mw-nav-icon" size={14} aria-hidden="true" />
                <span>Buy</span>
              </Link>
              <div className="invisible absolute left-0 top-full z-50 hidden pt-2 opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 xl:block">
                <ul className="w-60 border border-ink-foreground/10 bg-ink py-2 shadow-lg">
                  {BUY_CATEGORIES.map((c) => (
                    <li key={c.category}>
                      <Link
                        to="/buy"
                        search={{ category: c.category }}
                        className="block px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-foreground/85 hover:bg-primary hover:text-primary-foreground"
                      >
                        Buy {c.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            (() => {
              const Icon = NAV_ICONS[item.label] ?? Store;
              return (
                <NavLink key={item.label} item={item} className="mw-nav-link">
                  <Icon className="mw-nav-icon" size={14} aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })()
          ),
        )}
      </nav>
    </header>
  );
}
