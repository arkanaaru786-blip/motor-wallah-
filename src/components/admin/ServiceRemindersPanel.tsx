import { useEffect, useMemo, useState } from "react";
import { BellRing, CheckCircle2, Clock, MessageCircle, RefreshCw } from "lucide-react";

import {
  listServiceHistory,
  markReminderSent,
  queueDueReminders,
  reminderMessage,
  reminderSmsUrl,
  reminderState,
  reminderWhatsAppUrl,
  type ServiceHistoryEntry,
} from "@/lib/service-reminders";
import { loadWorkshopSettings } from "@/lib/workshop-settings";

const when = (iso: string | null) => {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/**
 * Admin → Payouts → Service Reminders.
 *
 * Every completed job stores a last-service date. When the reminder period
 * (default 6 months, set in Settings) passes, the reminder is queued here
 * with the text "Aapki gaadi ki service due hai. Book now: [link]". One click
 * opens the prefilled WhatsApp message or SMS for the customer's number and
 * marks the reminder as sent, so it never repeats for the same service.
 */
export function ServiceRemindersPanel({
  onError,
  onFlash,
}: {
  onError: (message: string) => void;
  onFlash: (message: string) => void;
}) {
  const [version, setVersion] = useState(0);
  const [months, setMonths] = useState(6);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const settings = await loadWorkshopSettings();
      if (!alive) return;
      setMonths(settings.reminderMonths);
      queueDueReminders();
      setLoaded(true);
      setVersion((value) => value + 1);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo(() => {
    queueDueReminders();
    const now = Date.now();
    return listServiceHistory().map((entry) => ({
      entry,
      state: reminderState(entry, now),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const dueCount = rows.filter((row) => row.state === "due").length;

  const send = (entry: ServiceHistoryEntry, channel: "WhatsApp" | "SMS") => {
    const result = markReminderSent(entry.id, channel);
    if (!result.ok) {
      onError(result.error);
      return;
    }
    onError("");
    onFlash(
      `Reminder sent on ${channel} to ${entry.customerName} (${entry.mobile}) for ${entry.vehicleNumber}.`,
    );
    setVersion((value) => value + 1);
  };

  return (
    <section className="mw-dealer-panel" data-testid="service-reminders-panel">
      <div className="mw-dealer-panel-head">
        <div>
          <h2>
            <BellRing size={15} /> Auto service reminders
          </h2>
          <p>
            Every completed service saves the last service date for the customer&apos;s vehicle.{" "}
            {months} month{months === 1 ? "" : "s"} later the reminder is queued automatically with
            the message: <strong>“{reminderMessage()}”</strong>. Change the timing in Settings →
            Workshop pickup policy.
          </p>
        </div>
        <div className="mw-dealer-actions">
          <span className="mw-dealer-chip is-pending" data-testid="reminders-due-count">
            {dueCount} due now
          </span>
          <button
            type="button"
            className="mw-dealer-btn is-small"
            onClick={() => {
              queueDueReminders();
              setVersion((value) => value + 1);
              onFlash("Reminder queue refreshed.");
            }}
            data-testid="reminders-refresh"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {!loaded ? (
        <p className="mw-dealer-empty">Loading service history…</p>
      ) : rows.length === 0 ? (
        <p className="mw-dealer-empty" data-testid="service-reminders-empty">
          No completed service yet. When a workshop marks work completed, the customer&apos;s last
          service date is saved here and the reminder is scheduled for {months} month
          {months === 1 ? "" : "s"} later.
        </p>
      ) : (
        <div className="mw-dealer-tablewrap">
          <table className="mw-dealer-table" data-testid="service-reminders-table">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Vehicle</th>
                <th scope="col">Last service</th>
                <th scope="col">Reminder due</th>
                <th scope="col">Status</th>
                <th scope="col">Send reminder</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ entry, state }) => (
                <tr key={entry.id} data-testid={`reminder-row-${entry.id}`}>
                  <td>
                    <strong>{entry.customerName}</strong>
                    <div className="is-muted">{entry.mobile}</div>
                  </td>
                  <td>
                    <strong>{entry.vehicleNumber}</strong>
                    <div className="is-muted">
                      {entry.vehicle} · {entry.serviceType}
                    </div>
                  </td>
                  <td>{when(entry.lastServiceAt)}</td>
                  <td>{when(entry.dueAt)}</td>
                  <td>
                    {state === "sent" ? (
                      <span className="mw-dealer-chip is-delivered">
                        <CheckCircle2 size={12} /> Sent on {entry.reminderChannel} ·{" "}
                        {when(entry.reminderSentAt)}
                      </span>
                    ) : state === "due" ? (
                      <span className="mw-dealer-chip is-overdue">
                        <BellRing size={12} /> Due now
                      </span>
                    ) : (
                      <span className="mw-dealer-chip is-pending">
                        <Clock size={12} /> Scheduled
                      </span>
                    )}
                  </td>
                  <td>
                    {state === "sent" ? (
                      <span className="is-muted">Already reminded</span>
                    ) : (
                      <div className="mw-dealer-actions">
                        <a
                          className="mw-dealer-btn is-small is-primary"
                          href={reminderWhatsAppUrl(entry.mobile)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => send(entry, "WhatsApp")}
                          data-testid={`reminder-whatsapp-${entry.id}`}
                        >
                          <MessageCircle size={13} /> WhatsApp
                        </a>
                        <a
                          className="mw-dealer-btn is-small"
                          href={reminderSmsUrl(entry.mobile)}
                          onClick={() => send(entry, "SMS")}
                          data-testid={`reminder-sms-${entry.id}`}
                        >
                          SMS
                        </a>
                      </div>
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
