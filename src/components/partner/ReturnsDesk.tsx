import { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw, ShieldAlert, Truck, X } from "lucide-react";

import { rupees, relativeTime } from "@/lib/dealer-format";
import { decideExchange, readExchangeRequests, type ExchangeRequest } from "@/lib/returns";
import { readShopOrders, statusLabel, totalOf, type ShopOrder } from "@/lib/shop-orders";

/**
 * Doorstep policy desk for the parts partner.
 *
 * Two queues, NO refunds:
 *  • Returned at the door — the customer handed the wrong part back to the rider
 *    while they were still present. The order is closed; no money moves.
 *  • Doorstep exchanges — the customer asked for a swap during delivery. The
 *    shop approves or rejects before the partner leaves.
 */
export function ReturnsDesk() {
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeRequest[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = () => {
    setOrders(readShopOrders());
    setExchanges(readExchangeRequests());
  };
  useEffect(reload, []);

  const returned = orders.filter(
    (order) => order.itemType === "parts" && order.status === "returned",
  );
  const pendingExchanges = exchanges.filter(
    (request) => request.status === "Awaiting partner approval",
  );

  const orderFor = (orderId: string) => orders.find((order) => order.id === orderId) ?? null;

  const decide = (request: ExchangeRequest, decision: "Approved" | "Rejected", note: string) => {
    const result = decideExchange(request.id, decision, note);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(
      decision === "Approved"
        ? `Exchange ${request.id} approved — swap the part at the doorstep, no refund.`
        : `Exchange ${request.id} rejected — the customer sees your reason.`,
    );
    reload();
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Doorstep exchanges</h1>
          <p>
            Auto parts have no refund, new or used. The only remedy is an exchange at the customer&apos;s
            door while the delivery partner is present. Once the partner leaves, the part is
            accepted.
          </p>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="returns-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="returns-error">
          {error}
        </p>
      ) : null}

      <section className="mw-dealer-kpis">
        <article className="mw-dealer-kpi is-hero">
          <header>
            <span className="mw-dealer-kpi-icon">
              <RotateCcw size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Returned at the door</span>
          </header>
          <strong className="mw-dealer-kpi-value">{returned.length}</strong>
          <footer>Handed back to the rider · no refund, exchange only.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ShieldAlert size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Doorstep exchanges</span>
          </header>
          <strong className="mw-dealer-kpi-value">{pendingExchanges.length}</strong>
          <footer>Waiting for your decision · no money moves.</footer>
        </article>
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Truck size={15} /> Returned to the delivery partner
            </h2>
            <p>Every wrong part the customer handed back at the door.</p>
          </div>
        </div>

        {returned.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="returns-empty">
            No parts have been returned at the door.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="returns-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Items</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Returned</th>
                  <th scope="col">Policy</th>
                </tr>
              </thead>
              <tbody>
                {returned.map((order) => (
                  <tr key={order.id} data-testid={`return-row-${order.id}`}>
                    <td>
                      <strong>{order.id}</strong>
                      <div className="is-muted">{statusLabel(order.status)}</div>
                    </td>
                    <td>
                      <strong>{order.customerName}</strong>
                      <div className="is-muted">
                        {order.mobile} · {order.city}
                      </div>
                    </td>
                    <td>{order.items.map((item) => `${item.name} ×${item.quantity}`).join(", ")}</td>
                    <td className="is-num">{rupees(totalOf(order))}</td>
                    <td className="is-muted">
                      {order.returnedOnDeliveryAt ? relativeTime(order.returnedOnDeliveryAt) : "—"}
                    </td>
                    <td>
                      <span className="mw-dealer-chip is-delivered">No refund — closed</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <ShieldAlert size={15} /> Doorstep exchange requests
            </h2>
            <p>Swaps asked for while your delivery partner was at the customer&apos;s door.</p>
          </div>
        </div>

        {exchanges.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="exchange-empty">
            No exchange requests yet.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="exchange-table">
              <thead>
                <tr>
                  <th scope="col">Request</th>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Status</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {exchanges.map((request) => (
                  <ExchangeRow
                    key={request.id}
                    request={request}
                    order={orderFor(request.orderId)}
                    onDecide={decide}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function ExchangeRow({
  request,
  order,
  onDecide,
}: {
  request: ExchangeRequest;
  order: ShopOrder | null;
  onDecide: (request: ExchangeRequest, decision: "Approved" | "Rejected", note: string) => void;
}) {
  const [note, setNote] = useState("");
  const decided = request.status !== "Awaiting partner approval";

  return (
    <tr data-testid={`exchange-row-${request.id}`}>
      <td>
        <strong>{request.id}</strong>
        <div className="is-muted">{relativeTime(request.createdAt)}</div>
      </td>
      <td>
        <strong>{request.orderId}</strong>
        <div className="is-muted">{request.items.join(", ")}</div>
      </td>
      <td>
        <strong>{order?.customerName ?? "Customer"}</strong>
        <div className="is-muted">{order ? `${order.mobile} · ${order.city}` : "—"}</div>
      </td>
      <td>
        <strong>{request.reason}</strong>
        {request.note ? <div className="is-muted">{request.note}</div> : null}
      </td>
      <td>
        <span
          className={`mw-dealer-chip ${
            request.status === "Approved" || request.status === "Completed"
              ? "is-delivered"
              : request.status === "Rejected"
                ? "is-cancelled"
                : "is-pending"
          }`}
        >
          {request.status}
        </span>
        {request.partnerNote ? <div className="is-muted">{request.partnerNote}</div> : null}
      </td>
      <td>
        {decided ? (
          <span className="is-muted">Decision sent</span>
        ) : (
          <div className="mw-exchange-decide">
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Note to customer (optional)"
              aria-label={`Note for ${request.id}`}
              data-testid={`exchange-note-${request.id}`}
            />
            <div className="mw-dealer-actions">
              <button
                type="button"
                className="mw-dealer-btn is-small is-primary"
                onClick={() => onDecide(request, "Approved", note)}
                data-testid={`exchange-approve-${request.id}`}
              >
                <CheckCircle2 size={12} /> Approve swap
              </button>
              <button
                type="button"
                className="mw-dealer-btn is-small is-danger"
                onClick={() => onDecide(request, "Rejected", note)}
                data-testid={`exchange-reject-${request.id}`}
              >
                <X size={12} /> Reject
              </button>
            </div>
          </div>
        )}
      </td>
    </tr>
  );
}
