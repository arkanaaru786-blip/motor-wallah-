import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  BadgeIndianRupee,
  BellRing,
  CheckCircle2,
  Clock,
  HandCoins,
  Landmark,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { AccessDenied } from "@/components/admin/AccessDenied";
import { FinanceApplicationsPanel } from "@/components/admin/FinanceApplicationsPanel";
import { WorkshopPenaltiesPanel } from "@/components/admin/WorkshopPenaltiesPanel";
import { ServiceRemindersPanel } from "@/components/admin/ServiceRemindersPanel";
import { useAdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";
import {
  departmentSummaries,
  loadPayouts,
  markPayoutPaid,
  payoutRows,
  type PayoutRow,
} from "@/lib/payouts";
import {
  commissionFor,
  commissionLeads,
  commissionSummary,
  loadCommissions,
  saveCommission,
  saveCommissionStatus,
} from "@/lib/commissions";
import { syncLeadQueueFromCloud, type Lead } from "@/lib/leads";

export const Route = createFileRoute("/master-admin/payouts")({
  head: () => ({
    meta: [
      { title: "Payouts | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PayoutsRoute,
});

const rupees = (value: number) =>
  `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const TABS = [
  { id: "partners", label: "Partner payouts", icon: HandCoins },
  { id: "finance", label: "Finance Commission", icon: Landmark },
  { id: "insurance", label: "Insurance Commission", icon: ShieldCheck },
  { id: "penalties", label: "Pickup Penalties", icon: Clock },
  { id: "reminders", label: "Service Reminders", icon: BellRing },
] as const;

type TabId = (typeof TABS)[number]["id"];

const shortWhen = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function PayoutsRoute() {
  const { session } = useAdminSession();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("partners");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [commissionMissing, setCommissionMissing] = useState(false);

  /**
   * Pull the shared copies: every customer's finance/insurance leads and every
   * recorded commission. Both live in Supabase, not in this browser.
   */
  const reload = useCallback(async () => {
    await syncLeadQueueFromCloud();
    const loaded = await loadCommissions();
    const payoutsLoaded = await loadPayouts();
    setCommissionMissing(loaded.missing);
    if (loaded.error ?? payoutsLoaded.error) setError(loaded.error ?? payoutsLoaded.error);
    setVersion((value) => value + 1);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const summaries = useMemo(() => departmentSummaries(), [version]);
  const rows = useMemo(() => payoutRows(), [version]);
  const financeLeads = useMemo(() => commissionLeads("finance_enquiry"), [version]);
  const insuranceLeads = useMemo(() => commissionLeads("insurance_enquiry"), [version]);
  const financeTotals = useMemo(() => commissionSummary("finance_enquiry"), [version]);
  const insuranceTotals = useMemo(() => commissionSummary("insurance_enquiry"), [version]);

  if (!session) return null;
  if (!isSuperAdmin(actorFromSession(session))) {
    return (
      <AccessDenied
        title="Payouts & Commission is restricted"
        description="Only a super admin can open payout and commission records."
      />
    );
  }

  const pay = async (row: PayoutRow) => {
    const result = await markPayoutPaid(row.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`${row.reference} marked paid.`);
    setVersion((value) => value + 1);
  };

  /**
   * Ask for the commission the partner has confirmed, then store it.
   * The lead itself is never modified — the commission is kept beside it.
   */
  const askCommission = async (lead: Lead) => {
    const label = lead.type === "insurance_enquiry" ? "insurance" : "finance";
    const typed = window.prompt(
      `Enter Commission Amount (₹) received from the ${label} partner for ${
        lead.vehicleName || lead.name || "this lead"
      }`,
      String(commissionFor(lead)?.amount ?? ""),
    );
    if (typed === null) return;
    const amount = Number(typed.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter the commission amount in rupees, for example 4500.");
      return;
    }
    const result = await saveCommission(lead, amount, commissionFor(lead)?.status ?? "Pending");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`${rupees(Math.round(amount))} commission recorded for ${lead.name || "the customer"}.`);
    setVersion((value) => value + 1);
  };

  const markReceived = async (lead: Lead) => {
    const result = await saveCommissionStatus(lead, "Received");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`Commission from ${lead.name || "the partner"} marked received.`);
    setVersion((value) => value + 1);
  };

  const commissionTab = (leadType: "finance_enquiry" | "insurance_enquiry") => {
    const leads = leadType === "finance_enquiry" ? financeLeads : insuranceLeads;
    const totals = leadType === "finance_enquiry" ? financeTotals : insuranceTotals;
    const noun = leadType === "finance_enquiry" ? "Finance" : "Insurance";

    return (
      <>
        <section className="mw-dealer-kpis" data-testid="commission-summary">
          <article className="mw-dealer-kpi">
            <header>
              <span className="mw-dealer-kpi-icon">
                <BadgeIndianRupee size={16} />
              </span>
              <span className="mw-dealer-kpi-label">{noun} commission</span>
            </header>
            <strong className="mw-dealer-kpi-value">{rupees(totals.total)}</strong>
            <footer>
              {totals.count} recorded · pending {rupees(totals.pending)} · received{" "}
              {rupees(totals.received)}
            </footer>
          </article>
          <article className="mw-dealer-kpi">
            <header>
              <span className="mw-dealer-kpi-icon">
                <Landmark size={16} />
              </span>
              <span className="mw-dealer-kpi-label">{noun} leads</span>
            </header>
            <strong className="mw-dealer-kpi-value">{leads.length}</strong>
            <footer>
              {leads.length - totals.count} waiting for a commission amount.
            </footer>
          </article>
        </section>

        <section className="mw-dealer-panel">
          <div className="mw-dealer-panel-head">
            <div>
              <h2>
                <Landmark size={15} /> {noun} commission ledger
              </h2>
              <p>
                Record the commission after the {noun.toLowerCase()} partner confirms the case, then
                mark it received when the bank transfer lands. The lead itself is not changed.
              </p>
            </div>
            <button
              type="button"
              className="mw-dealer-btn is-small"
              disabled={refreshing}
              onClick={() => {
                setRefreshing(true);
                void reload().finally(() => setRefreshing(false));
              }}
              data-testid="commission-refresh"
            >
              {refreshing ? <Loader2 size={13} /> : <RefreshCw size={13} />} Refresh
            </button>
          </div>

          {commissionMissing ? (
            <p className="mw-dealer-error" data-testid="commission-setup">
              The shared commission table is not in this project yet. Run{" "}
              <code>supabase/phase45b-live-revenue-tables.sql</code> in the Supabase SQL editor so
              every admin sees the same ledger. Until then, only records saved in this browser are
              shown.
            </p>
          ) : null}

          {loading ? (
            <p className="mw-dealer-empty" aria-busy="true">
              <Loader2 size={14} /> Loading finance and insurance leads…
            </p>
          ) : null}

          {leads.length === 0 ? (
            <p className="mw-dealer-empty" data-testid="commission-empty">
              No {noun.toLowerCase()} leads yet. They appear here as soon as a customer sends a{" "}
              {noun.toLowerCase()} enquiry.
            </p>
          ) : (
            <div className="mw-dealer-tablewrap">
              <table className="mw-dealer-table" data-testid="commission-table">
                <thead>
                  <tr>
                    <th scope="col">Received</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Vehicle / case</th>
                    <th scope="col">Commission</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.slice(0, 200).map((lead) => {
                    const record = commissionFor(lead);
                    const key = `${lead.type}|${lead.createdAt}|${lead.mobile ?? ""}`;
                    return (
                      <tr key={key} data-testid={`commission-row-${key}`}>
                        <td data-label="Received" className="is-muted">{shortWhen(lead.createdAt)}</td>
                        <td data-label="Customer">
                          <strong>{lead.name || "Customer"}</strong>
                          <div className="is-muted">{lead.mobile || "No mobile"}</div>
                        </td>
                        <td data-label="Vehicle / case">{lead.vehicleName || "—"}</td>
                        <td data-label="Commission" className="is-num">
                          {record ? rupees(record.amount) : <span className="is-muted">—</span>}
                        </td>
                        <td data-label="Status">
                          {record ? (
                            <span
                              className={`mw-dealer-chip ${
                                record.status === "Received" ? "is-delivered" : "is-pending"
                              }`}
                            >
                              {record.status}
                            </span>
                          ) : (
                            <span className="is-muted">Not recorded</span>
                          )}
                        </td>
                        <td data-label="Actions">
                          <div className="mw-dealer-actions">
                            <button
                              type="button"
                              className="mw-dealer-btn is-small"
                              onClick={() => void askCommission(lead)}
                              data-testid="commission-record"
                            >
                              {record ? "Edit amount" : "Record commission"}
                            </button>
                            {record && record.status === "Pending" ? (
                              <button
                                type="button"
                                className="mw-dealer-btn is-small is-primary"
                                onClick={() => void markReceived(lead)}
                                data-testid="commission-received"
                              >
                                Mark received
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {leadType === "finance_enquiry" ? (
          <FinanceApplicationsPanel onError={setError} onFlash={setFlash} />
        ) : null}
      </>
    );
  };

  return (
    <>
      <nav className="mw-admin-tabs" aria-label="Payout sections" data-testid="payout-tabs">
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`mw-admin-tab ${tab === item.id ? "is-active" : ""}`}
              aria-pressed={tab === item.id}
              onClick={() => {
                setTab(item.id);
                setError(null);
                setFlash(null);
              }}
              data-testid={`payout-tab-${item.id}`}
            >
              <Icon size={14} /> {item.label}
            </button>
          );
        })}
      </nav>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="payout-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="payout-error">
          {error}
        </p>
      ) : null}

      {tab === "finance" ? commissionTab("finance_enquiry") : null}
      {tab === "insurance" ? commissionTab("insurance_enquiry") : null}
      {tab === "penalties" ? (
        <WorkshopPenaltiesPanel onError={(m) => setError(m || null)} onFlash={setFlash} />
      ) : null}
      {tab === "reminders" ? (
        <ServiceRemindersPanel onError={(m) => setError(m || null)} onFlash={setFlash} />
      ) : null}

      {tab === "partners" ? (
        <>
          <section className="mw-dealer-kpis" data-testid="payout-summary">
            {summaries.map((summary) => (
              <article key={summary.department} className="mw-dealer-kpi">
                <header>
                  <span className="mw-dealer-kpi-icon">
                    <BadgeIndianRupee size={16} />
                  </span>
                  <span className="mw-dealer-kpi-label">{summary.department}</span>
                </header>
                <strong className="mw-dealer-kpi-value">{rupees(summary.payable)}</strong>
                <footer>
                  {summary.count} sale{summary.count === 1 ? "" : "s"} · commission{" "}
                  {rupees(summary.commission)} · pending {rupees(summary.pending)} · paid{" "}
                  {rupees(summary.paid)}
                </footer>
              </article>
            ))}
          </section>

          <section className="mw-dealer-panel">
            <div className="mw-dealer-panel-head">
              <div>
                <h2>
                  <HandCoins size={15} /> Partner payout records
                </h2>
                <p>
                  Every line comes from a real sale: a parts or decor order, a paid workshop
                  estimate, or a finance lead. Marking a line paid never changes the sale itself.
                </p>
              </div>
            </div>

            {rows.length === 0 ? (
              <p className="mw-dealer-empty" data-testid="payout-empty">
                No sales yet, so there is nothing to pay out.
              </p>
            ) : (
              <div className="mw-dealer-tablewrap">
                <table className="mw-dealer-table" data-testid="payout-table">
                  <thead>
                    <tr>
                      <th scope="col">Department</th>
                      <th scope="col">Partner</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Gross</th>
                      <th scope="col">Commission</th>
                      <th scope="col">Payable</th>
                      <th scope="col">Status</th>
                      <th scope="col" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 200).map((row) => (
                      <tr key={row.id} data-testid={`payout-row-${row.id}`}>
                        <td data-label="Department">
                          <strong>{row.department}</strong>
                        </td>
                        <td data-label="Partner">{row.partnerName}</td>
                        <td data-label="Reference">{row.reference}</td>
                        <td data-label="Gross" className="is-num">{rupees(row.grossAmount)}</td>
                        <td data-label="Commission" className="is-num">{rupees(row.commission)}</td>
                        <td data-label="Payable" className="is-num">{rupees(row.payable)}</td>
                        <td data-label="Status">
                          <span
                            className={`mw-dealer-chip ${
                              row.status === "paid" ? "is-delivered" : "is-pending"
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td data-label="Actions">
                          {row.status === "paid" ? (
                            <span className="is-muted">Paid</span>
                          ) : (
                            <button
                              type="button"
                              className="mw-dealer-btn is-small is-primary"
                              onClick={() => pay(row)}
                              data-testid={`payout-pay-${row.id}`}
                            >
                              Mark paid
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
      ) : null}
    </>
  );
}
