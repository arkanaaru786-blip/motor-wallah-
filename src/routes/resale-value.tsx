import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Calculator, Gauge, TrendingDown } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import {
  CONDITION_LABEL,
  RESALE_YEAR_MAX,
  RESALE_YEAR_MIN,
  estimateResale,
  resaleBrands,
  resaleInr,
  resaleModels,
  type ResaleCondition,
  type ResaleVehicleType,
} from "@/lib/resale-value";

const TITLE = "Resale Value Calculator — Used Car & Bike Price | Motor Wallah";
const DESCRIPTION =
  "Estimate the resale value of your car or bike in seconds. Brand, model, year, kilometres and condition become a current value with 15% yearly depreciation.";

export const Route = createFileRoute("/resale-value")({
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
  component: ResaleValuePage,
});

const CONDITIONS: ResaleCondition[] = ["good", "average", "poor"];

function ResaleValuePage() {
  const [type, setType] = useState<ResaleVehicleType>("cars");
  const brands = useMemo(() => resaleBrands(type), [type]);
  const [brand, setBrand] = useState("");
  const models = useMemo(() => (brand ? resaleModels(type, brand) : []), [type, brand]);
  const [model, setModel] = useState("");
  const [year, setYear] = useState(String(Math.max(RESALE_YEAR_MIN, RESALE_YEAR_MAX - 4)));
  const [km, setKm] = useState("40000");
  const [condition, setCondition] = useState<ResaleCondition>("good");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReturnType<typeof estimateResale> | null>(null);

  const changeType = (next: ResaleVehicleType) => {
    setType(next);
    setBrand("");
    setModel("");
    setResult(null);
    setError(null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const yearNumber = Number(year);
    const kmNumber = Number(km.replace(/[^\d]/g, ""));
    if (!brand) return setError("Choose a brand.");
    if (!model.trim()) return setError("Choose or type the model.");
    if (!Number.isFinite(yearNumber) || yearNumber < RESALE_YEAR_MIN || yearNumber > RESALE_YEAR_MAX) {
      return setError(`Enter a year between ${RESALE_YEAR_MIN} and ${RESALE_YEAR_MAX}.`);
    }
    if (!Number.isFinite(kmNumber) || kmNumber < 0) return setError("Enter the kilometres driven.");
    setError(null);
    setResult(
      estimateResale({
        type,
        brand,
        model: model.trim(),
        year: yearNumber,
        km: kmNumber,
        condition,
      }),
    );
  };

  return (
    <div className="mw-resale-page min-h-screen">
      <SiteHeader pills />
      <main className="mw-resale-main">
        <div className="home-container mw-resale-inner">
          <header className="mw-resale-head">
            <p className="mw-resale-kicker">
              <Calculator size={13} aria-hidden="true" /> Resale value
            </p>
            <h1 className="mw-resale-title">
              What is my vehicle <em>worth today?</em>
            </h1>
            <p className="mw-resale-text">
              Five answers give you an estimate. The value goes down 15% every year, then adjusts for
              kilometres and condition.
            </p>
          </header>

          <div className="mw-resale-grid">
            <form className="mw-resale-card" onSubmit={submit} noValidate data-testid="resale-form">
              <div className="mw-resale-types" role="group" aria-label="Vehicle type">
                {(["cars", "bikes"] as ResaleVehicleType[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="mw-resale-type"
                    data-active={type === option || undefined}
                    aria-pressed={type === option}
                    onClick={() => changeType(option)}
                    data-testid={`resale-type-${option}`}
                  >
                    {option === "cars" ? "Car" : "Bike"}
                  </button>
                ))}
              </div>

              <label className="mw-resale-field">
                <span>Brand</span>
                <select
                  value={brand}
                  onChange={(event) => {
                    setBrand(event.target.value);
                    setModel("");
                    setResult(null);
                  }}
                  data-testid="resale-brand"
                >
                  <option value="">Choose a brand</option>
                  {brands.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <label className="mw-resale-field">
                <span>Model</span>
                <input
                  list="mw-resale-models"
                  value={model}
                  placeholder={brand ? "Choose or type the model" : "Choose a brand first"}
                  onChange={(event) => {
                    setModel(event.target.value);
                    setResult(null);
                  }}
                  data-testid="resale-model"
                />
                <datalist id="mw-resale-models">
                  {models.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </label>

              <div className="mw-resale-row">
                <label className="mw-resale-field">
                  <span>Year</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={RESALE_YEAR_MIN}
                    max={RESALE_YEAR_MAX}
                    value={year}
                    onChange={(event) => {
                      setYear(event.target.value);
                      setResult(null);
                    }}
                    data-testid="resale-year"
                  />
                </label>
                <label className="mw-resale-field">
                  <span>KM driven</span>
                  <input
                    inputMode="numeric"
                    value={km}
                    onChange={(event) => {
                      setKm(event.target.value.replace(/[^\d]/g, "").slice(0, 7));
                      setResult(null);
                    }}
                    data-testid="resale-km"
                  />
                </label>
              </div>

              <fieldset className="mw-resale-conditions">
                <legend>Condition</legend>
                <div className="mw-resale-condition-row">
                  {CONDITIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="mw-resale-condition"
                      data-active={condition === item || undefined}
                      aria-pressed={condition === item}
                      onClick={() => {
                        setCondition(item);
                        setResult(null);
                      }}
                      data-testid={`resale-condition-${item}`}
                    >
                      {CONDITION_LABEL[item]}
                    </button>
                  ))}
                </div>
              </fieldset>

              {error ? (
                <p className="mw-resale-error" role="alert" data-testid="resale-error">
                  {error}
                </p>
              ) : null}

              <button type="submit" className="mw-resale-submit" data-testid="resale-submit">
                Calculate value <TrendingDown size={16} aria-hidden="true" />
              </button>
            </form>

            <section className="mw-resale-result" aria-live="polite" data-testid="resale-result">
              {result ? (
                <>
                  <p className="mw-resale-result-label">Current Value</p>
                  <p className="mw-resale-result-value" data-testid="resale-value">
                    {resaleInr(result.value)}
                  </p>
                  <p className="mw-resale-result-band">
                    Likely range {resaleInr(result.low)} – {resaleInr(result.high)}
                  </p>

                  <ul className="mw-resale-breakdown">
                    <li>
                      <span>Market anchor</span>
                      <strong>{resaleInr(result.anchor.amount)}</strong>
                    </li>
                    <li>
                      <span>Age ({result.age} {result.age === 1 ? "year" : "years"} × 15%)</span>
                      <strong>{Math.round(result.depreciation * 100)}% kept</strong>
                    </li>
                    <li>
                      <span>Condition ({CONDITION_LABEL[condition]})</span>
                      <strong>{Math.round(result.conditionFactor * 100)}%</strong>
                    </li>
                    <li>
                      <span>Kilometres</span>
                      <strong>{Math.round(result.kmFactor * 100)}%</strong>
                    </li>
                  </ul>

                  <p className="mw-resale-note">
                    <Gauge size={13} aria-hidden="true" />
                    {result.anchor.source === "brand"
                      ? "The anchor is the highest price currently listed on Motor Wallah for this brand."
                      : result.anchor.source === "category"
                        ? "No live listing for this brand, so the median price of the category is the anchor."
                        : "No live prices yet, so a typical segment price is the anchor."}{" "}
                    This is an estimate, not a final offer.
                  </p>

                  <Link to="/sell-your-car" className="mw-resale-cta" data-testid="resale-sell">
                    Sell this vehicle now <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="mw-resale-result-label">Your estimate appears here</p>
                  <p className="mw-resale-result-value mw-resale-result-value--muted">₹—</p>
                  <p className="mw-resale-result-band">
                    Fill the form, then press Calculate value. The page always shows how the number
                    was made.
                  </p>
                  <Link to="/sell-your-car" className="mw-resale-cta mw-resale-cta--ghost">
                    Sell this vehicle now <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </>
              )}
            </section>
          </div>
        </div>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
