import { useRef } from "react";
import { MapPin, Navigation } from "lucide-react";
import {
  CITY_OPTIONS,
  setNearbyRadius,
  setPreferredCity,
  setPreferredPincode,
  useLocationPrefs,
} from "@/lib/location-prefs";

/**
 * Shared location filter bar for listing pages.
 *
 * Shows the saved city and pincode. When the selected city has no results it
 * shows the "Show nearby" toggle (10 km / 20 km only, never 50 km). When no
 * listing sits inside the chosen radius it says so and asks the customer to
 * change city.
 */
export function LocationFilterBar({
  cityCount,
  nearby10Count,
  nearby20Count,
  testId = "location-bar",
}: {
  /** Results in the selected city for the current filters. */
  cityCount: number;
  /** Results within 10 km of the saved location (pincode or city distance). */
  nearby10Count: number;
  /** Results within 20 km of the saved location. */
  nearby20Count: number;
  testId?: string;
}) {
  const prefs = useLocationPrefs();
  const citySelectRef = useRef<HTMLSelectElement | null>(null);
  const city = prefs.city;
  const radius = prefs.radius;
  const nearbyCount = radius === 10 ? nearby10Count : radius === 20 ? nearby20Count : 0;
  const noCityResults = Boolean(city) && cityCount === 0;
  const options = CITY_OPTIONS.map((item) => item.name);
  const cityInList = !city || options.some((name) => name.toLowerCase() === city.toLowerCase());

  return (
    <div className="mw-locbar" data-testid={testId}>
      <div className="mw-locbar-row">
        <span className="mw-locbar-title">
          <MapPin size={15} aria-hidden="true" />
          <span>
            {city ? (
              <>
                Showing city: <strong>{city}</strong>
              </>
            ) : (
              <>All cities</>
            )}
          </span>
        </span>

        <div className="mw-locbar-controls">
          <label className="mw-locbar-field">
            <span>City</span>
            <select
              ref={citySelectRef}
              value={city}
              onChange={(event) => setPreferredCity(event.target.value)}
              data-testid={`${testId}-city`}
            >
              <option value="">All cities</option>
              {!cityInList ? <option value={city}>{city}</option> : null}
              {options.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="mw-locbar-field mw-locbar-field--pin">
            <span>Pincode (optional)</span>
            <input
              type="text"
              inputMode="numeric"
              value={prefs.pincode}
              maxLength={6}
              placeholder="e.g. 456001"
              onChange={(event) => setPreferredPincode(event.target.value)}
              data-testid={`${testId}-pincode`}
            />
          </label>

          {city ? (
            <button
              type="button"
              className="mw-locbar-change"
              onClick={() => {
                citySelectRef.current?.focus();
                const picker = citySelectRef.current as
                  | (HTMLSelectElement & { showPicker?: () => void })
                  | null;
                try {
                  picker?.showPicker?.();
                } catch {
                  /* not supported — focus already moved to the select */
                }
              }}
              data-testid={`${testId}-change-city`}
            >
              Change City
            </button>
          ) : null}
        </div>
      </div>

      {noCityResults ? (
        <div className="mw-locbar-empty" data-testid={`${testId}-empty`}>
          <p className="mw-locbar-empty-title">No listings in {city} yet.</p>
          <div className="mw-locbar-nearby">
            <span className="mw-locbar-nearby-label">
              <Navigation size={13} aria-hidden="true" /> Show nearby:
            </span>
            {([10, 20] as const).map((km) => {
              const active = radius === km;
              const count = km === 10 ? nearby10Count : nearby20Count;
              return (
                <button
                  key={km}
                  type="button"
                  className={`mw-locbar-nearby-btn${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setNearbyRadius(active ? null : km)}
                  data-testid={`${testId}-nearby-${km}`}
                >
                  {km} km ({count})
                </button>
              );
            })}
          </div>
          {radius ? (
            nearbyCount > 0 ? (
              <p className="mw-locbar-note" data-testid={`${testId}-nearby-note`}>
                Showing listings within {radius} km of {city}. Listings farther than 20 km are not
                shown.
              </p>
            ) : (
              <p className="mw-locbar-note is-empty" data-testid={`${testId}-nearby-empty`}>
                No listings nearby. Try changing city.
              </p>
            )
          ) : null}
        </div>
      ) : city ? (
        <p className="mw-locbar-note" data-testid={`${testId}-city-note`}>
          {cityCount} listing{cityCount === 1 ? "" : "s"} in {city}
          {radius ? ` · nearby within ${radius} km is on` : ""}
        </p>
      ) : (
        <p className="mw-locbar-note">
          Pick a city to see local listings first. Only listings in that city are shown.
        </p>
      )}
    </div>
  );
}
