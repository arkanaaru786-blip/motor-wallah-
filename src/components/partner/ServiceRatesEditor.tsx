import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import {
  serviceOptionsForTrade,
  type RateAddOnInput,
  type RateServiceInput,
} from "@/lib/workshop-rates";

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const clean = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Shared editor for workshop-specific services, rates and optional add-ons.
 * Used by workshop onboarding, Workshop Portal → Services & Rates and the
 * master admin Add Partner form.
 */
export function ServiceRatesEditor({
  trades,
  services,
  addOns,
  onChange,
  prefix,
  allowCustom = true,
}: {
  trades: string[];
  services: RateServiceInput[];
  addOns: RateAddOnInput[];
  onChange: (next: { services: RateServiceInput[]; addOns: RateAddOnInput[] }) => void;
  prefix: string;
  allowCustom?: boolean;
}) {
  const [customName, setCustomName] = useState("");
  const [customTrade, setCustomTrade] = useState(trades[0] ?? "");
  const [addOnName, setAddOnName] = useState("");
  const [addOnPrice, setAddOnPrice] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const activeCustomTrade = trades.includes(customTrade) ? customTrade : (trades[0] ?? "");

  const isChecked = (trade: string, name: string) =>
    services.some(
      (item) => clean(item.serviceName) === clean(name) && (!item.trade || item.trade === trade),
    );

  const toggleService = (trade: string, name: string) => {
    setNote(null);
    if (isChecked(trade, name)) {
      onChange({
        services: services.filter((item) => clean(item.serviceName) !== clean(name)),
        addOns,
      });
      return;
    }
    onChange({
      services: [...services, { trade, serviceName: name, rate: 0 }],
      addOns,
    });
  };

  const setRate = (name: string, value: string) => {
    setNote(null);
    const rate = Math.max(0, Math.round(Number(value) || 0));
    onChange({
      services: services.map((item) =>
        clean(item.serviceName) === clean(name) ? { ...item, rate } : item,
      ),
      addOns,
    });
  };

  const addCustomService = () => {
    const name = customName.trim().slice(0, 80);
    if (name.length < 2) {
      setNote("Type a service name with at least 2 letters.");
      return;
    }
    if (isChecked(activeCustomTrade, name)) {
      setNote("That service is already selected.");
      return;
    }
    onChange({
      services: [...services, { trade: activeCustomTrade, serviceName: name, rate: 0 }],
      addOns,
    });
    setCustomName("");
    setNote(null);
  };

  const removeCustomService = (name: string) => {
    setNote(null);
    onChange({
      services: services.filter((item) => clean(item.serviceName) !== clean(name)),
      addOns,
    });
  };

  const addAddOn = () => {
    const name = addOnName.trim().slice(0, 80);
    if (name.length < 2) {
      setNote("Type the add-on name, for example Teflon Coating.");
      return;
    }
    if (addOns.some((item) => clean(item.name) === clean(name))) {
      setNote("That add-on is already added.");
      return;
    }
    onChange({
      services,
      addOns: [...addOns, { name, price: Math.max(0, Math.round(Number(addOnPrice) || 0)) }],
    });
    setAddOnName("");
    setAddOnPrice("");
    setNote(null);
  };

  const updateAddOn = (index: number, patch: Partial<RateAddOnInput>) => {
    setNote(null);
    onChange({
      services,
      addOns: addOns.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  };

  const removeAddOn = (index: number) => {
    setNote(null);
    onChange({ services, addOns: addOns.filter((_, i) => i !== index) });
  };

  const optionNamesFor = (trade: string) =>
    serviceOptionsForTrade(trade).filter(
      (name, index, list) =>
        list.findIndex((other) => clean(other) === clean(name)) === index,
    );

  const knownNames = new Set(
    trades.flatMap((trade) => optionNamesFor(trade).map((name) => clean(name))),
  );
  const customServices = services.filter((item) => !knownNames.has(clean(item.serviceName)));

  return (
    <div className="mw-rates-editor" data-testid={`${prefix}-rates-editor`}>
      {trades.length === 0 ? (
        <p className="mw-dealer-empty">
          Choose the trade categories first. Your services depend on the trades you pick.
        </p>
      ) : (
        <>
          <p className="mw-dealer-field-hint">
            Tick the services you offer and enter your rate in ₹ for each one. A rate of 0 shows
            &quot;Rate on request&quot; to customers.
          </p>
          {trades.map((trade) => {
            const options = optionNamesFor(trade);
            return (
              <div
                key={trade}
                className="mw-rates-group"
                data-testid={`${prefix}-trade-services-${slug(trade)}`}
              >
                <h4>{trade}</h4>
                <div className="mw-rates-service-list">
                  {options.map((name) => {
                    const checked = isChecked(trade, name);
                    const current = services.find(
                      (item) => clean(item.serviceName) === clean(name),
                    );
                    const id = slug(name);
                    return (
                      <div
                        key={name}
                        className={`mw-rates-service${checked ? " is-on" : ""}`}
                      >
                        <label className="mw-parts-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleService(trade, name)}
                            data-testid={`${prefix}-service-${id}`}
                          />
                          <span>{name}</span>
                        </label>
                        {checked ? (
                          <label className="mw-rates-rate">
                            <span>₹</span>
                            <input
                              type="number"
                              min={0}
                              value={current && current.rate > 0 ? current.rate : ""}
                              onChange={(event) => setRate(name, event.target.value)}
                              placeholder="Rate"
                              aria-label={`${name} rate in rupees`}
                              data-testid={`${prefix}-rate-${id}`}
                            />
                          </label>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {customServices.length > 0 ? (
            <div className="mw-rates-group" data-testid={`${prefix}-custom-services`}>
              <h4>Other services</h4>
              <div className="mw-rates-service-list">
                {customServices.map((item) => {
                  const id = slug(item.serviceName);
                  return (
                    <div key={`${item.trade}-${item.serviceName}`} className="mw-rates-service is-on">
                      <span>
                        {item.serviceName}
                        {item.trade ? <small className="is-muted"> · {item.trade}</small> : null}
                      </span>
                      <label className="mw-rates-rate">
                        <span>₹</span>
                        <input
                          type="number"
                          min={0}
                          value={item.rate > 0 ? item.rate : ""}
                          onChange={(event) => setRate(item.serviceName, event.target.value)}
                          placeholder="Rate"
                          aria-label={`${item.serviceName} rate in rupees`}
                          data-testid={`${prefix}-rate-${id}`}
                        />
                      </label>
                      <button
                        type="button"
                        className="mw-dealer-btn is-small is-danger"
                        onClick={() => removeCustomService(item.serviceName)}
                        aria-label={`Remove ${item.serviceName}`}
                        data-testid={`${prefix}-service-remove-${id}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {allowCustom ? (
            <div className="mw-rates-custom">
              {trades.length > 1 ? (
                <select
                  value={activeCustomTrade}
                  onChange={(event) => setCustomTrade(event.target.value)}
                  aria-label="Custom service trade"
                  data-testid={`${prefix}-custom-trade`}
                >
                  {trades.map((trade) => (
                    <option key={trade} value={trade}>
                      {trade}
                    </option>
                  ))}
                </select>
              ) : null}
              <input
                value={customName}
                onChange={(event) => setCustomName(event.target.value)}
                placeholder="Add another service name"
                aria-label="Custom service name"
                data-testid={`${prefix}-custom-service`}
              />
              <button
                type="button"
                className="mw-dealer-btn is-small"
                onClick={addCustomService}
                data-testid={`${prefix}-custom-add`}
              >
                <Plus size={13} /> Add service
              </button>
            </div>
          ) : null}
        </>
      )}

      <div className="mw-rates-group" data-testid={`${prefix}-addons`}>
        <h4>Optional add-ons</h4>
        <p className="mw-dealer-field-hint">
          Add optional extras such as Teflon Coating or Ceramic Coating. Customers can tick them
          while booking.
        </p>
        {addOns.length > 0 ? (
          <div className="mw-rates-addon-list">
            {addOns.map((item, index) => (
              <div
                key={`${item.name}-${index}`}
                className="mw-rates-addon-row"
                data-testid={`${prefix}-addon-row-${index}`}
              >
                <input
                  value={item.name}
                  onChange={(event) => updateAddOn(index, { name: event.target.value })}
                  aria-label={`Add-on ${index + 1} name`}
                  placeholder="Add-on name"
                  data-testid={`${prefix}-addon-name-${index}`}
                />
                <label className="mw-rates-rate">
                  <span>₹</span>
                  <input
                    type="number"
                    min={0}
                    value={item.price > 0 ? item.price : ""}
                    onChange={(event) =>
                      updateAddOn(index, {
                        price: Math.max(0, Math.round(Number(event.target.value) || 0)),
                      })
                    }
                    aria-label={`Add-on ${index + 1} price`}
                    placeholder="Price"
                    data-testid={`${prefix}-addon-price-${index}`}
                  />
                </label>
                <button
                  type="button"
                  className="mw-dealer-btn is-small is-danger"
                  onClick={() => removeAddOn(index)}
                  aria-label={`Remove add-on ${item.name || index + 1}`}
                  data-testid={`${prefix}-addon-remove-${index}`}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="mw-dealer-empty" data-testid={`${prefix}-addons-empty`}>
            No add-ons yet. Add-ons are optional.
          </p>
        )}
        <div className="mw-rates-addon-new">
          <input
            value={addOnName}
            onChange={(event) => setAddOnName(event.target.value)}
            placeholder="e.g. Teflon Coating"
            aria-label="New add-on name"
            data-testid={`${prefix}-addon-name`}
          />
          <label className="mw-rates-rate">
            <span>₹</span>
            <input
              type="number"
              min={0}
              value={addOnPrice}
              onChange={(event) => setAddOnPrice(event.target.value)}
              placeholder="Price"
              aria-label="New add-on price"
              data-testid={`${prefix}-addon-price`}
            />
          </label>
          <button
            type="button"
            className="mw-dealer-btn is-small"
            onClick={addAddOn}
            data-testid={`${prefix}-addon-add`}
          >
            <Plus size={13} /> Add add-on
          </button>
        </div>
      </div>

      {note ? (
        <p className="mw-dealer-error" role="alert" data-testid={`${prefix}-rates-note`}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
