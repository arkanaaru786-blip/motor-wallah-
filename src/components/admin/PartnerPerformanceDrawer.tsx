import { useEffect, useMemo, useRef } from "react";
import {
  BadgeCheck,
  Building2,
  CalendarDays,
  IndianRupee,
  MapPin,
  Phone,
  Star,
  Timer,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";

import { shortDate } from "@/lib/dealer-format";
import { partnerPerformance } from "@/lib/partner-performance";

export type PartnerDrawerAccount = {
  key: string;
  kind: "dealer" | "partner";
  type: "dealer" | "workshop" | "parts" | "decor";
  id: string;
  business: string;
  name: string;
  owner: string;
  mobile: string;
  email: string;
  city: string;
  contact: string;
  status: "Active" | "Pending" | "Disabled";
  loginId: string;
  addressLine: string;
  pincode: string;
  state: string;
  vehicleCategory: string;
  trades: string[];
};

const TYPE_LABEL: Record<PartnerDrawerAccount["type"], string> = {
  dealer: "Dealer",
  workshop: "Workshop",
  parts: "Auto Parts",
  decor: "Decor",
};

const CHIP: Record<PartnerDrawerAccount["status"], string> = {
  Active: "is-active",
  Pending: "is-pending",
  Disabled: "is-rejected",
};

const money = (value: number) =>
  `₹${Math.round(value).toLocaleString("en-IN")}`;

export function PartnerPerformanceDrawer({
  account,
  onClose,
}: {
  account: PartnerDrawerAccount;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const metrics = useMemo(
    () => partnerPerformance({ kind: account.kind, type: account.type, id: account.id }),
    [account.kind, account.type, account.id],
  );

  const payoutChip =
    metrics.payoutStatus === "Paid"
      ? "is-active"
      : metrics.payoutStatus === "Pending"
        ? "is-pending"
        : "is-closed";

  return (
    <div className="mw-admin-drawer-root" data-testid="partner-performance-drawer">
      <button
        type="button"
        className="mw-admin-drawer-backdrop"
        onClick={onClose}
        aria-label="Close partner details"
        tabIndex={-1}
      />
      <aside
        className="mw-admin-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-performance-title"
      >
        <header className="mw-admin-drawer-head">
          <div>
            <span className="mw-admin-type">{TYPE_LABEL[account.type]} partner</span>
            <h2 id="partner-performance-title">{account.business || account.name}</h2>
            <p>
              {account.loginId} · {account.city || "City not set"}
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            className="mw-admin-drawer-close"
            onClick={onClose}
            aria-label="Close partner details"
            data-testid="partner-performance-close"
          >
            <X size={18} />
          </button>
        </header>

        <div className="mw-admin-drawer-body">
          <section className="mw-admin-drawersection" aria-label="Basic information">
            <h3>
              <Building2 size={15} /> Basic info
            </h3>
            <div className="mw-admin-factgrid">
              <div>
                <span>Business</span>
                <strong>{account.business || "—"}</strong>
              </div>
              <div>
                <span>Contact person</span>
                <strong>{account.name || "—"}</strong>
              </div>
              <div>
                <span>
                  <Phone size={12} /> Mobile
                </span>
                <strong>
                  {account.mobile ? <a href={`tel:${account.mobile}`}>{account.mobile}</a> : "—"}
                </strong>
              </div>
              <div>
                <span>Email</span>
                <strong>{account.email || "—"}</strong>
              </div>
              <div>
                <span>Type</span>
                <strong>{TYPE_LABEL[account.type]}</strong>
              </div>
              <div>
                <span>Status</span>
                <strong>
                  <span className={`mw-dealer-chip ${CHIP[account.status]}`}>
                    {account.status}
                  </span>
                </strong>
              </div>
              <div>
                <span>
                  <MapPin size={12} /> City
                </span>
                <strong>{account.city || "—"}</strong>
              </div>
              <div>
                <span>Owner</span>
                <strong>{account.owner || "—"}</strong>
              </div>
              <div className="is-wide">
                <span>Address</span>
                <strong>
                  {[account.addressLine, account.city, account.pincode, account.state]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </strong>
              </div>
              {account.type === "workshop" ? (
                <div className="is-wide">
                  <span>Vehicle / Trades</span>
                  <strong>
                    {[account.vehicleCategory, account.trades.join(", ")]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </strong>
                </div>
              ) : null}
            </div>
          </section>

          <section className="mw-admin-drawersection" aria-label="Performance metrics">
            <h3>
              <TrendingUp size={15} /> Performance metrics
            </h3>
            <div className="mw-admin-bento mw-crm-kpis" data-testid="partner-metrics">
              <article className="mw-admin-kpi">
                <header>
                  <span className="mw-admin-kpi-label">Total Leads</span>
                </header>
                <strong className="mw-admin-kpi-value" data-testid="partner-metric-leads">
                  {metrics.totalLeads}
                </strong>
              </article>
              <article className="mw-admin-kpi">
                <header>
                  <span className="mw-admin-kpi-label">Accepted Jobs</span>
                </header>
                <strong className="mw-admin-kpi-value" data-testid="partner-metric-accepted">
                  {metrics.acceptedJobs}
                </strong>
              </article>
              <article className="mw-admin-kpi">
                <header>
                  <span className="mw-admin-kpi-label">Completed Jobs</span>
                </header>
                <strong className="mw-admin-kpi-value" data-testid="partner-metric-completed">
                  {metrics.completedJobs}
                </strong>
              </article>
              <article className="mw-admin-kpi">
                <header>
                  <span className="mw-admin-kpi-label">
                    <Star size={14} /> Average Rating
                  </span>
                </header>
                <strong className="mw-admin-kpi-value" data-testid="partner-metric-rating">
                  {metrics.averageRating === null ? "—" : `${metrics.averageRating} / 5`}
                </strong>
              </article>
              <article className="mw-admin-kpi">
                <header>
                  <span className="mw-admin-kpi-label">
                    <Timer size={14} /> On-Time %
                  </span>
                </header>
                <strong className="mw-admin-kpi-value" data-testid="partner-metric-ontime">
                  {metrics.onTimePct === null ? "—" : `${metrics.onTimePct}%`}
                </strong>
              </article>
              <article className="mw-admin-kpi">
                <header>
                  <span className="mw-admin-kpi-label">
                    <IndianRupee size={14} /> Total Revenue
                  </span>
                </header>
                <strong className="mw-admin-kpi-value" data-testid="partner-metric-revenue">
                  {money(metrics.totalRevenue)}
                </strong>
              </article>
            </div>
          </section>

          <section className="mw-admin-drawersection" aria-label="Payout status">
            <h3>
              <Wallet size={15} /> Payout status
            </h3>
            <div className="mw-admin-factgrid">
              <div>
                <span>Status</span>
                <strong>
                  <span
                    className={`mw-dealer-chip ${payoutChip}`}
                    data-testid="partner-payout-status"
                  >
                    {metrics.payoutStatus}
                  </span>
                </strong>
              </div>
              <div>
                <span>Pending payout</span>
                <strong>{money(metrics.payoutPending)}</strong>
              </div>
              <div>
                <span>Paid payout</span>
                <strong>{money(metrics.payoutPaid)}</strong>
              </div>
              <div>
                <span>Payout lines</span>
                <strong>{metrics.payoutCount}</strong>
              </div>
            </div>
          </section>

          <section className="mw-admin-drawersection" aria-label="Recent jobs">
            <h3>
              <CalendarDays size={15} /> Recent jobs / leads (last 5)
            </h3>
            {metrics.recent.length === 0 ? (
              <p className="mw-admin-empty" data-testid="partner-no-jobs">
                No jobs yet
              </p>
            ) : (
              <ul className="mw-admin-notes" data-testid="partner-recent-jobs">
                {metrics.recent.map((row) => (
                  <li key={row.id}>
                    <p>
                      {row.title}{" "}
                      <span
                        className={`mw-dealer-chip ${
                          /completed|delivered|won/i.test(row.status)
                            ? "is-active"
                            : /cancel|reject|lost/i.test(row.status)
                              ? "is-rejected"
                              : "is-pending"
                        }`}
                      >
                        {row.status}
                      </span>
                    </p>
                    <small>
                      {row.detail} · {shortDate(row.date)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="mw-admin-hint">
            <BadgeCheck size={13} /> Numbers come from jobs, orders, reviews, enquiries and payout
            records already saved in the panel.
          </p>
        </div>
      </aside>
    </div>
  );
}
