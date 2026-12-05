import { useState } from "react";
import { CheckCircle2, Info, RotateCcw, ShieldCheck } from "lucide-react";

import type { Order } from "@/lib/orders-api";
import { EXCHANGE_REASONS, EXCHANGE_SHIPPING_FEE } from "@/lib/returns";
import { acceptDelivery, returnOnDelivery } from "@/lib/shop-orders";

/**
 * The strict return / exchange policy, on the customer's order card.
 *
 * Rule 1 — while the delivery is in the customer's hands they can hand the part
 * back to the rider; the order becomes "Returned on Delivery" and the refund is
 * initiated.
 * Rule 2 — once the delivery is accepted, returns are closed for good.
 * Rule 3 — after delivery only an exchange is possible (does not fit / defective),
 * at the customer's shipping cost, subject to partner approval.
 */
export function OrderPolicyBlock({
  order,
  onAction,
  onExchange,
}: {
  order: Order;
  onAction: (message: string) => void;
  onExchange: (input: { orderId: string; reason: string; note: string }) => Promise<string | null>;
}) {
  const [reason, setReason] = useState<string>(EXCHANGE_REASONS[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const policy = order.policy;
  if (!policy || order.item_type !== "parts") return null;

  const exchange = policy.exchange;
  const returned = Boolean(policy.returnedOnDeliveryAt) || order.status === "returned";

  const handBack = () => {
    const result = returnOnDelivery(order.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    onAction(
      `${order.order_ref || order.id} marked Returned on Delivery — the refund has been initiated to your payment method.`,
    );
  };

  const keepIt = () => {
    const result = acceptDelivery(order.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    onAction(
      `${order.order_ref || order.id} delivery accepted. Returns are now closed — you can still request an exchange if the part does not fit.`,
    );
  };

  const requestExchange = async () => {
    setBusy(true);
    setError(null);
    const failure = await onExchange({ orderId: order.id, reason, note });
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setNote("");
  };

  return (
    <div className="mw-order-policy" data-testid="order-policy">
      <p className="mw-order-policy-title">
        <ShieldCheck size={14} aria-hidden="true" /> Check-on-delivery policy
      </p>

      {returned ? (
        <p className="mw-order-policy-line" data-testid="order-returned">
          <RotateCcw size={13} aria-hidden="true" /> Returned on Delivery ·{" "}
          {policy.refundStatus === "Refunded"
            ? "refund paid back to your payment method."
            : "refund initiated to your payment method."}
        </p>
      ) : policy.returnClosed ? (
        <p className="mw-order-policy-line" data-testid="order-return-closed">
          <Info size={13} aria-hidden="true" /> Delivery accepted — returns are closed. Exchange
          only, at your shipping cost.
        </p>
      ) : (
        <>
          <p className="mw-order-policy-line" data-testid="order-return-open">
            <Info size={13} aria-hidden="true" /> Return window open: open and check the part in
            front of the delivery partner. Wrong or damaged? Hand it back right there.
          </p>
          <div className="mw-order-policy-actions">
            <button
              type="button"
              className="mw-acct-cta mw-acct-cta--inline"
              onClick={handBack}
              data-testid="order-return-delivery"
            >
              <RotateCcw size={14} aria-hidden="true" /> Wrong or damaged — return on delivery
            </button>
            <button
              type="button"
              className="mw-order-ghostbtn"
              onClick={keepIt}
              data-testid="order-accept-delivery"
            >
              <CheckCircle2 size={14} aria-hidden="true" /> Delivery accepted, part is fine
            </button>
          </div>
        </>
      )}

      {exchange ? (
        <p className="mw-order-policy-line" data-testid="order-exchange-status">
          Exchange request: <strong>{exchange.reason}</strong> · {exchange.status} · you pay{" "}
          {`₹${exchange.shippingFee}`} return shipping
          {exchange.partnerNote ? ` · shop says: ${exchange.partnerNote}` : ""}
        </p>
      ) : policy.returnClosed && !returned ? (
        <div className="mw-order-exchange" data-testid="order-exchange-form">
          <label className="mw-order-field">
            <span>Request an exchange</span>
            <select
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              data-testid="order-exchange-reason"
            >
              {EXCHANGE_REASONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="mw-order-field">
            <span>What is wrong? (optional)</span>
            <textarea
              rows={2}
              maxLength={400}
              value={note}
              placeholder="e.g. The mounting holes do not line up on my Swift."
              onChange={(event) => setNote(event.target.value)}
              data-testid="order-exchange-note"
            />
          </label>
          <p className="mw-order-policy-line">
            <Info size={13} aria-hidden="true" /> Exchange only — you pay{" "}
            {`₹${EXCHANGE_SHIPPING_FEE}`} return shipping. The shop approves or rejects the request.
          </p>
          <button
            type="button"
            className="mw-acct-cta mw-acct-cta--inline"
            onClick={() => void requestExchange()}
            disabled={busy}
            data-testid="order-exchange-submit"
          >
            {busy ? "Sending request…" : "Request exchange"}
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="mw-acct-error" role="alert" data-testid="order-policy-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
