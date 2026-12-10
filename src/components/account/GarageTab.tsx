import { useEffect, useState } from "react";
import { Coins, Gift, RefreshCw, Sparkles, Trophy } from "lucide-react";
import {
  COINS_PER_CONVERSION,
  GARAGE_BADGES,
  convertCoins,
  readGarage,
  syncGarage,
  type GarageState,
} from "@/lib/garage";
import { loyaltyBalance } from "@/lib/loyalty";

const when = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};

/**
 * Garage tab in the customer dashboard: badges, coins and the coin → loyalty
 * point conversion. Coins have no cash value — the panel says so in one line.
 */
export function GarageTab({ mobile }: { mobile: string }) {
  const [garage, setGarage] = useState<GarageState>(() => readGarage(mobile));
  const [points, setPoints] = useState(() => (mobile ? loyaltyBalance(mobile) : 0));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mobile) return;
    const result = syncGarage(mobile);
    setGarage(result.garage);
    setPoints(loyaltyBalance(mobile));
    if (result.awarded > 0) {
      setMessage(`You earned ${result.awarded} coins from your Motor Wallah activity.`);
    }
  }, [mobile]);

  const convert = () => {
    setError(null);
    setMessage(null);
    const result = convertCoins(mobile);
    if (!result.ok) {
      setError(result.error ?? "The conversion did not work.");
      return;
    }
    setGarage(readGarage(mobile));
    setPoints(loyaltyBalance(mobile));
    setMessage(`${result.points} loyalty points added to your wallet.`);
  };

  const owned = new Set(garage.badges);
  const canConvert = garage.coins >= COINS_PER_CONVERSION;

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">Motor Wallah Garage</h2>
          <p className="mw-acct-panel-sub">
            Badges and coins for what you do with us. Coins become loyalty points; they are never
            cash.
          </p>
        </div>
      </div>

      <div className="mw-garage-hero" data-testid="garage-panel">
        <div className="mw-garage-stat">
          <span className="mw-garage-stat-icon">
            <Coins size={18} aria-hidden="true" />
          </span>
          <div>
            <p className="mw-garage-stat-label">Coins</p>
            <p className="mw-garage-stat-value" data-testid="garage-coins">
              {garage.coins.toLocaleString("en-IN")}
            </p>
          </div>
        </div>
        <div className="mw-garage-stat">
          <span className="mw-garage-stat-icon">
            <Sparkles size={18} aria-hidden="true" />
          </span>
          <div>
            <p className="mw-garage-stat-label">Loyalty points</p>
            <p className="mw-garage-stat-value" data-testid="garage-points">
              {points.toLocaleString("en-IN")}
            </p>
          </div>
        </div>
        <div className="mw-garage-stat">
          <span className="mw-garage-stat-icon">
            <Trophy size={18} aria-hidden="true" />
          </span>
          <div>
            <p className="mw-garage-stat-label">Badges</p>
            <p className="mw-garage-stat-value">
              {garage.badges.length} / {GARAGE_BADGES.length}
            </p>
          </div>
        </div>
      </div>

      <section className="mw-garage-badges" aria-label="Badges">
        {GARAGE_BADGES.map((badge) => {
          const has = owned.has(badge.id);
          return (
            <article
              key={badge.id}
              className="mw-garage-badge"
              data-owned={has || undefined}
              data-testid={`garage-badge-${badge.id}`}
            >
              <span className="mw-garage-badge-icon">
                <Trophy size={16} aria-hidden="true" />
              </span>
              <div>
                <p className="mw-garage-badge-label">{badge.label}</p>
                <p className="mw-garage-badge-blurb">{badge.blurb}</p>
              </div>
              <span className="mw-garage-badge-state">{has ? "Earned" : "Locked"}</span>
            </article>
          );
        })}
      </section>

      <section className="mw-garage-convert">
        <div>
          <h3 className="mw-garage-convert-title">
            <Gift size={15} aria-hidden="true" /> Convert coins
          </h3>
          <p className="mw-garage-convert-text">
            100 coins = ₹10 of loyalty points (10 points). No direct cash payout. Earn coins from a
            workshop booking (200), a parts purchase (50) and a Spin &amp; Win prize (150).
          </p>
        </div>
        <button
          type="button"
          className="mw-garage-convert-btn"
          onClick={convert}
          disabled={!canConvert}
          data-testid="garage-convert"
        >
          <RefreshCw size={14} aria-hidden="true" /> Convert 100 coins
        </button>
      </section>

      {message ? (
        <p className="mw-garage-message" role="status" data-testid="garage-message">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="mw-garage-error" role="alert" data-testid="garage-error">
          {error}
        </p>
      ) : null}

      <section className="mw-garage-history" aria-label="Coin history">
        <h3 className="mw-garage-history-title">Coin history</h3>
        {garage.history.length === 0 ? (
          <p className="mw-garage-history-empty">
            No coins yet. Book a workshop, buy a part or play Spin &amp; Win.
          </p>
        ) : (
          <ul className="mw-garage-history-list">
            {garage.history.map((entry) => (
              <li key={entry.ref}>
                <span>{entry.note}</span>
                <strong data-negative={entry.delta < 0 || undefined}>
                  {entry.delta > 0 ? "+" : ""}
                  {entry.delta}
                </strong>
                <small>{when(entry.at)}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
