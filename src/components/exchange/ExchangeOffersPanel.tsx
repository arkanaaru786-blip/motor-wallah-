import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, HandCoins, RefreshCw } from "lucide-react";
import {
  chooseExchangeOffer,
  loadExchangeHub,
  type ExchangeOffer,
  type ExchangeRequest,
} from "@/lib/exchange-data";
import { formatINR } from "@/lib/valuation";

const STATUS_LABEL: Record<ExchangeOffer["status"], string> = {
  Submitted: "Active",
  Chosen: "Chosen by you",
  "Not Chosen": "Not chosen",
};

/**
 * Dealer Offers section shown to the seller after an exchange request is
 * submitted (and on the Exchange page for requests from this device).
 * All dealer offers appear side by side; the seller can pick the best one.
 */
export function ExchangeOffersPanel({
  requestId,
  compact = false,
}: {
  requestId: string;
  compact?: boolean;
}) {
  const [request, setRequest] = useState<ExchangeRequest | null>(null);
  const [offers, setOffers] = useState<ExchangeOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const hub = await loadExchangeHub();
    setRequest(hub.requests.find((item) => item.id === requestId) ?? null);
    setOffers(
      hub.offers
        .filter((offer) => offer.requestId === requestId)
        .sort((a, b) => b.price - a.price),
    );
    setMissing(hub.missing);
    setLoading(false);
  }, [requestId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const choose = async (offer: ExchangeOffer) => {
    if (request?.chosenOfferId) return;
    setBusyId(offer.id);
    setError(null);
    const result = await chooseExchangeOffer(requestId, offer.id);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? "Could not save your choice.");
      return;
    }
    setFlash(`You chose ${offer.showroom || offer.dealerName}'s offer of ${formatINR(offer.price)}.`);
    await refresh();
  };

  const chosen = offers.find((offer) => offer.id === request?.chosenOfferId) ?? null;
  const best = offers.length ? Math.max(...offers.map((offer) => offer.price)) : 0;

  return (
    <section
      className={`mw-ex-offers${compact ? " mw-ex-offers--compact" : ""}`}
      data-testid="exchange-offers"
      aria-label="Dealer offers"
    >
      <header className="mw-ex-offers-head">
        <div>
          <h3 className="mw-ex-offers-title">
            <HandCoins size={16} aria-hidden="true" /> Dealer Offers
          </h3>
          <p className="mw-ex-offers-sub">
            {offers.length === 0
              ? "Dealers in your category can see your request and send a price."
              : `${offers.length} dealer offer${offers.length === 1 ? "" : "s"} side by side — choose the best one. Final value may vary after inspection.`}
          </p>
        </div>
        <button
          type="button"
          className="mw-sell-ghost-btn"
          onClick={() => void refresh()}
          data-testid="exchange-offers-refresh"
        >
          <RefreshCw size={13} aria-hidden="true" /> Refresh
        </button>
      </header>

      {request ? (
        <p className="mw-ex-offers-request">
          <strong>{request.oldVehicle || "Your vehicle"}</strong>
          {request.valuationHigh > 0
            ? ` · Instant quote ${formatINR(request.valuationLow)} – ${formatINR(request.valuationHigh)}`
            : ""}
          {request.videoUrl ? " · Video walkaround added" : ""}
        </p>
      ) : null}

      {flash ? (
        <p className="mw-ex-offers-flash" role="status" data-testid="exchange-offers-flash">
          <CheckCircle2 size={14} aria-hidden="true" /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-sell-error" role="alert" data-testid="exchange-offers-error">
          {error}
        </p>
      ) : null}
      {chosen ? (
        <p className="mw-ex-offers-chosen" data-testid="exchange-offers-chosen">
          Chosen: <strong>{chosen.showroom || chosen.dealerName}</strong> at{" "}
          <strong>{formatINR(chosen.price)}</strong>. The team will contact you to confirm the
          exchange.
        </p>
      ) : null}

      {loading ? (
        <p className="mw-ex-offers-empty" role="status">
          Loading dealer offers…
        </p>
      ) : offers.length === 0 ? (
        <p className="mw-ex-offers-empty" data-testid="exchange-offers-empty">
          No offers yet. Dealers will contact you.
        </p>
      ) : (
        <div className="mw-ex-offers-grid">
          {offers.map((offer) => {
            const isChosen = offer.id === request?.chosenOfferId;
            const locked = Boolean(request?.chosenOfferId);
            return (
              <article
                key={offer.id}
                className={`mw-ex-offer${isChosen ? " is-chosen" : ""}`}
                data-testid={`exchange-offer-${offer.id}`}
              >
                <div className="mw-ex-offer-top">
                  <div>
                    <strong>{offer.showroom || offer.dealerName}</strong>
                    <span className="mw-ex-offer-dealer">
                      {offer.showroom && offer.dealerName ? offer.dealerName : "Motor Wallah dealer"}
                    </span>
                  </div>
                  {offer.price === best && !locked ? (
                    <span className="mw-ex-offer-best">Best offer</span>
                  ) : null}
                  {isChosen ? <span className="mw-ex-offer-best">Chosen</span> : null}
                </div>
                <p className="mw-ex-offer-price" data-testid={`exchange-offer-price-${offer.id}`}>
                  {formatINR(offer.price)}
                </p>
                {offer.notes ? <p className="mw-ex-offer-notes">{offer.notes}</p> : null}
                <p className="mw-ex-offer-status">
                  {STATUS_LABEL[offer.status]} · {new Date(offer.createdAt).toLocaleString("en-IN")}
                </p>
                <button
                  type="button"
                  className="mw-sell-submit mw-ex-offer-choose"
                  disabled={locked || busyId !== null}
                  onClick={() => void choose(offer)}
                  data-testid={`exchange-offer-choose-${offer.id}`}
                >
                  {isChosen
                    ? "Chosen"
                    : locked
                      ? "Another offer chosen"
                      : busyId === offer.id
                        ? "Saving…"
                        : "Choose this offer"}
                </button>
              </article>
            );
          })}
        </div>
      )}

      {missing ? (
        <p className="mw-ex-offers-note" data-testid="exchange-offers-local-note">
          Offers are shared across devices after supabase/exchange-offers.sql is run. On this
          device they are already saved.
        </p>
      ) : null}
    </section>
  );
}
