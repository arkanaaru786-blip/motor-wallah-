import { createFileRoute, Link } from "@tanstack/react-router";
import { Clock, FileCheck2, Scale, ShieldCheck } from "lucide-react";

import { InfoPage, InfoPanel, InfoChecks } from "@/components/site/InfoPage";
import { PHONE_DISPLAY, PHONE_HREF, SUPPORT_EMAIL } from "@/lib/site";

const TITLE = "RTO Policy — Transfer, NOC & Registration Timelines | Motor Wallah";
const DESCRIPTION =
  "How Motor Wallah handles RTO work: ownership transfer, NOC, hypothecation and address change timelines, what documents we need, who is responsible and what happens if a document is late.";

export const Route = createFileRoute("/rto-policy")({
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
      title="RTO Policy"
      lead="RTO work depends on you, on us and on the regional transport office. This page sets out the timelines we work to, the documents we need, what each side is responsible for and what happens when a step is late."
      updated="9 December 2026"
      meta={
        <>
          <span className="mw-info-chip">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Transfer in 7–21 working days
          </span>
          <span className="mw-info-chip">
            <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> Documents tracked in writing
          </span>
        </>
      }
    >
      <InfoPanel title="Standard timelines" icon={<Clock className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <p>
            Timelines count working days from the day we hold every document we asked for, not from
            the day you first contacted us. An RTO can add time for its own checks or for a holiday.
          </p>
          <ul>
            <li>
              <strong>Ownership transfer (sale or purchase):</strong> 7–21 working days after the
              signed Form 29/30 and both parties&apos; documents are complete.
            </li>
            <li>
              <strong>NOC for moving a vehicle to another state:</strong> 5–15 working days.
            </li>
            <li>
              <strong>Hypothecation add or remove:</strong> 5–10 working days after the lender&apos;s
              letter.
            </li>
            <li>
              <strong>Address change:</strong> 7–15 working days.
            </li>
            <li>
              <strong>Duplicate RC:</strong> 10–20 working days, and the police FIR or declaration
              must be attached where the RTO asks for one.
            </li>
          </ul>
          <p>
            We share the application number and the current stage in writing. If the RTO raises a
            query, we tell you the same day and give you the exact document needed to answer it.
          </p>
        </div>
      </InfoPanel>

      <InfoPanel title="Documents and who holds them" icon={<FileCheck2 className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <p>
            Original documents are logged when we receive them, kept in a sealed file, and returned
            against a signature or by insured courier. You always get a written receipt that lists
            every original we hold.
          </p>
          <ul>
            <li>RC, insurance policy, PUC and both parties&apos; KYC as the RTO requires;</li>
            <li>Form 29 and Form 30, signed by seller and buyer;</li>
            <li>NOC from the lender where the vehicle is financed;</li>
            <li>NOC from the previous RTO where the vehicle is moving states;</li>
            <li>Address proof and, where needed, a self-declaration.</li>
          </ul>
          <div className="mw-info-note">
            Never send an original document by ordinary post or hand it to a person who cannot show
            a Motor Wallah ID. If in doubt, call{" "}
            <a href={PHONE_HREF}>{PHONE_DISPLAY}</a> first.
          </div>
        </div>
      </InfoPanel>

      <InfoPanel title="Fees, refunds and liability" icon={<Scale className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <ul>
            <li>
              Government fees, RTO charges and statutory levies are passed on at cost. Our service
              fee is shown before you agree to the work.
            </li>
            <li>
              If we cannot complete a step because of our own error, our service fee for that step is
              refunded in full. Government fees already paid to the RTO are refunded only when the
              RTO refunds them.
            </li>
            <li>
              If a transfer fails because a document you gave us was forged, expired or belonged to
              someone else, the cost of redoing the work is yours and the matter may be reported.
            </li>
            <li>
              A vehicle whose ownership has not yet transferred must not be resold by the buyer. We
              are not liable for a loss caused by a resale made before the transfer is recorded by
              the RTO.
            </li>
            <li>
              We are not liable for delay caused by an RTO system outage, a court order, a police
              verification or a strike, but we keep working on it and tell you the status.
            </li>
          </ul>
        </div>
      </InfoPanel>

      <InfoPanel title="Your part" icon={<ShieldCheck className="h-4 w-4" />}>
        <div className="mw-info-prose">
          <p>Most delays come from a missing signature or an address proof that does not match.</p>
          <InfoChecks
            items={[
              "Sign Form 29 and Form 30 exactly as they appear on your PAN and Aadhaar.",
              "Give an address proof that matches the address you want printed on the RC.",
              "Clear any traffic challan the RTO flags before transfer.",
              "Tell us at once if your mobile number or address changes mid-process.",
            ]}
          />
          <p>
            Questions about a running application? Call <a href={PHONE_HREF}>{PHONE_DISPLAY}</a> or
            email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the application
            number. See also the <Link to="/refund">refund policy</Link> and the{" "}
            <Link to="/terms">terms of service</Link>.
          </p>
        </div>
      </InfoPanel>
    </InfoPage>
  );
}
