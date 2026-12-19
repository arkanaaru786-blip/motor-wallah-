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
} from "lucide-react";
import { BUY_CATEGORIES, MAIN_NAV, PARTS_NAV_SEARCH } from "@/lib/site";
import { BrandLogo } from "@/components/site/BrandLogo";
import { Button } from "@/components/ui/button";
import { useCustomerSession } from "@/lib/account-store";

const NAV_ICONS: Record<string, typeof ShoppingBag> = {
  Buy: ShoppingBag,
  Sell: Store,
  Exchange: ArrowLeftRight,
  Value: Calculator,
  Compare: GitCompareArrows,
  "New Spare Parts": Package,
  "Used Spare Parts": Recycle,
  Finance: IndianRupee,
  Insurance: ShieldCheck,
  Service: Wrench,
  Scrap: Recycle,
  "AI Mechanic": Stethoscope,
  "Resale Value": TrendingDown,
  Stories: Clapperboard,
};

type NavItem = (typeof MAIN_NAV)[number];

/**
 * One nav link. The two spare-part entries share /accessories, so their New or
 * Used shelf travels in the URL (`?type=new` / `?type=used`). Every other link
 * behaves exactly as before.
 */
function NavLink({
  item,
  className,
  activeProps,
  inactiveProps,
  ariaCurrent,
  children,
}: {
  item: NavItem;
  className?: string | undefined;
  activeProps?: { className: string } | undefined;
  inactiveProps?: { className: string } | undefined;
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
    <Link
      to={item.to}
      className={className}
      aria-current={ariaCurrent}
      {...(activeProps ? { activeProps } : {})}
      {...(inactiveProps ? { inactiveProps } : {})}
    >
      {children ?? item.label}
    </Link>
  );
}

/**
 * BUY marketplace header: light bar with pill navigation (BUY solid red,
 * the rest white with a grey border) exactly as the reference design.
 * Used only by the BUY routes — every other route keeps the classic dark
 * header above, so no other page changes appearance.
 */
function BuyPillHeader() {
  const { signedIn, customer } = useCustomerSession();
  const customerName = customer?.name?.trim();
  return (
    <header className="mw-buy-nav sticky top-0 z-50 border-b border-border bg-card/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-3 py-2.5 lg:px-8">
        <BrandLogo onLight />
        <nav aria-label="Marketplace" className="mw-buy-pill-rail ml-auto hidden xl:flex">
          {MAIN_NAV.map((item) => (
            <NavLink
              key={item.label}
              item={item}
              className={`mw-buy-pill${item.label === "Buy" ? " mw-buy-pill--active" : ""}`}
              ariaCurrent={item.label === "Buy" ? "page" : undefined}
            />
          ))}
        </nav>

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
      </div>
      <nav
        aria-label="Marketplace"
        className="mw-buy-pill-rail scrollbar-none flex overflow-x-auto border-t border-border px-3 py-2 xl:hidden"
      >
        {MAIN_NAV.map((item) => (
          <NavLink
            key={item.label}
            item={item}
            className={`mw-buy-pill${item.label === "Buy" ? " mw-buy-pill--active" : ""}`}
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
    <header className="sticky top-0 z-50 border-b border-ink-foreground/10 bg-ink text-ink-foreground">
      <div className="mx-auto grid max-w-[1600px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 lg:px-8 xl:flex">
        <BrandLogo homepage={homepage} />
        <nav className={`ml-auto hidden items-center gap-3 ${homepage ? "" : "xl:flex"}`}>
          {MAIN_NAV.map((item) =>
            item.label === "Buy" ? (
              <div key="buy" className="group relative">
                <Link
                  to="/buy"
                  className="font-sans text-[0.68rem] font-bold uppercase text-ink-foreground/85 transition-colors hover:text-primary"
                >
                  Buy
                </Link>
                <div className="invisible absolute left-0 top-full z-50 pt-3 opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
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
              <NavLink
                key={item.label}
                item={item}
                activeProps={{ className: "border-b-2 border-primary pb-1 text-ink-foreground" }}
                inactiveProps={{ className: "text-ink-foreground/80" }}
                className="font-sans text-[0.68rem] font-bold uppercase transition-colors hover:text-primary"
              />
            ),
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-3 xl:ml-3">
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
        </div>
      </div>
      <nav
        aria-label="Primary navigation"
        className={`scrollbar-none flex overflow-x-auto border-t border-ink-foreground/10 px-3 ${homepage ? "home-primary-rail" : "xl:hidden"}`}
      >
        {MAIN_NAV.map((item) => {
          const Icon = NAV_ICONS[item.label] ?? Store;
          return (
            <NavLink
              key={`${item.label}-${item.to}`}
              item={item}
              className="shrink-0 px-3 py-2 text-[0.62rem] font-bold uppercase text-ink-foreground/80 hover:text-primary"
            >
              {homepage && <Icon size={17} />} {item.label}
            </NavLink>
          );
        })}
      </nav>
    </header>
  );
}
