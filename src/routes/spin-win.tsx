import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Coins, Gift, Loader2, Sparkles } from "lucide-react";

import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import {
  claimSpinSlot,
  playSpin,
  SPIN_DAILY_MESSAGE,
  SPIN_PRIZES,
  type SpinResult,
} from "@/lib/spin-win";
import { loyaltyBalance, normaliseMobile, PLATFORM_FEE } from "@/lib/loyalty";

const TITLE = "Spin & Win — Loyalty Points on the Wheel | Motor Wallah";
const DESCRIPTION =
  "Enter your mobile number and spin the Motor Wallah wheel once a day for 10 to 200 loyalty points. Points go straight to your wallet.";

export const Route = createFileRoute("/spin-win")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SpinWinPage,
});

const SLICE = 360 / SPIN_PRIZES.length;

const wheelBackground = `conic-gradient(from ${-SLICE / 2}deg, ${SPIN_PRIZES.map(
  (prize, index) => `${prize.color} ${index * SLICE}deg ${(index + 1) * SLICE}deg`,
).join(", ")})`;

const CONFETTI_COLORS = ["#d92d20", "#f4b942", "#2fb98b", "#4f8dfd", "#8b6bf2", "#f97362"];

/** Falling paper pieces, spread across the width with mixed delays. */
const CONFETTI = Array.from({ length: 48 }, (_, index) => ({
  left: (index * 37) % 100,
  delay: (index % 12) * 0.22,
  duration: 2.8 + ((index * 7) % 20) / 10,
  width: 6 + (index % 4) * 3,
  height: 10 + (index % 4) * 4,
  color: CONFETTI_COLORS[index % CONFETTI_COLORS.length]!,
  turn: (index % 2 === 0 ? 1 : -1) * (240 + (index % 5) * 90),
}));

function WinPopup({
  points,
  balance,
  onClaim,
}: {
  points: number;
  balance: number;
  onClaim: () => void;
}) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div
      className="mw-win-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mw-win-title"
      data-testid="spin-win-modal"
    >
      <div className="mw-win-confetti" aria-hidden="true">
        {CONFETTI.map((piece, index) => (
          <span
            key={index}
            style={
              {
                left: `${piece.left}%`,
                width: piece.width,
                height: piece.height,
                background: piece.color,
                animationDelay: `${piece.delay}s`,
                animationDuration: `${piece.duration}s`,
                "--mw-turn": `${piece.turn}deg`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <div className="mw-win-card">
        <p className="mw-win-banner" id="mw-win-title" data-testid="spin-win-title">
          🎉 CONGRATULATIONS! 🎉
        </p>
        <span className="mw-win-coin" aria-hidden="true">
          <Coins size={30} />
        </span>
        <p className="mw-win-points" data-testid="spin-win-points">
          {points}
          <span>Points</span>
        </p>
        <p className="mw-win-text" data-testid="spin-win-text">
          You just won {points} Loyalty Points!
        </p>
        <button type="button" className="mw-win-claim" onClick={onClaim} data-testid="spin-claim">
          Claim Points
        </button>
        <p className="mw-win-note">
          Your wallet now has {balance} points. Points waive the ₹{PLATFORM_FEE} platform fee at
          checkout.
        </p>
      </div>
    </div>
  );
}

function SpinWinPage() {
  const [mobile, setMobile] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showWin, setShowWin] = useState(false);
  const [balance, setBalance] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const spin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (spinning || checking) return;
    setError(null);
    setShowWin(false);
    setChecking(true);

    // One spin per mobile number per day, checked on this device and in the
    // shared table before the wheel turns.
    const gate = await claimSpinSlot(mobile);
    if (!gate.ok) {
      setChecking(false);
      setError(gate.error ?? SPIN_DAILY_MESSAGE);
      return;
    }

    const played = playSpin(mobile);
    if (!played.ok) {
      setChecking(false);
      setError(played.error);
      return;
    }

    setResult(played);
    setSpinning(true);
    setChecking(false);

    // Land the won slice under the pointer at the top of the wheel.
    const target = (360 - played.slice * SLICE) % 360;
    const base = rotation + 360 * 5;
    const current = ((base % 360) + 360) % 360;
    setRotation(base + (((target - current) % 360) + 360) % 360);

    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setSpinning(false);
      setBalance(loyaltyBalance(normaliseMobile(mobile)));
      setShowWin(true);
    }, 2600);
  };

  const won = result?.ok ? result : null;
  const wonSlice = won ? won.slice : null;

  return (
    <div className="mw-spin-page min-h-screen pb-16 md:pb-0">
      <SiteHeader />
      <main className="mw-spin-main">
        <div className="home-container mw-spin-inner">
          <section className="mw-spin-intro">
            <p className="mw-spin-kicker">
              <Sparkles size={14} aria-hidden="true" /> Motor Wallah rewards
            </p>
            <h1 className="mw-spin-title">
              Spin the wheel. <em>Win loyalty points.</em>
            </h1>
            <p className="mw-spin-text">
              Enter your mobile number and spin once a day for 10, 20, 50, 100 or 200 loyalty
              points. Every spin pays points into your wallet — the jackpot is 200 points.
            </p>

            <ol className="mw-spin-steps" aria-label="How to spin">
              <li>
                <b>1</b> Enter your mobile number
              </li>
              <li>
                <b>2</b> Spin the wheel once a day
              </li>
              <li>
                <b>3</b> Points go to your wallet
              </li>
            </ol>

            <form className="mw-spin-form" onSubmit={(event) => void spin(event)} data-testid="spin-form">
              <label className="mw-spin-field">
                <span>Mobile number</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                  maxLength={15}
                  value={mobile}
                  onChange={(event) => setMobile(event.target.value)}
                  placeholder="10-digit mobile number"
                  data-testid="spin-mobile"
                />
              </label>
              <button
                type="submit"
                className="mw-spin-button"
                disabled={spinning || checking}
                data-testid="spin-submit"
              >
                {spinning || checking ? (
                  <Loader2 size={16} className="mw-spin-spinner" />
                ) : (
                  <Gift size={16} />
                )}
                {spinning ? "Spinning…" : checking ? "Checking…" : "Spin the wheel"}
              </button>
            </form>

            {error ? (
              <p className="mw-spin-error" role="alert" data-testid="spin-error">
                {error}
              </p>
            ) : null}

            {won && !spinning ? (
              <div className="mw-spin-result" role="status" data-testid="spin-result">
                <p className="mw-spin-result-title">
                  <Coins size={16} aria-hidden="true" /> {won.prize.result}
                </p>
                <p className="mw-spin-result-note">
                  {balance} points are in your wallet. Points waive the ₹{PLATFORM_FEE} platform fee
                  at checkout.
                </p>
                <p className="mw-spin-result-note">
                  Saved for {won.lead.mobile}. One spin per number each day.
                </p>
              </div>
            ) : null}
          </section>

          <section className="mw-spin-stage" aria-label="Prize wheel">
            <div className="mw-spin-pointer" aria-hidden="true" />
            <div className="mw-spin-3d">
              <div className="mw-spin-tilt">
                <div
                  className="mw-spin-wheel"
                  style={{ background: wheelBackground, transform: `rotate(${rotation}deg)` }}
                  role="img"
                  aria-label={`Prize wheel with ${SPIN_PRIZES.length} prizes: ${SPIN_PRIZES.map(
                    (prize) => prize.label,
                  ).join(", ")}`}
                  data-testid="spin-wheel"
                >
                  {SPIN_PRIZES.map((prize, index) => {
                    const angle = index * SLICE;
                    // Text sits on the slice centre, reading from the centre out.
                    // Slices in the lower half are turned over so the words stay upright.
                    const flipped = angle > 90 && angle < 270;
                    // The winning slice stops under the needle: undo the wheel's own
                    // turn so its words read upright at the top.
                    const isWinner = !spinning && wonSlice === index;
                    const labelTransform = isWinner
                      ? `rotate(${-(angle + rotation)}deg)`
                      : flipped
                        ? "rotate(180deg)"
                        : undefined;
                    return (
                      <span
                        key={prize.id}
                        className="mw-spin-label"
                        style={{ transform: `rotate(${angle}deg)` }}
                      >
                        <b style={labelTransform ? { transform: labelTransform } : undefined}>
                          {prize.label}
                        </b>
                      </span>
                    );
                  })}
                  <span className="mw-spin-hub">
                    <img src="/images/MW-logo.png" alt="Motor Wallah" />
                  </span>
                </div>
              </div>
            </div>
            <p className="mw-spin-legend">
              Six prizes, all points. The needle decides. One spin per mobile number each day.
            </p>
          </section>
        </div>

        <section className="home-container mw-spin-faq">
          <h2>How the wheel works</h2>
          <ul>
            <li>One mobile number per spin, and one spin per number each day.</li>
            <li>Every slice pays loyalty points: 10, 20, 50, 50, 100 or 200.</li>
            <li>
              Points stay in your wallet. You can spend them to waive the ₹{PLATFORM_FEE}{" "}
              platform fee at checkout — anything above ₹{PLATFORM_FEE} stays with you.
            </li>
            <li>
              Need parts, a service or a wash? <Link to="/accessories">Shop parts</Link> or{" "}
              <Link to="/book-service">book a service</Link>.
            </li>
          </ul>
        </section>
      </main>
      <SiteFooter />
      <StickyActions />
      {showWin && won ? (
        <WinPopup
          points={won.prize.points}
          balance={balance}
          onClaim={() => {
            setBalance(loyaltyBalance(won.lead.mobile));
            setShowWin(false);
          }}
        />
      ) : null}
    </div>
  );
}
