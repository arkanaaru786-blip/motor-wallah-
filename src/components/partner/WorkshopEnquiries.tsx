import { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  CreditCard,
  Inbox,
  KeyRound,
  Loader2,
  LockKeyhole,
  MapPin,
  MessageCircle,
  Mic,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Truck,
  UserRound,
  Wrench,
  Volume2,
  XCircle,
} from "lucide-react";

import { relativeTime, rupees } from "@/lib/dealer-format";
import { workshopEmployees } from "@/lib/workshop-employees";
import { vehicleHistoryFor } from "@/lib/vehicle-history";
import {
  enquiryTat,
  matchesWorkshop,
  workshopProfile,
  workshopRating,
} from "@/lib/workshop-services";
import { ensureWorkshopPartsOrder, partsOrderForEnquiry } from "@/lib/partner-data";
import {
  listServices,
  loadServicesMaster,
  serviceCategoryFromLabel,
  type ServiceMasterEntry,
} from "@/lib/service-master";
import { uploadProofPhoto, uploadProofVideo } from "@/lib/job-proofs";
import type { PartnerSession } from "@/lib/partner-session";
import {
  acceptEnquiry,
  acceptRoutedJob,
  addRepairItem,
  loadWorkshopEnquiries,
  assignPickup,
  allWorkshopEnquiries,
  addReplaceItem,
  ENQUIRY_CHIP,
  balanceDue,
  estimateTotals,
  finalBill,
  formatOfferCountdown,
  leadOfferRemainingMs,
  isEnginePart,
  lineTotal,
  markLineRepaired,
  markLineReplaced,
  markPickupArrived,
  markReadyForDelivery,
  PICKUP_ARRIVED_NOTICE,
  markWorkCompleted,
  pickupPenaltyState,
  setEnquiryTrackingStatus,
  isEnquiryOfferedTo,
  MW_AUTO_PARTS,
  paymentSplit,
  reRequestExtraPart,
  rejectRoutedEnquiry,
  requestExtraPart,
  respondLabourDiscount,
  removeEnquiryLine,
  requestHandoverOtp,
  sendEstimate,
  setChassisNumber,
  PREPAID_ONLY_NOTICE,
  setEnquiryDiscount,
  setEnquiryNotes,
  setInspectionNotes,
  setOdometer,
  setLabourCharges,
  sweepLeadRouting,
  VEHICLE_READY_NOTICE,
  verifyEnquiryOtp,
  verifyFinalOtp,
  verifyHandoverOtp,
  WORKSHOP_DEPARTMENTS,
  WORKSHOP_STATUS_LABEL,
  WORKSHOP_TEAM,
  workshopEnquiries,
  type EnquiryLine,
  type EnquiryResult,
  type WorkshopEnquiry,
} from "@/lib/workshop-enquiries";

const departmentLabel = (enquiry: WorkshopEnquiry) =>
  WORKSHOP_DEPARTMENTS.find((item) => item.id === enquiry.department)?.label ?? "Workshop";

/** Date-only booking values must not shift a day when parsed as UTC. */
const dateLabel = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/**
 * Service enquiry desk: claim a customer enquiry, choose pickup or workshop
 * visit, receive the vehicle, then build the repair/replacement checklist and
 * send the final estimate to the customer's Track Service dashboard.
 */
export function WorkshopEnquiries({
  session,
  onChanged,
}: {
  session: PartnerSession;
  onChanged: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [query, setQuery] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const profile = workshopProfile(session.partnerId);

  // Live 15-minute accept timer: tick every second and move expired leads to
  // the next eligible workshop automatically.
  useEffect(() => {
    sweepLeadRouting();
    let active = true;
    void loadWorkshopEnquiries().then(() => {
      if (active) setVersion((value) => value + 1);
    });
    const timer = window.setInterval(() => {
      const moved = sweepLeadRouting();
      setNow(Date.now());
      if (moved) setVersion((value) => value + 1);
    }, 1000);
    // Pull fresh enquiries from Supabase so jobs created on another device show up.
    const syncTimer = window.setInterval(() => {
      void loadWorkshopEnquiries().then(() => {
        if (active) setVersion((value) => value + 1);
      });
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearInterval(syncTimer);
    };
  }, []);

  const rows = useMemo(() => {
    const own = workshopEnquiries(session.partnerId);
    // Unclaimed work is filtered to this workshop's level, skills and vehicle
    // categories, so a Quick-wash desk never sees an engine overhaul.
    return own.filter(
      (row) => row.partnerId !== null || matchesWorkshop(profile, row),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.partnerId, version, profile?.updatedAt]);

  const rating = workshopRating(session.partnerId, allWorkshopEnquiries());

  const visible = rows.filter((row) => {
    if (
      filter === "open" &&
      (row.status === "Delivered" ||
        row.status === "Completed" ||
        row.status === "Cancelled" ||
        row.status === "Rejected")
    ) {
      return false;
    }
    const term = query.trim().toLowerCase();
    if (!term) return true;
    return [
      row.id,
      row.trackingId,
      row.customerName,
      row.mobile,
      row.vehicleNumber,
      row.vehicle,
      departmentLabel(row),
    ]
      .join(" ")
      .toLowerCase()
      .includes(term);
  });

  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const fresh = rows.filter((row) => row.status === "New").length;
  const open = rows.filter(
    (row) =>
      row.status !== "Delivered" &&
      row.status !== "Completed" &&
      row.status !== "Cancelled" &&
      row.status !== "Rejected",
  ).length;
  const paid = rows.filter((row) => row.payment.status === "Paid").length;
  const delivered = rows.filter(
    (row) => row.status === "Delivered" || row.status === "Completed",
  ).length;

  const changed = (message: string) => {
    setVersion((value) => value + 1);
    setFlash(message);
    setError(null);
    onChanged();
  };

  const run = (result: EnquiryResult, message: string) => {
    if (!result.ok) {
      setError(result.error);
      return;
    }
    changed(message);
  };

  return (
    <>
      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="enquiry-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="enquiry-error">
          {error}
        </p>
      ) : null}

      <div className="mw-dealer-head">
        <div>
          <h1>Service enquiries</h1>
          <p>
            New customer enquiries arrive unclaimed. Accept one to assign a pickup or ask the
            customer to visit, then build the digital checklist and send the final estimate.
          </p>
        </div>
        <div className="mw-partner-toolbar">
          <label className="mw-partner-search">
            <Search size={14} aria-hidden="true" />
            <span className="sr-only">Search enquiries</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search vehicle, customer, enquiry…"
              data-testid="enquiry-search"
            />
          </label>
          <label className="mw-admin-select">
            <span className="sr-only">Filter enquiries</span>
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value as "open" | "all")}
            >
              <option value="open">Open enquiries</option>
              <option value="all">All enquiries</option>
            </select>
          </label>
        </div>
      </div>

      <section className="mw-dealer-kpis mw-enq-kpis">
        <article className="mw-dealer-kpi is-hero">
          <header>
            <span className="mw-dealer-kpi-icon">
              <Inbox size={16} />
            </span>
            <span className="mw-dealer-kpi-label">New enquiries</span>
          </header>
          <strong className="mw-dealer-kpi-value">{fresh}</strong>
          <footer>Waiting for a workshop to accept and assign.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ClipboardCheck size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Open jobs</span>
          </header>
          <strong className="mw-dealer-kpi-value">{open}</strong>
          <footer>Accepted, in the bay, or waiting for estimate approval.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <Send size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Estimates sent</span>
          </header>
          <strong className="mw-dealer-kpi-value">
            {rows.filter((row) => row.status === "Estimate Sent").length}
          </strong>
          <footer>Visible on the customer&apos;s Track Service dashboard.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ShieldCheck size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Prepaid &amp; received</span>
          </header>
          <strong className="mw-dealer-kpi-value">{paid}</strong>
          <footer>
            {delivered} completed · online payment verified, vehicle received for service.
          </footer>
        </article>
        <article className="mw-dealer-kpi" data-testid="workshop-rating">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ShieldCheck size={16} />
            </span>
            <span className="mw-dealer-kpi-label">On-time rating</span>
          </header>
          <strong className="mw-dealer-kpi-value">{rating.rating.toFixed(1)}/5</strong>
          <footer>
            {rating.jobs} delivered · {rating.breached} past the service TAT. Each late job costs
            0.2 stars.
          </footer>
        </article>
      </section>

      {visible.length === 0 ? (
        <section className="mw-dealer-panel">
          <div className="mw-enq-empty">
            <Inbox size={30} aria-hidden="true" />
            <h2>{rows.length === 0 ? "No service enquiries yet" : "No matching enquiries"}</h2>
            <p>
              {rows.length === 0
                ? "When a customer books a service and picks a workshop department, the enquiry appears here automatically."
                : "Try clearing the search or choosing All enquiries."}
            </p>
          </div>
        </section>
      ) : (
        <div className="mw-enq-list" data-testid="enquiry-list">
          {visible.map((enquiry) => (
            <article
              key={enquiry.id}
              className="mw-enq-card"
              data-testid={`enquiry-card-${enquiry.id}`}
            >
              {(() => {
                const offered = isEnquiryOfferedTo(enquiry, session.partnerId, now);
                const takenByOther =
                  enquiry.partnerId !== null &&
                  enquiry.partnerId !== session.partnerId &&
                  Boolean(enquiry.routing?.offeredTo.includes(session.partnerId));
                const remaining = leadOfferRemainingMs(enquiry, now);
                return (
                  <div className="mw-enq-card-head">
                    <span
                      className={`mw-dealer-chip ${ENQUIRY_CHIP[enquiry.status]}`}
                      data-testid={`enquiry-status-${enquiry.id}`}
                    >
                      {offered ? "New Request" : WORKSHOP_STATUS_LABEL[enquiry.status]}
                    </span>
                    <span className="mw-enq-id">{enquiry.id}</span>
                    {offered ? (
                      <span
                        className="mw-dealer-chip is-pending"
                        data-testid={`enquiry-timer-${enquiry.id}`}
                        title="Time left to accept this job"
                      >
                        <Clock size={12} /> {formatOfferCountdown(remaining)} left
                      </span>
                    ) : null}
                    <span className="mw-enq-when">{relativeTime(enquiry.createdAt)}</span>
                  </div>
                );
              })()}
              <div className="mw-enq-card-body">
                <h2>{departmentLabel(enquiry)}</h2>
                <p className="mw-enq-service">{enquiry.serviceType}</p>
                <p
                  className="mw-dealer-field-hint"
                  data-testid={`enquiry-tat-${enquiry.id}`}
                >
                  TAT {enquiryTat(enquiry).standardTat} (set by the service) · due{" "}
                  {new Date(enquiryTat(enquiry).dueAt).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}{" "}
                  · {enquiryTat(enquiry).label}
                </p>
                <div className="mw-enq-vehicle">
                  <strong>{enquiry.vehicleNumber}</strong>
                  <span>
                    {enquiry.vehicle} · {enquiry.customerName}
                  </span>
                </div>
                <p className="mw-enq-issue">{enquiry.issue || "No issue description provided."}</p>
                <div className="mw-enq-tags">
                  <span>
                    <MapPin size={12} /> {enquiry.location}
                  </span>
                  <span>
                    <Truck size={12} /> {dateLabel(enquiry.preferredDate)} · {enquiry.preferredTime}
                  </span>
                  <span>
                    <Phone size={12} /> {enquiry.mobile}
                  </span>
                </div>
              </div>
              <div className="mw-enq-card-foot">
                <a
                  href={`tel:${enquiry.mobile}`}
                  className="mw-dealer-btn is-small"
                  data-testid={`enquiry-call-${enquiry.id}`}
                >
                  <Phone size={13} /> Call customer
                </a>
                {enquiry.partnerId !== null &&
                enquiry.partnerId !== session.partnerId &&
                Boolean(enquiry.routing?.offeredTo.includes(session.partnerId)) ? (
                  <span
                    className="mw-enq-taken-note"
                    data-testid={`enquiry-taken-${enquiry.id}`}
                  >
                    Enquiry already taken by another workshop.
                  </span>
                ) : null}
                {isEnquiryOfferedTo(enquiry, session.partnerId, now) ? (
                  <>
                    <button
                      type="button"
                      className="mw-dealer-btn is-primary is-small"
                      onClick={() =>
                        run(
                          acceptRoutedJob({
                            partnerId: session.partnerId,
                            workshopName: session.business,
                            workshopMobile: session.mobile,
                            enquiryId: enquiry.id,
                          }),
                          "Job accepted and locked to your workshop.",
                        )
                      }
                      data-testid={`enquiry-accept-job-${enquiry.id}`}
                    >
                      <CheckCircle2 size={13} /> Accept Job
                    </button>
                    <button
                      type="button"
                      className="mw-dealer-btn is-small is-danger"
                      onClick={() => {
                        const result = rejectRoutedEnquiry(session.partnerId, enquiry.id);
                        if (!result.ok) {
                          setError(result.error);
                          return;
                        }
                        setSelectedId(null);
                        changed("Rejected. This enquiry is removed from your queue.");
                      }}
                      data-testid={`enquiry-reject-busy-${enquiry.id}`}
                    >
                      <XCircle size={13} /> Reject (Busy)
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className="mw-dealer-btn is-primary is-small"
                  onClick={() => {
                    setSelectedId(enquiry.id);
                    setError(null);
                    setFlash(null);
                  }}
                  data-testid={`enquiry-open-${enquiry.id}`}
                >
                  {enquiry.status === "New" ? "Accept & assign" : "Open checklist"}{" "}
                  <ChevronRight size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected ? (
        <EnquiryDetail
          key={`${selected.id}-${selected.status}-${selected.assignment?.acceptedAt ?? "none"}`}
          enquiry={selected}
          session={session}
          run={run}
          onDone={changed}
        />
      ) : null}
    </>
  );
}

function EnquiryDetail({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  return (
    <section
      className="mw-dealer-panel is-wide mw-partner-detail mw-enq-detail"
      data-testid={`enquiry-detail-${enquiry.id}`}
    >
      <div className="mw-dealer-panel-head">
        <div>
          <h2>
            <Inbox size={15} /> Enquiry {enquiry.id}
          </h2>
          <p>
            {enquiry.trackingId} · received {relativeTime(enquiry.createdAt)} ·{" "}
            {departmentLabel(enquiry)}
          </p>
        </div>
        <span className={`mw-dealer-chip ${ENQUIRY_CHIP[enquiry.status]}`}>
          {WORKSHOP_STATUS_LABEL[enquiry.status]}
        </span>
      </div>

      <div className="mw-partner-facts">
        <div>
          <span>Customer</span>
          <strong>{enquiry.customerName}</strong>
        </div>
        <div>
          <span>Mobile</span>
          <strong>
            <a href={`tel:${enquiry.mobile}`} className="mw-partner-tel">
              <Phone size={13} /> {enquiry.mobile}
            </a>
          </strong>
        </div>
        <div>
          <span>Vehicle number</span>
          <strong className="mw-partner-plate">{enquiry.vehicleNumber}</strong>
        </div>
        <div>
          <span>Vehicle</span>
          <strong>{enquiry.vehicle}</strong>
        </div>
        <div>
          <span>Chassis number (optional)</span>
          <strong data-testid="enquiry-chassis">
            {enquiry.chassisNumber || "Not added"}
          </strong>
        </div>
        <div>
          <span>Department</span>
          <strong>{departmentLabel(enquiry)}</strong>
        </div>
        <div>
          <span>Preferred slot</span>
          <strong>
            {dateLabel(enquiry.preferredDate)} · {enquiry.preferredTime}
          </strong>
        </div>
      </div>

      <div className="mw-enq-brief">
        <div>
          <span>Reported issue</span>
          <p>{enquiry.issue || "No issue description provided."}</p>
        </div>
        <div>
          <span>Pickup / visit address</span>
          <p>{enquiry.location}</p>
        </div>
      </div>

      {enquiry.aiDetectedIssue ? (
        <div className="mw-enq-ai" data-testid="enquiry-ai-diagnosis">
          <span className="mw-enq-section-kicker">AI Mechanic diagnosis</span>
          <p>
            <strong>{enquiry.aiDetectedIssue}</strong>
            {typeof enquiry.aiCostLow === "number" && typeof enquiry.aiCostHigh === "number"
              ? ` — estimated ${rupees(enquiry.aiCostLow)} to ${rupees(enquiry.aiCostHigh)}`
              : ""}
            {enquiry.aiDiagnosisId ? ` · reference ${enquiry.aiDiagnosisId}` : ""}
          </p>
        </div>
      ) : null}

      {enquiry.media && (enquiry.media.photos.length > 0 || enquiry.media.voiceNote) ? (
        <div className="mw-enq-media" data-testid="enquiry-media">
          <span className="mw-enq-section-kicker">Customer photos &amp; voice note</span>
          {enquiry.media.photos.length > 0 ? (
            <div className="mw-enq-media-photos" data-testid="enquiry-media-photos">
              {enquiry.media.photos.map((photo) => (
                <a
                  key={photo.id}
                  href={photo.dataUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mw-enq-media-photo"
                  title={photo.name}
                >
                  <img src={photo.dataUrl} alt={photo.name || "Customer vehicle photo"} />
                </a>
              ))}
            </div>
          ) : null}
          {enquiry.media.voiceNote ? (
            <div className="mw-enq-media-voice" data-testid="enquiry-media-voice">
              <Mic size={15} />
              <audio controls src={enquiry.media.voiceNote.dataUrl} data-testid="enquiry-voice-audio" />
              <small>
                {enquiry.media.voiceNote.name}
                {enquiry.media.voiceNote.durationSec
                  ? ` · ${enquiry.media.voiceNote.durationSec}s`
                  : ""}
              </small>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mw-enq-vehicle-history" data-testid="enquiry-vehicle-history">
        <span className="mw-enq-section-kicker">Vehicle History</span>
        {(() => {
          const records = vehicleHistoryFor(enquiry.vehicleNumber).filter(
            (record) => record.enquiryId !== enquiry.id,
          );
          if (records.length === 0) {
            return <p className="mw-dealer-field-hint">No previous service history for this vehicle.</p>;
          }
          return (
            <ul className="mw-enq-dash-list">
              {records.map((record) => (
                <li key={record.id} data-testid="vehicle-history-item">
                  <div className="mw-enq-dash-main">
                    <strong>
                      {record.serviceDate ? new Date(record.serviceDate).toLocaleDateString("en-IN") : "Previous service"}
                      {" · "}
                      {record.workshopName ?? "Previous workshop"}
                    </strong>
                    <span>
                      {record.serviceType}
                      {" · Parts: "}
                      {record.parts.length > 0
                        ? record.parts.map((part) => `${part.name} (${part.status})`).join(", ")
                        : "None recorded"}
                      {record.cost !== null ? ` · Cost ₹${record.cost}` : ""}
                    </span>
                    {record.notes ? <span>Notes: {record.notes}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          );
        })()}
      </div>

      <div className="mw-enq-actions">
        <a href={`tel:${enquiry.mobile}`} className="mw-dealer-btn is-primary is-small">
          <Phone size={14} /> Call customer
        </a>
        {enquiry.status === "Accepted" && enquiry.assignment?.mode === "visit" ? (
          <span className="mw-dealer-field-hint">
            Customer has been asked to visit {enquiry.workshopName ?? session.business}.
          </span>
        ) : null}
      </div>

      <ChassisEditor enquiry={enquiry} session={session} run={run} />

      {enquiry.status === "New" ? (
        <AcceptPanel enquiry={enquiry} session={session} run={run} />
      ) : null}

      {enquiry.status === "Accepted" ? (
        <HandoverPanel enquiry={enquiry} session={session} run={run} onDone={onDone} />
      ) : null}

      {enquiry.partnerId === session.partnerId &&
      enquiry.assignment?.mode === "pickup" &&
      enquiry.status !== "New" &&
      enquiry.status !== "Cancelled" &&
      enquiry.status !== "Rejected" ? (
        <PickupAssignPanel enquiry={enquiry} session={session} run={run} />
      ) : null}

      {enquiry.assignment ? (
        <div className="mw-enq-assignment" data-testid="enquiry-assignment">
          <span className="mw-enq-section-kicker">
            {enquiry.assignment.mode === "pickup" ? "Pickup assigned" : "Workshop visit"}
          </span>
          <div className="mw-enq-assignment-grid">
            <div>
              <span>Plan</span>
              <strong>
                {enquiry.assignment.mode === "pickup"
                  ? "Employee picks up the vehicle"
                  : "Customer visits the workshop"}
              </strong>
            </div>
            <div>
              <span>Employee</span>
              <strong>{enquiry.assignment.employeeName ?? "No employee assigned"}</strong>
            </div>
            <div>
              <span>Employee mobile</span>
              <strong>
                {enquiry.assignment.employeeMobile ? (
                  <a href={`tel:${enquiry.assignment.employeeMobile}`} className="mw-partner-tel">
                    <Phone size={13} /> {enquiry.assignment.employeeMobile}
                  </a>
                ) : (
                  "—"
                )}
              </strong>
            </div>
            <div>
              <span>Accepted</span>
              <strong>{relativeTime(enquiry.assignment.acceptedAt)}</strong>
            </div>
          </div>
          {enquiry.assignment.note ? (
            <p className="mw-dealer-field-hint">{enquiry.assignment.note}</p>
          ) : null}
        </div>
      ) : null}

      {enquiry.status === "Vehicle Received" ||
      (enquiry.status === "Estimate Sent" && !enquiry.approval.approvedAt) ? (
        <ChecklistBuilder enquiry={enquiry} session={session} run={run} onDone={onDone} />
      ) : null}

      {enquiry.checklist.sentAt &&
      !(
        enquiry.status === "Vehicle Received" ||
        (enquiry.status === "Estimate Sent" && !enquiry.approval.approvedAt)
      ) ? (
        <LockedEstimateSummary enquiry={enquiry} />
      ) : null}

      <RepairChargesPanel
        enquiry={enquiry}
        session={session}
        run={run}
        onDone={onDone}
      />

      <ApprovalPanel enquiry={enquiry} session={session} run={run} onDone={onDone} />

      {enquiry.payment.status === "Paid" ? (
        <ExtrasPanel enquiry={enquiry} session={session} run={run} onDone={onDone} />
      ) : null}

      {enquiry.partnerId === session.partnerId &&
      enquiry.status !== "New" &&
      enquiry.status !== "Cancelled" &&
      enquiry.status !== "Rejected" ? (
        <WorkshopTrackingCard enquiry={enquiry} session={session} run={run} />
      ) : null}
      <DeliveryPanel enquiry={enquiry} session={session} run={run} onDone={onDone} />

      <DetailedJobCard enquiry={enquiry} session={session} run={run} />

      <div className="mw-enq-timeline">
        <h3>Enquiry timeline</h3>
        <ol className="mw-partner-timeline">
          {enquiry.timeline.map((entry, index) => (
            <li key={`${entry.status}-${index}`}>
              <span className={`mw-dealer-chip ${ENQUIRY_CHIP[entry.status]}`}>
                {WORKSHOP_STATUS_LABEL[entry.status]}
              </span>
              <span className="is-meta">
                {new Date(entry.at).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function AcceptPanel({
  enquiry,
  session,
  run,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
}) {
  const employees = workshopEmployees(session.partnerId);
  const pickupEmployees = employees.filter((member) => member.role === "Pickup Boy");
  const pickupChoices: { id: string; name: string; role: string; mobile: string }[] =
    pickupEmployees.length > 0
      ? pickupEmployees
      : employees.length > 0
        ? employees
        : WORKSHOP_TEAM.filter((member) => member.role === "Pickup driver").length > 0
          ? WORKSHOP_TEAM.filter((member) => member.role === "Pickup driver")
          : WORKSHOP_TEAM;
  const [mode, setMode] = useState<"pickup" | "visit">("pickup");
  const [employeeId, setEmployeeId] = useState(pickupChoices[0]?.id ?? "");
  const [note, setNote] = useState("");

  return (
    <div className="mw-enq-accept" data-testid="enquiry-accept-panel">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Accept &amp; assign</span>
          <h3>How should the vehicle reach the workshop?</h3>
        </div>
      </div>

      <div className="mw-enq-modes">
        <button
          type="button"
          className="mw-enq-mode"
          data-active={mode === "pickup" ? "true" : "false"}
          onClick={() => setMode("pickup")}
          data-testid="enquiry-mode-pickup"
        >
          <Truck size={18} />
          <span>
            <strong>Assign a pickup</strong>
            <small>An employee collects the vehicle from the customer.</small>
          </span>
        </button>
        <button
          type="button"
          className="mw-enq-mode"
          data-active={mode === "visit" ? "true" : "false"}
          onClick={() => setMode("visit")}
          data-testid="enquiry-mode-visit"
        >
          <MapPin size={18} />
          <span>
            <strong>Ask customer to visit</strong>
            <small>Share the workshop address and confirm the slot by call.</small>
          </span>
        </button>
      </div>

      <div className="mw-enq-accept-grid">
        {mode === "pickup" ? (
          <label className="mw-dealer-field">
            <span>Pickup employee</span>
            <select
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              data-testid="enquiry-employee"
            >
              {pickupChoices.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name} · {member.role} · {member.mobile}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="mw-enq-visit">
            <span>Workshop</span>
            <strong>{session.business}</strong>
            <small>
              {session.city} · {session.mobile}
            </small>
          </div>
        )}

        <label className="mw-dealer-field">
          <span>Note to customer (optional)</span>
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            placeholder="Pickup in 30 minutes · bring RC and insurance"
            data-testid="enquiry-note"
          />
        </label>
      </div>

      <div className="mw-enq-source">
        <UserRound size={14} />
        <span>
          {mode === "pickup"
            ? `Pickup from ${enquiry.location}. Call the customer before leaving.`
            : `Ask ${enquiry.customerName} to visit ${session.business}, ${session.city}.`}
        </span>
      </div>

      <button
        type="button"
        className="mw-dealer-btn is-primary"
        onClick={() =>
          run(
            acceptEnquiry({
              partnerId: session.partnerId,
              workshopName: session.business,
              workshopMobile: session.mobile,
              enquiryId: enquiry.id,
              mode,
              employeeId: mode === "pickup" ? employeeId : undefined,
              note,
            }),
            mode === "pickup"
              ? "Enquiry accepted and pickup assigned."
              : "Enquiry accepted — customer asked to visit the workshop.",
          )
        }
        data-testid="enquiry-accept"
      >
        <CheckCircle2 size={15} /> Accept &amp; assign
      </button>
    </div>
  );
}

/**
 * Part 4 — Pickup Assign. Shown after the workshop accepts a pickup job.
 * "Main khud jaunga" assigns the owner; "Employee assign karo" picks one of
 * the workshop team from the dropdown. The choice is saved on the booking.
 */
function PickupAssignPanel({
  enquiry,
  session,
  run,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
}) {
  const employees = workshopEmployees(session.partnerId);
  const pickupEmployees = employees.filter((member) => member.role === "Pickup Boy");
  const pickupChoices: { id: string; name: string; role: string; mobile: string }[] =
    pickupEmployees.length > 0
      ? pickupEmployees
      : employees.length > 0
        ? employees
        : WORKSHOP_TEAM.filter((member) => member.role === "Pickup driver").length > 0
          ? WORKSHOP_TEAM.filter((member) => member.role === "Pickup driver")
          : WORKSHOP_TEAM;
  const current = enquiry.pickupAssignment ?? null;
  const [open, setOpen] = useState(!current);
  const [choice, setChoice] = useState<"self" | "employee">(current?.mode ?? "self");
  const [employeeId, setEmployeeId] = useState(
    current?.employeeId ?? pickupChoices[0]?.id ?? "",
  );

  const assign = () => {
    const result = assignPickup({
      partnerId: session.partnerId,
      enquiryId: enquiry.id,
      mode: choice,
      employeeId: choice === "employee" ? employeeId : undefined,
      selfName: session.name || session.business,
      selfMobile: session.mobile,
    });
    const picked =
      choice === "self"
        ? (session.name || session.business)
        : (pickupChoices.find((member) => member.id === employeeId)?.name ?? "Employee");
    run(
      result,
      result.ok ? `Pickup assigned to ${picked}. The customer sees live tracking.` : "",
    );
    if (result.ok) setOpen(false);
  };

  return (
    <div className="mw-pickup-assign" data-testid={`pickup-assign-${enquiry.id}`}>
      <div className="mw-pickup-assign-head">
        <div>
          <span className="mw-enq-section-kicker">Pickup Assign</span>
          <h3>
            <Truck size={15} />{" "}
            {current
              ? `Pickup person: ${current.employeeName ?? "Workshop owner"}`
              : "Who will pick up the vehicle?"}
          </h3>
          {current ? (
            <p className="mw-dealer-field-hint" data-testid="pickup-assign-current">
              {current.mode === "self" ? "Main khud jaunga" : "Employee assigned"} ·{" "}
              {current.employeeMobile || "No mobile"}
              {current.arrivedAt ? " · Arrived" : " · On the way"}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className="mw-dealer-btn is-small"
          onClick={() => setOpen((value) => !value)}
          data-testid="pickup-assign-toggle"
        >
          <Truck size={13} /> {open ? "Close" : "Pickup Assign"}
        </button>
      </div>

      {open ? (
        <div className="mw-enq-accept-grid">
          <div className="mw-pickup-assign-modes" role="radiogroup" aria-label="Pickup assign options">
            <button
              type="button"
              role="radio"
              aria-checked={choice === "self"}
              className={`mw-dealer-btn is-small ${choice === "self" ? "is-primary" : ""}`}
              onClick={() => setChoice("self")}
              data-testid="pickup-assign-self"
            >
              <UserRound size={13} /> Main khud jaunga
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={choice === "employee"}
              className={`mw-dealer-btn is-small ${choice === "employee" ? "is-primary" : ""}`}
              onClick={() => setChoice("employee")}
              data-testid="pickup-assign-employee"
            >
              <Truck size={13} /> Employee assign karo
            </button>
          </div>

          {choice === "employee" ? (
            <label className="mw-dealer-field">
              <span>Select employee</span>
              <select
                value={employeeId}
                onChange={(event) => setEmployeeId(event.target.value)}
                data-testid="pickup-assign-employee-select"
              >
                {pickupChoices.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} · {member.role} · {member.mobile}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="mw-dealer-field-hint">
              {session.name || session.business} will go to {enquiry.location}. Live tracking starts
              as soon as you assign.
            </p>
          )}

          <button
            type="button"
            className="mw-dealer-btn is-primary is-small"
            onClick={assign}
            data-testid="pickup-assign-confirm"
          >
            <CheckCircle2 size={13} /> Confirm pickup assignment
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Swipe control the pickup person drags to mark arrival (Part 4). */
function ArrivedSwipe({ onArrived }: { onArrived: () => void }) {
  const [value, setValue] = useState(0);
  const fired = useRef(false);
  const complete = () => {
    if (fired.current) return;
    fired.current = true;
    setValue(100);
    onArrived();
  };
  return (
    <label className="mw-swipe" data-testid="pickup-arrived-swipe">
      <span className="mw-swipe-fill" style={{ width: `${value}%` }} aria-hidden="true" />
      <span className="mw-swipe-label">
        {value >= 85 ? `Arrived ✓ · ${PICKUP_ARRIVED_NOTICE}` : "Swipe to mark Arrived  →"}
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        aria-label="Swipe to mark Arrived"
        onChange={(event) => {
          const next = Number(event.target.value);
          setValue(next);
          if (next >= 85) complete();
        }}
        onPointerUp={() => {
          if (value >= 70) complete();
          else if (!fired.current) setValue(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "End" || event.key === "ArrowRight") {
            if (event.key === "End") complete();
          }
        }}
        data-testid="pickup-arrived-input"
      />
    </label>
  );
}

/** Optional chassis number, editable at any stage of the job card. */
function ChassisEditor({
  enquiry,
  session,
  run,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
}) {
  const [value, setValue] = useState(enquiry.chassisNumber);

  return (
    <div className="mw-enq-chassis-row" data-testid="enquiry-chassis-editor">
      <label className="mw-dealer-field">
        <span>Chassis number (optional)</span>
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={30}
          placeholder="Leave blank if the customer does not have it"
          data-testid="enquiry-chassis-input"
        />
      </label>
      <button
        type="button"
        className="mw-dealer-btn is-small"
        onClick={() =>
          run(setChassisNumber(session.partnerId, enquiry.id, value), "Chassis number saved.")
        }
        data-testid="enquiry-chassis-save"
      >
        Save chassis
      </button>
    </div>
  );
}

/**
 * Step 1 of the job card: the workshop takes the vehicle, the server sends a
 * handover OTP to the customer, and the workshop enters it to lock the vehicle.
 */
function HandoverPanel({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const sent = Boolean(enquiry.handover.otpSentAt);

  const take = async () => {
    setBusy(true);
    run(
      await requestHandoverOtp(session.partnerId, enquiry.id),
      "Handover OTP sent to the customer. Ask for the 4-digit code to take the vehicle.",
    );
    setBusy(false);
  };

  const verify = async () => {
    setBusy(true);
    const result = await verifyHandoverOtp(session.partnerId, enquiry.id, otp);
    setBusy(false);
    if (!result.ok) {
      run(result, "");
      return;
    }
    onDone("Handover OTP verified. Vehicle locked and the checklist is ready.");
  };

  return (
    <div className="mw-enq-accept" data-testid="enquiry-handover-panel">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Step 1 · Handover OTP</span>
          <h3>{sent ? "Enter the customer's OTP to lock the vehicle" : "Take the vehicle"}</h3>
        </div>
        <span className={`mw-dealer-chip ${sent ? "is-progress" : "is-pending"}`}>
          <KeyRound size={12} /> {sent ? "OTP sent" : "Vehicle not locked"}
        </span>
      </div>

      {sent ? (
        <>
          <p className="mw-dealer-field-hint">
            A 4-digit handover OTP was sent to {enquiry.customerName} on {enquiry.mobile}. The
            vehicle stays unlocked until you enter it. The job starts only after the 80% payment.
          </p>
          <div className="mw-enq-otp-row">
            <label className="mw-dealer-field">
              <span>Handover OTP</span>
              <input
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 4))}
                inputMode="numeric"
                maxLength={4}
                placeholder="4-digit OTP"
                autoComplete="one-time-code"
                data-testid="enquiry-handover-otp-input"
              />
            </label>
            <button
              type="button"
              className="mw-dealer-btn is-primary"
              disabled={otp.length !== 4 || busy}
              onClick={() => void verify()}
              data-testid="enquiry-verify-handover-otp"
            >
              <LockKeyhole size={15} /> Verify OTP &amp; lock vehicle
            </button>
            <button
              type="button"
              className="mw-dealer-btn is-small"
              disabled={busy}
              onClick={() => void take()}
              data-testid="enquiry-resend-handover-otp"
            >
              Resend OTP
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mw-dealer-field-hint">
            Taking the vehicle sends a 4-digit OTP to {enquiry.customerName}. Enter that code here
            to lock the vehicle to this job.
          </p>
          <button
            type="button"
            className="mw-dealer-btn is-primary"
            disabled={busy}
            onClick={() => void take()}
            data-testid="enquiry-take-vehicle"
          >
            <Truck size={15} /> {busy ? "Sending OTP…" : "Take Vehicle"}
          </button>
        </>
      )}
    </div>
  );
}

function ChecklistBuilder({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const [repairName, setRepairName] = useState("");
  const [repairQty, setRepairQty] = useState("1");
  const [repairCost, setRepairCost] = useState("");
  const [masterPick, setMasterPick] = useState("");
  const [masterVersion, setMasterVersion] = useState(0);
  const [partId, setPartId] = useState(MW_AUTO_PARTS[0]?.id ?? "");
  const [partQty, setPartQty] = useState("1");
  const [discount, setDiscount] = useState(String(enquiry.checklist.discount));
  const [notes, setNotes] = useState(enquiry.checklist.notes);
  const totals = estimateTotals(enquiry);
  void masterVersion;

  // Admin Service Master rows for this job's vehicle category, offered as
  // default estimate options. The custom repair form below still works.
  const serviceCategory = serviceCategoryFromLabel(enquiry.category);
  const masterOptions: ServiceMasterEntry[] = serviceCategory
    ? listServices()
        .filter((row) => row.category === serviceCategory)
        .sort((a, b) => a.serviceName.localeCompare(b.serviceName))
    : [];

  useEffect(() => {
    let alive = true;
    void loadServicesMaster().then(() => {
      if (alive) setMasterVersion((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  const addMasterService = () => {
    const picked = masterOptions.find((row) => row.id === masterPick);
    if (!picked) return;
    const result = addRepairItem(session.partnerId, enquiry.id, {
      name: picked.serviceName,
      qty: 1,
      cost: picked.basePrice,
    });
    if (result.ok) {
      setMasterPick("");
      onDone(`${picked.serviceName} added from Service Master.`);
      return;
    }
    run(result, "");
  };

  const addRepair = () => {
    const result = addRepairItem(session.partnerId, enquiry.id, {
      name: repairName,
      qty: Number(repairQty),
      cost: Number(repairCost),
    });
    if (result.ok) {
      setRepairName("");
      setRepairQty("1");
      setRepairCost("");
      onDone("Repair item added to the checklist.");
      return;
    }
    run(result, "");
  };

  const addReplace = () => {
    const result = addReplaceItem(session.partnerId, enquiry.id, {
      partId,
      qty: Number(partQty),
    });
    if (result.ok) {
      setPartQty("1");
      onDone("MW Auto Parts replacement added.");
      return;
    }
    run(result, "");
  };

  return (
    <div className="mw-enq-checklist" data-testid="enquiry-checklist">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Digital checklist &amp; estimate</span>
          <h3>Build the final estimate</h3>
        </div>
        {enquiry.checklist.sentAt ? (
          <span className="mw-dealer-chip is-ready">
            Sent {relativeTime(enquiry.checklist.sentAt)}
          </span>
        ) : null}
      </div>

      <div className="mw-enq-estimate-grid">
        <div className="mw-partner-block">
          <h3>
            <Wrench size={14} /> Repair items <small>(labour)</small>
          </h3>
          <p className="mw-dealer-field-hint">
            Denting, painting, mechanical and electrical work. The discount applies to this labour
            subtotal only.
          </p>

          {masterOptions.length > 0 ? (
            <div
              data-testid="enquiry-service-master"
              style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}
            >
              <select
                value={masterPick}
                onChange={(event) => setMasterPick(event.target.value)}
                aria-label="Service Master options"
                data-testid="enquiry-service-pick"
                style={{ flex: "1 1 220px" }}
              >
                <option value="">Choose a Service Master service</option>
                {masterOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.serviceName} — {rupees(row.basePrice)} ({row.pricingType})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mw-dealer-btn is-small"
                disabled={!masterPick}
                onClick={addMasterService}
                data-testid="enquiry-service-add"
              >
                <Plus size={13} /> Add service
              </button>
            </div>
          ) : null}

          {enquiry.checklist.repairItems.length === 0 ? (
            <p className="mw-dealer-empty">No repair items yet.</p>
          ) : (
            <div className="mw-dealer-tablewrap">
              <table className="mw-dealer-table mw-partner-mini-table">
                <thead>
                  <tr>
                    <th scope="col">Work</th>
                    <th scope="col">Qty</th>
                    <th scope="col">Cost</th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {enquiry.checklist.repairItems.map((item) => (
                    <tr key={item.id}>
                      <td>{item.name}</td>
                      <td>{item.qty}</td>
                      <td className="is-num">{rupees(item.qty * item.cost)}</td>
                      <td>
                        <button
                          type="button"
                          className="mw-dealer-btn is-small is-danger"
                          aria-label={`Remove ${item.name}`}
                          onClick={() =>
                            run(
                              removeEnquiryLine(session.partnerId, enquiry.id, "repair", item.id),
                              "Repair item removed.",
                            )
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mw-enq-line-form">
            <input
              value={repairName}
              onChange={(event) => setRepairName(event.target.value)}
              placeholder="e.g. Denting on rear door"
              aria-label="Repair item"
              data-testid="enquiry-repair-name"
            />
            <input
              value={repairQty}
              onChange={(event) => setRepairQty(event.target.value)}
              inputMode="numeric"
              placeholder="Qty"
              aria-label="Repair quantity"
            />
            <input
              value={repairCost}
              onChange={(event) => setRepairCost(event.target.value)}
              inputMode="numeric"
              placeholder="Labour ₹"
              aria-label="Repair labour cost"
              data-testid="enquiry-repair-cost"
            />
            <button
              type="button"
              className="mw-dealer-btn is-small"
              onClick={addRepair}
              data-testid="enquiry-repair-add"
            >
              <Plus size={13} /> Add repair
            </button>
          </div>
        </div>

        <div className="mw-partner-block">
          <h3>
            <Package size={14} /> Replace with MW Auto Parts
          </h3>
          <p className="mw-dealer-field-hint">
            Replacement parts are pulled from the MW Auto Parts shelf with their catalogue price.
          </p>

          {enquiry.checklist.replaceItems.length === 0 ? (
            <p className="mw-dealer-empty">No replacement parts yet.</p>
          ) : (
            <div className="mw-dealer-tablewrap">
              <table className="mw-dealer-table mw-partner-mini-table">
                <thead>
                  <tr>
                    <th scope="col">Part</th>
                    <th scope="col">Qty</th>
                    <th scope="col">Cost</th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {enquiry.checklist.replaceItems.map((item) => (
                    <tr key={item.id}>
                      <td>{item.name}</td>
                      <td>{item.qty}</td>
                      <td className="is-num">{rupees(item.qty * item.cost)}</td>
                      <td>
                        <button
                          type="button"
                          className="mw-dealer-btn is-small is-danger"
                          aria-label={`Remove ${item.name}`}
                          onClick={() =>
                            run(
                              removeEnquiryLine(session.partnerId, enquiry.id, "replace", item.id),
                              "Replacement part removed.",
                            )
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mw-enq-line-form">
            <select
              value={partId}
              onChange={(event) => setPartId(event.target.value)}
              aria-label="MW Auto Parts replacement"
              data-testid="enquiry-part"
            >
              {MW_AUTO_PARTS.map((part) => (
                <option key={part.id} value={part.id}>
                  {part.name} · {rupees(part.price)}
                </option>
              ))}
            </select>
            <input
              value={partQty}
              onChange={(event) => setPartQty(event.target.value)}
              inputMode="numeric"
              placeholder="Qty"
              aria-label="Replacement quantity"
            />
            <button
              type="button"
              className="mw-dealer-btn is-small"
              onClick={addReplace}
              data-testid="enquiry-part-add"
            >
              <Plus size={13} /> Add part
            </button>
          </div>
        </div>
      </div>

      <div className="mw-enq-estimate-bottom">
        <div className="mw-partner-block">
          <h3>Discount &amp; notes</h3>
          <label className="mw-dealer-field">
            <span>Discount on labour (₹)</span>
            <div className="mw-enq-discount">
              <input
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                inputMode="numeric"
                aria-label="Discount on labour"
                data-testid="enquiry-discount"
              />
              <button
                type="button"
                className="mw-dealer-btn is-small"
                onClick={() =>
                  run(
                    setEnquiryDiscount(session.partnerId, enquiry.id, Number(discount)),
                    "Labour discount saved.",
                  )
                }
                data-testid="enquiry-discount-save"
              >
                Apply discount
              </button>
            </div>
            <small className="mw-dealer-field-hint">
              Maximum {rupees(totals.labour)} — discount cannot be applied to parts.
            </small>
          </label>

          <label className="mw-dealer-field">
            <span>Estimate notes for the customer</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={600}
              placeholder="Parts availability, delivery time, warranty…"
              data-testid="enquiry-notes"
            />
          </label>
          <button
            type="button"
            className="mw-dealer-btn is-small"
            onClick={() =>
              run(setEnquiryNotes(session.partnerId, enquiry.id, notes), "Estimate notes saved.")
            }
          >
            Save notes
          </button>
        </div>

        <div className="mw-enq-total" data-testid="enquiry-totals">
          <span className="mw-enq-section-kicker">Final estimate</span>
          <dl>
            <div>
              <dt>Repair / labour</dt>
              <dd>{rupees(totals.labour)}</dd>
            </div>
            <div>
              <dt>MW Auto Parts</dt>
              <dd>{rupees(totals.parts)}</dd>
            </div>
            <div className="is-discount">
              <dt>Labour discount</dt>
              <dd>− {rupees(totals.discount)}</dd>
            </div>
            <div className="is-total">
              <dt>Total payable</dt>
              <dd>{rupees(totals.total)}</dd>
            </div>
          </dl>

          <button
            type="button"
            className="mw-dealer-btn is-primary"
            onClick={() =>
              run(
                sendEstimate(session.partnerId, enquiry.id),
                "Final estimate sent to the customer's dashboard.",
              )
            }
            data-testid="enquiry-send-estimate"
          >
            <Send size={15} />
            {enquiry.checklist.sentAt ? "Resend updated estimate" : "Send estimate to customer"}
          </button>
          <p className="mw-dealer-field-hint">
            The customer sees every line, the labour discount and the final total on Track Service
            and in My Requests.
          </p>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------- locked estimate view */

function LockedEstimateSummary({ enquiry }: { enquiry: WorkshopEnquiry }) {
  const totals = estimateTotals(enquiry);
  const rejected = enquiry.status === "Rejected";

  return (
    <div className="mw-enq-locked" data-testid="enquiry-locked-estimate">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">
            {rejected ? "Rejected estimate" : "Customer-approved estimate"}
          </span>
          <h3>{rejected ? "Quoted checklist & price" : "Locked checklist & final price"}</h3>
        </div>
        <span className={`mw-dealer-chip ${rejected ? "is-cancelled" : "is-ready"}`}>
          {rejected ? <XCircle size={12} /> : <LockKeyhole size={12} />}
          {rejected ? "Rejected" : "Locked"}
        </span>
      </div>

      <div className="mw-enq-locked-grid">
        <div className="mw-partner-block">
          <h3>Repair / labour</h3>
          {enquiry.checklist.repairItems.length === 0 ? (
            <p className="mw-dealer-empty">No labour line items.</p>
          ) : (
            <ul className="mw-enq-locked-list">
              {enquiry.checklist.repairItems.map((item) => (
                <li key={item.id}>
                  <span>
                    {item.name} <small>×{item.qty}</small>
                  </span>
                  <strong>{rupees(lineTotal(item))}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mw-partner-block">
          <h3>MW Auto Parts replacements</h3>
          {enquiry.checklist.replaceItems.length === 0 ? (
            <p className="mw-dealer-empty">No replacement parts.</p>
          ) : (
            <ul className="mw-enq-locked-list">
              {enquiry.checklist.replaceItems.map((item) => (
                <li key={item.id}>
                  <span>
                    {item.name} <small>×{item.qty}</small>
                  </span>
                  <strong>{rupees(lineTotal(item))}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mw-enq-locked-total">
        <div>
          <span>Labour {rupees(totals.labour)}</span>
          <span>Parts {rupees(totals.parts)}</span>
          <span>Discount − {rupees(totals.discount)}</span>
        </div>
        <div>
          <span>Total payable</span>
          <strong>{rupees(totals.total)}</strong>
        </div>
      </div>
      {enquiry.checklist.notes ? (
        <p className="mw-dealer-field-hint">{enquiry.checklist.notes}</p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------- approval + payment */

function ApprovalPanel({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const [otp, setOtp] = useState("");
  /** OTP checks go to the server, so their results arrive as promises. */
  const runOtp = async (action: Promise<EnquiryResult>, message: string) => {
    run(await action, message);
  };
  const lockedAmount = enquiry.approval.lockedTotal ?? estimateTotals(enquiry).total;
  const balance = balanceDue(enquiry);

  if (enquiry.payment.status === "Paid") {
    return (
      <div className="mw-enq-paid" data-testid="enquiry-paid">
        <BadgeCheck size={24} />
        <div>
          <span className="mw-enq-section-kicker">80% advance verified · job started</span>
          <h3>Vehicle Received for Service</h3>
          <p>
            {rupees(enquiry.payment.amount ?? lockedAmount)}{" "}
            {enquiry.payment.provider === "Preview"
              ? "was completed in the preview checkout (no real money charged)."
              : "was paid online through Razorpay."}{" "}
            Work can start now. {
              balance > 0
                ? `The last ${rupees(balance)} (20%) is paid after the completion OTP. Extra parts approved by the customer are added to that final bill.`
                : "There is no balance to collect on this job."
            }
          </p>
          <dl className="mw-enq-payment-meta">
            <div>
              <dt>Payment ID</dt>
              <dd>{enquiry.payment.paymentId ?? "—"}</dd>
            </div>
            <div>
              <dt>Razorpay order</dt>
              <dd>{enquiry.payment.orderId ?? "—"}</dd>
            </div>
            <div>
              <dt>Advance paid</dt>
              <dd>
                {enquiry.payment.paidAt
                  ? new Date(enquiry.payment.paidAt).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>20% balance</dt>
              <dd data-testid="enquiry-balance-status">
                {enquiry.payment.balanceStatus === "Paid"
                  ? `${rupees(balance)} paid`
                  : `${rupees(balance)} pending`}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    );
  }

  if (enquiry.status === "Rejected") {
    return (
      <div className="mw-enq-approval is-rejected" data-testid="enquiry-rejected">
        <XCircle size={20} />
        <div>
          <h3>Customer rejected the estimate</h3>
          <p>
            {enquiry.approval.rejectionReason || "No payment was taken for this booking."}
            {enquiry.approval.rejectedAt ? ` · ${relativeTime(enquiry.approval.rejectedAt)}` : ""}
          </p>
        </div>
      </div>
    );
  }

  if (enquiry.status === "Estimate Sent") {
    return (
      <div className="mw-enq-approval is-waiting" data-testid="enquiry-approval-waiting">
        <Send size={18} />
        <div>
          <h3>Waiting for customer approval</h3>
          <p>
            The estimate for {rupees(lockedAmount || estimateTotals(enquiry).total)} is on the
            customer&apos;s Track Service page. Once they approve, an OTP is sent to their mobile.
          </p>
        </div>
      </div>
    );
  }

  if (enquiry.status === "Approved") {
    return (
      <div className="mw-enq-approval" data-testid="enquiry-approval">
        <div className="mw-enq-section-head">
          <div>
            <span className="mw-enq-section-kicker">Customer approved</span>
            <h3>Verify the OTP to lock the estimate</h3>
          </div>
          <span className="mw-dealer-chip is-progress">
            <KeyRound size={12} /> OTP sent
          </span>
        </div>
        <p className="mw-dealer-field-hint">
          Ask {enquiry.customerName} for the 4-digit OTP shown on their Track Service page. The
          amount stays locked after verification.
        </p>
        <div className="mw-enq-otp-row">
          <label className="mw-dealer-field">
            <span>Customer OTP</span>
            <input
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              maxLength={4}
              placeholder="4-digit OTP"
              autoComplete="one-time-code"
              data-testid="enquiry-otp-input"
            />
          </label>
          <button
            type="button"
            className="mw-dealer-btn is-primary"
            disabled={otp.length !== 4}
            onClick={() =>
              void runOtp(
                verifyEnquiryOtp(session.partnerId, enquiry.id, otp),
                "OTP verified. The estimate is locked and the customer can pay online.",
              )
            }
            data-testid="enquiry-verify-otp"
          >
            <LockKeyhole size={15} /> Verify OTP &amp; lock
          </button>
        </div>
      </div>
    );
  }

  if (enquiry.status === "Estimate Locked") {
    return (
      <div className="mw-enq-approval is-locked" data-testid="enquiry-awaiting-payment">
        <LockKeyhole size={20} />
        <div>
          <h3>Estimate locked — waiting for the 80% advance</h3>
          <p>
            The customer pays {rupees(paymentSplit(lockedAmount).advance)} (80% of ₹
            {lockedAmount.toLocaleString("en-IN")}) online through Razorpay. The job starts after
            that payment, and the last {rupees(paymentSplit(lockedAmount).balance)} is collected
            after the completion OTP. Do not collect cash or accept any offline payment.
          </p>
          <p className="mw-enq-prepaid-notice">
            <ShieldCheck size={14} /> {PREPAID_ONLY_NOTICE}
          </p>
          <button
            type="button"
            className="mw-dealer-btn is-small"
            onClick={() => onDone("Payment status refreshed.")}
            data-testid="enquiry-refresh-payment"
          >
            <CreditCard size={13} /> Refresh prepaid status
          </button>
        </div>
      </div>
    );
  }

  return null;
}

/* ------------------------------------------- phase 4 · delivery handover */

function DeliveryPanel({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const [otp, setOtp] = useState("");
  /** OTP checks go to the server, so their results arrive as promises. */
  const runOtp = async (action: Promise<EnquiryResult>, message: string) => {
    run(await action, message);
  };
  const order = partsOrderForEnquiry(enquiry.id);
  const orderId = order?.id ?? null;
  const needsParts = enquiry.checklist.replaceItems.length > 0;

  // Phase 3 jobs paid before this phase have no auto order yet. Backfill one
  // when the workshop opens the job, so those existing jobs can still move
  // through parts tracking and final delivery.
  useEffect(() => {
    if (enquiry.status !== "Paid" || !needsParts || orderId) return;
    const result = ensureWorkshopPartsOrder({
      id: enquiry.id,
      workshopName: enquiry.workshopName,
      workshopMobile: enquiry.workshopMobile,
      vehicle: enquiry.vehicle,
      vehicleNumber: enquiry.vehicleNumber,
      location: enquiry.location,
      parts: enquiry.checklist.replaceItems.map((item) => ({
        name: item.name,
        qty: item.qty,
        cost: item.cost,
      })),
    });
    if (result.ok && result.order) {
      onDone(`MW Auto Parts order ${result.order.id} created for this paid job.`);
    }
  }, [enquiry, needsParts, orderId, onDone]);

  const finished = enquiry.status === "Delivered" || enquiry.status === "Completed";
  if (enquiry.payment.status !== "Paid" && enquiry.status !== "Ready for Delivery" && !finished) {
    return null;
  }

  const partsReady = !needsParts || order?.status === "Delivered";
  const total = order ? order.items.reduce((sum, item) => sum + item.qty * item.price, 0) : 0;
  const finalShared = Boolean(enquiry.delivery.finalOtpCode && enquiry.delivery.finalOtpSentAt);

  if (finished) {
    return (
      <div className="mw-enq-delivered" data-testid="enquiry-delivered">
        <PackageCheck size={26} />
        <div>
          <span className="mw-enq-section-kicker">Final delivery complete</span>
          <h3>Job Completed · Vehicle Delivered</h3>
          <p>
            The customer&apos;s final OTP was verified and the vehicle was handed over. This job is
            now closed on both dashboards.
          </p>
          <dl className="mw-enq-payment-meta">
            <div>
              <dt>Delivered</dt>
              <dd>
                {enquiry.delivery.deliveredAt
                  ? new Date(enquiry.delivery.deliveredAt).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Final OTP verified</dt>
              <dd>
                {enquiry.delivery.finalOtpVerifiedAt
                  ? new Date(enquiry.delivery.finalOtpVerifiedAt).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Parts order</dt>
              <dd>
                {order ? `${order.id} · ${order.trackingId ?? "No tracking ID"}` : "Not required"}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    );
  }

  return (
    <div className="mw-enq-delivery" data-testid="enquiry-delivery-panel">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Phase 4 · parts &amp; handover</span>
          <h3>
            {enquiry.status === "Ready for Delivery"
              ? "Final OTP handover"
              : "Parts & work completion"}
          </h3>
        </div>
        <span
          className={`mw-dealer-chip ${enquiry.status === "Ready for Delivery" ? "is-ready" : "is-progress"}`}
        >
          {enquiry.status === "Ready for Delivery" ? "Ready for Delivery" : "In workshop"}
        </span>
      </div>

      <div className="mw-enq-workdone" data-testid="enquiry-work-completed-panel">
        {enquiry.workCompletedAt ? (
          <p className="mw-enq-ready-notice" data-testid="enquiry-work-completed">
            <CheckCircle2 size={15} /> Work Completed on{" "}
            {new Date(enquiry.workCompletedAt).toLocaleString("en-IN", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {enquiry.pickup
              ? ` · pickup deadline ${new Date(enquiry.pickup.deadlineAt).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })} · penalty ₹${enquiry.pickup.penaltyPerDay}/day after grace`
              : ""}
            {(() => {
              const state = pickupPenaltyState(enquiry);
              return state.active ? ` · ${state.notice ?? ""}` : "";
            })()}
          </p>
        ) : (
          <div className="mw-enq-delivery-action">
            <div>
              <strong>Work completed in the workshop?</strong>
              <span>
                Mark Work Completed to free a workshop slot for the next enquiry and start the
                customer pickup deadline. This does not require the final 20% payment or pickup.
              </span>
            </div>
            <button
              type="button"
              className="mw-dealer-btn is-primary"
              onClick={() => {
                const result = markWorkCompleted(session.partnerId, enquiry.id);
                if (!result.ok) {
                  run(result, "");
                  return;
                }
                onDone(
                  "Work Completed marked. The customer pickup deadline has started and a workshop slot is now free.",
                );
              }}
              data-testid="enquiry-mark-work-completed"
            >
              <CheckCircle2 size={15} /> Work Completed
            </button>
          </div>
        )}
      </div>

      {(() => {
        const bill = finalBill(enquiry);
        return (
          <div className="mw-enq-final-bill" data-testid="enquiry-final-breakdown">
            <dl className="mw-enq-payment-meta">
              <div>
                <dt>Parts</dt>
                <dd data-testid="enquiry-bill-parts">{rupees(bill.summary.parts)}</dd>
              </div>
              {bill.summary.pickupPenalty > 0 ? (
                <div>
                  <dt>Late pickup penalty</dt>
                  <dd data-testid="enquiry-bill-penalty">{rupees(bill.summary.pickupPenalty)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Labour</dt>
                <dd data-testid="enquiry-bill-labour">{rupees(bill.summary.labour)}</dd>
              </div>
              <div>
                <dt>Discounts</dt>
                <dd data-testid="enquiry-bill-discount">− {rupees(bill.summary.discount)}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd data-testid="enquiry-bill-total">{rupees(bill.summary.total)}</dd>
              </div>
              <div>
                <dt>80% advance paid</dt>
                <dd>{rupees(enquiry.payment.advanceAmount ?? 0)}</dd>
              </div>
              <div>
                <dt>20% balance</dt>
                <dd data-testid="enquiry-bill-balance">{rupees(balanceDue(enquiry))}</dd>
              </div>
            </dl>
            {enquiry.payment.balanceLink ? (
              <p className="mw-dealer-field-hint" data-testid="enquiry-balance-link">
                20% payment link generated · {rupees(enquiry.payment.balanceLink.amount)}{" "}
                {enquiry.payment.balanceLink.provider === "Razorpay" ? "(Razorpay)" : "(preview)"}
              </p>
            ) : null}
          </div>
        );
      })()}

      {needsParts ? (
        order ? (
          <div className="mw-enq-parts-order" data-testid="enquiry-parts-order">
            <div className="mw-enq-parts-order-head">
              <span>
                <Package size={15} /> MW Auto Parts order
              </span>
              <span
                className={`mw-dealer-chip ${
                  order.status === "Delivered"
                    ? "is-delivered"
                    : order.status === "Cancelled"
                      ? "is-cancelled"
                      : "is-parts"
                }`}
              >
                {order.status}
              </span>
            </div>
            <div className="mw-enq-parts-order-grid">
              <div>
                <span>Parts order</span>
                <strong>{order.id}</strong>
              </div>
              <div>
                <span>Courier tracking ID</span>
                <strong data-testid="enquiry-parts-tracking">
                  {order.trackingId ?? "Awaiting tracking ID from the parts shop"}
                </strong>
              </div>
              <div>
                <span>Parts value</span>
                <strong>{rupees(total)}</strong>
              </div>
              <div>
                <span>Order updated</span>
                <strong>{relativeTime(order.updatedAt)}</strong>
              </div>
            </div>
            <ul className="mw-enq-parts-order-items">
              {order.items.map((item, index) => (
                <li key={`${item.name}-${index}`}>
                  <span>
                    {item.name} <small>×{item.qty}</small>
                  </span>
                  <span>{rupees(item.price * item.qty)}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="mw-dealer-btn is-small"
              onClick={() => onDone("Parts order status refreshed.")}
              data-testid="enquiry-refresh-parts"
            >
              <Package size={13} /> Refresh parts status
            </button>
          </div>
        ) : (
          <p className="mw-enq-prepaid-notice">
            <Package size={14} /> The automatic MW Auto Parts order has not loaded yet. Refresh the
            enquiry after the prepaid payment is confirmed.
          </p>
        )
      ) : (
        <p className="mw-dealer-field-hint">
          This job has no replacement parts, so no MW Auto Parts order was needed.
        </p>
      )}

      {enquiry.status === "Paid" ? (
        <div className="mw-enq-delivery-action">
          <div>
            <strong>Work finished in the workshop?</strong>
            <span>
              {needsParts
                ? partsReady
                  ? "The parts order has arrived. Mark the job ready so the customer can inspect it and share the final OTP."
                  : "Waiting for the parts shop to mark the order Delivered. The tracking ID above updates with the courier."
                : "Mark the job ready so the customer can inspect it and share the final OTP."}
            </span>
          </div>
          <button
            type="button"
            className="mw-dealer-btn is-primary"
            disabled={!partsReady}
            onClick={() => {
              void (async () => {
                run(
                  await markReadyForDelivery(session.partnerId, enquiry.id),
                  "Vehicle marked Ready for Delivery. The 20% payment link is ready for the customer.",
                );
              })();
            }}
            data-testid="enquiry-mark-ready"
          >
            <PackageCheck size={15} /> Mark Ready for Delivery
          </button>
        </div>
      ) : null}

      {enquiry.status === "Ready for Delivery" ? (
        <div className="mw-enq-final-otp" data-testid="enquiry-final-otp">
          <p className="mw-enq-ready-notice">
            <Truck size={15} /> {VEHICLE_READY_NOTICE}
          </p>
          {finalShared ? (
            <>
              <p className="mw-dealer-field-hint">
                The customer has inspected the vehicle. Ask for the 4-digit final OTP shown on their
                Track Service page.
              </p>
              <div className="mw-enq-otp-row">
                <label className="mw-dealer-field">
                  <span>Final delivery OTP</span>
                  <input
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 4))}
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="4-digit OTP"
                    autoComplete="one-time-code"
                    data-testid="enquiry-final-otp-input"
                  />
                </label>
                <button
                  type="button"
                  className="mw-dealer-btn is-primary"
                  disabled={otp.length !== 4}
                  onClick={() =>
                    void runOtp(
                      verifyFinalOtp(session.partnerId, enquiry.id, otp),
                      "Final OTP verified. Vehicle delivered and job closed.",
                    )
                  }
                  data-testid="enquiry-verify-final-otp"
                >
                  <KeyRound size={15} /> Verify final OTP &amp; deliver
                </button>
              </div>
            </>
          ) : (
            <p className="mw-dealer-field-hint">
              Waiting for {enquiry.customerName} to inspect the vehicle and tap Share Final OTP on
              Track Service.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function WorkshopTrackingCard({
  enquiry,
  session,
  run,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
}) {
  const profile = workshopProfile(session.partnerId);
  const origin = encodeURIComponent(
    [profile?.name ?? session.business, profile?.addressLine, profile?.city].filter(Boolean).join(", "),
  );
  const destination = encodeURIComponent(enquiry.location || enquiry.pincode || enquiry.city || "");
  const directions = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}`;
  const status = enquiry.tracking?.status ?? null;
  const chat = `https://wa.me/91${enquiry.mobile.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(
    `Hello ${enquiry.customerName}, regarding your ${enquiry.serviceType} for ${enquiry.vehicleNumber} (${enquiry.trackingId}).`,
  )}`;
  const setStatus = (next: "Customer Coming" | "Workshop Picking Up" | "Vehicle Received") => {
    const result = setEnquiryTrackingStatus({
      enquiryId: enquiry.id,
      status: next,
      by: "workshop",
      partnerId: session.partnerId,
    });
    run(
      result,
      result.ok ? `Live tracking updated: ${next}. The customer sees this at once.` : "",
    );
  };
  return (
    <div className="mw-live-track" data-testid={`workshop-live-tracking-${enquiry.id}`}>
      <div className="mw-live-track-head">
        <div>
          <span className="mw-enq-section-kicker">Live tracking</span>
          <h3>
            <Navigation size={15} /> {enquiry.customerName} · {enquiry.vehicleNumber}
          </h3>
        </div>
        <span className="mw-live-track-status" data-testid="workshop-tracking-status">
          {status ?? "Not updated yet"}
        </span>
      </div>
      <p className="mw-live-track-location">
        <MapPin size={14} /> {enquiry.location || 
          [enquiry.pincode, enquiry.city].filter(Boolean).join(" · ") || "Location not shared"}
      </p>
      <div className="mw-live-track-actions">
        <a
          href={directions}
          target="_blank"
          rel="noopener noreferrer"
          className="mw-dealer-btn is-small"
          data-testid="workshop-tracking-directions"
        >
          <Navigation size={13} /> Directions (workshop → customer)
        </a>
        <button
          type="button"
          className={`mw-dealer-btn is-small ${status === "Customer Coming" ? "is-primary" : ""}`}
          onClick={() => setStatus("Customer Coming")}
          data-testid="workshop-tracking-customer-coming"
        >
          Customer Coming
        </button>
        <button
          type="button"
          className={`mw-dealer-btn is-small ${status === "Workshop Picking Up" ? "is-primary" : ""}`}
          onClick={() => setStatus("Workshop Picking Up")}
          data-testid="workshop-tracking-picking-up"
        >
          Workshop Picking Up
        </button>
        <button
          type="button"
          className={`mw-dealer-btn is-small ${status === "Vehicle Received" ? "is-primary" : ""}`}
          onClick={() => setStatus("Vehicle Received")}
          data-testid="workshop-tracking-received"
        >
          Vehicle Received
        </button>
        <a
          href={`tel:${enquiry.mobile}`}
          className="mw-dealer-btn is-small"
          data-testid="workshop-tracking-call"
        >
          <Phone size={13} /> Call
        </a>
        <a
          href={chat}
          target="_blank"
          rel="noopener noreferrer"
          className="mw-dealer-btn is-small"
          data-testid="workshop-tracking-chat"
        >
          <MessageCircle size={13} /> Chat
        </a>
      </div>
      {enquiry.assignment?.mode === "pickup" ? (
        enquiry.pickupAssignment ? (
          enquiry.pickupAssignment.arrivedAt ? (
            <p className="mw-swipe-arrived" role="status" data-testid="workshop-pickup-arrived">
              <CheckCircle2 size={14} /> Arrived · {PICKUP_ARRIVED_NOTICE} Customer notified{" "}
              {relativeTime(enquiry.pickupAssignment.arrivedAt)}.
            </p>
          ) : (
            <ArrivedSwipe
              onArrived={() => {
                const result = markPickupArrived(session.partnerId, enquiry.id);
                run(
                  result,
                  result.ok ? `Arrived. Customer notified: ${PICKUP_ARRIVED_NOTICE}` : "",
                );
              }}
            />
          )
        ) : (
          <p className="mw-dealer-field-hint" data-testid="workshop-pickup-unassigned">
            Assign a pickup person above to start live tracking and enable the Arrived swipe.
          </p>
        )
      ) : null}
    </div>
  );
}

/* -------------------------------------- extra parts & labour discount */

const EXTRA_CHIP: Record<string, string> = {
  Pending: "is-pending",
  Approved: "is-delivered",
  Rejected: "is-cancelled",
};

/**
 * Extra work found after the handover, plus the customer's labour-only
 * discount ask. An approved part is not charged now; it joins the final 20%.
 */
function ExtrasPanel({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [labour, setLabour] = useState("");
  const [reason, setReason] = useState("");
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explanation, setExplanation] = useState("");

  const live = enquiry.status === "Paid" || enquiry.status === "Ready for Delivery";
  const bill = finalBill(enquiry);
  const request = enquiry.discountRequest;

  const submit = () => {
    const result = requestExtraPart(session.partnerId, enquiry.id, {
      name,
      cost: Number(cost),
      labour: Number(labour),
      reason,
    });
    if (!result.ok) {
      run(result, "");
      return;
    }
    setName("");
    setCost("");
    setLabour("");
    setReason("");
    setShowForm(false);
    onDone("Extra part sent to the customer for approval. It is billed with the final 20%.");
  };

  const askAgain = (partId: string) => {
    const result = reRequestExtraPart(session.partnerId, enquiry.id, partId, explanation);
    if (!result.ok) {
      run(result, "");
      return;
    }
    setExplainingId(null);
    setExplanation("");
    onDone("Request sent again with your explanation. The customer sees a new alert.");
  };

  return (
    <div className="mw-enq-accept" data-testid="enquiry-extras">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Extra parts &amp; labour discount</span>
          <h3>Requests after the advance</h3>
        </div>
        <span className={`mw-dealer-chip ${bill.pendingExtraParts > 0 || bill.pendingDiscount ? "is-pending" : "is-ready"}`}>
          <Package size={12} />{" "}
          {bill.pendingExtraParts + (bill.pendingDiscount ? 1 : 0)} waiting
        </span>
      </div>

      <p className="mw-dealer-field-hint">
        Nothing is charged when the customer approves an extra part. The part cost and its labour
        join the final 20% bill. A labour discount never touches the parts cost.
      </p>

      <dl className="mw-enq-extra-bill" data-testid="enquiry-final-bill">
        <div>
          <dt>Original labour</dt>
          <dd>{rupees(bill.originalLabour)}</dd>
        </div>
        <div className="is-discount">
          <dt>Labour discount {bill.discountSource === "customer" ? "(customer ask)" : ""}</dt>
          <dd>− {rupees(bill.discount)}</dd>
        </div>
        <div className="is-total">
          <dt>New labour total</dt>
          <dd>{rupees(bill.newLabour)}</dd>
        </div>
        <div>
          <dt>Parts (unchanged)</dt>
          <dd>{rupees(bill.parts)}</dd>
        </div>
        {bill.material > 0 ? (
          <div>
            <dt>Repair material used</dt>
            <dd>{rupees(bill.material)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Approved extra parts</dt>
          <dd>{rupees(bill.extraPartsCost)}</dd>
        </div>
        {bill.replaced.length > 0 ? (
          <div>
            <dt>Replaced parts (with type)</dt>
            <dd data-testid="enquiry-bill-replaced">
              {bill.replaced.map((part) => `${part.name} — ${part.type}`).join(", ")}
            </dd>
          </div>
        ) : null}
        <div className="is-total">
          <dt>Final bill total</dt>
          <dd>{rupees(bill.total)}</dd>
        </div>
        <div>
          <dt>80% advance paid</dt>
          <dd>{rupees(enquiry.payment.advanceAmount ?? 0)}</dd>
        </div>
        <div className="is-total">
          <dt>Balance in final 20%</dt>
          <dd data-testid="enquiry-final-balance">{rupees(balanceDue(enquiry))}</dd>
        </div>
      </dl>

      {enquiry.extraParts.length === 0 ? (
        <p className="mw-dealer-empty">No extra parts requested yet.</p>
      ) : (
        <ul className="mw-enq-locked-list" data-testid="enquiry-extra-list">
          {enquiry.extraParts.map((part) => (
            <li key={part.id} className="mw-enq-extra-item" data-testid={`enquiry-extra-${part.id}`}>
              <div>
                <span>
                  {part.name} · parts {rupees(part.cost)} · labour {rupees(part.labour)}
                </span>
                <small>{part.reason}</small>
                {part.explanation ? <small>Asked again: {part.explanation}</small> : null}
                {part.rejectionReason ? <small>Rejected: {part.rejectionReason}</small> : null}
              </div>
              <span className={`mw-dealer-chip ${EXTRA_CHIP[part.status] ?? "is-pending"}`}>
                {part.status}
              </span>
              {part.status === "Rejected" && live ? (
                explainingId === part.id ? (
                  <div className="mw-enq-extra-form">
                    <input
                      value={explanation}
                      onChange={(event) => setExplanation(event.target.value)}
                      maxLength={300}
                      placeholder="Why this part is important"
                      data-testid={`enquiry-extra-explanation-${part.id}`}
                    />
                    <button
                      type="button"
                      className="mw-dealer-btn is-primary is-small"
                      onClick={() => askAgain(part.id)}
                      data-testid={`enquiry-extra-resend-${part.id}`}
                    >
                      <Send size={13} /> Send again
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mw-dealer-btn is-small"
                    onClick={() => {
                      setExplainingId(part.id);
                      setExplanation(part.explanation);
                    }}
                    data-testid={`enquiry-extra-rerequest-${part.id}`}
                  >
                    Re-Request with Explanation
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {live ? (
        showForm ? (
          <div className="mw-enq-extra-form" data-testid="enquiry-extra-form">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Part name"
              aria-label="Extra part name"
              data-testid="enquiry-extra-name"
            />
            <input
              value={cost}
              onChange={(event) => setCost(event.target.value)}
              inputMode="numeric"
              placeholder="Part cost ₹"
              aria-label="Extra part cost"
              data-testid="enquiry-extra-cost"
            />
            <input
              value={labour}
              onChange={(event) => setLabour(event.target.value)}
              inputMode="numeric"
              placeholder="Labour ₹"
              aria-label="Extra part labour"
              data-testid="enquiry-extra-labour"
            />
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Reason for the customer"
              aria-label="Extra part reason"
              maxLength={300}
              data-testid="enquiry-extra-reason"
            />
            <button
              type="button"
              className="mw-dealer-btn is-primary is-small"
              onClick={submit}
              data-testid="enquiry-extra-send"
            >
              <Send size={13} /> Send to customer
            </button>
            <button
              type="button"
              className="mw-dealer-btn is-small"
              onClick={() => setShowForm(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="mw-dealer-btn is-primary is-small"
            onClick={() => setShowForm(true)}
            data-testid="enquiry-extra-open"
          >
            <Plus size={13} /> Request Extra Part
          </button>
        )
      ) : null}

      {request ? (
        <div className="mw-enq-discount-request" data-testid="enquiry-discount-request">
          <div>
            <span className="mw-enq-section-kicker">Customer discount request</span>
            <p>
              {request.mode === "percent"
                ? `${request.value}% off labour`
                : `${rupees(request.value)} off labour`}{" "}
              · {rupees(request.amount)} on labour only
            </p>
            {request.note ? <small>{request.note}</small> : null}
          </div>
          {request.status === "Pending" && live ? (
            <div className="mw-enq-otp-row">
              <button
                type="button"
                className="mw-dealer-btn is-primary is-small"
                onClick={() =>
                  run(
                    respondLabourDiscount(session.partnerId, enquiry.id, "accept"),
                    "Discount accepted on labour only. The final bill is updated.",
                  )
                }
                data-testid="enquiry-discount-accept"
              >
                <CheckCircle2 size={13} /> Accept
              </button>
              <button
                type="button"
                className="mw-dealer-btn is-small is-danger"
                onClick={() =>
                  run(
                    respondLabourDiscount(session.partnerId, enquiry.id, "reject"),
                    "Discount request rejected.",
                  )
                }
                data-testid="enquiry-discount-reject"
              >
                <XCircle size={13} /> Reject
              </button>
            </div>
          ) : (
            <span className={`mw-dealer-chip ${request.status === "Accepted" ? "is-delivered" : "is-cancelled"}`}>
              {request.status}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------- repair cost breakdown */

// Photos and videos go to Supabase Storage and only the public URL is saved on
// the line, so the synced job record stays small.
const prepareRepairPhoto = (file: File): Promise<string> => uploadProofPhoto(file);
const prepareRepairVideo = (file: File): Promise<string> => uploadProofVideo(file);

const LIVE_REPAIR_STATUSES = ["Vehicle Received", "Estimate Sent", "Paid", "Ready for Delivery"];

/**
 * "Repaired" action per part. The workshop enters the repair labour and the
 * material cost, and the total is added to the final bill once.
 */
function RepairChargesPanel({
  enquiry,
  session,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [targetMode, setTargetMode] = useState<"repair" | "replace">("repair");
  const rows: { kind: "repair" | "replace"; item: EnquiryLine }[] = [
    ...enquiry.checklist.repairItems.map((item) => ({ kind: "repair" as const, item })),
    ...enquiry.checklist.replaceItems.map((item) => ({ kind: "replace" as const, item })),
  ];
  if (rows.length === 0) return null;

  const live = LIVE_REPAIR_STATUSES.includes(enquiry.status);
  const target = rows.find((row) => row.item.id === targetId) ?? null;
  const repaired = rows.filter((row) => row.item.repair);
  const replaced = rows.filter((row) => row.item.replacement);
  const openForm = (id: string, mode: "repair" | "replace") => {
    setTargetId(id);
    setTargetMode(mode);
  };

  return (
    <div className="mw-enq-accept" data-testid="enquiry-repair-panel">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Repair charges</span>
          <h3>Repaired parts</h3>
        </div>
        <span className={`mw-dealer-chip ${repaired.length + replaced.length > 0 ? "is-delivered" : "is-pending"}`}>
          <Wrench size={12} /> {repaired.length} repaired · {replaced.length} replaced
        </span>
      </div>

      <p className="mw-dealer-field-hint">
        Mark a part as Repaired to add its labour and material cost. Mark a part as Replaced to save
        the replacement type (New or Used) and the before and after photos. The customer sees the
        proof on Track Service, and the type stays on the final bill.
      </p>

      <ul className="mw-enq-locked-list" data-testid="enquiry-repair-list">
        {rows.map(({ kind, item }) => (
          <li key={`${kind}-${item.id}`} className="mw-enq-extra-item">
            <div>
              <span>
                {item.name} <small>×{item.qty}</small>
              </span>
              {item.replacement ? (
                <small data-testid={`enquiry-replacement-cost-${item.id}`}>
                  Replaced · {item.replacement.type} part · {rupees(lineTotal(item))}
                  {item.replacement.note ? ` · ${item.replacement.note}` : ""}
                </small>
              ) : item.repair ? (
                <small data-testid={`enquiry-repair-cost-${item.id}`}>
                  Repair cost {rupees(lineTotal(item))} (labour {rupees(item.repair.labour)} +
                  material {rupees(item.repair.material)})
                </small>
              ) : (
                <small>Not repaired or replaced yet · {rupees(item.qty * item.cost)}</small>
              )}
            </div>
            <span
              className={`mw-dealer-chip ${item.repair || item.replacement ? "is-delivered" : "is-pending"}`}
              data-testid={`enquiry-repair-status-${item.id}`}
            >
              {item.replacement
                ? item.replacement.type === "New"
                  ? "New part"
                  : "Used part"
                : item.repair
                  ? "Repaired"
                  : "Pending"}
            </span>
            {live ? (
              <div className="mw-enq-repair-actions">
                <button
                  type="button"
                  className="mw-dealer-btn is-small"
                  onClick={() => openForm(item.id, "repair")}
                  data-testid={`enquiry-repair-mark-${item.id}`}
                >
                  <Wrench size={13} /> {item.repair ? "Edit repair cost" : "Repaired"}
                </button>
                <button
                  type="button"
                  className="mw-dealer-btn is-small"
                  onClick={() => openForm(item.id, "replace")}
                  data-testid={`enquiry-replace-mark-${item.id}`}
                >
                  <PackageCheck size={13} /> {item.replacement ? "Edit replacement proof" : "Replaced"}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {target && targetMode === "repair" ? (
        <RepairCostForm
          key={`${target.kind}-${target.item.id}`}
          enquiry={enquiry}
          session={session}
          kind={target.kind}
          item={target.item}
          onClose={() => setTargetId(null)}
          run={run}
          onDone={onDone}
        />
      ) : null}

      {target && targetMode === "replace" ? (
        <ReplacementProofForm
          key={`replace-${target.kind}-${target.item.id}`}
          enquiry={enquiry}
          session={session}
          kind={target.kind}
          item={target.item}
          onClose={() => setTargetId(null)}
          run={run}
          onDone={onDone}
        />
      ) : null}
    </div>
  );
}

function RepairCostForm({
  enquiry,
  session,
  kind,
  item,
  onClose,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  kind: "repair" | "replace";
  item: EnquiryLine;
  onClose: () => void;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const saved = item.repair ?? null;
  const [labour, setLabour] = useState(String(saved?.labour ?? item.qty * item.cost));
  const [material, setMaterial] = useState(saved ? String(saved.material) : "");
  const [beforePhoto, setBeforePhoto] = useState<string | null>(saved?.beforePhoto ?? null);
  const [afterPhoto, setAfterPhoto] = useState<string | null>(saved?.afterPhoto ?? null);
  const [video, setVideo] = useState<string | null>(saved?.video ?? null);
  const [videoName, setVideoName] = useState(saved?.videoName ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState<"photo" | "video" | null>(null);
  const engine = isEnginePart(enquiry, item);
  const total = Math.max(0, Number(labour) || 0) + Math.max(0, Number(material) || 0);

  const pickPhoto = async (file: File | undefined, apply: (value: string) => void) => {
    if (!file) return;
    try {
      setProblem(null);
      setUploading("photo");
      apply(await prepareRepairPhoto(file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That photo could not be uploaded.");
    } finally {
      setUploading(null);
    }
  };

  const pickVideo = async (file: File | undefined) => {
    if (!file) return;
    try {
      setProblem(null);
      setUploading("video");
      setVideo(await prepareRepairVideo(file));
      setVideoName(file.name.slice(0, 80));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That video could not be uploaded.");
    } finally {
      setUploading(null);
    }
  };

  const save = () => {
    const result = markLineRepaired(session.partnerId, enquiry.id, kind, item.id, {
      labour: Number(labour),
      material: Number(material || 0),
      beforePhoto,
      afterPhoto,
      video,
      videoName,
    });
    if (!result.ok) {
      run(result, "");
      return;
    }
    onDone(`Repair cost saved for ${item.name}. Total ${rupees(total)} added to the final bill.`);
    onClose();
  };

  return (
    <div className="mw-enq-repair-form" data-testid="enquiry-repair-form">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Repair Cost Breakdown</span>
          <h3>{item.name}</h3>
        </div>
        <span className="mw-dealer-chip is-delivered">
          <Wrench size={12} /> Repaired
        </span>
      </div>

      {problem ? (
        <p className="mw-dealer-error" role="alert">
          {problem}
        </p>
      ) : null}

      <div className="mw-enq-repair-grid">
        <label className="mw-dealer-field">
          <span>Repair Labour Cost (₹)</span>
          <input
            value={labour}
            onChange={(event) => setLabour(event.target.value)}
            inputMode="numeric"
            data-testid="enquiry-repair-labour"
          />
        </label>
        <label className="mw-dealer-field">
          <span>Material / Spare Used Cost (₹) — optional</span>
          <input
            value={material}
            onChange={(event) => setMaterial(event.target.value)}
            inputMode="numeric"
            placeholder="0"
            data-testid="enquiry-repair-material"
          />
        </label>
        <div className="mw-enq-repair-total" data-testid="enquiry-repair-total">
          <span>Total Repair Cost</span>
          <strong>{rupees(total)}</strong>
          <small>
            Labour {rupees(Math.max(0, Number(labour) || 0))} + Material{" "}
            {rupees(Math.max(0, Number(material) || 0))}
          </small>
        </div>
      </div>

      <div className="mw-enq-repair-media">
        <label className="mw-dealer-field">
          <span>Before photo (up to 5 MB)</span>
          <input
            type="file"
            accept="image/*"
            onChange={(event) => void pickPhoto(event.target.files?.[0], setBeforePhoto)}
            data-testid="enquiry-repair-before"
          />
        </label>
        <label className="mw-dealer-field">
          <span>After photo (up to 5 MB)</span>
          <input
            type="file"
            accept="image/*"
            onChange={(event) => void pickPhoto(event.target.files?.[0], setAfterPhoto)}
            data-testid="enquiry-repair-after"
          />
        </label>
        {engine ? (
          <label className="mw-dealer-field">
            <span>Engine video (optional, up to 20 MB)</span>
            <input
              type="file"
              accept="video/*"
              onChange={(event) => void pickVideo(event.target.files?.[0])}
              data-testid="enquiry-repair-video"
            />
          </label>
        ) : null}
      </div>

      <div className="mw-enq-repair-previews">
        {beforePhoto ? (
          <figure>
            <img src={beforePhoto} alt={`Before repair · ${item.name}`} />
            <figcaption>Before</figcaption>
          </figure>
        ) : null}
        {afterPhoto ? (
          <figure>
            <img src={afterPhoto} alt={`After repair · ${item.name}`} />
            <figcaption>After</figcaption>
          </figure>
        ) : null}
        {video ? (
          <figure>
            <video src={video} controls muted playsInline />
            <figcaption>{videoName || "Video"}</figcaption>
          </figure>
        ) : null}
      </div>

      <div className="mw-enq-otp-row">
        <button
          type="button"
          className="mw-dealer-btn is-primary"
          onClick={save}
          disabled={uploading !== null}
          data-testid="enquiry-repair-save"
        >
          {uploading ? <Loader2 className="mw-spin" size={15} /> : <CheckCircle2 size={15} />}
          {uploading ? "Uploading…" : "Save repair cost"}
        </button>
        <button type="button" className="mw-dealer-btn is-small" onClick={onClose}>
          Cancel
        </button>
      </div>
      <p className="mw-dealer-field-hint">
        Photos and videos are uploaded to secure storage, so only their link is saved with the job.
        The customer sees the before and after photo, the video for engine work, and this price
        breakdown on Track Service.
      </p>
    </div>
  );
}

/**
 * "Replaced" action per part. The workshop saves the replacement type and the
 * two proof photos. Both photos are required before the proof can be saved.
 */
function ReplacementProofForm({
  enquiry,
  session,
  kind,
  item,
  onClose,
  run,
  onDone,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  kind: "repair" | "replace";
  item: EnquiryLine;
  onClose: () => void;
  run: (result: EnquiryResult, message: string) => void;
  onDone: (message: string) => void;
}) {
  const saved = item.replacement ?? null;
  const [type, setType] = useState<"New" | "Used">(saved?.type ?? "New");
  const [beforePhoto, setBeforePhoto] = useState<string | null>(saved?.beforePhoto ?? null);
  const [afterPhoto, setAfterPhoto] = useState<string | null>(saved?.afterPhoto ?? null);
  const [note, setNote] = useState(saved?.note ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState<"before" | "after" | null>(null);

  const pickPhoto = async (
    file: File | undefined,
    slot: "before" | "after",
    apply: (value: string) => void,
  ) => {
    if (!file) return;
    try {
      setProblem(null);
      setUploading(slot);
      apply(await prepareRepairPhoto(file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That photo could not be uploaded.");
    } finally {
      setUploading(null);
    }
  };

  const save = () => {
    if (!beforePhoto) {
      setProblem("Add the before photo of the old part. It is required.");
      return;
    }
    if (!afterPhoto) {
      setProblem("Add the after photo of the installed part. It is required.");
      return;
    }
    const result = markLineReplaced(session.partnerId, enquiry.id, kind, item.id, {
      type,
      beforePhoto,
      afterPhoto,
      note,
    });
    if (!result.ok) {
      run(result, "");
      return;
    }
    onDone(`${item.name} saved as a ${type.toLowerCase()} replacement, with before and after proof.`);
    onClose();
  };

  return (
    <div className="mw-enq-repair-form" data-testid="enquiry-replacement-form">
      <div className="mw-enq-section-head">
        <div>
          <span className="mw-enq-section-kicker">Replacement Proof</span>
          <h3>{item.name}</h3>
        </div>
        <span className={`mw-dealer-chip ${type === "New" ? "is-delivered" : "is-pending"}`}>
          <PackageCheck size={12} /> {type} part
        </span>
      </div>

      {problem ? (
        <p className="mw-dealer-error" role="alert" data-testid="enquiry-replacement-error">
          {problem}
        </p>
      ) : null}

      <div className="mw-enq-repair-grid">
        <label className="mw-dealer-field">
          <span>Replacement Type</span>
          <select
            value={type}
            onChange={(event) => setType(event.target.value === "Used" ? "Used" : "New")}
            data-testid="enquiry-replace-type"
          >
            <option value="New">New</option>
            <option value="Used">Used</option>
          </select>
        </label>
        <label className="mw-dealer-field">
          <span>Note — optional</span>
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            placeholder="Example: OEM part, 6 month warranty"
            data-testid="enquiry-replace-note"
          />
        </label>
      </div>

      <div className="mw-enq-repair-media">
        <label className="mw-dealer-field">
          <span>Before photo · old part (required, up to 5 MB)</span>
          <input
            type="file"
            accept="image/*"
            onChange={(event) =>
              void pickPhoto(event.target.files?.[0], "before", setBeforePhoto)
            }
            data-testid="enquiry-replace-before"
          />
        </label>
        <label className="mw-dealer-field">
          <span>After photo · installed part (required, up to 5 MB)</span>
          <input
            type="file"
            accept="image/*"
            onChange={(event) => void pickPhoto(event.target.files?.[0], "after", setAfterPhoto)}
            data-testid="enquiry-replace-after"
          />
        </label>
      </div>

      <div className="mw-enq-repair-previews">
        {beforePhoto ? (
          <figure>
            <img src={beforePhoto} alt={`Before replacement · ${item.name}`} />
            <figcaption>Before / Removed</figcaption>
          </figure>
        ) : null}
        {afterPhoto ? (
          <figure>
            <img src={afterPhoto} alt={`After replacement · ${item.name}`} />
            <figcaption>After / Installed</figcaption>
          </figure>
        ) : null}
      </div>

      <div className="mw-enq-otp-row">
        <button
          type="button"
          className="mw-dealer-btn is-primary"
          onClick={save}
          disabled={uploading !== null}
          data-testid="enquiry-replace-save"
        >
          {uploading ? <Loader2 className="mw-spin" size={15} /> : <CheckCircle2 size={15} />}
          {uploading ? "Uploading…" : "Save replacement proof"}
        </button>
        <button type="button" className="mw-dealer-btn is-small" onClick={onClose}>
          Cancel
        </button>
      </div>
      <p className="mw-dealer-field-hint">
        Both photos are required. They are uploaded to secure storage and only their link is saved
        with the job. The customer sees the photos and the {type.toLowerCase()} part badge on Track
        Service.
      </p>
    </div>
  );
}

function DetailedJobCard({
  enquiry,
  session,
  run,
}: {
  enquiry: WorkshopEnquiry;
  session: PartnerSession;
  run: (result: EnquiryResult, message: string) => void;
}) {
  const [inspectionNotes, setInspectionNotesState] = useState(enquiry.inspectionNotes ?? "");
  const [odometer, setOdometerState] = useState(
    enquiry.odometerKm !== null && enquiry.odometerKm !== undefined ? String(enquiry.odometerKm) : "",
  );
  const [labour, setLabourState] = useState(
    enquiry.labourCharges !== null && enquiry.labourCharges !== undefined ? String(enquiry.labourCharges) : "",
  );

  const saveInspection = () => {
    run(setInspectionNotes(session.partnerId, enquiry.id, inspectionNotes), "Inspection notes saved.");
  };
  const saveOdometer = () => {
    const value = Number(odometer);
    run(setOdometer(session.partnerId, enquiry.id, value), "Odometer saved.");
  };
  const saveLabour = () => {
    const value = Number(labour);
    run(setLabourCharges(session.partnerId, enquiry.id, value), "Labour charges saved.");
  };

  const tat = enquiryTat(enquiry);
  const totals = estimateTotals(enquiry);
  const bill = finalBill(enquiry);
  const split = paymentSplit(bill.summary.total);

  return (
    <section className="mw-dealer-panel is-wide" data-testid="detailed-job-card">
      <div className="mw-dealer-panel-head">
        <div>
          <h2>Detailed Job Card</h2>
          <p>Auto-filled customer data, workshop entries and auto-calculated totals.</p>
        </div>
      </div>

      <div className="mw-partner-facts">
        <div><span>Auto-filled: Customer Name</span><strong>{enquiry.customerName}</strong></div>
        <div><span>Auto-filled: Mobile</span><strong>{enquiry.mobile}</strong></div>
        <div><span>Auto-filled: Vehicle Registration</span><strong>{enquiry.vehicleNumber}</strong></div>
        <div><span>Auto-filled: Model</span><strong>{enquiry.vehicle}</strong></div>
        <div><span>Auto-filled: Fuel</span><strong>{enquiry.fuel}</strong></div>
        <div><span>Auto-filled: Chassis (optional)</span><strong>{enquiry.chassisNumber || "Not added"}</strong></div>
        <div><span>Auto-filled: Service Type</span><strong>{enquiry.serviceType}</strong></div>
        <div><span>Auto-filled: Problem Description</span><strong>{enquiry.issue || "No issue description"}</strong></div>
        <div><span>Auto-filled: Customer Photos/Voice Note</span><strong>{enquiry.media ? "Attached" : "None"}</strong></div>
        <div><span>Auto-filled: AI Mechanic Diagnosis</span><strong>{enquiry.aiDetectedIssue || "None"}</strong></div>
        <div><span>Auto-filled: Approved Estimate</span><strong>{enquiry.approval.lockedTotal !== null ? rupees(enquiry.approval.lockedTotal) : "Not approved"}</strong></div>
      </div>

      <div className="mw-partner-detail-grid">
        <div className="mw-partner-block">
          <h3>Manually added (by workshop)</h3>
          <label className="mw-dealer-field">
            <span>Inspection Notes</span>
            <textarea
              value={inspectionNotes}
              onChange={(event) => setInspectionNotesState(event.target.value)}
              rows={3}
              data-testid="job-inspection-notes"
            />
          </label>
          <button type="button" className="mw-dealer-btn is-small" onClick={saveInspection} data-testid="job-inspection-save">
            Save inspection notes
          </button>

          <label className="mw-dealer-field">
            <span>Odometer (KM)</span>
            <input
              value={odometer}
              onChange={(event) => setOdometerState(event.target.value)}
              inputMode="numeric"
              data-testid="job-odometer"
            />
          </label>
          <button type="button" className="mw-dealer-btn is-small" onClick={saveOdometer} data-testid="job-odometer-save">
            Save odometer
          </button>

          <label className="mw-dealer-field">
            <span>Labour Charges</span>
            <input
              value={labour}
              onChange={(event) => setLabourState(event.target.value)}
              inputMode="numeric"
              data-testid="job-labour-charges"
            />
          </label>
          <button type="button" className="mw-dealer-btn is-small" onClick={saveLabour} data-testid="job-labour-save">
            Save labour charges
          </button>

          <p className="mw-dealer-field-hint">Before/After Photos: recorded in repair/replacement proof sections.</p>
          <p className="mw-dealer-field-hint">Parts Used (New/Used + cost): recorded in parts used and replacement proof sections.</p>
          <p className="mw-dealer-field-hint">Extra Parts Request: available in the extras panel.</p>
          <p className="mw-dealer-field-hint">Discount Request: available in the discount request panel.</p>
          <p className="mw-dealer-field-hint">Pickup Assignment: available in the pickup assign panel.</p>
          <p className="mw-dealer-field-hint">Work Status: {WORKSHOP_STATUS_LABEL[enquiry.status]}</p>
          <p className="mw-dealer-field-hint">Mechanic Notes: recorded in the mechanic notes section.</p>
        </div>

        <div className="mw-partner-block">
          <h3>Auto-calculated</h3>
          <div className="mw-partner-facts">
            <div><span>80% Advance</span><strong data-testid="job-advance">{rupees(split.advance)}</strong></div>
            <div><span>20% Balance</span><strong data-testid="job-balance">{rupees(split.balance)}</strong></div>
            <div><span>Total Bill</span><strong data-testid="job-total-bill">{rupees(bill.summary.total)}</strong></div>
            <div><span>TAT Deadline</span><strong data-testid="job-tat-deadline">{tat.standardTat}</strong></div>
            <div><span>Late Pickup Penalty</span><strong data-testid="job-late-penalty">{rupees(bill.summary.pickupPenalty)}</strong></div>
          </div>
        </div>
      </div>
    </section>
  );
}
