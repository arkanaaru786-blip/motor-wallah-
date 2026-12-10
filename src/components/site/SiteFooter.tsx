import { Link } from "@tanstack/react-router";
import { Facebook, Instagram, Mail, MapPin, Phone, Youtube } from "lucide-react";
import {
  BUY_CATEGORIES,
  MAIN_NAV,
  PARTS_NAV_SEARCH,
  PHONE_DISPLAY,
  PHONE_HREF,
  SUPPORT_EMAIL,
  WHATSAPP,
} from "@/lib/site";

const COLUMNS: { title: string; links: { label: string; to: string }[] }[] = [
  {
    title: "Quick Links",
    links: [...MAIN_NAV],
  },
  // Filled in by SiteFooter from BUY_CATEGORIES, so each link carries its
  // category slug into the one BUY listing page.
  { title: "Vehicle Categories", links: [] },
  {
    title: "Services",
    links: [
      { label: "Inspection", to: "/inspection" },
      { label: "Insurance", to: "/insurance" },
      { label: "RTO", to: "/rto" },
      { label: "Workshop", to: "/workshop" },
      { label: "Warranty & RSA", to: "/warranty-rsa" },
      { label: "Spin & Win", to: "/spin-win" },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "Contact Us", to: "/contact" },
      { label: "Book Service", to: "/services" },
      { label: "FAQs", to: "/faqs" },
      { label: "RTO Services", to: "/rto" },
      { label: "Track a Request", to: "/track" },
      { label: "Become a Franchise Partner", to: "/franchise" },
      { label: "About Us", to: "/about" },
      { label: "Careers", to: "/careers" },
    ],
  },
];

/** Every legal link resolves to a published page, so the footer has no dead ends. */
const LEGAL = [
  { label: "Privacy Policy", to: "/privacy" },
  { label: "Terms & Conditions", to: "/terms" },
  { label: "Refund & Cancellation", to: "/refund" },
  { label: "RTO Policy", to: "/rto-policy" },
  { label: "Warranty Policy", to: "/warranty-policy" },
  { label: "Disclaimer", to: "/disclaimer" },
] as const;

export function SiteFooter() {
  return (
    <footer className="bg-ink text-ink-foreground">
      <div className="mx-auto grid max-w-[1600px] gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-5 lg:px-8">
        <div>
          <div className="flex items-center gap-3">
            {/* The provided brand file, untouched: fixed height, auto width. */}
            <img
              src="/images/MW-logo.png"
              alt="Motor Wallah"
              width={612}
              height={408}
              decoding="async"
              className="h-14 w-auto shrink-0 select-none sm:h-16"
            />
            <div>
              <p className="font-display text-xl font-bold leading-none">
                MOTOR <span className="text-primary">WALLAH</span>
              </p>
              <p className="mt-1.5 text-[0.7rem] tracking-[0.18em] text-ink-foreground/60">
                Drive Trust. Drive Quality.
              </p>
            </div>
          </div>
          <p className="mt-4 max-w-xs text-sm text-ink-foreground/70">
            One marketplace to discover, buy, sell, exchange, value and service every kind of
            vehicle.
          </p>
        </div>

        {COLUMNS.map((col) => (
          <div key={col.title}>
            <h3 className="text-sm font-bold uppercase tracking-wide">{col.title}</h3>
            <ul className="mt-4 space-y-2">
              {col.title === "Vehicle Categories"
                ? BUY_CATEGORIES.map((c) => (
                    <li key={c.category}>
                      <Link
                        to="/buy"
                        search={{ category: c.category }}
                        className="text-sm text-ink-foreground/70 transition-colors hover:text-primary"
                      >
                        {c.label}
                      </Link>
                    </li>
                  ))
                : col.links.map((l) => (
                    <li key={l.label}>
                      {PARTS_NAV_SEARCH[l.label] ? (
                        <Link
                          to="/accessories"
                          search={PARTS_NAV_SEARCH[l.label]!}
                          className="text-sm text-ink-foreground/70 transition-colors hover:text-primary"
                        >
                          {l.label}
                        </Link>
                      ) : (
                        <Link
                          to={l.to}
                          className="text-sm text-ink-foreground/70 transition-colors hover:text-primary"
                        >
                          {l.label}
                        </Link>
                      )}
                    </li>
                  ))}
              {col.title === "Support" && (
                <li>
                  <a
                    href={WHATSAPP}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-ink-foreground/70 transition-colors hover:text-primary"
                  >
                    WhatsApp
                  </a>
                </li>
              )}
            </ul>
            {col.title === "Support" && (
              <div className="mt-5 flex gap-2">
                <a
                  href="https://www.instagram.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="grid h-9 w-9 place-items-center border border-ink-foreground/20 hover:border-primary hover:text-primary"
                >
                  <Instagram className="h-4 w-4" />
                </a>
                <a
                  href="https://www.facebook.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="grid h-9 w-9 place-items-center border border-ink-foreground/20 hover:border-primary hover:text-primary"
                >
                  <Facebook className="h-4 w-4" />
                </a>
                <a
                  href="https://www.youtube.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="YouTube"
                  className="grid h-9 w-9 place-items-center border border-ink-foreground/20 hover:border-primary hover:text-primary"
                >
                  <Youtube className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="border-t border-ink-foreground/10">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-8 gap-y-2 px-4 py-5 text-xs text-ink-foreground/70 lg:px-8">
          <a href={PHONE_HREF} className="flex items-center gap-2 hover:text-primary">
            <Phone className="h-4 w-4 text-primary" /> {PHONE_DISPLAY}
          </a>
          {SUPPORT_EMAIL ? (
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="flex items-center gap-2 hover:text-primary"
            >
              <Mail className="h-4 w-4 text-primary" /> {SUPPORT_EMAIL}
            </a>
          ) : null}
          <span className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-primary" /> Indore, Madhya Pradesh
          </span>
        </div>
      </div>

      <div className="border-t border-ink-foreground/10">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-3 px-4 py-5 text-xs text-ink-foreground/60 lg:flex-row lg:items-center lg:px-8">
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {LEGAL.map((link) => (
              <li key={link.to}>
                <Link to={link.to} className="transition-colors hover:text-primary">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
          <span className="lg:ml-auto">© 2026 Motor Wallah. All rights reserved.</span>
        </div>
      </div>
    </footer>
  );
}
