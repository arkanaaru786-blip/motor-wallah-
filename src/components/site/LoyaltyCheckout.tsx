import { useEffect, useState } from "react";
import { Coins, Gift, Loader2 } from "lucide-react";

import { useCustomerSession } from "@/lib/account-store";
import {
  PLATFORM_FEE,
  checkLoyalty,
  normaliseMobile,
  readLoyalty,
  redemptionPreview,
  redeemPointsServer,
} from "@/lib/loyalty";

const rupees = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

/**
 * Loyalty redemption at checkout (Parts and Decor).
 *
 * Points only ever waive the platform fee, and never more than ₹30 of it. The
 * component reports the discount upward; the page subtracts it from the amount
 * it charges and, after the payment is confirmed, spends the points against the
 * order reference (or nothing at all if the payment was cancelled).
 */
export function LoyaltyCheckout({
  total,
  onDiscountChange,
}: {
  total: number;
  onDiscountChange: (discount: number) => void;
}) {
  const { customer } = useCustomerSession();
  const [mobile, setMobile] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [applied, setApplied] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  // A signed-in customer starts with the number on their profile.
  useEffect(() => {
    if (customer?.mobile) setMobile((current) => current || customer.mobile);
  }, [customer?.mobile]);

  const preview = mobile ? redemptionPreview(mobile) : { balance: 0, applied: 0, discount: 0 };
  const shown = balance ?? preview.balance;
  const maxDiscount = Math.min(shown, PLATFORM_FEE);

  const check = async () => {
    if (!/^[6-9]\d{9}$/.test(normaliseMobile(mobile))) {
      setNote("Enter the 10-digit mobile number on your loyalty wallet.");
      return;
    }
    setChecking(true);
    setNote(null);
    // Reads the server wallet (falls back to the local replica offline).
    const points = await checkLoyalty(mobile);
    setBalance(points);
    setChecking(false);
  };

  const apply = () => {
    const discount = maxDiscount;
    if (discount <= 0) {
      setNote("You have no points to apply yet.");
      return;
    }
    setApplied(discount);
    setNote(`${rupees(discount)} of the platform fee will be waived when you pay.`);
    onDiscountChange(discount);
  };

  const remove = () => {
    setApplied(0);
    setNote(null);
    onDiscountChange(0);
  };

  return (
    <div className="mw-loyalty-checkout" data-testid="loyalty-checkout">
      <p className="mw-loyalty-head">
        <Coins size={15} aria-hidden="true" /> Loyalty points
        <span className="mw-loyalty-fee">Platform fee {rupees(PLATFORM_FEE)}</span>
      </p>
      <p className="mw-loyalty-copy">
        Points can waive the platform fee only, up to {rupees(PLATFORM_FEE)} per order. Anything
        above {rupees(PLATFORM_FEE)} stays in your wallet.
      </p>

      <div className="mw-loyalty-row">
        <input
          className="mw-sell-input"
          type="tel"
          inputMode="numeric"
          maxLength={15}
          value={mobile}
          onChange={(event) => {
            setMobile(event.target.value);
            setBalance(null);
            if (applied > 0) remove();
          }}
          placeholder="Mobile number on your wallet"
          aria-label="Mobile number on your loyalty wallet"
          data-testid="loyalty-mobile"
        />
        <button
          type="button"
          className="mw-loyalty-check"
          onClick={check}
          disabled={checking}
          data-testid="loyalty-check"
        >
          {checking ? <Loader2 size={14} /> : <Gift size={14} />} Check points
        </button>
      </div>

      {balance !== null ? (
        <p className="mw-loyalty-balance" data-testid="loyalty-balance">
          Wallet balance: <strong>{rupees(balance)}</strong>
        </p>
      ) : null}

      {balance !== null && maxDiscount > 0 && applied === 0 ? (
        <button
          type="button"
          className="mw-loyalty-apply"
          onClick={apply}
          data-testid="loyalty-apply"
        >
          Apply {rupees(maxDiscount)} to this order
        </button>
      ) : null}

      {applied > 0 ? (
        <p className="mw-loyalty-applied" data-testid="loyalty-applied">
          {rupees(applied)} waived. You pay <strong>{rupees(Math.max(0, total - applied))}</strong>.{" "}
          <button type="button" className="mw-loyalty-remove" onClick={remove}>
            Remove
          </button>
        </p>
      ) : null}

      {note ? (
        <p className="mw-loyalty-note" role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** Spend the points once the gateway confirms the payment. */
export async function commitLoyaltyRedemption(
  mobile: string,
  discount: number,
  ref: string,
): Promise<{ spent: number; points: number }> {
  if (discount <= 0) return { spent: 0, points: readLoyalty(mobile).points };
  const result = await redeemPointsServer({ mobile, ref, requested: discount });
  return { spent: result.ok ? result.discount : 0, points: result.points };
}
