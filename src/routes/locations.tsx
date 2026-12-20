import { createFileRoute, Link } from "@tanstack/react-router";
import { Clock, MapPin, Phone, Wrench } from "lucide-react";
import { InfoPage, InfoPanel, InfoChecks } from "@/components/site/InfoPage";
import { PHONE_DISPLAY, PHONE_HREF, WHATSAPP } from "@/lib/site";

const TITLE = "Locations — Motor Wallah in Indore, Madhya Pradesh";
const DESCRIPTION =
  "Motor Wallah serves customers in Indore, Madhya Pradesh. Find support hours, contact details and the services available in our current city.";

const MAPS = "https://www.google.com/maps/search/?api=1&query=Motor%20Wallah%20Indore";

export const Route = createFileRoute("/locations")({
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
    <InfoPage
      eyebrow="Locations"
      title="Find Motor Wallah near you"
      lead="Motor Wallah currently serves Indore, Madhya Pradesh. Call, WhatsApp or send an enquiry and our team will confirm the pickup, workshop or delivery address for your booking."
      meta={
        <>
          <span className="mw-info-chip">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Indore, Madhya Pradesh
          </span>
          <span className="mw-info-chip">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Mon–Sat, 9:30 am – 7:00 pm
          </span>
        </>
      }
    >
      <InfoPanel title="Indore service area" icon={<MapPin className="h-4 w-4" />}>
        <p className="mw-info-prose">
          Our base is in Indore. Vehicle inspection, workshop pickup, parts delivery and wellness
          checks are arranged across the city. For addresses outside Indore, contact the team first
          so we can confirm whether service is available.
        </p>
        <InfoChecks
          items={[
            "Vehicle service bookings and workshop pickup in Indore",
            "Auto parts and decor orders with delivery arrangement",
            "Vehicle inspection and paperwork support in Indore",
            "Sell, exchange and finance enquiries handled online",
          ]}
        />
        <div className="mw-info-btn-row">
          <a
            href={MAPS}
            target="_blank"
            rel="noopener noreferrer"
            className="mw-info-btn mw-info-btn--primary"
          >
            Open in Google Maps
          </a>
          <Link to="/contact" className="mw-info-btn mw-info-btn--ghost">
            Contact the team
          </Link>
          <a href={PHONE_HREF} className="mw-info-btn mw-info-btn--ghost">
            <Phone className="h-3.5 w-3.5" aria-hidden="true" /> Call {PHONE_DISPLAY}
          </a>
        </div>
      </InfoPanel>

      <InfoPanel title="Available services" icon={<Wrench className="h-4 w-4" />}>
        <p className="mw-info-prose">
          You can book vehicle service and repair, buy or sell a vehicle, compare, get a valuation,
          explore finance and insurance, order parts and decor, or start RTO and warranty support.
        </p>
        <div className="mw-info-btn-row">
          <Link to="/services" className="mw-info-btn mw-info-btn--primary">
            Book a service
          </Link>
          <Link to="/buy" className="mw-info-btn mw-info-btn--ghost">
            Browse vehicles
          </Link>
          <a
            href={WHATSAPP}
            target="_blank"
            rel="noopener noreferrer"
            className="mw-info-btn mw-info-btn--ghost"
          >
            WhatsApp us
          </a>
        </div>
      </InfoPanel>
    </InfoPage>
  );
}
