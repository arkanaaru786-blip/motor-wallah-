import { Link } from "@tanstack/react-router";
import { Gift, Sparkles } from "lucide-react";

import { SPIN_PRIZES } from "@/lib/spin-win";

/** Homepage entry point for Spin & Win. Pure link — the wheel lives on /spin-win. */
export function SpinWinPromo() {
  return (
    <section className="mw-home-spin" aria-labelledby="home-spin-title">
      <div className="home-container">
        <div className="mw-home-spin-card">
          <div>
            <p className="mw-home-spin-kicker">
              <Sparkles size={14} aria-hidden="true" /> Motor Wallah rewards
            </p>
            <h2 id="home-spin-title" className="mw-home-spin-title">
              Spin the wheel, <em>win a coupon</em>
            </h2>
            <p className="mw-home-spin-text">
              Free car wash, money off a service or parts, a free inspection, or loyalty points — one
              spin with your mobile number.
            </p>
          </div>
          <ul className="mw-home-spin-prizes" aria-label="Prizes on the wheel">
            {SPIN_PRIZES.slice(0, 4).map((prize) => (
              <li key={prize.id}>{prize.label}</li>
            ))}
          </ul>
          <Link to="/spin-win" className="mw-home-spin-btn">
            <Gift size={16} /> Spin &amp; Win
          </Link>
        </div>
      </div>
    </section>
  );
}
