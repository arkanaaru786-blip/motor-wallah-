import { useEffect, useState } from "react";
import { Bell, CheckCircle2, Hammer, Wrench } from "lucide-react";
import { toast } from "sonner";

import { rupees, relativeTime, shortDate } from "@/lib/dealer-format";
import type { PartnerSession } from "@/lib/partner-session";
import { confirmShopOrderFitter, readShopOrders, type ShopOrder } from "@/lib/shop-orders";

/**
 * Fitter jobs — the decor installation desk.
 *
 * A decor checkout books a registered fitter. That booking lands here with the
 * order, the vehicle-side details and the fitting charge the customer was
 * quoted; confirming it flips the customer's order to "Fitter Assigned /
 * confirmed". New bookings raise an in-app alert when the desk opens.
 */

const decorJobs = (): ShopOrder[] =>
  readShopOrders().filter((order) => order.itemType === "decor" && order.fitter);

export function FitterJobs({ session }: { session: PartnerSession }) {
  const [jobs, setJobs] = useState<ShopOrder[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const next = decorJobs();
    setJobs(next);
    const pending = next.filter((job) => job.fitter?.status === "Assigned");
    // The fitter is told about the job the moment the desk opens.
    if (pending.length > 0) {
      toast(`${pending.length} new fitting job${pending.length === 1 ? "" : "s"}`, {
        description: `${pending[0]!.id} · ${pending[0]!.fitter?.name} · fitting ${rupees(
          pending[0]!.fitter?.charge ?? 0,
        )}`,
        duration: 6000,
        closeButton: true,
      });
    }
  }, []);

  const reload = () => setJobs(decorJobs());

  const confirm = (job: ShopOrder) => {
    const result = confirmShopOrderFitter(job.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`Fitting job ${job.id} confirmed — the customer now sees “Fitter Assigned”.`);
    reload();
  };

  const pending = jobs.filter((job) => job.fitter?.status === "Assigned");
  const confirmed = jobs.filter((job) => job.fitter?.status === "Confirmed");
  const myPending = pending.filter((job) => job.fitter?.id === session.partnerId);

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Fitter jobs</h1>
          <p>
            Decor installations booked at checkout, with the order details and the fitting charge
            the customer was quoted. Confirm a job to put “Fitter Assigned” on their order.
          </p>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="fitter-jobs-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="fitter-jobs-error">
          {error}
        </p>
      ) : null}

      {pending.length > 0 ? (
        <p className="mw-dealer-scope-note" data-testid="fitter-jobs-alert">
          <Bell size={15} aria-hidden="true" />
          <span>
            {pending.length} fitting job{pending.length === 1 ? "" : "s"} waiting on this desk
            {myPending.length > 0
              ? `, including ${myPending.length} booked with ${session.business}.`
              : "."}
          </span>
        </p>
      ) : null}

      <section className="mw-dealer-kpis">
        <article className="mw-dealer-kpi is-hero">
          <header>
            <span className="mw-dealer-kpi-icon">
              <Hammer size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Awaiting confirmation</span>
          </header>
          <strong className="mw-dealer-kpi-value">{pending.length}</strong>
          <footer>Jobs the customer has already paid the order for.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <CheckCircle2 size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Confirmed</span>
          </header>
          <strong className="mw-dealer-kpi-value">{confirmed.length}</strong>
          <footer>Scheduled with the customer.</footer>
        </article>
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Wrench size={15} /> Booked installations
            </h2>
            <p>Newest booking first. The fitting charge is paid directly to the fitter.</p>
          </div>
        </div>

        {jobs.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="fitter-jobs-empty">
            No fitting jobs yet. A decor order with a fitter chosen at checkout shows up here.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="fitter-jobs-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Decor</th>
                  <th scope="col">Fitter</th>
                  <th scope="col">Fitting charge</th>
                  <th scope="col">Status</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} data-testid={`fitter-job-${job.id}`}>
                    <td>
                      <strong>{job.id}</strong>
                      <div className="is-muted">{shortDate(job.placedAt)}</div>
                    </td>
                    <td>
                      <strong>{job.customerName}</strong>
                      <div className="is-muted">
                        {job.mobile} · {job.city}
                      </div>
                    </td>
                    <td>{job.items.map((item) => `${item.name} ×${item.quantity}`).join(", ")}</td>
                    <td>
                      <strong>{job.fitter?.name}</strong>
                      <div className="is-muted">{job.fitter?.business}</div>
                      <div className="is-muted">{job.fitter?.mobile}</div>
                    </td>
                    <td className="is-num">{rupees(job.fitter?.charge ?? 0)}</td>
                    <td>
                      <span
                        className={`mw-dealer-chip ${
                          job.fitter?.status === "Confirmed" ? "is-delivered" : "is-pending"
                        }`}
                      >
                        {job.fitter?.status === "Confirmed" ? "Confirmed" : "Assigned"}
                      </span>
                      {job.fitter?.confirmedAt ? (
                        <div className="is-muted">{relativeTime(job.fitter.confirmedAt)}</div>
                      ) : null}
                    </td>
                    <td>
                      {job.fitter?.status === "Confirmed" ? (
                        <span className="is-muted">Job confirmed</span>
                      ) : (
                        <button
                          type="button"
                          className="mw-dealer-btn is-small is-primary"
                          onClick={() => confirm(job)}
                          data-testid={`fitter-job-confirm-${job.id}`}
                        >
                          <CheckCircle2 size={12} /> Confirm job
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
    </>
  );
}
