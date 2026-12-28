import { useEffect, useState } from "react";
import { BadgeCheck, CheckCircle2, ShieldCheck, Wrench, X } from "lucide-react";

import { ServiceRatesEditor } from "@/components/partner/ServiceRatesEditor";
import type { PartnerSession } from "@/lib/partner-session";
import {
  loadWorkshopRates,
  ratesStatusFor,
  saveWorkshopRates,
  workshopRates,
  type RateAddOnInput,
  type RateServiceInput,
} from "@/lib/workshop-rates";
import { profileTrades, workshopProfile } from "@/lib/workshop-services";

/**
 * Workshop Portal → Services & Rates. The workshop adds, edits or deletes its
 * own services, rates and add-ons at any time. Saving sends the rates for
 * master admin review again.
 */
export function WorkshopRatesPanel({
  session,
  onChanged,
}: {
  session: PartnerSession;
  onChanged?: () => void;
}) {
  const profile = workshopProfile(session.partnerId);
  const trades = profile ? profileTrades(profile) : [];
  const initial = workshopRates(session.partnerId);
  const [services, setServices] = useState<RateServiceInput[]>(initial.services);
  const [addOns, setAddOns] = useState<RateAddOnInput[]>(initial.addOns);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void loadWorkshopRates().then(() => {
      if (!alive) return;
      const loaded = workshopRates(session.partnerId);
      setServices((prev) => (prev.length ? prev : loaded.services));
      setAddOns((prev) => (prev.length ? prev : loaded.addOns));
      setTick((value) => value + 1);
    });
    return () => {
      alive = false;
    };
  }, [session.partnerId]);

  const ratesStatus = ratesStatusFor(session.partnerId);
  void tick;

  const save = () => {
    setError(null);
    setFlash(null);
    if (services.length === 0) {
      setError("Add at least one service with a rate.");
      return;
    }
    for (const item of services) {
      if (!item.serviceName.trim()) {
        setError("Every service needs a name.");
        return;
      }
      if (!Number.isFinite(Number(item.rate)) || Number(item.rate) <= 0) {
        setError(`Enter a rate for ${item.serviceName}.`);
        return;
      }
    }
    for (const item of addOns) {
      if (!item.name.trim()) {
        setError("Every add-on needs a name, or remove the empty row.");
        return;
      }
    }
    const result = saveWorkshopRates(session.partnerId, services, addOns, { status: "pending" });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setTick((value) => value + 1);
    setFlash("Services and rates saved. The master admin will review the new rates.");
    onChanged?.();
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Services &amp; Rates</h1>
          <p>
            Add, edit or delete the services this workshop offers and set your own rate in ₹ for
            each one. Changes show in the booking form as soon as the master admin approves them.
          </p>
        </div>
      </div>

      {ratesStatus.status === "none" ? (
        <p className="mw-dealer-error" role="status" data-testid="ws-rates-empty">
          No services and rates added yet. Add your services and rates below.
        </p>
      ) : null}
      {ratesStatus.status === "pending" ? (
        <p className="mw-dealer-error" role="status" data-testid="ws-rates-pending">
          <ShieldCheck size={14} /> Your rates are waiting for master admin approval. Customers
          see &quot;Rate on request&quot; for this workshop until the rates are approved.
        </p>
      ) : null}
      {ratesStatus.status === "approved" ? (
        <p className="mw-dealer-flash" role="status" data-testid="ws-rates-approved">
          <BadgeCheck size={15} /> Approved. Customers now see these rates when they book you.
        </p>
      ) : null}
      {ratesStatus.status === "rejected" ? (
        <p className="mw-dealer-error" role="alert" data-testid="ws-rates-rejected">
          <X size={15} /> Master admin rejected your rates:{" "}
          <strong>{ratesStatus.rejectionReason || "Please update the rates."}</strong> Update the
          rates below and save again.
        </p>
      ) : null}

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="ws-rates-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="ws-rates-error">
          {error}
        </p>
      ) : null}

      <section className="mw-dealer-panel" data-testid="ws-rates-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Wrench size={15} /> My services &amp; rates
            </h2>
            <p>
              {trades.length > 0
                ? `Services for: ${trades.join(", ")}.`
                : "Choose your trades on the Workshop Profile first."}
            </p>
          </div>
        </div>
        <ServiceRatesEditor
          trades={trades}
          services={services}
          addOns={addOns}
          onChange={({ services: nextServices, addOns: nextAddOns }) => {
            setServices(nextServices);
            setAddOns(nextAddOns);
            setError(null);
            setFlash(null);
          }}
          prefix="ws"
        />
        <div className="mw-dealer-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="mw-dealer-btn is-primary"
            onClick={save}
            data-testid="ws-rates-save"
          >
            <CheckCircle2 size={14} /> Save services &amp; rates
          </button>
        </div>
      </section>
    </>
  );
}
