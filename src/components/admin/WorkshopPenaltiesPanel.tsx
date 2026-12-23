import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";

import { rupees } from "@/lib/dealer-format";
import {
  allWorkshopEnquiries,
  pickupPenaltyState,
  waivePickupPenalty,
} from "@/lib/workshop-enquiries";

const when = (iso: string | null) => {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/**
 * Admin → Payouts → Pickup penalties: every job that has a pickup deadline,
 * with the live late pickup penalty and a manual waive action.
 */
export function WorkshopPenaltiesPanel({
  onError,
  onFlash,
}: {
  onError: (message: string) => void;
  onFlash: (message: string) => void;
}) {
  const [version, setVersion] = useState(0);
  const rows = useMemo(
    () =>
      allWorkshopEnquiries()
        .filter((enquiry) => Boolean(enquiry.pickup))
        .map((enquiry) => ({
          enquiry,
          pickup: enquiry.pickup!,
          state: pickupPenaltyState(enquiry),
        }))
        .sort((a, b) => b.pickup.workCompletedAt.localeCompare(a.pickup.workCompletedAt)),
    [version],
  );

  const waive = (enquiryId: string, customerName: string) => {
    const result = waivePickupPenalty(enquiryId);
    if (!result.ok) {
      onError(result.error);
      return;
    }
    onError("");
    onFlash(`Late pickup penalty waived for ${customerName}. The final bill is updated.`);
    setVersion((value) => value + 1);
  };

  return (
    <section className="mw-dealer-panel" data-testid="workshop-penalties-panel">
      <div className="mw-dealer-panel-head">
        <div>
          <h2>
            <Clock size={15} /> Late pickup penalties
          </h2>
          <p>
            Jobs marked Work Completed get a pickup deadline and a grace period. After the grace
            period the daily penalty joins the customer&apos;s final bill. Waive it here manually if
            the customer had a genuine reason.
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="mw-dealer-empty" data-testid="workshop-penalties-empty">
          No job has been marked Work Completed yet. Pickup deadlines and penalties appear here as
          soon as a workshop marks work completed.
        </p>
      ) : (
        <div className="mw-dealer-tablewrap">
          <table className="mw-dealer-table" data-testid="workshop-penalties-table">
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Customer</th>
                <th scope="col">Workshop</th>
                <th scope="col">Pickup deadline</th>
                <th scope="col">Grace ends</th>
                <th scope="col">Penalty</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ enquiry, pickup, state }) => (
                <tr key={enquiry.id} data-testid={`penalty-row-${enquiry.id}`}>
                  <td>
                    <strong>{enquiry.id}</strong>
                    <div className="is-muted">
                      {enquiry.vehicleNumber} · {enquiry.serviceType}
                    </div>
                  </td>
                  <td>
                    <strong>{enquiry.customerName}</strong>
                    <div className="is-muted">{enquiry.mobile}</div>
                  </td>
                  <td>{enquiry.workshopName ?? "—"}</td>
                  <td>{when(pickup.deadlineAt)}</td>
                  <td>{when(pickup.graceEndsAt)}</td>
                  <td className="is-num">
                    {state.penaltyAmount > 0 ? (
                      <strong data-testid={`penalty-amount-${enquiry.id}`}>
                        {rupees(state.penaltyAmount)}
                      </strong>
                    ) : (
                      `${rupees(pickup.penaltyPerDay)}/day`
                    )}
                  </td>
                  <td>
                    {pickup.penaltyWaived ? (
                      <span className="mw-dealer-chip is-cancelled">Waived</span>
                    ) : pickup.pickedUpAt ? (
                      <span className="mw-dealer-chip is-delivered">
                        Picked up{state.penaltyAmount > 0 ? ` · ${rupees(state.penaltyAmount)}` : ""}
                      </span>
                    ) : state.phase === "penalty" ? (
                      <span className="mw-dealer-chip is-overdue">
                        <AlertTriangle size={12} /> Penalty active
                      </span>
                    ) : state.phase === "grace" ? (
                      <span className="mw-dealer-chip is-pending">Grace period</span>
                    ) : (
                      <span className="mw-dealer-chip is-progress">Awaiting pickup</span>
                    )}
                  </td>
                  <td>
                    {pickup.penaltyWaived ? (
                      <span className="is-muted">
                        <CheckCircle2 size={12} /> Waived {when(pickup.penaltyWaivedAt)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="mw-dealer-btn is-small"
                        onClick={() => waive(enquiry.id, enquiry.customerName)}
                        data-testid={`penalty-waive-${enquiry.id}`}
                      >
                        Waive penalty
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
