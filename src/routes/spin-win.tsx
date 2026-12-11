import { useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Copy, Gift, Loader2, PartyPopper, Sparkles } from "lucide-react";

import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { playSpin, SPIN_PRIZES, type SpinResult } from "@/lib/spin-win";
import { PLATFORM_FEE } from "@/lib/loyalty";

const TITLE = "Spin & Win — Free Car Wash, Service and Parts Coupons | Motor Wallah";
const DESCRIPTION =
  "Enter your mobile number and spin the Motor Wallah wheel for free car wash, service and parts coupons or loyalty points. One spin, one coupon code.";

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

function SpinWinPage() {
  const [mobile, setMobile] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  const spin = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (spinning) return;
    setCopied(false);
    setError(null);

    const played = playSpin(mobile);
    if (!played.ok) {
      setError(played.error);
      return;
    }

    setResult(played);
    setSpinning(true);

    // Land the won slice under the pointer at the top of the wheel.
    const target = (360 - played.slice * SLICE) % 360;
    const base = rotation + 360 * 5;
    const current = ((base % 360) + 360) % 360;
    setRotation(base + (((target - current) % 360) + 360) % 360);

    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSpinning(false), 2600);
  };

  const copyCode = async () => {
    const code = result?.ok ? result.lead.code : "";
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(`Copy did not work on this browser. Your code is ${code}.`);
    }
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
              Spin the wheel. <em>Win a real coupon.</em>
            </h1>
            <p className="mw-spin-text">
              Enter your mobile number and spin once for a free car wash, money off a service or
              parts, a free inspection, or loyalty points. Your coupon code appears straight away —
              show it to the team when you redeem it.
            </p>

            <ol className="mw-spin-steps" aria-label="How to spin">
              <li>
                <b>1</b> Enter your mobile number
              </li>
              <li>
                <b>2</b> Spin the wheel once
              </li>
              <li>
                <b>3</b> Copy your coupon code
              </li>
            </ol>

            <form className="mw-spin-form" onSubmit={spin} data-testid="spin-form">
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
                disabled={spinning}
                data-testid="spin-submit"
              >
                {spinning ? <Loader2 size={16} className="mw-spin-spinner" /> : <Gift size={16} />}
                {spinning ? "Spinning…" : "Spin the wheel"}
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
                  <PartyPopper size={16} aria-hidden="true" /> {won.prize.result}
                </p>
                {won.lead.code ? (
                  <>
                    <p className="mw-spin-result-code" data-testid="spin-code">
                      {won.lead.code}
                    </p>
                    <button
                      type="button"
                      className="mw-spin-copy"
                      onClick={() => void copyCode()}
                      data-testid="spin-copy"
                    >
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                      {copied ? "Copied" : "Copy coupon code"}
                    </button>
                  </>
                ) : (
                  <p className="mw-spin-result-note">
                    No coupon this time. Spin again on your next visit — every visit is a new
                    chance.
                  </p>
                )}
                {won.points > 0 ? (
                  <p className="mw-spin-result-note">
                    ₹{won.points} in loyalty points is now in your wallet. Points waive the ₹
                    {PLATFORM_FEE} platform fee at checkout.
                  </p>
                ) : null}
                <p className="mw-spin-result-note">
                  Saved for {won.lead.mobile}. Our team can also call you about this offer.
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
                  <span className="mw-spin-hub" aria-hidden="true">
                    MW
                  </span>
                </div>
              </div>
            </div>
            <p className="mw-spin-legend">
              Six prizes. The needle decides. Every coupon is checked against your mobile number.
            </p>
          </section>
        </div>

        <section className="home-container mw-spin-faq">
          <h2>How the wheel works</h2>
          <ul>
            <li>One mobile number per spin. The coupon code is tied to that number.</li>
            <li>Coupons are valid for 30 days and cannot be exchanged for cash.</li>
            <li>
              Loyalty points stay in your wallet. You can spend them to waive the ₹{PLATFORM_FEE}{" "}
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
    </div>
  );
}
