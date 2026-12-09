import { useState } from "react";
import { CheckCircle2, Info, RotateCcw, ShieldCheck } from "lucide-react";

import type { Order } from "@/lib/orders-api";
import { EXCHANGE_REASONS } from "@/lib/returns";
import { acceptDelivery, returnOnDelivery } from "@/lib/shop-orders";

/**
 * The auto-parts doorstep policy, on the customer's order card.
 *
 * NO REFUND, on any part, new or used.
 * Exchange is possible only while the delivery partner is at the door
 * (order status `out_for_delivery`):
 *  – new part: only if the parcel is still sealed;
 *  – used part: hand-to-hand swap;
 *  – wrong part: hand it back to the partner before they leave.
 *
 * Once the order is delivered the exchange window is closed and the part is
 * accepted. There is no button after that.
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
  const atDoorstep = order.status === "out_for_delivery";
  const closed = order.status === "delivered" || returned || order.status === "cancelled";

  const handBack = () => {
    const result = returnOnDelivery(order.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    onAction(
      `${order.order_ref || order.id} returned to the delivery partner at your door. No refund is due — the parts policy is exchange only.`,
    );
  };

  const keepIt = () => {
    const result = acceptDelivery(order.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    onAction(`${order.order_ref || order.id} accepted. The exchange window is now closed.`);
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
        <ShieldCheck size={14} aria-hidden="true" /> Doorstep check policy — no refund, exchange
        only
      </p>

      {returned ? (
        <p className="mw-order-policy-line" data-testid="order-returned">
          <RotateCcw size={13} aria-hidden="true" /> Returned to the delivery partner at the door.
          No refund — auto parts are exchange only.
        </p>
      ) : closed ? (
        <p className="mw-order-policy-line" data-testid="order-return-closed">
          <Info size={13} aria-hidden="true" /> Exchange window closed — part accepted. No refund
          and no exchange after the delivery partner leaves.
        </p>
      ) : atDoorstep ? (
        <>
          <p className="mw-order-policy-line" data-testid="order-return-open">
            <Info size={13} aria-hidden="true" /> The delivery partner is at your door. Check the
            part now: a sealed new part can be swapped, a used part can be swapped hand-to-hand,
            and a wrong part can go back with the rider. Nothing can be exchanged once they leave.
          </p>
          <div className="mw-order-policy-actions">
            <button
              type="button"
              className="mw-acct-cta mw-acct-cta--inline"
              onClick={handBack}
              data-testid="order-return-delivery"
            >
              <RotateCcw size={14} aria-hidden="true" /> Wrong part — return to delivery partner
            </button>
            <button
              type="button"
              className="mw-order-ghostbtn"
              onClick={keepIt}
              data-testid="order-accept-delivery"
            >
              <CheckCircle2 size={14} aria-hidden="true" /> Part is correct — accept delivery
            </button>
          </div>
        </>
      ) : (
        <p className="mw-order-policy-line" data-testid="order-waiting">
          <Info size={13} aria-hidden="true" /> The exchange window opens when the delivery partner
          reaches your door.
        </p>
      )}

      {exchange ? (
        <p className="mw-order-policy-line" data-testid="order-exchange-status">
          Doorstep exchange: <strong>{exchange.reason}</strong> · {exchange.status}
          {exchange.partnerNote ? ` · shop says: ${exchange.partnerNote}` : ""}
        </p>
      ) : atDoorstep ? (
        <div className="mw-order-exchange" data-testid="order-exchange-form">
          <label className="mw-order-field">
            <span>Swap this part at the door</span>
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
            <Info size={13} aria-hidden="true" /> New parts must still be sealed. No refund — the
            partner swaps the part at the door or takes it back.
          </p>
          <button
            type="button"
            className="mw-acct-cta mw-acct-cta--inline"
            onClick={() => void requestExchange()}
            disabled={busy}
            data-testid="order-exchange-submit"
          >
            {busy ? "Sending request…" : "Request doorstep exchange"}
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
