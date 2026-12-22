import { Camera, Sparkles } from "lucide-react";
import { formatINR, type Valuation } from "@/lib/valuation";
import { valuationFactors } from "@/lib/sell-valuation";

/**
 * "Instant Estimated Value" card shown inside the Sell Vehicle wizard once
 * brand, model, year, kilometres and condition are entered.
 * Also shows the optional "AI Condition Check" notes from the added photos.
 */
export function SellValuationCard({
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
    <aside className="mw-sell-valuation" data-testid="sell-valuation-card">
      <header className="mw-sell-valuation-head">
        <p className="mw-sell-valuation-kicker">
          <Sparkles size={14} aria-hidden="true" /> Instant AI Valuation
        </p>
        <h3 className="mw-sell-valuation-title">Instant Estimated Value</h3>
      </header>

      <p className="mw-sell-valuation-range" data-testid="sell-valuation-range">
        Estimated Value: {formatINR(valuation.low)} – {formatINR(valuation.high)}
      </p>
      <p className="mw-sell-valuation-note" data-testid="sell-valuation-note">
        Final price may vary after inspection.
      </p>

      {factors.length > 0 ? (
        <ul className="mw-sell-valuation-factors">
          {factors.map((factor) => (
            <li key={factor}>{factor}</li>
          ))}
        </ul>
      ) : null}

      <div className="mw-sell-condition-check" data-testid="sell-condition-check">
        <h4 className="mw-sell-condition-title">
          <Camera size={14} aria-hidden="true" /> AI Condition Check
        </h4>
        {photoCount === 0 ? (
          <p className="mw-sell-condition-hint" data-testid="sell-condition-empty">
            Add photos to get a basic condition check.
          </p>
        ) : photoChecking ? (
          <p className="mw-sell-condition-hint" role="status">
            Checking your photos…
          </p>
        ) : (
          <ul className="mw-sell-condition-notes" data-testid="sell-condition-notes">
            {photoNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
