import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, MessageCircle, Phone, RotateCcw } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { RequireLogin } from "@/components/site/RequireLogin";
import { BUY_YEAR_MAX, BUY_YEAR_MIN } from "@/lib/buy-catalog";
import { submitLead } from "@/lib/leads";
import { estimateValue, formatINR, type Valuation as Estimate } from "@/lib/valuation";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";

const TITLE = "Vehicle Valuation — Know What Your Vehicle Is Worth | Motor Wallah";
const DESCRIPTION =
  "Enter brand, model, year, kilometres driven and condition to get an instant indicative valuation for your car, bike or commercial vehicle.";

export const Route = createFileRoute("/value")({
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
  component: Page,
});

/** Conditions the valuation engine knows (src/lib/valuation.ts). */
const CONDITIONS = ["Excellent", "Good", "Average", "Needs Work"] as const;
type Condition = (typeof CONDITIONS)[number];

const isCondition = (value: string): value is Condition =>
  CONDITIONS.some((condition) => condition === value);

const YEARS = Array.from({ length: BUY_YEAR_MAX - BUY_YEAR_MIN + 1 }, (_, i) =>
  String(BUY_YEAR_MAX - i),
);

function Page() {
  return (
    <div id="top" className="mw-sell min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        <RequireLogin>
          <ValuationForm />
        </RequireLogin>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}

type Result = {
  vehicle: string;
  year: string;
  kilometres: string;
  condition: Condition;
  estimate: Estimate;
};

function ValuationForm() {
  const [brand, setBrand] = useState("");
  const [condition, setCondition] = useState<Condition>("Good");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) =>
      String(data.get(key) ?? "")
        .trim()
        .slice(0, 80);
    const brandValue = text("brand");
    const model = text("model");
    const year = text("year");
    const kilometres = text("kilometres");
    const chosen = text("condition");

    if (!brandValue || !model || !year || !kilometres || !isCondition(chosen)) {
      setError("Please fill in brand, model, year, kilometres and condition.");
      return;
    }
    const km = Number(kilometres);
    if (!Number.isFinite(km) || km < 0 || km > 2_000_000) {
      setError("Please enter the kilometres driven as a number between 0 and 20,00,000.");
      return;
    }

    // Same rules-based engine the sell journey uses, so both pages quote a
    // consistent indicative range for the same inputs.
    const estimate = estimateValue({
      brand: brandValue,
      model,
      year,
      currentKm: String(km),
      condition: chosen,
    });

    setError(null);
    setBusy(true);
    await submitLead({
      type: "vehicle_valuation",
      source: "value",
      vehicleName: `${year} ${brandValue} ${model}`.trim(),
      fields: {
        brand: brandValue,
        model,
        year,
        kilometres: String(km),
        condition: chosen,
        estimateLow: String(estimate.low),
        estimateHigh: String(estimate.high),
        confidence: estimate.confidence,
      },
      estimate: {
        low: estimate.low,
        high: estimate.high,
        confidence: estimate.confidence,
        notes: estimate.notes,
      },
    });
    setBusy(false);
    setResult({
      vehicle: `${brandValue} ${model}`.trim(),
      year,
      kilometres: String(km),
      condition: chosen,
      estimate,
    });
  };

  const reset = () => {
    setResult(null);
    setBrand("");
    setCondition("Good");
    setError(null);
  };

  const whatsapp = whatsappLink(
    result
      ? `Hi Motor Wallah, my ${result.year} ${result.vehicle} was valued at ${formatINR(result.estimate.low)}–${formatINR(result.estimate.high)}. I would like an inspection.`
      : "Hi Motor Wallah, I want a valuation for my vehicle.",
  );

  return (
    <>
      <section className="mw-sell-hero">
        <div className="home-container">
          <p className="mw-sell-hero-kicker">
            <span aria-hidden="true" /> Value · Know your worth
          </p>
          <h1 className="mw-sell-hero-title">
            What is your vehicle <em>worth today?</em>
          </h1>
          <p className="mw-sell-hero-text">
            Five details, one instant estimate. Share your brand, model, year, kilometres and
            condition to see an indicative price range — then book an inspection for the final
            number.
          </p>
          <div className="mw-sell-hero-actions">
            <a
              className="mw-sell-ghost-btn"
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={14} /> WhatsApp Us
            </a>
            <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
              <Phone size={14} /> Call {PHONE_DISPLAY}
            </a>
          </div>
        </div>
      </section>

      <section className="mw-sell-form-section" aria-labelledby="value-form-title">
        <div className="home-container">
          {result ? (
            <div className="mw-sell-done">
              <CheckCircle2
                className="mw-sell-done-icon"
                size={44}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h2 className="mw-sell-done-title">Your estimated price</h2>
              <p className="mw-sell-done-text">
                {result.year} {result.vehicle} · {Number(result.kilometres).toLocaleString("en-IN")}{" "}
                km · {result.condition} condition
              </p>
              <p className="mw-sell-done-title" data-testid="value-estimate">
                {formatINR(result.estimate.low)} – {formatINR(result.estimate.high)}
              </p>
              <p className="mw-sell-done-note">
                {result.estimate.label} · confidence {result.estimate.confidence}. A short physical
                inspection confirms the exact price — your enquiry is saved with our valuation team
                and they will contact you.
              </p>
              {result.estimate.notes.length > 0 && (
                <ul className="mw-sell-form-note">
                  {result.estimate.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
              <div className="mw-sell-done-actions">
                <button type="button" className="mw-sell-submit" onClick={reset}>
                  <RotateCcw size={15} /> Value Another Vehicle
                </button>
                <a
                  className="mw-sell-ghost-btn"
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>
                <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                  <Phone size={14} /> Call {PHONE_DISPLAY}
                </a>
              </div>
            </div>
          ) : (
            <form className="mw-sell-form" onSubmit={onSubmit}>
              <h2 id="value-form-title" className="mw-sell-form-title">
                Vehicle <span>valuation</span>
              </h2>
              <p className="mw-sell-form-sub">
                Fields marked * are required. You will see the estimated price as soon as you
                submit.
              </p>

              <div className="mw-sell-fields">
                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">Brand *</span>
                  <input
                    className="mw-sell-input"
                    type="text"
                    name="brand"
                    required
                    maxLength={40}
                    placeholder="e.g. Maruti Suzuki"
                    value={brand}
                    onChange={(event) => setBrand(event.target.value)}
                  />
                </label>

                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">Model *</span>
                  <input
                    className="mw-sell-input"
                    type="text"
                    name="model"
                    required
                    maxLength={40}
                    placeholder="e.g. Swift VXi"
                  />
                </label>

                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">
                    Year{" "}
                    <small>
                      ({BUY_YEAR_MIN}–{BUY_YEAR_MAX})
                    </small>{" "}
                    *
                  </span>
                  <select name="year" required defaultValue="" className="mw-sell-input">
                    <option value="">Select year</option>
                    {YEARS.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">Kilometres Driven *</span>
                  <input
                    className="mw-sell-input"
                    type="number"
                    name="kilometres"
                    min={0}
                    max={2000000}
                    required
                    inputMode="numeric"
                    placeholder="e.g. 42000"
                  />
                </label>

                <label className="mw-sell-field">
                  <span className="mw-sell-field-label">Condition *</span>
                  <select
                    name="condition"
                    required
                    className="mw-sell-input"
                    value={condition}
                    onChange={(event) => {
                      if (isCondition(event.target.value)) setCondition(event.target.value);
                    }}
                  >
                    {CONDITIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {error && (
                <p className="mw-sell-error" role="alert">
                  {error}
                </p>
              )}

              <div className="mw-sell-form-foot">
                <button type="submit" className="mw-sell-submit" disabled={busy}>
                  {busy ? "Calculating…" : "Get Estimated Price"}
                </button>
                <p className="mw-sell-form-note">
                  Your valuation enquiry is saved to Motor Wallah&apos;s lead queue so the valuation
                  team can follow up.
                </p>
              </div>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
