import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Coins, RefreshCw, Sparkles } from "lucide-react";

import {
  PLATFORM_FEE,
  loyaltyBalance,
  readLoyalty,
  syncServiceEarnings,
  type LoyaltyWallet,
} from "@/lib/loyalty";

const rupees = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

const when = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

/**
 * "My Loyalty Points" on the customer dashboard.
 *
 * Reading paid workshop jobs is the only way points from a service reach the
 * wallet, and it happens here and at checkout — the workshop records themselves
 * are never written by this card.
 */
export function LoyaltyWalletCard({ mobile }: { mobile: string }) {
  const [wallet, setWallet] = useState<LoyaltyWallet>(() => readLoyalty(mobile));
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    setWallet(readLoyalty(mobile));
  }, [mobile]);

  const sync = () => {
    setBusy(true);
    const awarded = syncServiceEarnings(mobile);
    const next = readLoyalty(mobile);
    setWallet(next);
    setBusy(false);
    setFlash(
      awarded > 0
        ? `${awarded} points added from your paid workshop jobs.`
        : `No new points yet. Your balance is ${rupees(next.points)}.`,
    );
  };

  return (
    <section className="mw-loyalty-card" data-testid="loyalty-card">
      <header className="mw-loyalty-card-head">
        <span className="mw-loyalty-card-icon">
          <Coins size={16} aria-hidden="true" />
        </span>
        <div>
          <h3>My Loyalty Points</h3>
          <p>
            Earn 2% of every paid order and workshop job. Points waive the {rupees(PLATFORM_FEE)}{" "}
            platform fee at checkout — the rest stays with you.
          </p>
        </div>
        <strong className="mw-loyalty-card-value" data-testid="loyalty-points">
          {rupees(loyaltyBalance(mobile))}
        </strong>
      </header>

      <div className="mw-loyalty-card-actions">
        <button
          type="button"
          className="mw-loyalty-card-btn"
          onClick={sync}
          disabled={busy}
          data-testid="loyalty-sync"
        >
          <RefreshCw size={13} /> {busy ? "Checking…" : "Refresh points"}
        </button>
        <Link to="/spin-win" className="mw-loyalty-card-link">
          <Sparkles size={13} /> Spin &amp; Win more points
        </Link>
      </div>

      {flash ? (
        <p className="mw-loyalty-card-flash" role="status">
          {flash}
        </p>
      ) : null}

      {wallet.history.length > 0 ? (
        <ul className="mw-loyalty-card-list" data-testid="loyalty-history">
          {wallet.history.slice(0, 6).map((entry) => (
            <li key={`${entry.ref}-${entry.at}-${entry.delta}`}>
              <span>{entry.note}</span>
              <span className={entry.delta >= 0 ? "is-plus" : "is-minus"}>
                {entry.delta >= 0 ? "+" : "−"}
                {rupees(Math.abs(entry.delta))}
              </span>
              <time dateTime={entry.at}>{when(entry.at)}</time>
            </li>
          ))}
        </ul>
      ) : wallet.points > 0 ? null : (
        <p className="mw-loyalty-card-empty">
          No points yet. Place a parts or decor order, complete a workshop job, or play{" "}
          <Link to="/spin-win">Spin &amp; Win</Link>.
        </p>
      )}
    </section>
  );
}
