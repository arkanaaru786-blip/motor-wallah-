import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  KeyRound,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  PackageCheck,
  Percent,
  Phone,
  Radio,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { WorkshopReviewForm } from "@/components/site/WorkshopReviewForm";
import { rupees } from "@/lib/dealer-format";
import { readLeadQueue } from "@/lib/leads";
import {
  isTrackingId,
  liveStageIndex,
  mockStageIndex,
  SERVICE_STATUSES,
} from "@/lib/service-tracking";
import { payPrepaid } from "@/lib/razorpay-checkout";
import { verifyRazorpayPaymentLink } from "@/lib/payments";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";
import {
  approveEnquiryEstimate,
  balanceDue as enquiryBalanceDue,
  cancelEnquiryByCustomer,
  changeEnquiryWorkshop,
  CUSTOMER_STATUS_LABEL,
  confirmEnquiryLinkPayment,
  confirmEnquiryPayment,
  enquiryStageIndex,
  estimateTotals,
  finalBill,
  findEnquiryByTracking,
  loadWorkshopEnquiries,
  lineTotal,
  OTP_SENT_MARKER,
  paymentSplit,
  pickupLiveState,
  pickupPenaltyState,
  PICKUP_ARRIVED_NOTICE,
  PREPAID_ONLY_NOTICE,
  setEnquiryTrackingStatus,
  rejectEnquiryEstimate,
  requestLabourDiscount,
  respondExtraPart,
  shareFinalOtp,
  VEHICLE_READY_NOTICE,
  WORKSHOP_DEPARTMENTS,
  type WorkshopEnquiry,
} from "@/lib/workshop-enquiries";
import {
  findDisputeForEnquiry,
  reportWorkshop,
  type WorkshopDispute,
} from "@/lib/workshop-disputes";
import { PickupTrackingMap } from "@/components/site/NearbyWorkshopsMap";
import { formatKm } from "@/lib/workshop-geo";

const TITLE = "Track Your Service — Live Status | Motor Wallah";
const DESCRIPTION =
  "Enter your Motor Wallah Tracking ID and mobile number to see where your vehicle service is: pending, picked up, in service, ready or delivered.";

export const Route = createFileRoute("/track")({
  validateSearch: (search: Record<string, unknown>): TrackSearch => {
    const id = search["id"];
    const text = (key: string) =>
      typeof search[key] === "string" && (search[key] as string).trim()
        ? (search[key] as string).trim()
        : undefined;
    // Razorpay appends these after a Payment Link checkout succeeds.
    return {
      id: typeof id === "string" && isTrackingId(id) ? id.trim() : undefined,
      razorpay_payment_link_id: text("razorpay_payment_link_id"),
      razorpay_payment_link_reference_id: text("razorpay_payment_link_reference_id"),
      razorpay_payment_link_status: text("razorpay_payment_link_status"),
      razorpay_payment_id: text("razorpay_payment_id"),
      razorpay_signature: text("razorpay_signature"),
    };
  },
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

type TrackSearch = {
  /** ?id=MW-SRV-12345 prefills the form from the success screen. */
  id?: string | undefined;
  /** Razorpay Payment Link return values (server-verified, then applied). */
  razorpay_payment_link_id?: string | undefined;
  razorpay_payment_link_reference_id?: string | undefined;
  razorpay_payment_link_status?: string | undefined;
  razorpay_payment_id?: string | undefined;
  razorpay_signature?: string | undefined;
};

/** Date-only values are parsed as local calendar dates, never UTC midnight. */
const dateOnlyLabel = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

type TrackResult = {
  trackingId: string;
  stage: number;
  /** "booking" = found this device's own lead; "mock" = demo data. */
  source: "booking" | "mock";
  booking: { category: string; serviceType: string; vehicle: string; slot: string } | null;
};

function Page() {
  const search = Route.useSearch();
  const { id } = search;
  const [error, setError] = useState<string | null>(null);
  const [linkFlash, setLinkFlash] = useState<string | null>(null);
  const linkChecked = useRef(false);
  const [result, setResult] = useState<TrackResult | null>(null);
  const [enquiry, setEnquiry] = useState<WorkshopEnquiry | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const createdAtRef = useRef<number | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Payment Link return: verify the Razorpay signature on the server, then
  // mark the matching 80% advance or 20% balance as paid.
  useEffect(() => {
    if (linkChecked.current) return;
    const linkId = search.razorpay_payment_link_id;
    const paymentId = search.razorpay_payment_id;
    const signature = search.razorpay_signature;
    if (!linkId || !paymentId || !signature) return;
    linkChecked.current = true;
    void (async () => {
      const checked = await verifyRazorpayPaymentLink({
        data: {
          linkId,
          referenceId: search.razorpay_payment_link_reference_id ?? "",
          status: search.razorpay_payment_link_status ?? "",
          paymentId,
          signature,
        },
      });
      if (!checked.ok || !checked.verified) {
        setError(checked.message ?? "This payment link could not be verified.");
        return;
      }
      const saved = confirmEnquiryLinkPayment(linkId, paymentId);
      if (!saved.ok) {
        setError(`${saved.error} Razorpay payment ID: ${paymentId}`);
        return;
      }
      setLinkFlash("Payment received through Razorpay payment link. The booking is updated.");
    })();
  }, [
    search.razorpay_payment_link_id,
    search.razorpay_payment_link_reference_id,
    search.razorpay_payment_link_status,
    search.razorpay_payment_id,
    search.razorpay_signature,
  ]);

  // Keep the submitted Tracking ID in sync with ?id= when navigating back.
  const [trackingId, setTrackingId] = useState(id ?? "");
  useEffect(() => {
    if (id) setTrackingId(id);
  }, [id]);

  // Live tick: while a real booking's result is shown, recompute the mock
  // timeline every few seconds so the bar moves forward on its own.
  useEffect(() => {
    if (!result || result.source !== "booking") return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      setEnquiry(findEnquiryByTracking(result.trackingId));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [result]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Fetch the shared enquiries so a booking made on another device is found.
    try {
      await loadWorkshopEnquiries();
    } catch {
      /* fall back to the local cache */
    }
    const data = new FormData(event.currentTarget);
    const idValue = String(data.get("trackingId") ?? "")
      .trim()
      .toUpperCase();
    const mobile = String(data.get("mobile") ?? "").trim();

    if (!isTrackingId(idValue)) {
      setError("Enter a valid Tracking ID in the format MW-SRV-12345.");
      setResult(null);
      setEnquiry(null);
      return;
    }
    if (!/^[0-9+ ]{10,15}$/.test(mobile)) {
      setError("Please enter the 10-digit mobile number used for the booking.");
      setResult(null);
      setEnquiry(null);
      return;
    }

    // Look up this device's own booking/enquiry first (Tracking ID + mobile).
    const lead = readLeadQueue()
      .filter((l) => l.type === "service_booking" || l.type === "workshop_enquiry")
      .find((l) => l.fields?.["trackingId"] === idValue);
    const workshopEnquiry = findEnquiryByTracking(idValue);
    const recordMobile = workshopEnquiry?.mobile ?? lead?.mobile;

    setError(null);
    if (recordMobile && recordMobile.replace(/\s+/g, "") !== mobile.replace(/\s+/g, "")) {
      setError("No service found for this Tracking ID and Mobile Number. Please check both.");
      setResult(null);
      setEnquiry(null);
      return;
    }

    if (workshopEnquiry || lead) {
      const createdAt = workshopEnquiry?.createdAt ?? lead?.createdAt ?? new Date().toISOString();
      createdAtRef.current = Date.parse(createdAt);
      const f = lead?.fields ?? {};
      const vehicle =
        workshopEnquiry?.vehicle ??
        `${f["year"] ?? ""} ${f["brand"] ?? ""} ${f["model"] ?? ""}`.trim();
      setEnquiry(workshopEnquiry);
      setResult({
        trackingId: idValue,
        stage: workshopEnquiry
          ? enquiryStageIndex(workshopEnquiry.status)
          : liveStageIndex(Date.parse(createdAt), Date.now()),
        source: "booking",
        booking: {
          category: workshopEnquiry?.category ?? f["category"] ?? "Vehicle",
          serviceType: workshopEnquiry?.serviceType ?? f["serviceType"] ?? "Service",
          vehicle: vehicle || "Your vehicle",
          slot: workshopEnquiry
            ? `${dateOnlyLabel(workshopEnquiry.preferredDate)} · ${workshopEnquiry.preferredTime}`
            : `${dateOnlyLabel(f["date"] ?? "")} ${f["time"] ?? ""}`.trim() || "To be confirmed",
        },
      });
      setNow(Date.now());
    } else {
      // No local record — mock demo status for any well-formed ID.
      createdAtRef.current = null;
      setEnquiry(null);
      setResult({
        trackingId: idValue,
        stage: mockStageIndex(idValue),
        source: "mock",
        booking: null,
      });
    }

    window.setTimeout(
      () => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  };

  // Recompute a real booking's stage on every tick (mock timeline).
  const stage = enquiry
    ? enquiryStageIndex(enquiry.status)
    : result && result.source === "booking" && createdAtRef.current !== null
      ? liveStageIndex(createdAtRef.current, now)
      : (result?.stage ?? 0);
  const current =
    SERVICE_STATUSES[Math.min(stage, SERVICE_STATUSES.length - 1)] ?? SERVICE_STATUSES[0]!;
  const progress = (stage / (SERVICE_STATUSES.length - 1)) * 100;

  const whatsapp = whatsappLink("Hi Motor Wallah, I want to track my vehicle service.");

  return (
    <div id="top" className="mw-sell mw-trk min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        {/* ---------------- Hero ---------------- */}
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Service Tracking · Motor Wallah marketplace
            </p>
            <h1 className="mw-sell-hero-title">
              Track Your <em>Service</em>
            </h1>
            <p className="mw-sell-hero-text">
              Enter the Tracking ID from your booking confirmation and the mobile number you used —
              see exactly where your vehicle is: pending, picked up, in service, ready or delivered.
            </p>
            <div className="mw-sell-hero-actions">
              <a
                className="mw-sell-ghost-btn"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> WhatsApp Us
              </a>
              <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                <Phone size={14} /> Call {PHONE_DISPLAY}
              </a>
            </div>
          </div>
        </section>

        {/* ---------------- Track form ---------------- */}
        <section id="track-panel" className="mw-sell-form-section" aria-labelledby="track-title">
          <div className="home-container">
            <div className="mw-sell-form-head">
              <Link className="mw-sell-back" to="/services">
                <ArrowLeft size={14} /> Back to Service
              </Link>
              <span className="mw-sell-chip">
                <Radio size={16} aria-hidden="true" />
                <span>
                  Live Tracking <small>MW-SRV-#####</small>
                </span>
              </span>
            </div>

            <form className="mw-sell-form mw-trk-form" onSubmit={onSubmit}>
              <h2 id="track-title" className="mw-sell-form-title">
                Track <span>your booking</span>
              </h2>
              <p className="mw-sell-form-sub">
                Use the Tracking ID shown on your booking success screen. Fields marked * are
                required.
              </p>

              <div className="mw-sell-fields">
                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">Tracking ID *</span>
                  <input
                    className="mw-sell-input"
                    type="text"
                    name="trackingId"
                    required
                    maxLength={12}
                    pattern="MW-SRV-[0-9]{5}"
                    placeholder="MW-SRV-12345"
                    value={trackingId}
                    onChange={(event) => setTrackingId(event.target.value.toUpperCase())}
                    data-testid="track-id-input"
                  />
                </label>
                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">Mobile Number *</span>
                  <input
                    className="mw-sell-input"
                    type="tel"
                    name="mobile"
                    required
                    maxLength={15}
                    pattern="[0-9+ ]{10,15}"
                    placeholder="10-digit mobile"
                    data-testid="track-mobile-input"
                  />
                </label>
              </div>

              {error && (
                <p className="mw-sell-error" role="alert" data-testid="track-error">
                  {error}
                </p>
              )}

              <div className="mw-sell-form-foot">
                <button type="submit" className="mw-sell-submit">
                  Track Service
                </button>
                <p className="mw-sell-form-note">
                  Statuses are simulated for this preview — connect your workshop system later to
                  make them fully live. Nothing here is visible to anyone else.
                </p>
              </div>
            </form>
            {linkFlash ? (
              <p className="mw-trk-mock" role="status" data-testid="track-link-flash">
                <CheckCircle2 size={13} aria-hidden="true" /> {linkFlash}
              </p>
            ) : null}
          </div>
        </section>

        {/* ---------------- Progress result ---------------- */}
        {result && (
          <section
            id="track-result"
            ref={resultRef}
            className="mw-sell-form-section"
            aria-labelledby="track-result-title"
          >
            <div className="home-container">
              <div className="mw-trk-result">
                <div className="mw-trk-head">
                  <div>
                    <p className="mw-trk-kicker">Tracking ID</p>
                    <h2 id="track-result-title" className="mw-trk-id">
                      {result.trackingId}
                    </h2>
                  </div>
                  <span className="mw-trk-status-pill" data-stage={current.key}>
                    {current.label}
                  </span>
                </div>

                <p className="mw-trk-current" data-testid="track-current">
                  Current status: <strong>{current.label}</strong> — {current.text}
                </p>

                {result.source === "mock" && (
                  <p className="mw-trk-mock">
                    <MapPin size={13} aria-hidden="true" /> This device has no matching booking, so
                    the standard service stages are shown.
                  </p>
                )}

                <div
                  className="mw-trk-bar"
                  role="progressbar"
                  aria-valuemin={1}
                  aria-valuemax={SERVICE_STATUSES.length}
                  aria-valuenow={stage + 1}
                  aria-label="Service progress"
                >
                  <span className="mw-trk-bar-fill" style={{ width: `${progress}%` }} />
                </div>

                <ol className="mw-trk-stages" data-testid="track-stages">
                  {SERVICE_STATUSES.map((status, index) => (
                    <li
                      key={status.key}
                      className="mw-trk-stage"
                      data-state={index < stage ? "done" : index === stage ? "current" : "next"}
                    >
                      <span className="mw-trk-dot" aria-hidden="true">
                        {index < stage ? <CheckCircle2 size={15} /> : index + 1}
                      </span>
                      <span className="mw-trk-label">{status.label}</span>
                      <span className="mw-trk-text">{status.text}</span>
                    </li>
                  ))}
                </ol>

                {result.booking && (
                  <div className="mw-trk-booking">
                    <span>{result.booking.category}</span>
                    <span>{result.booking.serviceType}</span>
                    <span>{result.booking.vehicle}</span>
                    <span>{result.booking.slot}</span>
                  </div>
                )}

                {enquiry ? (
                  <CustomerEnquiryCard
                    enquiry={enquiry}
                    onChanged={() =>
                      setEnquiry(result ? findEnquiryByTracking(result.trackingId) : null)
                    }
                  />
                ) : null}

                <div className="mw-trk-actions">
                  <Link className="mw-sell-ghost-btn" to="/services">
                    Book Another Service
                  </Link>
                  <a
                    className="mw-sell-ghost-btn"
                    href={whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                  <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                    <Phone size={14} /> Call {PHONE_DISPLAY}
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}

function CustomerEnquiryCard({
  enquiry,
  onChanged,
}: {
  enquiry: WorkshopEnquiry;
  onChanged: () => void;
}) {
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [previewCheckout, setPreviewCheckout] = useState<"advance" | "balance" | null>(null);
  const [reporting, setReporting] = useState(false);
  const [inspected, setInspected] = useState(false);
  const [sharingOtp, setSharingOtp] = useState(false);
  const [discountMode, setDiscountMode] = useState<"percent" | "fixed">("percent");
  const [discountValue, setDiscountValue] = useState("");
  const [discountNote, setDiscountNote] = useState("");
  const [dispute, setDispute] = useState<WorkshopDispute | null>(() =>
    findDisputeForEnquiry(enquiry.id),
  );

  // Part 4 — live pickup map: tick every 3 s so the pickup person moves.
  const [liveNow, setLiveNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setLiveNow(Date.now()), 3000);
    return () => window.clearInterval(timer);
  }, []);
  const arrivedNotified = useRef<string | null>(enquiry.pickupAssignment?.arrivedAt ?? null);
  const arrivedAt = enquiry.pickupAssignment?.arrivedAt ?? null;
  useEffect(() => {
    if (!arrivedAt) {
      arrivedNotified.current = null;
      return;
    }
    if (arrivedNotified.current === arrivedAt) return;
    arrivedNotified.current = arrivedAt;
    setFlash(PICKUP_ARRIVED_NOTICE);
    try {
      if (typeof Notification !== "undefined") {
        if (Notification.permission === "granted") {
          new Notification(PICKUP_ARRIVED_NOTICE, {
            body: "Your pickup person has reached your location.",
            tag: `mw-pickup-${enquiry.id}`,
          });
        } else if (Notification.permission === "default") {
          void Notification.requestPermission();
        }
      }
    } catch {
      // Notification can fail silently in preview frames; the banner still shows.
    }
  }, [arrivedAt, enquiry.id]);
  const pickupLive = enquiry.pickupAssignment
    ? pickupLiveState(enquiry, liveNow)
    : null;
  const department =
    WORKSHOP_DEPARTMENTS.find((item) => item.id === enquiry.department)?.label ?? "Workshop";
  const totals = estimateTotals(enquiry);
  const sent = Boolean(enquiry.checklist.sentAt);
  const lockedAmount = enquiry.approval.lockedTotal ?? totals.total;
  const split = paymentSplit(lockedAmount);
  const bill = finalBill(enquiry);
  const balanceDue = enquiryBalanceDue(enquiry);
  const assignedPhone =
    enquiry.assignment?.mode === "pickup" ? enquiry.assignment.employeeMobile : null;
  const workshopPhone = enquiry.workshopMobile ?? enquiry.assignment?.employeeMobile ?? null;
  const pickupState = pickupPenaltyState(enquiry);
  const canCancelOrChange = enquiry.status === "New" || enquiry.status === "Accepted";
  const trackingStatus = enquiry.tracking?.status ?? null;
  const trackingVisible =
    Boolean(enquiry.partnerId) &&
    enquiry.status !== "New" &&
    enquiry.status !== "Cancelled" &&
    enquiry.status !== "Rejected";
  const customerOrigin = encodeURIComponent(
    enquiry.location ||
      [enquiry.pincode, enquiry.city].filter(Boolean).join(" ") ||
      "Customer location",
  );
  const workshopDestination = encodeURIComponent(
    [enquiry.workshopName, enquiry.location].filter(Boolean).join(" · "),
  );
  const workshopChat = workshopPhone
    ? `https://wa.me/91${workshopPhone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(
        `Hello ${enquiry.workshopName ?? "workshop"}, regarding my ${enquiry.serviceType} for ${enquiry.vehicleNumber} (${enquiry.trackingId}).`,
      )}`
    : null;
  const setTracking = (next: "Customer Coming" | "Workshop Picking Up") => {
    applyResult(
      setEnquiryTrackingStatus({
        enquiryId: enquiry.id,
        status: next,
        by: "customer",
        mobile: enquiry.mobile,
      }),
      `Live tracking updated: ${next}.`,
    );
  };

  const applyResult = (result: { ok: true } | { ok: false; error: string }, message: string) => {
    if (!result.ok) {
      setError(result.error);
      setFlash(null);
      return;
    }
    onChanged();
    setError(null);
    setFlash(message);
  };

  const approve = async () =>
    applyResult(
      await approveEnquiryEstimate(enquiry.id, enquiry.mobile),
      "Approved. Your OTP is ready to share with the workshop.",
    );

  const reject = () =>
    applyResult(
      rejectEnquiryEstimate(enquiry.id, enquiry.mobile),
      "Estimate rejected. The workshop has been informed.",
    );

  const decideExtra = (partId: string, decision: "approve" | "reject") =>
    applyResult(
      respondExtraPart(enquiry.id, enquiry.mobile, partId, decision),
      decision === "approve"
        ? "Extra part approved. It is added to your final 20% bill. No payment now."
        : "Extra part rejected. The workshop has been informed.",
    );

  const askDiscount = () =>
    applyResult(
      requestLabourDiscount(enquiry.id, enquiry.mobile, {
        mode: discountMode,
        value: Number(discountValue),
        note: discountNote,
      }),
      "Discount request sent. The workshop will accept or reject it.",
    );

  const pay = async (kind: "advance" | "balance" = "advance") => {
    setError(null);
    setFlash(null);
    setPaying(true);
    const amount = kind === "advance" ? split.advance : balanceDue;
    const payment = await payPrepaid({
      amount,
      receipt: `${enquiry.trackingId}-${kind}`,
      description:
        kind === "advance"
          ? `80% advance · ${enquiry.vehicleNumber}`
          : `20% final payment · ${enquiry.vehicleNumber}`,
      customer: {
        name: enquiry.customerName,
        mobile: enquiry.mobile,
        city: enquiry.location,
      },
      notes: { enquiryId: enquiry.id, trackingId: enquiry.trackingId, part: kind },
      enquiryId: enquiry.id,
      enquiryKind: kind,
    });
    setPaying(false);

    if (payment.status === "cancelled") {
      setError("Payment cancelled — nothing was charged. You can retry when ready.");
      return;
    }
    if (payment.status === "unavailable") {
      // The dev preview has no Razorpay secret. Keep the real gateway as the
      // first choice, and offer a no-money preview checkout only while running
      // the Vite development server. A production build never shows this.
      if (import.meta.env.DEV && /not switched on/i.test(payment.message)) {
        setPreviewCheckout(kind);
        setError(null);
        return;
      }
      setError(payment.message);
      return;
    }

    const saved = confirmEnquiryPayment(
      enquiry.id,
      enquiry.mobile,
      {
        orderId: payment.orderId,
        paymentId: payment.paymentId,
        amount: payment.amount,
      },
      kind,
    );
    if (!saved.ok) {
      setError(`${saved.error} Razorpay payment ID: ${payment.paymentId}`);
      return;
    }
    onChanged();
    setFlash(
      kind === "advance"
        ? "80% advance paid. The workshop has started the job."
        : "Final 20% paid. The job is complete — please rate the workshop below.",
    );
  };

  const completePreviewPayment = (kind: "advance" | "balance") => {
    const stamp = Date.now();
    const saved = confirmEnquiryPayment(
      enquiry.id,
      enquiry.mobile,
      {
        orderId: `order_preview_${stamp}`,
        paymentId: `pay_preview_${stamp}`,
        amount: kind === "advance" ? split.advance : balanceDue,
        provider: "Preview",
      },
      kind,
    );
    if (!saved.ok) {
      setError(saved.error);
      return;
    }
    setPreviewCheckout(null);
    onChanged();
    setFlash(
      kind === "advance"
        ? "Preview advance paid. The workshop has started the job."
        : "Preview final payment done. Please rate the workshop below.",
    );
  };

  const shareOtp = async () => {
    setSharingOtp(true);
    const result = await shareFinalOtp(enquiry.id, enquiry.mobile);
    setSharingOtp(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    applyResult(result, "Final OTP ready. Share it with the workshop after your inspection.");
  };

  const report = () => {
    setReporting(true);
    const result = reportWorkshop(enquiry.id, enquiry.mobile);
    setReporting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDispute(result.dispute);
    setError(null);
    setFlash(`Dispute ${result.dispute.id} raised with the Motor Wallah admin team.`);
  };

  return (
    <section className="mw-trk-workshop" data-testid="track-enquiry">
      {flash ? (
        <p className="mw-trk-flash" role="status" data-testid="track-flash">
          <CheckCircle2 size={14} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-trk-error" role="alert" data-testid="track-action-error">
          <AlertTriangle size={14} /> {error}
        </p>
      ) : null}

      <div className="mw-trk-workshop-head">
        <div>
          <p className="mw-trk-kicker">Workshop update · {enquiry.id}</p>
          <h3>
            {department} · {enquiry.vehicleNumber}
          </h3>
        </div>
        <span className="mw-trk-workshop-status" data-enquiry-status={enquiry.status}>
          {CUSTOMER_STATUS_LABEL[enquiry.status]}
        </span>
      </div>

      <p className="mw-trk-workshop-copy">
        {enquiry.status === "New"
          ? enquiry.routing?.exhausted
            ? "No workshop available. Try again or change city."
            : enquiry.routing && enquiry.routing.offeredTo.length > 0
              ? `Enquiry sent to ${enquiry.routing.offeredTo.length} matching workshop${
                  enquiry.routing.offeredTo.length === 1 ? "" : "s"
                } nearby. First workshop to accept within 15 minutes gets the job.${
                  enquiry.matchNote ? ` ${enquiry.matchNote}` : ""
                }`
              : "Your enquiry is waiting for a workshop to accept it. Keep this Tracking ID handy."
          : enquiry.status === "Accepted"
            ? enquiry.assignment?.mode === "pickup"
              ? `${enquiry.workshopName ?? "The workshop"} accepted the job and assigned a pickup.`
              : `${enquiry.workshopName ?? "The workshop"} accepted the job and has asked you to visit.`
            : enquiry.status === "Vehicle Received"
              ? "Your vehicle is at the workshop. The team is preparing the repair checklist and estimate."
              : enquiry.status === "Estimate Sent"
                ? "The workshop has sent your final estimate. Review the line items and approve it to continue."
                : enquiry.status === "Approved"
                  ? "You approved the estimate. Share your OTP with the workshop so they can lock the amount."
                  : enquiry.status === "Estimate Locked"
                    ? "The workshop verified your OTP. Your amount is locked — pay securely online to start the service."
                    : enquiry.status === "Paid"
                      ? "Payment received. Your vehicle is now received for service at the workshop."
                      : enquiry.status === "Ready for Delivery"
                        ? VEHICLE_READY_NOTICE
                        : enquiry.status === "Delivered"
                          ? "Your vehicle has been delivered. The workshop has completed this job."
                          : enquiry.status === "Rejected"
                            ? "You rejected this estimate. The workshop cannot start the repair."
                            : enquiry.status === "Completed"
                              ? "The workshop has completed this job."
                              : "This enquiry was cancelled."}
      </p>

      {pickupState.active && pickupState.notice ? (
        <div
          className={`mw-trk-pickup-notice is-${pickupState.phase ?? "ready"}`}
          role="status"
          data-testid="track-pickup-notice"
          data-phase={pickupState.phase ?? "ready"}
        >
          <BellRing size={18} />
          <div>
            <strong>
              {pickupState.phase === "penalty" ? "Late pickup penalty" : "Vehicle ready for pickup"}
            </strong>
            <p data-testid="track-pickup-notice-text">{pickupState.notice}</p>
            {pickupState.phase === "penalty" ? (
              <small data-testid="track-pickup-penalty">
                Penalty now: {rupees(pickupState.penaltyAmount)} ({pickupState.penaltyDays} day
                {pickupState.penaltyDays === 1 ? "" : "s"} × {rupees(pickupState.penaltyPerDay)})
                {pickupState.waived ? " · waived by Admin" : " · added to your final bill"}
              </small>
            ) : null}
          </div>
        </div>
      ) : null}

      {pickupLive && enquiry.pickupAssignment ? (
        <div className="mw-trk-pickup-live" data-testid="track-pickup-live">
          <div className="mw-trk-live-head">
            <span>
              <Truck size={15} /> Pickup Live Tracking
            </span>
            <strong data-testid="track-pickup-eta">
              {pickupLive.arrived
                ? PICKUP_ARRIVED_NOTICE
                : `Workshop aa raha hai — ${formatKm(pickupLive.remainingKm)} door.`}
            </strong>
          </div>
          {pickupLive.arrived ? (
            <p className="mw-trk-pickup-arrived" role="status" data-testid="track-pickup-arrived">
              <BellRing size={15} /> {PICKUP_ARRIVED_NOTICE}
            </p>
          ) : (
            <p className="mw-trk-pickup-who" data-testid="track-pickup-who">
              {enquiry.pickupAssignment.mode === "self"
                ? "Workshop owner"
                : (enquiry.pickupAssignment.employeeName ?? "Workshop employee")}{" "}
              is on the way to your pickup location. ETA about {pickupLive.etaMinutes} min.
            </p>
          )}
          <PickupTrackingMap
            pickup={{ lat: pickupLive.lat, lng: pickupLive.lng }}
            customer={{ lat: pickupLive.customerLat, lng: pickupLive.customerLng }}
            pickupName={
              enquiry.pickupAssignment.mode === "self"
                ? (enquiry.workshopName ?? "Workshop owner")
                : (enquiry.pickupAssignment.employeeName ?? "Pickup person")
            }
            arrived={pickupLive.arrived}
          />
        </div>
      ) : null}

      {trackingVisible ? (
        <div className="mw-trk-live" data-testid="track-live-tracking">
          <div className="mw-trk-live-head">
            <span>
              <Navigation size={15} /> Live Tracking
            </span>
            <strong data-testid="track-tracking-status">
              {trackingStatus ?? "Workshop accepted your job"}
            </strong>
          </div>
          <div className="mw-trk-live-actions">
            <a
              href={`https://www.google.com/maps/dir/?api=1&origin=${customerOrigin}&destination=${workshopDestination}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mw-trk-call"
              data-testid="track-tracking-directions"
            >
              <Navigation size={14} /> Directions (customer → workshop)
            </a>
            <button
              type="button"
              className={`mw-trk-call ${trackingStatus === "Customer Coming" ? "is-active" : ""}`}
              onClick={() => setTracking("Customer Coming")}
              data-testid="track-customer-coming"
            >
              Customer Coming
            </button>
            <button
              type="button"
              className={`mw-trk-call ${trackingStatus === "Workshop Picking Up" ? "is-active" : ""}`}
              onClick={() => setTracking("Workshop Picking Up")}
              data-testid="track-workshop-picking-up"
            >
              Workshop Picking Up
            </button>
            {workshopPhone ? (
              <a href={`tel:${workshopPhone}`} className="mw-trk-call" data-testid="track-live-call">
                <Phone size={14} /> Call
              </a>
            ) : null}
            {workshopChat ? (
              <a
                href={workshopChat}
                target="_blank"
                rel="noopener noreferrer"
                className="mw-trk-call"
                data-testid="track-live-chat"
              >
                <MessageCircle size={14} /> Chat
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {canCancelOrChange ? (
        <div className="mw-trk-enquiry-actions" data-testid="track-enquiry-actions">
          <button
            type="button"
            className="mw-trk-reject-btn"
            onClick={() =>
              applyResult(
                cancelEnquiryByCustomer(enquiry.id, enquiry.mobile),
                "Enquiry cancelled. No workshop will be assigned.",
              )
            }
            data-testid="track-cancel-enquiry"
          >
            <XCircle size={14} /> Cancel Enquiry
          </button>
          <button
            type="button"
            className="mw-trk-call"
            onClick={() =>
              applyResult(
                changeEnquiryWorkshop(enquiry.id, enquiry.mobile),
                enquiry.status === "Accepted"
                  ? "Workshop changed. Your enquiry was re-sent to other matching workshops."
                  : "Enquiry re-sent to the next set of matching workshops.",
              )
            }
            data-testid="track-change-workshop"
          >
            Change Workshop
          </button>
        </div>
      ) : null}

      <div className="mw-trk-workshop-grid">
        <div>
          <span>Service</span>
          <strong>{enquiry.serviceType}</strong>
        </div>
        <div>
          <span>Vehicle</span>
          <strong>
            {enquiry.vehicle} · {enquiry.vehicleNumber}
          </strong>
        </div>
        <div>
          <span>Preferred slot</span>
          <strong>
            {dateOnlyLabel(enquiry.preferredDate)} · {enquiry.preferredTime}
          </strong>
        </div>
        <div>
          <span>Workshop</span>
          <strong>{enquiry.workshopName ?? "Awaiting acceptance"}</strong>
        </div>
      </div>

      {enquiry.assignment ? (
        <div className="mw-trk-assignment" data-testid="track-assignment">
          {enquiry.assignment.mode === "pickup" ? <Truck size={17} /> : <MapPin size={17} />}
          <div>
            <strong>
              {enquiry.assignment.mode === "pickup"
                ? `Pickup by ${enquiry.assignment.employeeName ?? "workshop employee"}`
                : "Visit the workshop"}
            </strong>
            <span>
              {enquiry.assignment.mode === "pickup"
                ? `${enquiry.assignment.employeeMobile ?? ""} · ${enquiry.location}`
                : `${enquiry.workshopName ?? "Workshop"} · ${enquiry.location}`}
            </span>
            {enquiry.assignment.note ? <small>{enquiry.assignment.note}</small> : null}
          </div>
          {assignedPhone ? (
            <a href={`tel:${assignedPhone}`} className="mw-trk-call" data-testid="track-call">
              <Phone size={14} /> Call
            </a>
          ) : workshopPhone ? (
            <a href={`tel:${workshopPhone}`} className="mw-trk-call" data-testid="track-call">
              <Phone size={14} /> Call workshop
            </a>
          ) : null}
        </div>
      ) : null}

      {enquiry.status === "Accepted" && enquiry.handover.otpSentAt ? (
        <div className="mw-trk-otp" data-testid="track-handover-otp">
          <span className="mw-trk-demo-kicker">Handover OTP</span>
          <p>
            {enquiry.workshopName ?? "The workshop"} is taking your vehicle. Share this 4-digit
            OTP with the workshop. They enter it to lock the vehicle, then you pay the 80%
            advance.
          </p>
          <strong className="mw-trk-otp-code" data-testid="track-handover-otp-code">
            {enquiry.handover.otpCode === OTP_SENT_MARKER
              ? "Sent by SMS"
              : enquiry.handover.otpCode}
          </strong>
          <small>This code is generated on the server and expires in 30 minutes.</small>
        </div>
      ) : null}

      {sent ? (
        <div className="mw-trk-estimate" data-testid="track-estimate">
          <div className="mw-trk-estimate-head">
            <span>
              <ClipboardCheck size={15} /> Final estimate
            </span>
            <strong>{rupees(totals.total)}</strong>
          </div>

          {enquiry.checklist.repairItems.length > 0 ? (
            <>
              <p className="mw-trk-estimate-label">Repair / labour</p>
              <ul>
                {enquiry.checklist.repairItems.map((item) => (
                  <li key={item.id}>
                    <span>
                      {item.name} <small>×{item.qty}</small>
                    </span>
                    <span>{rupees(lineTotal(item))}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {[...enquiry.checklist.repairItems, ...enquiry.checklist.replaceItems].some(
            (item) => item.repair,
          ) ? (
            <div className="mw-trk-repairs" data-testid="track-repairs">
              <p className="mw-trk-estimate-label">Repaired parts</p>
              {[...enquiry.checklist.repairItems, ...enquiry.checklist.replaceItems]
                .filter((item) => item.repair)
                .map((item) => {
                  const repair = item.repair!;
                  return (
                    <article
                      key={item.id}
                      className="mw-trk-repair"
                      data-testid={`track-repair-${item.id}`}
                    >
                      <div className="mw-trk-repair-head">
                        <strong>{item.name}</strong>
                        <span className="mw-trk-repair-chip">Repaired</span>
                      </div>
                      {repair.beforePhoto || repair.afterPhoto || repair.video ? (
                        <div className="mw-trk-repair-media">
                          {repair.beforePhoto ? (
                            <figure>
                              <img
                                src={repair.beforePhoto}
                                alt={`Before repair · ${item.name}`}
                                loading="lazy"
                              />
                              <figcaption>Before</figcaption>
                            </figure>
                          ) : null}
                          {repair.afterPhoto ? (
                            <figure>
                              <img
                                src={repair.afterPhoto}
                                alt={`After repair · ${item.name}`}
                                loading="lazy"
                              />
                              <figcaption>After</figcaption>
                            </figure>
                          ) : null}
                          {repair.video ? (
                            <figure>
                              <video src={repair.video} controls muted playsInline />
                              <figcaption>{repair.videoName || "Repair video"}</figcaption>
                            </figure>
                          ) : null}
                        </div>
                      ) : null}
                      <p
                        className="mw-trk-repair-price"
                        data-testid={`track-repair-cost-${item.id}`}
                      >
                        Repair Cost: {rupees(lineTotal(item))} (Labour: {rupees(repair.labour)} +
                        Material: {rupees(repair.material)})
                      </p>
                    </article>
                  );
                })}
            </div>
          ) : null}

          {[...enquiry.checklist.repairItems, ...enquiry.checklist.replaceItems].some(
            (item) => item.replacement,
          ) ? (
            <div className="mw-trk-replacements" data-testid="track-replacements">
              <p className="mw-trk-estimate-label">Replacement proof</p>
              {[...enquiry.checklist.repairItems, ...enquiry.checklist.replaceItems]
                .filter((item) => item.replacement)
                .map((item) => {
                  const proof = item.replacement!;
                  return (
                    <article
                      key={item.id}
                      className="mw-trk-replacement"
                      data-testid={`track-replaced-${item.id}`}
                    >
                      <div className="mw-trk-replacement-head">
                        <strong>{item.name}</strong>
                        <span
                          className={`mw-trk-replacement-chip is-${proof.type.toLowerCase()}`}
                          data-testid={`track-replaced-badge-${item.id}`}
                        >
                          {proof.type} Part
                        </span>
                      </div>
                      <div className="mw-trk-replacement-media">
                        <figure>
                          <img
                            src={proof.beforePhoto}
                            alt={`Before removal · ${item.name}`}
                            loading="lazy"
                          />
                          <figcaption>Before / Removed</figcaption>
                        </figure>
                        <figure>
                          <img
                            src={proof.afterPhoto}
                            alt={`After installation · ${item.name}`}
                            loading="lazy"
                          />
                          <figcaption>After / Installed</figcaption>
                        </figure>
                      </div>
                      {proof.note ? <p className="mw-trk-replacement-note">{proof.note}</p> : null}
                    </article>
                  );
                })}
            </div>
          ) : null}

          {enquiry.checklist.replaceItems.length > 0 ? (
            <>
              <p className="mw-trk-estimate-label">MW Auto Parts replacements</p>
              <ul>
                {enquiry.checklist.replaceItems.map((item) => (
                  <li key={item.id}>
                    <span>
                      {item.name} <small>×{item.qty}</small>
                    </span>
                    <span>{rupees(lineTotal(item))}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <dl className="mw-trk-estimate-total">
            <div>
              <dt>Labour</dt>
              <dd>{rupees(totals.labour)}</dd>
            </div>
            <div>
              <dt>Parts &amp; repair material</dt>
              <dd>{rupees(totals.parts)}</dd>
            </div>
            {totals.material > 0 ? (
              <div>
                <dt>Repair material used</dt>
                <dd>{rupees(totals.material)}</dd>
              </div>
            ) : null}
            <div className="is-discount">
              <dt>Labour discount</dt>
              <dd>− {rupees(totals.discount)}</dd>
            </div>
            <div className="is-total">
              <dt>Total payable</dt>
              <dd>{rupees(totals.total)}</dd>
            </div>
          </dl>

          {enquiry.extraParts.length > 0 ? (
            <div className="mw-trk-extra-list" data-testid="track-extra-parts">
              <p className="mw-trk-estimate-label">Extra parts requested by the workshop</p>
              {enquiry.extraParts.map((part) => (
                <article
                  key={part.id}
                  className="mw-trk-extra"
                  data-status={part.status}
                  data-testid={`track-extra-${part.id}`}
                >
                  <div className="mw-trk-extra-head">
                    <strong>{part.name}</strong>
                    <span className={`mw-trk-extra-chip is-${part.status.toLowerCase()}`}>
                      {part.status}
                    </span>
                  </div>
                  <p>
                    Parts {rupees(part.cost)} · Labour {rupees(part.labour)} · Total{" "}
                    {rupees(part.cost + part.labour)}
                  </p>
                  <p className="mw-trk-extra-reason">{part.reason}</p>
                  {part.explanation ? (
                    <p className="mw-trk-extra-why">Workshop says: {part.explanation}</p>
                  ) : null}
                  {part.status === "Pending" ? (
                    <div className="mw-trk-extra-actions">
                      <button
                        type="button"
                        className="mw-trk-approve-btn"
                        onClick={() => decideExtra(part.id, "approve")}
                        data-testid={`track-extra-approve-${part.id}`}
                      >
                        <CheckCircle2 size={14} /> Approve
                      </button>
                      <button
                        type="button"
                        className="mw-trk-reject-btn"
                        onClick={() => decideExtra(part.id, "reject")}
                        data-testid={`track-extra-reject-${part.id}`}
                      >
                        <XCircle size={14} /> Reject
                      </button>
                    </div>
                  ) : part.status === "Approved" ? (
                    <small>Added to your final 20% bill. Nothing is charged now.</small>
                  ) : (
                    <small>Rejected. The workshop can ask again with an explanation.</small>
                  )}
                </article>
              ))}
            </div>
          ) : null}

          {bill.replaced.length > 0 ? (
            <ul className="mw-trk-bill-replaced" data-testid="track-bill-replaced">
              <li className="mw-trk-estimate-label">Final bill · replaced parts</li>
              {bill.replaced.map((part) => (
                <li key={part.id}>
                  <span>
                    {part.name} <small>×{part.qty}</small>{" "}
                    <span className={`mw-trk-replacement-chip is-${part.type.toLowerCase()}`}>
                      {part.type} Part
                    </span>
                  </span>
                  <span>{rupees(part.total)}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {enquiry.extraParts.some((part) => part.status === "Approved") ||
          enquiry.discountRequest?.status === "Accepted" ? (
            <dl className="mw-trk-estimate-total mw-trk-final-bill" data-testid="track-final-bill">
              <div>
                <dt>Original labour</dt>
                <dd>{rupees(bill.originalLabour)}</dd>
              </div>
              <div className="is-discount">
                <dt>Labour discount</dt>
                <dd>− {rupees(bill.discount)}</dd>
              </div>
              <div className="is-total">
                <dt>New labour total</dt>
                <dd data-testid="track-new-labour">{rupees(bill.newLabour)}</dd>
              </div>
              <div>
                <dt>Parts (unchanged)</dt>
                <dd>{rupees(bill.parts + bill.extraPartsCost)}</dd>
              </div>
              <div className="is-total">
                <dt>Final bill total</dt>
                <dd data-testid="track-final-total">{rupees(bill.total)}</dd>
              </div>
              <div>
                <dt>80% advance paid</dt>
                <dd>{rupees(enquiry.payment.advanceAmount ?? 0)}</dd>
              </div>
              <div className="is-total">
                <dt>Balance in final bill</dt>
                <dd>{rupees(balanceDue)}</dd>
              </div>
            </dl>
          ) : null}

          {enquiry.payment.status === "Paid" &&
          (enquiry.status === "Ready for Delivery" ||
            enquiry.status === "Delivered" ||
            enquiry.status === "Completed") ? (
            <dl
              className="mw-trk-estimate-total mw-trk-final-bill"
              data-testid="track-final-breakdown"
            >
              <div>
                <dt>Parts</dt>
                <dd data-testid="track-bill-parts">{rupees(bill.summary.parts)}</dd>
              </div>
              <div>
                <dt>Labour</dt>
                <dd data-testid="track-bill-labour">{rupees(bill.summary.labour)}</dd>
              </div>
              <div className="is-discount">
                <dt>Discounts</dt>
                <dd data-testid="track-bill-discount">− {rupees(bill.summary.discount)}</dd>
              </div>
              {bill.summary.pickupPenalty > 0 ? (
                <div>
                  <dt>Late pickup penalty</dt>
                  <dd data-testid="track-bill-penalty">{rupees(bill.summary.pickupPenalty)}</dd>
                </div>
              ) : null}
              <div className="is-total">
                <dt>Total</dt>
                <dd data-testid="track-bill-total">{rupees(bill.summary.total)}</dd>
              </div>
              <div>
                <dt>80% advance paid</dt>
                <dd>{rupees(enquiry.payment.advanceAmount ?? 0)}</dd>
              </div>
              <div className="is-total">
                <dt>20% balance {enquiry.payment.balanceStatus === "Paid" ? "paid" : "due"}</dt>
                <dd data-testid="track-bill-balance">{rupees(balanceDue)}</dd>
              </div>
            </dl>
          ) : null}

          {sent &&
          enquiry.payment.balanceStatus !== "Paid" &&
          enquiry.status !== "Rejected" &&
          enquiry.status !== "Cancelled" ? (
            <div className="mw-trk-discount" data-testid="track-discount">
              <p className="mw-trk-estimate-label">
                <Percent size={13} /> Labour-only discount
              </p>
              {enquiry.discountRequest ? (
                <p data-testid="track-discount-status">
                  {enquiry.discountRequest.mode === "percent"
                    ? `${enquiry.discountRequest.value}% off labour`
                    : `${rupees(enquiry.discountRequest.value)} off labour`}{" "}
                  · {rupees(enquiry.discountRequest.amount)} ·{" "}
                  {enquiry.discountRequest.status === "Pending"
                    ? "waiting for the workshop"
                    : enquiry.discountRequest.status === "Accepted"
                      ? "accepted on labour only"
                      : "rejected by the workshop"}
                </p>
              ) : null}
              {!enquiry.discountRequest || enquiry.discountRequest.status === "Rejected" ? (
                <div className="mw-trk-discount-form">
                  <select
                    value={discountMode}
                    onChange={(event) =>
                      setDiscountMode(event.target.value as "percent" | "fixed")
                    }
                    aria-label="Discount type"
                    data-testid="track-discount-mode"
                  >
                    <option value="percent">Percentage %</option>
                    <option value="fixed">Fixed ₹</option>
                  </select>
                  <input
                    value={discountValue}
                    onChange={(event) => setDiscountValue(event.target.value)}
                    inputMode="decimal"
                    placeholder={discountMode === "percent" ? "e.g. 10" : "e.g. 500"}
                    aria-label="Discount value"
                    data-testid="track-discount-value"
                  />
                  <input
                    value={discountNote}
                    onChange={(event) => setDiscountNote(event.target.value)}
                    maxLength={300}
                    placeholder="Reason (optional)"
                    aria-label="Discount reason"
                    data-testid="track-discount-note"
                  />
                  <button
                    type="button"
                    className="mw-trk-approve-btn"
                    onClick={askDiscount}
                    data-testid="track-discount-send"
                  >
                    <Percent size={14} /> Request discount
                  </button>
                </div>
              ) : null}
              <small>The discount applies to labour only. The parts cost never changes.</small>
            </div>
          ) : null}

          {enquiry.checklist.notes ? (
            <p className="mw-trk-estimate-note">{enquiry.checklist.notes}</p>
          ) : null}

          {enquiry.status === "Estimate Sent" ? (
            <div className="mw-trk-approval" data-testid="track-approval">
              <div className="mw-trk-approval-head">
                <span>Approve this estimate</span>
                <strong>{rupees(totals.total)}</strong>
              </div>
              <p>
                Approve to receive an OTP on your mobile. Share that OTP with the workshop to lock
                the amount before paying.
              </p>
              <div className="mw-trk-approval-actions">
                <button
                  type="button"
                  className="mw-trk-approve-btn"
                  onClick={approve}
                  data-testid="track-approve"
                >
                  <CheckCircle2 size={15} /> Approve &amp; Proceed
                </button>
                <button
                  type="button"
                  className="mw-trk-reject-btn"
                  onClick={reject}
                  data-testid="track-reject"
                >
                  <XCircle size={15} /> Reject
                </button>
              </div>
            </div>
          ) : null}

          {enquiry.status === "Approved" ? (
            <div className="mw-trk-otp" data-testid="track-otp">
              <span className="mw-trk-demo-kicker">Approval OTP sent</span>
              <p>
                Share this one-time password with {enquiry.workshopName ?? "the workshop"}. They
                will enter it in their portal to lock your estimate.
              </p>
              <strong className="mw-trk-otp-code" data-testid="track-otp-code">
                {enquiry.approval.otpCode === OTP_SENT_MARKER
                  ? "Sent by SMS"
                  : enquiry.approval.otpCode}
              </strong>
              <small>
                This code is generated on the server and expires in 30 minutes. It is the only
                code the workshop can verify.
              </small>
            </div>
          ) : null}

          {enquiry.status === "Estimate Locked" ? (
            <div className="mw-trk-payment" data-testid="track-payment">
              <div className="mw-trk-payment-head">
                <span>
                  <CreditCard size={15} /> Step 2 · 80% advance · Razorpay secure checkout
                </span>
                <strong>{rupees(split.advance)}</strong>
              </div>
              <dl className="mw-trk-split">
                <div>
                  <dt>Estimate total</dt>
                  <dd>{rupees(lockedAmount)}</dd>
                </div>
                <div>
                  <dt>Pay now (80%)</dt>
                  <dd>{rupees(split.advance)}</dd>
                </div>
                <div>
                  <dt>After completion (20%)</dt>
                  <dd>{rupees(split.balance)}</dd>
                </div>
              </dl>
              {enquiry.payment.advanceLink ? (
                <div className="mw-trk-payment-link" data-testid="track-advance-link">
                  <span>
                    <CreditCard size={14} /> 80% advance payment link ·{" "}
                    {enquiry.payment.advanceLink.provider === "Razorpay" ? "Razorpay" : "Preview"}
                  </span>
                  <strong>{rupees(enquiry.payment.advanceLink.amount)}</strong>
                  {enquiry.payment.advanceLink.provider === "Razorpay" ? (
                    <a
                      href={enquiry.payment.advanceLink.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mw-trk-pay-btn"
                      data-testid="track-advance-link-open"
                    >
                      Open Razorpay payment link
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="mw-trk-pay-btn"
                      onClick={() => setPreviewCheckout("advance")}
                      data-testid="track-advance-link-open"
                    >
                      Open preview payment link
                    </button>
                  )}
                  <small>
                    Generated automatically when you approved the estimate. It is 80% of{" "}
                    {rupees(lockedAmount)}.
                  </small>
                </div>
              ) : null}
              <p className="mw-trk-prepaid-notice">
                <ShieldCheck size={15} /> {PREPAID_ONLY_NOTICE}
              </p>
              <button
                type="button"
                className="mw-trk-pay-btn"
                onClick={() => void pay("advance")}
                disabled={paying}
                data-testid="track-pay"
              >
                {paying ? <Loader2 className="mw-spin" size={15} /> : <CreditCard size={15} />}
                {paying ? "Opening Razorpay…" : `Pay 80% · ${rupees(split.advance)} securely`}
              </button>
              <small>
                UPI, cards, net banking and wallets. The workshop starts the job only after this
                payment.
              </small>

              {previewCheckout === "advance" ? (
                <div className="mw-trk-preview-pay" data-testid="track-preview-checkout">
                  <div className="mw-trk-preview-head">
                    <span>Razorpay preview checkout</span>
                    <strong>{rupees(split.advance)}</strong>
                  </div>
                  <p className="mw-trk-preview-badge">
                    Preview mode — no real money is charged. Add RAZORPAY_KEY_SECRET to use live
                    Razorpay checkout.
                  </p>
                  <div className="mw-trk-pay-methods" aria-hidden="true">
                    <span>UPI</span>
                    <span>Card</span>
                    <span>Net banking</span>
                    <span>Wallet</span>
                  </div>
                  <button
                    type="button"
                    className="mw-trk-pay-btn"
                    onClick={() => completePreviewPayment("advance")}
                    data-testid="track-preview-pay"
                  >
                    <ShieldCheck size={15} /> Complete preview payment
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {enquiry.payment.status === "Paid" ? (
            <div className="mw-trk-paid" data-testid="track-paid">
              <BadgeCheck size={20} />
              <div>
                <strong>80% advance paid — job started</strong>
                <p>
                  {rupees(enquiry.payment.amount ?? split.advance)}{" "}
                  {enquiry.payment.provider === "Preview"
                    ? "paid in the preview checkout (no real money charged)."
                    : "paid online via Razorpay."}{" "}
                  The workshop has started the work. The last {rupees(balanceDue)} (20%) is paid
                  after the completion OTP.
                </p>
                <small>
                  Payment ID <b>{enquiry.payment.paymentId}</b>
                  {enquiry.payment.paidAt
                    ? ` · ${new Date(enquiry.payment.paidAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : ""}
                </small>
              </div>
            </div>
          ) : null}

          {enquiry.status === "Ready for Delivery" ? (
            <div className="mw-trk-ready" data-testid="track-ready">
              <div className="mw-trk-ready-head">
                <BellRing size={20} />
                <div>
                  <strong>Inspection &amp; final handover</strong>
                  <p>{VEHICLE_READY_NOTICE}</p>
                </div>
              </div>
              {enquiry.delivery.finalOtpSentAt ? (
                <div className="mw-trk-final-otp" data-testid="track-final-otp">
                  <KeyRound size={18} />
                  <div>
                    <span>Final handover OTP</span>
                    <strong data-testid="track-final-otp-code">
                      {enquiry.delivery.finalOtpCode === OTP_SENT_MARKER
                        ? "Sent by SMS"
                        : enquiry.delivery.finalOtpCode}
                    </strong>
                    <small>
                      Share this with the workshop after your inspection. They will verify it to
                      complete the delivery.
                    </small>
                  </div>
                </div>
              ) : (
                <div className="mw-trk-inspect">
                  <label>
                    <input
                      type="checkbox"
                      checked={inspected}
                      onChange={(event) => setInspected(event.target.checked)}
                      data-testid="track-inspected"
                    />
                    <span>I have inspected the vehicle and I am ready for handover.</span>
                  </label>
                  <button
                    type="button"
                    className="mw-trk-pay-btn"
                    disabled={!inspected || sharingOtp}
                    onClick={shareOtp}
                    data-testid="track-share-final-otp"
                  >
                    {sharingOtp ? (
                      <Loader2 className="mw-spin" size={15} />
                    ) : (
                      <KeyRound size={15} />
                    )}
                    {sharingOtp ? "Preparing OTP…" : "Share Final OTP"}
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {enquiry.status === "Delivered" || enquiry.status === "Completed" ? (
            <div className="mw-trk-delivered" data-testid="track-delivered">
              <PackageCheck size={22} />
              <div>
                <strong>Vehicle Delivered</strong>
                <p>
                  The workshop verified your completion OTP and handed over the vehicle.
                  {enquiry.payment.balanceStatus === "Paid"
                    ? " Your final 20% is paid and the job is complete."
                    : ` The last ${rupees(balanceDue)} (20%) is still due.`}
                </p>
                <small>
                  {enquiry.delivery.deliveredAt
                    ? `Delivered ${new Date(enquiry.delivery.deliveredAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : "Vehicle handover confirmed by the workshop."}
                </small>
              </div>
            </div>
          ) : null}

          {(enquiry.status === "Ready for Delivery" || enquiry.status === "Delivered") &&
          enquiry.payment.balanceStatus !== "Paid" ? (
            <div className="mw-trk-payment" data-testid="track-balance-payment">
              <div className="mw-trk-payment-head">
                <span>
                  <CreditCard size={15} /> Step 4 · final 20% payment
                </span>
                <strong>{rupees(enquiry.payment.balanceLink?.amount ?? balanceDue)}</strong>
              </div>
              <p>
                {enquiry.status === "Ready for Delivery"
                  ? `The workshop marked your vehicle Ready for Delivery. Pay the remaining ${rupees(balanceDue)} now, or after inspecting the vehicle.`
                  : `The vehicle is delivered. Pay the remaining ${rupees(balanceDue)} to close the job, then rate the workshop.`}
              </p>
              {enquiry.payment.balanceLink ? (
                <div className="mw-trk-payment-link" data-testid="track-balance-link">
                  <span>
                    <CreditCard size={14} /> Final 20% payment link ·{" "}
                    {enquiry.payment.balanceLink.provider === "Razorpay" ? "Razorpay" : "Preview"}
                  </span>
                  <strong>{rupees(enquiry.payment.balanceLink.amount)}</strong>
                  {enquiry.payment.balanceLink.provider === "Razorpay" ? (
                    <a
                      href={enquiry.payment.balanceLink.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mw-trk-pay-btn"
                      data-testid="track-balance-link-open"
                    >
                      Open Razorpay payment link
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="mw-trk-pay-btn"
                      onClick={() => setPreviewCheckout("balance")}
                      data-testid="track-balance-link-open"
                    >
                      Open preview payment link
                    </button>
                  )}
                  <small>
                    Auto-calculated when the job was marked Ready for Delivery: final bill minus the
                    80% advance already paid.
                  </small>
                </div>
              ) : null}
              <p className="mw-trk-prepaid-notice">
                <ShieldCheck size={15} /> {PREPAID_ONLY_NOTICE}
              </p>
              <button
                type="button"
                className="mw-trk-pay-btn"
                onClick={() => void pay("balance")}
                disabled={paying}
                data-testid="track-pay-balance"
              >
                {paying ? <Loader2 className="mw-spin" size={15} /> : <CreditCard size={15} />}
                {paying ? "Opening Razorpay…" : `Pay 20% · ${rupees(balanceDue)} securely`}
              </button>

              {previewCheckout === "balance" ? (
                <div className="mw-trk-preview-pay" data-testid="track-preview-checkout-balance">
                  <div className="mw-trk-preview-head">
                    <span>Razorpay preview checkout</span>
                    <strong>{rupees(balanceDue)}</strong>
                  </div>
                  <p className="mw-trk-preview-badge">
                    Preview mode — no real money is charged. Add RAZORPAY_KEY_SECRET to use live
                    Razorpay checkout.
                  </p>
                  <button
                    type="button"
                    className="mw-trk-pay-btn"
                    onClick={() => completePreviewPayment("balance")}
                    data-testid="track-preview-pay-balance"
                  >
                    <ShieldCheck size={15} /> Complete preview payment
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {enquiry.payment.balanceStatus === "Paid" && enquiry.workshopName ? (
            <div className="mw-trk-review" data-testid="track-review">
              <div className="mw-trk-review-head">
                <BadgeCheck size={18} />
                <div>
                  <strong>Payment complete — rate the workshop</strong>
                  <p>
                    Your review and photos go live on the {enquiry.workshopName} profile at once.
                  </p>
                </div>
              </div>
              <WorkshopReviewForm
                partnerId={enquiry.partnerId ?? ""}
                workshopName={enquiry.workshopName}
                defaultName={enquiry.customerName}
                defaultMobile={enquiry.mobile}
                serviceType={enquiry.serviceType}
                vehicle={`${enquiry.vehicle} · ${enquiry.vehicleNumber}`}
                enquiryId={enquiry.id}
                verified
                compact
              />
            </div>
          ) : null}

          {enquiry.status === "Rejected" ? (
            <div className="mw-trk-rejected" data-testid="track-rejected">
              <XCircle size={18} />
              <p>
                You rejected this estimate. No payment was taken. Call the workshop if you want a
                revised quote.
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="mw-trk-workshop-wait">
          <ClipboardCheck size={14} /> The checklist and final estimate will appear here once the
          workshop sends them.
        </p>
      )}

      {workshopPhone ? (
        <p className="mw-trk-workshop-call">
          Need to coordinate? Call {enquiry.workshopName ?? "the workshop"} on{" "}
          <a href={`tel:${workshopPhone}`}>
            <Phone size={13} /> {workshopPhone}
          </a>
        </p>
      ) : null}

      {enquiry.workshopName && enquiry.status !== "New" && enquiry.status !== "Rejected" ? (
        dispute ? (
          <div className="mw-trk-dispute" data-testid="track-dispute">
            <AlertTriangle size={15} />
            <div>
              <strong>
                Dispute {dispute.id} · {dispute.status}
              </strong>
              <span>
                {dispute.status === "Open"
                  ? "The admin team is reviewing your report. Do not pay cash or offline."
                  : dispute.resolution || "Reviewed and closed by the admin team."}
              </span>
            </div>
          </div>
        ) : (
          <div className="mw-trk-report-row">
            <p>
              <strong>Asked for cash or an offline payment?</strong>
              <span>That is not allowed. Report the workshop to the admin team.</span>
            </p>
            <button
              type="button"
              className="mw-trk-report-btn"
              onClick={report}
              disabled={reporting}
              data-testid="track-report-workshop"
            >
              <AlertTriangle size={14} /> {reporting ? "Sending…" : "Report Workshop"}
            </button>
          </div>
        )
      ) : null}
    </section>
  );
}
