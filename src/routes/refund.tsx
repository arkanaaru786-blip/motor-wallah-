import { createFileRoute, Link } from "@tanstack/react-router";
import { CircleHelp, PackageCheck, Clock, Wrench, XCircle } from "lucide-react";

import { InfoPage, InfoPanel, InfoChecks } from "@/components/site/InfoPage";
import { PHONE_DISPLAY, PHONE_HREF, SUPPORT_EMAIL } from "@/lib/site";

const TITLE = "Refund & Cancellation Policy | Motor Wallah";
const DESCRIPTION =
  "Motor Wallah refund and cancellation policy: auto parts have no refund and exchange only at the doorstep while the delivery partner is present. Service cancellations, booking amounts and finance fees are covered separately.";

export const Route = createFileRoute("/refund")({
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
      title="Refund & Cancellation Policy"
      lead="Auto parts and services follow different rules. Auto parts have no refund at all — the only remedy is an exchange at your doorstep while the delivery partner is present. Services, booking amounts and finance fees are explained below."
      updated="9 December 2026"
      meta={
        <>
          <span className="mw-info-chip">
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Auto parts: no refund
          </span>
          <span className="mw-info-chip">
            <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" /> Exchange only at the doorstep
          </span>
        </>
      }
    >
      <InfoPanel title="Auto parts — no refund, doorstep exchange only" icon={<PackageCheck className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <p>
            <strong>Auto parts have no refund, new or used.</strong> There is no 7-day return window
            and no money-back option for a part you have paid for. What you can do is exchange the
            part at your doorstep, and only while the delivery partner is still with you.
          </p>
          <ul>
            <li>
              <strong>New part:</strong> exchange is allowed only if the parcel is still packed and
              unopened <em>and</em> the delivery partner is still present at your door. The swap is
              hand-to-hand.
            </li>
            <li>
              <strong>Used part:</strong> exchange is allowed at your doorstep while the delivery
              partner is present.
            </li>
            <li>
              <strong>Wrong part delivered:</strong> hand it back to the delivery partner at the
              doorstep. Nothing can be exchanged once the partner has left.
            </li>
            <li>
              <strong>After the partner leaves:</strong> the part is accepted. No refund and no
              exchange.
            </li>
          </ul>
          <p>
            At checkout you must tick: &quot;I will open and check the part while the delivery
            partner is present. No refund. Exchange only at the doorstep.&quot; That check is what
            keeps the exchange window open.
          </p>
          <div className="mw-info-note">
            Booking an order does not create a refund right. Cancelling before dispatch is handled by
            the partner as a cancellation, not as a return of a delivered part.
          </div>
        </div>
      </InfoPanel>

      <InfoPanel title="Order cancellation before dispatch" icon={<Clock className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <ul>
            <li>
              An order can be cancelled free of charge before it is marked <strong>Packed</strong>.
            </li>
            <li>
              Cancelled after packing but before dispatch — the actual packing and handling cost is
              deducted, and we tell you the amount before processing.
            </li>
            <li>
              Once dispatched, the no-refund parts policy above applies. A wrong or damaged part is
              handled at the door with the delivery partner.
            </li>
            <li>
              Decor items follow the same doorstep rule. A custom-stitched or made-to-order item
              cannot be exchanged once it has been fitted or used.
            </li>
          </ul>
        </div>
      </InfoPanel>

      <InfoPanel title="Service cancellations" icon={<Wrench className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <ul>
            <li>
              Workshop, detailing and inspection slots can be rescheduled or cancelled free of charge
              up to <strong>12 hours before</strong> the booked time.
            </li>
            <li>
              Cancelled later, or if the vehicle is not available at the slot, a slot fee of up to
              20% of the booking value may be retained to cover the reserved bay and team.
            </li>
            <li>
              Work already carried out is chargeable at the agreed estimate, even if you stop the
              remaining jobs.
            </li>
            <li>
              If we cannot complete a job we accepted — a part is unavailable, or the work needs a
              specialist we do not have — you pay nothing for that job and any advance is refunded in
              full.
            </li>
          </ul>
        </div>
      </InfoPanel>

      <InfoPanel title="Booking amounts, finance and inspection fees">
        <div className="mw-info-prose">
          <ul>
            <li>
              A vehicle booking amount is adjusted against the final price. If the sale does not
              complete because of a defect we failed to disclose, it is refunded in full.
            </li>
            <li>
              If you withdraw after documents have been prepared or RTO work has begun, the booking
              amount is refunded less the documented third-party costs already incurred.
            </li>
            <li>
              Inspection and valuation fees cover work already done and are not refundable once the
              report is issued. The fee is adjusted against the price if you buy that vehicle from
              us.
            </li>
            <li>
              Finance and insurance fees charged by a bank, NBFC or insurer follow that
              institution&apos;s own rules; we help you file the request.
            </li>
          </ul>
        </div>
      </InfoPanel>

      <InfoPanel title="How a service refund is processed" icon={<CircleHelp className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <p>
            This section is for service and booking refunds only, never for auto parts. Send the
            booking ID with a short note:
          </p>
          <div className="mw-info-feature-grid">
            <div className="mw-info-feature">
              <h3>1. Tell us</h3>
              <p>
                Call <a href={PHONE_HREF}>{PHONE_DISPLAY}</a> or email{" "}
                <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
              </p>
            </div>
            <div className="mw-info-feature">
              <h3>2. We confirm</h3>
              <p>We acknowledge the request and share the next step in writing.</p>
            </div>
            <div className="mw-info-feature">
              <h3>3. We verify</h3>
              <p>The job or booking is checked against the invoice and the cancellation window.</p>
            </div>
            <div className="mw-info-feature">
              <h3>4. You are paid</h3>
              <p>
                Approved refunds reach the original payment method in 5–7 working days; bank
                processing can add a day or two.
              </p>
            </div>
          </div>
          <InfoChecks
            items={[
              "Refunds go back to the original payment method — UPI, card, net banking or the lender's account.",
              "We share a refund reference once it is initiated, so you can follow it up.",
              "Nothing in this policy reduces your rights under the Consumer Protection Act, 2019.",
            ]}
          />
          <p>
            For anything unclear, see <Link to="/contact">contact us</Link>, the{" "}
            <Link to="/faqs">FAQs</Link> or the <Link to="/warranty-policy">warranty policy</Link>.
          </p>
        </div>
      </InfoPanel>
    </InfoPage>
  );
}
