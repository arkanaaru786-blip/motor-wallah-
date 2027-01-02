import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Landmark, Loader2, RefreshCw, Send } from "lucide-react";
import {
  FINANCE_STATUSES,
  isFinanceStatus,
  loadFinanceApplications,
  loadFinanceForwardLogs,
  updateFinanceApplicationStatus,
  type FinanceApplication,
  type FinanceForwardLog,
  type FinanceStatus,
} from "@/lib/finance-applications";
import { openFinanceDocument } from "@/lib/finance-documents";

/**
 * Finance Commission tab extension — application tracking and the bank
 * forwarding log. An admin changes the customer-visible status here
 * (Submitted → Under Review → Bank Approved → Disbursed) and sees every lead
 * forwarded to the bank (timestamp, bank, channel, status).
 */
export function FinanceApplicationsPanel({
  onError,
  onFlash,
}: {
  onError?: (message: string | null) => void;
  onFlash?: (message: string) => void;
}) {
  const [applications, setApplications] = useState<FinanceApplication[]>([]);
  const [logs, setLogs] = useState<FinanceForwardLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [apps, forwardLogs] = await Promise.all([
      loadFinanceApplications(),
      loadFinanceForwardLogs(),
    ]);
    setApplications(apps);
    setLogs(forwardLogs);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (app: FinanceApplication, status: FinanceStatus) => {
    if (!isFinanceStatus(status) || status === app.status) return;
    onError?.(null);
    setSavingId(app.trackingId);
    const result = await updateFinanceApplicationStatus(app.trackingId, status);
    setSavingId(null);
    if (!result.ok) {
      onError?.(result.error);
      return;
    }
    onFlash?.(`${app.trackingId} moved to ${status}.`);
    await load();
  };

  const when = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const rupees = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

  return (
    <>
      <section className="mw-dealer-panel" data-testid="finance-applications-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <ClipboardList size={15} /> Finance applications &amp; tracking
            </h2>
            <p>
              Update the status a customer sees on the /finance/track page. Every change is saved
              against the Tracking ID.
            </p>
          </div>
          <button
            type="button"
            className="mw-dealer-btn is-small"
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
            data-testid="finance-apps-refresh"
          >
            {refreshing ? <Loader2 size={13} /> : <RefreshCw size={13} />} Refresh
          </button>
        </div>

        {loading ? (
          <p className="mw-dealer-empty" aria-busy="true">
            <Loader2 size={14} /> Loading finance applications…
          </p>
        ) : applications.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="finance-apps-empty">
            No finance applications yet. They appear here as soon as a customer submits the finance
            form.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="finance-apps-table">
              <thead>
                <tr>
                  <th scope="col">Tracking ID</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Vehicle / loan</th>
                  <th scope="col">Docs</th>
                  <th scope="col">Status</th>
                  <th scope="col">Bank API reply</th>
                </tr>
              </thead>
              <tbody>
                {applications.slice(0, 200).map((app) => (
                  <tr key={app.trackingId} data-testid={`finance-app-row-${app.trackingId}`}>
                    <td>
                      <strong>{app.trackingId}</strong>
                      <div className="is-muted">{when(app.createdAt)}</div>
                    </td>
                    <td>
                      <strong>{app.name || "Customer"}</strong>
                      <div className="is-muted">{app.mobile || "No mobile"}</div>
                    </td>
                    <td>
                      {app.vehicleName || "—"}
                      <div className="is-muted">Loan {rupees(app.loanAmount)}</div>
                    </td>
                    <td>
                      {Object.values(app.documents ?? {}).filter(Boolean).length === 0 ? (
                        <span className="is-muted">None</span>
                      ) : (
                        <div className="mw-dealer-actions">
                          {Object.entries(app.documents ?? {}).map(([key, url]) =>
                            url ? (
                              <a
                                key={key}
                                className="mw-dealer-btn is-small"
                                href={`#finance-doc-${app.trackingId}-${key}`}
                                onClick={(event) => {
                                  event.preventDefault();
                                  void openFinanceDocument(url);
                                }}
                              >
                                {key.replace(/Document$/, "").replace(/([A-Z])/g, " $1").trim()}
                              </a>
                            ) : null,
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      <select
                        className="mw-dealer-btn is-small"
                        value={app.status}
                        disabled={savingId === app.trackingId}
                        aria-label={`Status for ${app.trackingId}`}
                        data-testid={`finance-status-${app.trackingId}`}
                        onChange={(event) => void changeStatus(app, event.target.value as FinanceStatus)}
                      >
                        {FINANCE_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {app.bankResponse ? (
                        <span
                          className={`mw-dealer-chip ${
                            app.bankResponse.status === "approved"
                              ? "is-delivered"
                              : app.bankResponse.status === "rejected"
                                ? "is-pending"
                                : "is-pending"
                          }`}
                        >
                          {app.bankResponse.status}
                        </span>
                      ) : (
                        <span className="is-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mw-dealer-panel" data-testid="finance-forward-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Send size={15} /> Bank forwarding log
            </h2>
            <p>
              Every lead forwarded on submit: timestamp, bank, channel (email / WhatsApp / API) and
              the result.
            </p>
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="finance-forward-empty">
            No forwarded leads yet. The log fills as soon as a finance form is submitted.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="finance-forward-table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Tracking ID</th>
                  <th scope="col">Bank</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Status</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {logs.slice(0, 200).map((log, index) => (
                  <tr key={`${log.trackingId}-${log.at}-${log.channel}-${index}`}>
                    <td className="is-muted">{when(log.at)}</td>
                    <td>
                      <strong>{log.trackingId}</strong>
                    </td>
                    <td>
                      <Landmark size={12} /> {log.bank || "Bank"}
                    </td>
                    <td>{log.channel}</td>
                    <td>
                      <span
                        className={`mw-dealer-chip ${
                          log.status === "sent" ? "is-delivered" : "is-pending"
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="is-muted">{log.detail}</td>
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
