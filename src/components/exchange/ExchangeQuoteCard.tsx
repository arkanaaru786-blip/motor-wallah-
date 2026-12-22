import { Camera, Sparkles } from "lucide-react";
import { formatINR, type Valuation } from "@/lib/valuation";
import { valuationFactors } from "@/lib/sell-valuation";

/**
 * "Instant Exchange Quote" card shown in the Exchange form once brand, model,
 * year, kilometres and condition are entered. Same rule-based estimator as
 * /value and /sell-your-car. Also shows the optional "AI Condition Check"
 * notes from the photos the seller added.
 */
export function ExchangeQuoteCard({
  valuation,
  categoryLabel,
  year,
  km,
  condition,
  photoCount,
  photoNotes,
  photoChecking,
}: {
  valuation: Valuation;
  categoryLabel: string;
  year: string;
  km: string;
  condition: string;
  photoCount: number;
  photoNotes: string[];
  photoChecking: boolean;
}) {
  const factors = valuationFactors({ categoryLabel, year, km, condition });
  return (
    <aside className="mw-ex-quote" data-testid="exchange-quote-card" aria-live="polite">
      <header className="mw-ex-quote-head">
        <p className="mw-ex-quote-kicker">
          <Sparkles size={14} aria-hidden="true" /> Instant Exchange Quote
        </p>
        <h3 className="mw-ex-quote-title">Your old vehicle is worth</h3>
      </header>

      <p className="mw-ex-quote-range" data-testid="exchange-quote-range">
        Your old vehicle is worth {formatINR(valuation.low)} – {formatINR(valuation.high)}.
      </p>
      <p className="mw-ex-quote-line">Exchange it for a new one.</p>
      <p className="mw-ex-quote-note" data-testid="exchange-quote-note">
        Final value may vary after inspection.
      </p>

      {factors.length > 0 ? (
        <ul className="mw-ex-quote-factors">
          {factors.map((factor) => (
            <li key={factor}>{factor}</li>
          ))}
        </ul>
      ) : null}

      <div className="mw-ex-condition" data-testid="exchange-condition-check">
        <h4 className="mw-ex-condition-title">
          <Camera size={14} aria-hidden="true" /> AI Condition Check
        </h4>
        {photoCount === 0 ? (
          <p className="mw-ex-condition-hint" data-testid="exchange-condition-empty">
            Add photos to get a basic condition check.
          </p>
        ) : photoChecking ? (
          <p className="mw-ex-condition-hint" role="status">
            Checking your photos…
          </p>
        ) : (
          <ul className="mw-ex-condition-notes" data-testid="exchange-condition-notes">
            {photoNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
