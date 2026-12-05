import { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw, ShieldAlert, Truck, X } from "lucide-react";

import { rupees, relativeTime } from "@/lib/dealer-format";
import {
  EXCHANGE_SHIPPING_FEE,
  decideExchange,
  readExchangeRequests,
  type ExchangeRequest,
} from "@/lib/returns";
import {
  readShopOrders,
  settleRefund,
  statusLabel,
  totalOf,
  type ShopOrder,
} from "@/lib/shop-orders";

/**
 * Returns & exchanges — the strict policy desk.
 *
 * Two queues:
 *  • **Returned on delivery** — the customer opened the parcel in front of the
 *    rider and handed it back. The refund is already initiated; the shop marks it
 *    settled once the money is back with the customer.
 *  • **Exchange requests** — after an accepted delivery this is the only remedy.
 *    The customer pays the return shipping, and the shop approves or rejects.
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
    (order) =>
      order.itemType === "parts" && (order.status === "returned" || order.refundStatus !== "None"),
  );
  const pendingExchanges = exchanges.filter(
    (request) => request.status === "Awaiting partner approval",
  );

  const orderFor = (orderId: string) => orders.find((order) => order.id === orderId) ?? null;

  const settle = (order: ShopOrder) => {
    const result = settleRefund(order.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`Refund for ${order.id} marked as paid back to the customer.`);
    reload();
  };

  const decide = (request: ExchangeRequest, decision: "Approved" | "Rejected", note: string) => {
    const result = decideExchange(request.id, decision, note);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(
      decision === "Approved"
        ? `Exchange ${request.id} approved — the customer now pays ${rupees(
            request.shippingFee,
          )} return shipping.`
        : `Exchange ${request.id} rejected — the customer sees your reason.`,
    );
    reload();
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Returns &amp; exchanges</h1>
          <p>
            Return on delivery is the only return: the customer checks the part at the door and
            hands it back if it is wrong. After an accepted delivery only an exchange is possible —
            paid for by the customer and approved by you.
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
            <span className="mw-dealer-kpi-label">Returned on delivery</span>
          </header>
          <strong className="mw-dealer-kpi-value">{returned.length}</strong>
          <footer>Handed straight back to the rider · refund initiated.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ShieldAlert size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Exchange requests</span>
          </header>
          <strong className="mw-dealer-kpi-value">{pendingExchanges.length}</strong>
          <footer>Waiting for your approval · shipping paid by the customer.</footer>
        </article>
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Truck size={15} /> Returned on delivery
            </h2>
            <p>Every order the customer refused at the door, with its refund state.</p>
          </div>
        </div>

        {returned.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="returns-empty">
            No parts have been returned on delivery.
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
                  <th scope="col">Refund</th>
                  <th scope="col" />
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
                    <td>
                      {order.items.map((item) => `${item.name} ×${item.quantity}`).join(", ")}
                    </td>
                    <td className="is-num">{rupees(totalOf(order))}</td>
                    <td className="is-muted">
                      {order.returnedOnDeliveryAt ? relativeTime(order.returnedOnDeliveryAt) : "—"}
                    </td>
                    <td>
                      <span
                        className={`mw-dealer-chip ${
                          order.refundStatus === "Refunded" ? "is-delivered" : "is-pending"
                        }`}
                      >
                        {order.refundStatus === "Refunded" ? "Refunded" : "Initiated"}
                      </span>
                    </td>
                    <td>
                      {order.refundStatus === "Refunded" ? (
                        <span className="is-muted">Refund complete</span>
                      ) : (
                        <button
                          type="button"
                          className="mw-dealer-btn is-small"
                          onClick={() => settle(order)}
                          data-testid={`return-settle-${order.id}`}
                        >
                          Mark refund paid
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

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <ShieldAlert size={15} /> Exchange requests
            </h2>
            <p>
              Exchange only after delivery · the customer pays {rupees(EXCHANGE_SHIPPING_FEE)}{" "}
              return shipping.
            </p>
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
                  <th scope="col">Shipping</th>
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
      <td className="is-num">
        {rupees(request.shippingFee)}
        <div className="is-muted">paid by customer</div>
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
                <CheckCircle2 size={12} /> Approve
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
