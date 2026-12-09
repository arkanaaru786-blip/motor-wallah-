import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BadgeIndianRupee, CheckCircle2, HandCoins } from "lucide-react";

import { useAdminSession } from "@/lib/admin-auth";
import { departmentSummaries, markPayoutPaid, payoutRows, type PayoutRow } from "@/lib/payouts";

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

function PayoutsRoute() {
  const { session } = useAdminSession();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const summaries = useMemo(() => departmentSummaries(), [version]);
  const rows = useMemo(() => payoutRows(), [version]);

  if (!session) return null;

  const pay = (row: PayoutRow) => {
    const result = markPayoutPaid(row.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`${row.reference} marked paid.`);
    setVersion((value) => value + 1);
  };

  return (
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

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <HandCoins size={15} /> Partner payout records
            </h2>
            <p>
              Every line comes from a real sale: a parts or decor order, a paid workshop estimate, or
              a finance lead. Marking a line paid never changes the sale itself.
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
                    <td>
                      <strong>{row.department}</strong>
                    </td>
                    <td>{row.partnerName}</td>
                    <td>{row.reference}</td>
                    <td className="is-num">{rupees(row.grossAmount)}</td>
                    <td className="is-num">{rupees(row.commission)}</td>
                    <td className="is-num">{rupees(row.payable)}</td>
                    <td>
                      <span
                        className={`mw-dealer-chip ${
                          row.status === "paid" ? "is-delivered" : "is-pending"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td>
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
  );
}
