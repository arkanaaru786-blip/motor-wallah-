import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, LogOut, Menu, Trash2, X } from "lucide-react";
import { deleteAccount, signOut } from "@/lib/account-store";

type DrawerPath =
  | "/buy"
  | "/sell-your-car"
  | "/services"
  | "/accessories"
  | "/finance"
  | "/insurance"
  | "/ai-mechanic"
  | "/exchange"
  | "/value"
  | "/compare"
  | "/scrap"
  | "/rto"
  | "/decor"
  | "/stories"
  | "/resale-value"
  | "/workshop"
  | "/track"
  | "/inspection"
  | "/warranty-rsa"
  | "/locations"
  | "/about"
  | "/careers"
  | "/contact"
  | "/franchise"
  | "/faqs"
  | "/privacy"
  | "/terms"
  | "/refund"
  | "/disclaimer"
  | "/login"
  | "/account";

type DrawerLink = {
  label: string;
  to: DrawerPath;
  search?: { type: "new" | "used" };
};

type DrawerGroup = {
  title: string;
  links: DrawerLink[];
};

const GROUPS: DrawerGroup[] = [
  {
    title: "Vehicle",
    links: [
      { label: "Buy", to: "/buy" },
      { label: "Sell", to: "/sell-your-car" },
      { label: "Exchange", to: "/exchange" },
      { label: "Value", to: "/value" },
      { label: "Compare", to: "/compare" },
    ],
  },
  {
    title: "Service",
    links: [
      { label: "Service", to: "/services" },
      { label: "Workshop", to: "/workshop" },
      { label: "Track", to: "/track" },
      { label: "Inspection", to: "/inspection" },
    ],
  },
  {
    title: "Parts & Decor",
    links: [
      { label: "New Parts", to: "/accessories", search: { type: "new" } },
      { label: "Used Parts", to: "/accessories", search: { type: "used" } },
      { label: "Decor", to: "/decor" },
    ],
  },
  {
    title: "Finance & Insurance",
    links: [
      { label: "Finance", to: "/finance" },
      { label: "Insurance", to: "/insurance" },
      { label: "RTO", to: "/rto" },
    ],
  },
  {
    title: "Other",
    links: [
      { label: "Scrap", to: "/scrap" },
      { label: "Warranty / RSA", to: "/warranty-rsa" },
      { label: "AI Mechanic", to: "/ai-mechanic" },
      { label: "Stories", to: "/stories" },
      { label: "Resale Value", to: "/resale-value" },
      { label: "Locations", to: "/locations" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", to: "/about" },
      { label: "Careers", to: "/careers" },
      { label: "Contact", to: "/contact" },
      { label: "Franchise", to: "/franchise" },
      { label: "FAQs", to: "/faqs" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", to: "/privacy" },
      { label: "Terms", to: "/terms" },
      { label: "Refund", to: "/refund" },
      { label: "Disclaimer", to: "/disclaimer" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Login / Signup", to: "/login" },
      { label: "My Account", to: "/account" },
    ],
  },
];

/**
 * Mobile hamburger button plus the slide-in navigation drawer. Used by every
 * site header so mobile visitors can reach all service, company and legal
 * pages from one grouped menu.
 */
export function MobileNav({ tone = "light" }: { tone?: "light" | "dark" }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // Any navigation means the drawer has done its job.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const handleLogout = () => {
    signOut();
    setOpen(false);
    void navigate({ to: "/login" });
  };

  const handleDeleteAccount = () => {
    if (typeof window !== "undefined" && !window.confirm("Delete your account?")) return;
    deleteAccount();
    setOpen(false);
    void navigate({ to: "/login" });
  };

  return (
    <>
      <button
        type="button"
        className={`mw-hamburger mw-hamburger--${tone}`}
        aria-label="Open navigation menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="mobile-menu-button"
        onClick={() => setOpen(true)}
      >
        <Menu size={20} aria-hidden="true" />
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
        <>
          <button
            type="button"
            className="mw-nav-backdrop"
            aria-label="Close navigation menu"
            onClick={() => setOpen(false)}
          />
          <aside
            className="mw-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Site navigation"
            data-testid="mobile-menu-drawer"
          >
            <div className="mw-mobile-drawer-head">
              <div>
                <span className="mw-mobile-drawer-kicker">Motor Wallah</span>
                <h2>Menu</h2>
              </div>
              <button
                type="button"
                className="mw-mobile-drawer-close"
                aria-label="Close navigation menu"
                onClick={() => setOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mw-mobile-drawer-body">
              {GROUPS.map((group) => (
                <details key={group.title} className="mw-drawer-group" open>
                  <summary className="mw-drawer-summary">
                    <span>{group.title}</span>
                    <ChevronDown className="mw-drawer-chev" size={16} aria-hidden="true" />
                  </summary>
                  <div className="mw-drawer-links">
                    {group.links.map((item) =>
                      item.search ? (
                        <Link
                          key={item.label}
                          to="/accessories"
                          search={item.search}
                          className="mw-drawer-link"
                          onClick={() => setOpen(false)}
                        >
                          <span>{item.label}</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </Link>
                      ) : (
                        <Link
                          key={item.label}
                          to={item.to}
                          className="mw-drawer-link"
                          onClick={() => setOpen(false)}
                        >
                          <span>{item.label}</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </Link>
                      ),
                    )}
                    {group.title === "Account" ? (
                      <>
                        <button
                          type="button"
                          className="mw-drawer-link mw-drawer-action"
                          onClick={handleLogout}
                        >
                          <span>Logout</span>
                          <LogOut size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="mw-drawer-link mw-drawer-action mw-drawer-action--danger"
                          onClick={handleDeleteAccount}
                        >
                          <span>Delete Account</span>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          </aside>
        </>,
        document.body,
      )
        : null}
    </>
  );
}
