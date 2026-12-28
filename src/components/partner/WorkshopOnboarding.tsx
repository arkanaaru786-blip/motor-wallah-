import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Crosshair,
  ShieldCheck,
} from "lucide-react";
import { detectBrowserLocation } from "@/lib/workshop-geo";

import type { PartnerSession } from "@/lib/partner-session";
import {
  VEHICLE_CATEGORIES,
  levelFromCapacity,
  normalizeTrades,
  saveWorkshopProfile,
  serviceTypesForTrades,
  tradesForVehicle,
  workshopProfile,
  type WorkshopProfile,
  type WorkshopType,
} from "@/lib/workshop-services";
import {
  ratesStatusFor,
  saveWorkshopRates,
  workshopRates,
  type RateAddOnInput,
  type RateServiceInput,
} from "@/lib/workshop-rates";
import { ServiceRatesEditor } from "@/components/partner/ServiceRatesEditor";

const STEPS = [
  "Workshop Details",
  "Vehicle Category",
  "Trade Category",
  "Services & Rates",
  "Capacity & Rates",
  "Location",
  "Review & Submit",
] as const;

const VEHICLE_BLURB: Record<string, string> = {
  Car: "Hatchback, sedan and SUV",
  Bike: "Motorcycle and scooter",
  "3-Wheeler": "Auto and e-rickshaw",
  Truck: "Truck, SCV and pickup",
  Bus: "School, staff and tourist bus",
  Tractor: "Farm tractor",
  "Taxi/Commercial": "Taxi and commercial car",
  EV: "Electric vehicle",
};

type Draft = {
  name: string;
  ownerName: string;
  mobile: string;
  type: WorkshopType;
  vehicleCategory: string;
  trades: string[];
  rateCard: Record<string, number>;
  services: RateServiceInput[];
  addOns: RateAddOnInput[];
  areaSqft: number;
  parkingCapacity: number;
  addressLine: string;
  landmark: string;
  city: string;
  pincode: string;
  state: string;
  mapsUrl: string;
  lat: number | null;
  lng: number | null;
};

function initialDraft(session: PartnerSession): Draft {
  const existing = workshopProfile(session.partnerId);
  const vehicleCategory = existing?.vehicleCategory ?? "";
  const allowed = tradesForVehicle(vehicleCategory);
  const stored = normalizeTrades(
    existing?.trades?.length ? existing.trades : existing?.skills,
  );
  const trades = allowed.length ? stored.filter((trade) => allowed.includes(trade)) : [];
  const rates = workshopRates(session.partnerId);
  return {
    name: existing?.name ?? session.business ?? session.partnerId,
    ownerName: session.name ?? "",
    mobile: session.mobile ?? "",
    type: existing?.type ?? "Quick",
    vehicleCategory,
    trades,
    rateCard: { ...(existing?.rateCard ?? {}) },
    services: rates.services,
    addOns: rates.addOns,
    areaSqft: existing?.areaSqft ?? 0,
    parkingCapacity: existing?.parkingCapacity ?? 0,
    addressLine: existing?.addressLine ?? "",
    landmark: existing?.landmark ?? "",
    city: existing?.city ?? "",
    pincode: existing?.pincode ?? "",
    state: existing?.state ?? "",
    mapsUrl: existing?.mapsUrl ?? "",
    lat: existing?.lat ?? null,
    lng: existing?.lng ?? null,
  };
}

const formatRupees = (value: number) => `₹${Math.max(0, Math.round(value)).toLocaleString("en-IN")}`;

/**
 * Workshop onboarding: six pages — details, single-select vehicle category,
 * multi-select trades for that vehicle, capacity and trade rate card, full
 * location, then review and submit for master admin approval.
 */
export function WorkshopOnboarding({
  session,
  onSubmitted,
  onCancel,
}: {
  session: PartnerSession;
  onSubmitted?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
}) {
  const [draft, setDraft] = useState<Draft>(() => initialDraft(session));
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [locating, setLocating] = useState(false);

  const allowedTrades = useMemo(
    () => tradesForVehicle(draft.vehicleCategory),
    [draft.vehicleCategory],
  );
  const level = levelFromCapacity(draft.areaSqft, draft.parkingCapacity);
  const existingStatus = workshopProfile(session.partnerId)?.approvalStatus ?? "pending";
  const existingRates = ratesStatusFor(session.partnerId);

  const update = (patch: Partial<Draft>) => {
    setError(null);
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  /** Page 2: one vehicle only. Pick it and open the trade page. */
  const pickVehicle = (vehicle: string) => {
    const allowed = tradesForVehicle(vehicle);
    const trades = draft.trades.filter((trade) => allowed.includes(trade));
    const rateCard: Record<string, number> = {};
    for (const trade of trades) rateCard[trade] = draft.rateCard[trade] ?? 0;
    const services = draft.services.filter(
      (item) => !item.trade || trades.includes(item.trade),
    );
    setError(null);
    setDraft((prev) => ({ ...prev, vehicleCategory: vehicle, trades, rateCard, services }));
    setStep(3);
  };

  const toggleTrade = (trade: string) => {
    setError(null);
    setDraft((prev) => {
      const active = prev.trades.includes(trade);
      const trades = active
        ? prev.trades.filter((item) => item !== trade)
        : [...prev.trades, trade];
      const rateCard = { ...prev.rateCard };
      if (active) delete rateCard[trade];
      else if (rateCard[trade] === undefined) rateCard[trade] = 0;
      const services = active
        ? prev.services.filter((item) => item.trade !== trade)
        : prev.services;
      return { ...prev, trades, rateCard, services };
    });
  };

  const next = () => {
    setError(null);
    if (step === 1) {
      if (draft.name.trim().length < 2) return setError("Enter the workshop name.");
      if (draft.ownerName.trim().length < 2) return setError("Enter the owner name.");
      if (!/^[0-9+ ]{10,15}$/.test(draft.mobile.trim())) {
        return setError("Enter a valid mobile number.");
      }
      return setStep(2);
    }
    if (step === 2) {
      if (!draft.vehicleCategory) return setError("Choose one vehicle category.");
      return setStep(3);
    }
    if (step === 3) {
      if (!draft.trades.length) return setError("Choose at least one trade.");
      return setStep(4);
    }
    if (step === 4) {
      if (!draft.services.length) {
        return setError("Choose at least one service and enter its rate.");
      }
      for (const item of draft.services) {
        const rate = Number(item.rate);
        if (!Number.isFinite(rate) || rate <= 0) {
          return setError(`Enter a rate for ${item.serviceName}.`);
        }
      }
      return setStep(5);
    }
    if (step === 5) {
      if (draft.areaSqft <= 0) return setError("Enter the shop area in sqft.");
      if (draft.parkingCapacity <= 0) return setError("Enter the parking space.");
      for (const trade of draft.trades) {
        const rate = Number(draft.rateCard[trade]);
        if (!Number.isFinite(rate) || rate <= 0) {
          return setError(`Enter a starting rate for ${trade}.`);
        }
      }
      return setStep(6);
    }
    if (step === 6) {
      if (draft.addressLine.trim().length < 2) return setError("Enter the shop number and street.");
      if (draft.city.trim().length < 2) return setError("Enter the city.");
      if (!/^\d{6}$/.test(draft.pincode)) return setError("Enter the 6-digit pincode.");
      if (draft.state.trim().length < 2) return setError("Enter the state.");
      if (draft.mapsUrl.trim() && !/^https?:\/\/\S+\.\S+/i.test(draft.mapsUrl.trim())) {
        return setError("Enter a full Google Maps link starting with https://");
      }
      return setStep(7);
    }
  };

  const back = () => {
    setError(null);
    setStep((value) => Math.max(1, value - 1));
  };

  const submit = () => {
    setError(null);
    const rateCard: Record<string, number> = {};
    for (const trade of draft.trades) rateCard[trade] = Math.round(Number(draft.rateCard[trade]) || 0);
    const input: WorkshopProfile = {
      partnerId: session.partnerId,
      name: draft.name,
      level,
      type: draft.type,
      skills: draft.trades,
      vehicleCategories: [draft.vehicleCategory],
      serviceTypes: serviceTypesForTrades(draft.trades),
      city: draft.city,
      pincode: draft.pincode,
      verificationStatus: "pending",
      approvalStatus: "pending",
      areaSqft: draft.areaSqft,
      parkingCapacity: draft.parkingCapacity,
      vehicleCategory: draft.vehicleCategory,
      trades: draft.trades,
      rateCard,
      addressLine: draft.addressLine,
      landmark: draft.landmark,
      state: draft.state,
      mapsUrl: draft.mapsUrl,
      lat: draft.lat ?? undefined,
      lng: draft.lng ?? undefined,
      updatedAt: new Date().toISOString(),
    };
    const result = saveWorkshopProfile(input);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const ratesResult = saveWorkshopRates(session.partnerId, draft.services, draft.addOns, {
      status: "pending",
    });
    if (!ratesResult.ok) {
      setError(ratesResult.error);
      return;
    }
    setSubmitted(true);
    onSubmitted?.();
  };

  return (
    <section className="mw-dealer-panel" data-testid="workshop-profile-form">
      <div className="mw-dealer-panel-head">
        <div>
          <h2>
            <ShieldCheck size={15} /> Workshop onboarding
          </h2>
          <p>
            Step {step} of {STEPS.length}: {STEPS[step - 1]}. Complete every page and submit for
            master admin approval.
          </p>
        </div>
        {existingStatus ? (
          <span
            className={`mw-dealer-chip ${
              existingStatus === "approved"
                ? "is-delivered"
                : existingStatus === "rejected"
                  ? "is-cancelled"
                  : "is-pending"
            }`}
            data-testid="onb-status-chip"
          >
            <BadgeCheck size={13} /> {existingStatus}
          </span>
        ) : null}
      </div>

      <ol className="mw-admin-chips" data-testid="onb-steps">
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={`mw-dealer-chip ${
              index + 1 === step ? "is-progress" : index + 1 < step ? "is-delivered" : "is-pending"
            }`}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="onb-error">
          {error}
        </p>
      ) : null}

      {submitted ? (
        <div className="mw-dealer-flash" role="status" data-testid="onb-success">
          <CheckCircle2 size={15} /> Submitted for approval. Status: Pending. The master admin will
          review your workshop.
        </div>
      ) : null}

      {/* Page 1: workshop details */}
      {step === 1 ? (
        <div data-testid="onb-page-1">
          <h3>Workshop details</h3>
          <div className="mw-sell-fields">
            <label className="mw-dealer-field">
              <span>Workshop name</span>
              <input
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder="Sharma Auto Works"
                data-testid="onb-name"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Owner name</span>
              <input
                value={draft.ownerName}
                onChange={(event) => update({ ownerName: event.target.value })}
                placeholder="Ramesh Sharma"
                data-testid="onb-owner"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Mobile number</span>
              <input
                value={draft.mobile}
                inputMode="tel"
                onChange={(event) => update({ mobile: event.target.value })}
                placeholder="9876543210"
                data-testid="onb-mobile"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Workshop type</span>
              <select
                value={draft.type}
                onChange={(event) => update({ type: event.target.value as WorkshopType })}
                data-testid="onb-type"
              >
                <option value="Quick">Quick</option>
                <option value="Advanced">Advanced</option>
              </select>
            </label>
          </div>
        </div>
      ) : null}

      {/* Page 2: vehicle category — single select */}
      {step === 2 ? (
        <fieldset className="mw-dealer-field" data-testid="onb-page-2">
          <legend>Vehicle category (select one)</legend>
          <div className="mw-admin-chips">
            {VEHICLE_CATEGORIES.map((vehicle) => (
              <label key={vehicle} className="mw-parts-check">
                <input
                  type="radio"
                  name="vehicleCategory"
                  value={vehicle}
                  checked={draft.vehicleCategory === vehicle}
                  onChange={() => pickVehicle(vehicle)}
                  data-testid={`onb-vehicle-${vehicle}`}
                />
                <span>
                  {vehicle}
                  <small className="is-muted"> — {VEHICLE_BLURB[vehicle]}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {/* Page 3: trade category — multi select, filtered by vehicle */}
      {step === 3 ? (
        <fieldset className="mw-dealer-field" data-testid="onb-page-3">
          <legend>
            Trade category for {draft.vehicleCategory || "your vehicle"} (select all that apply)
          </legend>
          {allowedTrades.length === 0 ? (
            <p className="mw-dealer-empty">Choose a vehicle category on page 2 first.</p>
          ) : (
            <div className="mw-admin-chips" data-testid="onb-trades">
              {allowedTrades.map((trade) => (
                <label key={trade} className="mw-parts-check">
                  <input
                    type="checkbox"
                    checked={draft.trades.includes(trade)}
                    onChange={() => toggleTrade(trade)}
                    data-testid={`onb-trade-${trade}`}
                  />
                  <span>{trade}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
      ) : null}

      {/* Step 4: services & rates */}
      {step === 4 ? (
        <div data-testid="onb-page-services">
          <h3>Services &amp; Rates</h3>
          <p className="mw-dealer-field-hint">
            Pick the services this workshop offers and set your own rate in ₹ for each one.
            Add-ons are optional. The master admin reviews your rates before customers see them.
          </p>
          {existingRates.status === "rejected" ? (
            <p className="mw-dealer-error" role="alert" data-testid="onb-rates-rejected">
              Admin rejected your last rates: {existingRates.rejectionReason || "Please update them."}{" "}
              Update the rates and submit again.
            </p>
          ) : null}
          <ServiceRatesEditor
            trades={draft.trades}
            services={draft.services}
            addOns={draft.addOns}
            onChange={({ services, addOns }) => update({ services, addOns })}
            prefix="onb"
          />
        </div>
      ) : null}

      {/* Capacity, auto level and rate card */}
      {step === 5 ? (
        <div data-testid="onb-page-4">
          <h3>Capacity &amp; rates</h3>
          <div className="mw-sell-fields">
            <label className="mw-dealer-field">
              <span>Shop Area (Sqft)</span>
              <input
                type="number"
                min={0}
                value={draft.areaSqft || ""}
                onChange={(event) => update({ areaSqft: Number(event.target.value) || 0 })}
                placeholder="500"
                data-testid="onb-area"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Parking Space (vehicles)</span>
              <input
                type="number"
                min={0}
                value={draft.parkingCapacity || ""}
                onChange={(event) =>
                  update({ parkingCapacity: Number(event.target.value) || 0 })
                }
                placeholder="2"
                data-testid="onb-parking"
              />
            </label>
            <div className="mw-dealer-field">
              <span>Auto-Level</span>
              <p className="mw-dealer-chip is-progress" data-testid="onb-level">
                Level {level} (auto)
              </p>
              <small className="is-muted">
                The level comes from your area and parking. Level 1 is below 500 sqft or 2
                vehicles. Level 3 is above 1500 sqft and 5 vehicles.
              </small>
            </div>
          </div>
          <h4>Rate card for selected trades</h4>
          {draft.trades.length === 0 ? (
            <p className="mw-dealer-empty">Choose at least one trade on page 3.</p>
          ) : (
            <div className="mw-sell-fields" data-testid="onb-rates">
              {draft.trades.map((trade) => (
                <label key={trade} className="mw-dealer-field">
                  <span>{trade} — starting rate (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={draft.rateCard[trade] || ""}
                    onChange={(event) =>
                      update({
                        rateCard: { ...draft.rateCard, [trade]: Number(event.target.value) || 0 },
                      })
                    }
                    placeholder="999"
                    data-testid={`onb-rate-${trade}`}
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Location */}
      {step === 6 ? (
        <div data-testid="onb-page-5">
          <h3>Location</h3>
          <p className="mw-dealer-field-hint" data-testid="onb-location-note">
            Only this workshop can change its map location — customers cannot move it. Use your
            current location for the most accurate nearby search and pickup map, or type the
            address.
          </p>
          <div className="mw-geo-detected" data-testid="onb-gps-row">
            <div>
              <strong>
                {draft.lat !== null && draft.lng !== null
                  ? `Map point: ${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`
                  : "No GPS point saved yet"}
              </strong>
              <small>Customers see this workshop using its own saved point.</small>
            </div>
            <button
              type="button"
              className="mw-dealer-btn is-small"
              disabled={locating}
              onClick={() => {
                setError(null);
                setLocating(true);
                void detectBrowserLocation()
                  .then((found) => {
                    update({ lat: found.lat, lng: found.lng });
                  })
                  .catch((e) =>
                    setError(e instanceof Error ? e.message : "Could not read the workshop location."),
                  )
                  .finally(() => setLocating(false));
              }}
              data-testid="onb-use-location"
            >
              <Crosshair size={13} /> {locating ? "Detecting…" : "Use my current location"}
            </button>
          </div>
          <div className="mw-sell-fields">
            <label className="mw-dealer-field">
              <span>Shop No. and Gali</span>
              <input
                value={draft.addressLine}
                onChange={(event) => update({ addressLine: event.target.value })}
                placeholder="Shop 12, MG Road Gali"
                data-testid="onb-address"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Landmark</span>
              <input
                value={draft.landmark}
                onChange={(event) => update({ landmark: event.target.value })}
                placeholder="Near City Mall"
                data-testid="onb-landmark"
              />
            </label>
            <label className="mw-dealer-field">
              <span>City</span>
              <input
                value={draft.city}
                onChange={(event) => update({ city: event.target.value })}
                placeholder="Indore"
                data-testid="onb-city"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Pincode</span>
              <input
                value={draft.pincode}
                inputMode="numeric"
                maxLength={6}
                onChange={(event) =>
                  update({ pincode: event.target.value.replace(/\D/g, "").slice(0, 6) })
                }
                placeholder="452001"
                data-testid="onb-pincode"
              />
            </label>
            <label className="mw-dealer-field">
              <span>State</span>
              <input
                value={draft.state}
                onChange={(event) => update({ state: event.target.value })}
                placeholder="Madhya Pradesh"
                data-testid="onb-state"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Google Maps link (optional)</span>
              <input
                value={draft.mapsUrl}
                onChange={(event) => update({ mapsUrl: event.target.value })}
                placeholder="https://maps.google.com/..."
                data-testid="onb-maps"
              />
            </label>
          </div>
        </div>
      ) : null}

      {/* Review and submit */}
      {step === 7 ? (
        <div data-testid="onb-page-6">
          <h3>Review your details</h3>
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="onb-review">
              <tbody>
                <tr>
                  <th scope="row">Workshop</th>
                  <td>
                    {draft.name} · Owner: {draft.ownerName} · {draft.mobile} · {draft.type}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Vehicle category</th>
                  <td>{draft.vehicleCategory}</td>
                </tr>
                <tr>
                  <th scope="row">Trades</th>
                  <td>{draft.trades.join(", ")}</td>
                </tr>
                <tr>
                  <th scope="row">Capacity</th>
                  <td>
                    {draft.areaSqft} sqft · {draft.parkingCapacity} parking · Level {level} (auto)
                  </td>
                </tr>
                <tr>
                  <th scope="row">Rate card</th>
                  <td>
                    {draft.trades
                      .map((trade) => `${trade}: ${formatRupees(Number(draft.rateCard[trade]) || 0)}`)
                      .join(" · ")}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Services &amp; rates</th>
                  <td data-testid="onb-review-services">
                    {draft.services.length === 0
                      ? "—"
                      : draft.services
                          .map(
                            (item) =>
                              `${item.serviceName}: ${item.rate > 0 ? formatRupees(item.rate) : "Rate on request"}`,
                          )
                          .join(" · ")}
                    {draft.addOns.length > 0
                      ? ` · Add-ons: ${draft.addOns
                          .map(
                            (item) =>
                              `${item.name}${item.price > 0 ? ` (${formatRupees(item.price)})` : ""}`,
                          )
                          .join(", ")}`
                      : ""}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Address</th>
                  <td>
                    {draft.addressLine}
                    {draft.landmark ? `, ${draft.landmark}` : ""}, {draft.city}, {draft.state} —{" "}
                    {draft.pincode}
                    {draft.mapsUrl ? (
                      <>
                        {" "}
                        · <a href={draft.mapsUrl} target="_blank" rel="noreferrer">Map</a>
                      </>
                    ) : null}
                    {draft.lat !== null && draft.lng !== null ? (
                      <> · GPS {draft.lat.toFixed(4)}, {draft.lng.toFixed(4)}</>
                    ) : null}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Status</th>
                  <td>
                    <span className="mw-dealer-chip is-pending">
                      {submitted ? "Pending" : "Pending after submit"}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          {level < 2 && draft.trades.some((trade) => trade === "Denting" || trade === "Painting") ? (
            <p className="mw-dealer-error" role="alert">
              <AlertTriangle size={14} /> Denting and Painting need Level 2 or higher. Increase
              your area or parking to get these leads.
            </p>
          ) : null}
          <button
            type="button"
            className="mw-dealer-btn is-primary"
            onClick={submit}
            data-testid="onb-submit"
          >
            <CheckCircle2 size={14} /> Submit for Approval
          </button>
        </div>
      ) : null}

      <div className="mw-dealer-actions" style={{ marginTop: 12 }}>
        {step > 1 ? (
          <button
            type="button"
            className="mw-dealer-btn is-small"
            onClick={back}
            data-testid="onb-back"
          >
            <ArrowLeft size={14} /> Back
          </button>
        ) : null}
        {step < 7 ? (
          <button
            type="button"
            className="mw-dealer-btn is-primary"
            onClick={next}
            data-testid="onb-next"
          >
            Next <ArrowRight size={14} />
          </button>
        ) : null}
        {onCancel ? (
          <button type="button" className="mw-dealer-btn is-small" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </section>
  );
}
