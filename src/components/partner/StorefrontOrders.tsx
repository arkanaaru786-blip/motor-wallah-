import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, RefreshCw, ShoppingBag, Truck } from "lucide-react";

import { rupees, relativeTime, shortDate } from "@/lib/dealer-format";
import type { PartnerSession } from "@/lib/partner-session";
import {
  SELF_DELIVERY,
  SHOP_ORDER_STATUSES,
  confirmShopOrderFitter,
  readShopOrders,
  setShopOrderStatus,
  setShopOrderTracking,
  statusLabel,
  totalOf,
  type DeliveryMode,
  type ShopOrder,
  type ShopOrderStatus,
} from "@/lib/shop-orders";

/**
 * Storefront orders for one partner desk.
 *
 * These are the orders customers actually placed on the website. The partner
 * packs the order, enters the Porter / Rapido consignment number (or taps
 * "Self Delivery"), moves the status along, and — for decor — confirms the
 * fitting job once it is scheduled. The customer's dashboard reads the same
 * rows, so the tracking ID they see is the one entered here.
 */

const CHIP: Record<ShopOrderStatus, string> = {
  pending: "is-new",
  confirmed: "is-new",
  packed: "is-packed",
  shipped: "is-shipped",
  delivered: "is-delivered",
  returned: "is-cancelled",
  cancelled: "is-cancelled",
};

export function StorefrontOrders({ session }: { session: PartnerSession }) {
  const kind = session.type === "decor" ? "decor" : "parts";
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = () => setOrders(readShopOrders().filter((order) => order.itemType === kind));
  useEffect(reload, [kind]);

  const counts = useMemo(
    () => ({
      open: orders.filter((order) => order.status !== "delivered" && order.status !== "cancelled")
        .length,
      awaitingTracking: orders.filter(
        (order) =>
          !order.trackingId && order.status !== "delivered" && order.status !== "cancelled",
      ).length,
    }),
    [orders],
  );

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Storefront orders</h1>
          <p>
            Live {kind === "decor" ? "decor" : "auto parts"} orders placed on motorwallah. Add the
            delivery tracking ID here — the customer sees it on their order immediately.
          </p>
        </div>
        <div className="mw-partner-toolbar">
          <button
            type="button"
            className="mw-dealer-btn is-small"
            onClick={() => {
              reload();
              setFlash("Order book refreshed.");
            }}
            data-testid="storefront-orders-refresh"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="storefront-orders-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="storefront-orders-error">
          {error}
        </p>
      ) : null}

      <section className="mw-dealer-kpis">
        <article className="mw-dealer-kpi is-hero">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ShoppingBag size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Open orders</span>
          </header>
          <strong className="mw-dealer-kpi-value">{counts.open}</strong>
          <footer>Paid and waiting to be packed or delivered.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <Truck size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Tracking pending</span>
          </header>
          <strong className="mw-dealer-kpi-value">{counts.awaitingTracking}</strong>
          <footer>Add a consignment number, or mark the order Self Delivery.</footer>
        </article>
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <ClipboardList size={15} /> Orders from the website
            </h2>
            <p>Newest first. Tracking and status changes reach the customer’s dashboard.</p>
          </div>
        </div>

        {orders.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="storefront-orders-empty">
            No website orders yet. Parts and decor orders appear here as soon as a customer checks
            out.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="storefront-orders-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Items</th>
                  <th scope="col">Total</th>
                  <th scope="col">Status</th>
                  <th scope="col">Tracking ID</th>
                  <th scope="col">Fitter</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <StorefrontOrderRow
                    key={order.id}
                    order={order}
                    onChanged={(message) => {
                      setError(null);
                      setFlash(message);
                      reload();
                    }}
                    onError={(message) => {
                      setFlash(null);
                      setError(message);
                    }}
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

function StorefrontOrderRow({
  order,
  onChanged,
  onError,
}: {
  order: ShopOrder;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [tracking, setTracking] = useState(order.trackingId ?? "");
  const [mode, setMode] = useState<DeliveryMode>(
    order.deliveryMode ??
      (order.trackingId === SELF_DELIVERY ? "Self Delivery" : "Porter / Rapido"),
  );

  useEffect(() => {
    setTracking(order.trackingId ?? "");
  }, [order.trackingId]);

  const saveTracking = (nextMode: DeliveryMode, value: string) => {
    const result = setShopOrderTracking(order.id, { trackingId: value, mode: nextMode });
    if (!result.ok) {
      onError(result.error);
      return;
    }
    setMode(nextMode);
    onChanged(
      nextMode === "Self Delivery"
        ? `${order.id} marked Self Delivery — the customer sees it now.`
        : `Tracking ${value.trim().toUpperCase()} saved for ${order.id}.`,
    );
  };

  const changeStatus = (status: ShopOrderStatus) => {
    const result = setShopOrderStatus(order.id, status);
    if (!result.ok) {
      onError(result.error);
      return;
    }
    onChanged(`${order.id} is now ${status}.`);
  };

  const confirmJob = () => {
    const result = confirmShopOrderFitter(order.id);
    if (!result.ok) {
      onError(result.error);
      return;
    }
    onChanged(`Fitting job for ${order.id} confirmed — the customer sees “Fitter Assigned”.`);
  };

  return (
    <tr data-testid={`storefront-order-${order.id}`}>
      <td>
        <strong>{order.id}</strong>
        <div className="is-muted">{shortDate(order.placedAt)}</div>
      </td>
      <td>
        <strong>{order.customerName}</strong>
        <div className="is-muted">
          {order.mobile} · {order.city}
        </div>
      </td>
      <td>{order.items.map((item) => `${item.name} ×${item.quantity}`).join(", ")}</td>
      <td className="is-num">{rupees(totalOf(order))}</td>
      <td>
        {order.refundStatus !== "None" ? (
          <span
            className={`mw-dealer-chip ${
              order.refundStatus === "Refunded" ? "is-delivered" : "is-pending"
            }`}
            data-testid={`storefront-order-refund-${order.id}`}
          >
            Refund {order.refundStatus === "Refunded" ? "paid" : "initiated"}
          </span>
        ) : null}
        <select
          value={order.status}
          onChange={(event) => changeStatus(event.target.value as ShopOrderStatus)}
          aria-label={`Status for ${order.id}`}
          data-testid={`storefront-order-status-${order.id}`}
        >
          {SHOP_ORDER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {statusLabel(status)}
            </option>
          ))}
        </select>
      </td>
      <td>
        <div className="mw-partner-tracking-form">
          <input
            value={mode === "Self Delivery" ? SELF_DELIVERY : tracking}
            onChange={(event) => {
              setMode("Porter / Rapido");
              setTracking(event.target.value.toUpperCase());
            }}
            onFocus={() => setMode("Porter / Rapido")}
            placeholder="PORTER-48219"
            aria-label={`Tracking ID for ${order.id}`}
            data-testid={`storefront-order-tracking-${order.id}`}
          />
          <div className="mw-dealer-actions">
            <button
              type="button"
              className="mw-dealer-btn is-small is-primary"
              onClick={() => saveTracking(mode, tracking)}
              data-testid={`storefront-order-tracking-save-${order.id}`}
            >
              <Truck size={12} /> Save
            </button>
            <button
              type="button"
              className="mw-dealer-btn is-small is-quiet"
              onClick={() => {
                setTracking(SELF_DELIVERY);
                saveTracking("Self Delivery", SELF_DELIVERY);
              }}
              data-testid={`storefront-order-self-${order.id}`}
            >
              Self Delivery
            </button>
          </div>
        </div>
        {order.trackingId ? (
          <div className="is-muted" data-testid={`storefront-order-current-${order.id}`}>
            Live: {order.trackingId} · {relativeTime(order.updatedAt)}
          </div>
        ) : (
          <div className="is-muted">Not added yet</div>
        )}
      </td>
      <td>
        {order.fitter ? (
          <div data-testid={`storefront-order-fitter-${order.id}`}>
            <strong>{order.fitter.name}</strong>
            <div className="is-muted">
              {order.fitter.business} · {rupees(order.fitter.charge)}
            </div>
            <div className="is-muted">
              {order.fitter.status === "Confirmed" ? "Confirmed" : "Awaiting confirmation"}
            </div>
            {order.fitter.status !== "Confirmed" ? (
              <button
                type="button"
                className="mw-dealer-btn is-small"
                onClick={confirmJob}
                data-testid={`storefront-order-confirm-fitter-${order.id}`}
              >
                <CheckCircle2 size={12} /> Confirm job
              </button>
            ) : null}
          </div>
        ) : (
          <span className="is-muted">—</span>
        )}
      </td>
    </tr>
  );
}
