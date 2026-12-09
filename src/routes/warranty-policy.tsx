import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeCheck, CircleHelp, ShieldCheck, Wrench, XCircle } from "lucide-react";

import { InfoPage, InfoPanel, InfoChecks } from "@/components/site/InfoPage";
import { PHONE_DISPLAY, PHONE_HREF, SUPPORT_EMAIL } from "@/lib/site";

const TITLE = "Warranty Policy — Terms, Exclusions & Claims | Motor Wallah";
const DESCRIPTION =
  "Motor Wallah warranty terms: what is covered on a used vehicle and on parts, what is excluded, the time limits and the exact steps to raise a claim.";

export const Route = createFileRoute("/warranty-policy")({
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
      eyebrow="Legal"
      title="Warranty Policy"
      lead="A warranty is a written promise about a specific part for a specific period. This page sets out what Motor Wallah covers, what it does not cover, the time limits and how to claim."
      updated="9 December 2026"
      meta={
        <>
          <span className="mw-info-chip">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Written cover on the invoice
          </span>
          <span className="mw-info-chip">
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Claim decision in 7 working days
          </span>
        </>
      }
    >
      <InfoPanel title="What is covered" icon={<ShieldCheck className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <p>
            Cover exists only where the invoice or the warranty certificate says so. If the document
            is silent, there is no warranty on that item — the seller&apos;s statutory duties still
            apply.
          </p>
          <ul>
            <li>
              <strong>Used vehicles sold by Motor Wallah:</strong> engine, gearbox and, where stated,
              the air-conditioning compressor, for the period printed on the certificate. Wear items
              are not covered.
            </li>
            <li>
              <strong>New parts sold by Motor Wallah:</strong> manufacturing defect for the
              manufacturer&apos;s stated period, usually 6 to 12 months.
            </li>
            <li>
              <strong>Used parts:</strong> a 7-day working test warranty against the specific fault
              listed on the invoice, unless the listing says &quot;no warranty&quot;.
            </li>
            <li>
              <strong>Workshop labour:</strong> 30 days on the work we invoiced, if the same fault
              returns.
            </li>
          </ul>
          <p>
            A warranty covers repair or replacement at our choice. It does not create a right to a
            refund once the delivery is accepted — see the{" "}
            <Link to="/refund">refund policy</Link>.
          </p>
        </div>
      </InfoPanel>

      <InfoPanel title="What is not covered" icon={<XCircle className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <ul>
            <li>Normal wear: brake pads, tyres, clutch plates, wiper blades, bulbs and filters.</li>
            <li>Damage from an accident, flood, fire, theft or misuse.</li>
            <li>
              A fault caused by a repair, part or fluid fitted outside Motor Wallah during the cover
              period.
            </li>
            <li>Odometer tampering, racing, overloading or use outside the vehicle&apos;s rating.</li>
            <li>Cosmetic issues that were pointed out and accepted in the inspection report.</li>
            <li>Consequential loss such as a missed booking, taxi fare or lost business.</li>
          </ul>
        </div>
      </InfoPanel>

      <InfoPanel title="Time limits" icon={<Wrench className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <ul>
            <li>
              <strong>Tell us within 48 hours</strong> of noticing the fault, and stop driving the
              vehicle if it is unsafe.
            </li>
            <li>
              <strong>Claim decision within 7 working days</strong> of the vehicle or part reaching
              our workshop with the invoice.
            </li>
            <li>
              <strong>Repair completed within 15 working days</strong> of approval, unless a part has
              to be ordered — we tell you the expected date in writing.
            </li>
            <li>
              <strong>Used parts:</strong> the 7-day test window starts on the delivery date shown in
              the order.
            </li>
          </ul>
        </div>
      </InfoPanel>

      <InfoPanel title="How to claim" icon={<CircleHelp className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <div className="mw-info-feature-grid">
            <div className="mw-info-feature">
              <h3>1. Report</h3>
              <p>
                Call <a href={PHONE_HREF}>{PHONE_DISPLAY}</a> or email{" "}
                <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the invoice number,
                registration number and a short description.
              </p>
            </div>
            <div className="mw-info-feature">
              <h3>2. Inspect</h3>
              <p>
                Bring the vehicle or part to the named workshop, or book a pickup. Do not get it
                repaired elsewhere before we see it.
              </p>
            </div>
            <div className="mw-info-feature">
              <h3>3. Decide</h3>
              <p>
                We tell you in writing whether the fault is covered, and what we will repair or
                replace.
              </p>
            </div>
            <div className="mw-info-feature">
              <h3>4. Fix</h3>
              <p>
                An approved repair is done at our cost. A rejected claim comes with the reason and
                the evidence we used.
              </p>
            </div>
          </div>
          <InfoChecks
            items={[
              "Keep the invoice and the warranty certificate — a claim needs both.",
              "Do not authorise a third-party repair before we inspect the fault.",
              "A rejected claim can be escalated to our grievance officer; see the privacy policy for the contact.",
              "Nothing here reduces your rights under the Consumer Protection Act, 2019.",
            ]}
          />
        </div>
      </InfoPanel>
    </InfoPage>
  );
}
