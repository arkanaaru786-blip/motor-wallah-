import { createFileRoute, Link } from "@tanstack/react-router";
import { ClipboardCheck, ShieldCheck, Wrench } from "lucide-react";
import { InfoPage, InfoPanel, InfoChecks } from "@/components/site/InfoPage";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";

const TITLE = "Vehicle Inspection & Certification | Motor Wallah";
const DESCRIPTION =
  "Book a multi-point vehicle inspection with Motor Wallah. Check engine, body, paperwork and ownership before you buy or sell a used vehicle.";

export const Route = createFileRoute("/inspection")({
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

const CHECKS = [
  "Engine, transmission, clutch and fluid condition",
  "Brakes, tyres, suspension and steering",
  "Electricals, battery, lights and dashboard warnings",
  "Body panels, paint, accident repair and rust checks",
  "RC, insurance, PUC, ownership and loan NOC verification",
  "Test drive and cold-start check with a written report",
];

function Page() {
  return (
    <InfoPage
      eyebrow="Services"
      title="Vehicle inspection & certification"
      lead="A used vehicle should be checked before money changes hands. Our team inspects the mechanical condition, body and paperwork, then gives you a clear report you can use to negotiate or walk away."
    >
      <InfoPanel
        title="What the inspection covers"
        subtitle="A practical multi-point check for cars, bikes and commercial vehicles."
        icon={<ClipboardCheck className="h-4 w-4" />}
      >
        <InfoChecks items={CHECKS} />
      </InfoPanel>

      <InfoPanel
        title="How to book an inspection"
        icon={<Wrench className="h-4 w-4" />}
      >
        <ol className="mw-info-steps">
          <li>
            <strong>Contact the team</strong>
            Share the vehicle details, its location in Indore and the date you want the check.
          </li>
          <li>
            <strong>Confirm the slot and fee</strong>
            We tell you the inspection fee and what documents or access we need before the visit.
          </li>
          <li>
            <strong>Receive the report</strong>
            We list the findings, urgent repairs and paperwork risks so you can decide with facts.
          </li>
        </ol>
        <div className="mw-info-btn-row">
          <Link to="/contact" className="mw-info-btn mw-info-btn--primary">
            Book an inspection
          </Link>
          <Link to="/services" className="mw-info-btn mw-info-btn--ghost">
            Service &amp; workshop
          </Link>
          <a href={PHONE_HREF} className="mw-info-btn mw-info-btn--ghost">
            Call {PHONE_DISPLAY}
          </a>
          <a
            href={whatsappLink("Hi Motor Wallah, I want to book a vehicle inspection.")}
            target="_blank"
            rel="noopener noreferrer"
            className="mw-info-btn mw-info-btn--ghost"
          >
            WhatsApp us
          </a>
        </div>
        <p className="mt-4 flex items-start gap-2 text-[0.78rem] leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          Inspections are available in and around Indore. The report is an opinion on the vehicle
          at the time of inspection, not a warranty or a guarantee of future repairs.
        </p>
      </InfoPanel>
    </InfoPage>
  );
}
