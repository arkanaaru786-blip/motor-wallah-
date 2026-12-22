import { useEffect, useState } from "react";
import { ExternalLink, HandCoins, Play, RefreshCw, Send } from "lucide-react";

import {
  submitExchangeOffer,
  type ExchangeOffer,
  type ExchangeRequest,
} from "@/lib/exchange-data";
import { videoSourceLabel, videoThumbnailUrl } from "@/lib/vehicle-video";
import { formatINR } from "@/lib/valuation";
import type { DealerSession } from "@/lib/dealer-session";

const STATUS_CHIP: Record<ExchangeOffer["status"], string> = {
  Submitted: "is-pending",
  Chosen: "is-accepted",
  "Not Chosen": "is-rejected",
};

const REQUEST_STATUS_LABEL: Record<ExchangeRequest["status"], string> = {
  Open: "Open — waiting for offers",
  "Offer Accepted": "Seller chose an offer",
  Confirmed: "Confirmed by Motor Wallah",
  Closed: "Closed",
};

function ExchangeRequestCard({
  session,
  request,
  offers,
  refresh,
}: {
  session: DealerSession;
  request: ExchangeRequest;
  offers: ExchangeOffer[];
  refresh: () => void;
}) {
  const mine = offers.find((offer) => offer.dealerId === session.dealerId) ?? null;
  const [price, setPrice] = useState(mine ? String(mine.price) : "");
  const [notes, setNotes] = useState(mine?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    setPrice(mine ? String(mine.price) : "");
    setNotes(mine?.notes ?? "");
  }, [mine?.id, mine?.updatedAt]);

  const thumb = request.videoUrl ? videoThumbnailUrl(request.videoUrl) : null;

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setFlash(null);
    if (request.status !== "Open") {
      setError("This exchange request is no longer open for new offers.");
      return;
    }
    const amount = Number(price);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter your offer price in rupees.");
      return;
    }
    setBusy(true);
    const result = await submitExchangeOffer({
      requestId: request.id,
      dealerId: session.dealerId,
      dealerName: session.name,
      showroom: session.showroom,
      dealerEmail: session.email,
      price: amount,
      notes,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setFlash(
      `Offer of ${formatINR(result.offer.price)} sent to the seller.${result.cloudWarning ? " Saved on this device only — run supabase/exchange-offers.sql to share it." : ""}`,
    );
    refresh();
  };

  return (
    <article className="mw-dealer-panel mw-exchange-card" data-testid={`dealer-exchange-card-${request.id}`}>
      <div className="mw-exchange-card-head">
        <div>
          <h2>
            {request.oldVehicle || `${request.year} ${request.brand} ${request.model}`}
          </h2>
          <p>
            {request.oldVehicle && request.oldVehicle !== `${request.year} ${request.brand} ${request.model}`
              ? `${request.year} ${request.brand} ${request.model} · `
              : ""}
            {request.km.toLocaleString("en-IN")} km · {request.fuel || "Fuel n/a"} ·{" "}
            {request.transmission || "Transmission n/a"} · {request.condition} condition
          </p>
        </div>
        <span className={`mw-dealer-chip ${request.status === "Open" ? "is-pending" : "is-active"}`}>
          {REQUEST_STATUS_LABEL[request.status]}
        </span>
      </div>

      <div className="mw-exchange-card-body">
        <div className="mw-exchange-media" data-testid={`dealer-exchange-media-${request.id}`}>
          {request.videoUrl ? (
            thumb ? (
              <a
                className="mw-exchange-thumb"
                href={request.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img src={thumb} alt="Walkaround video thumbnail" />
                <span className="mw-exchange-thumb-tag">
                  <Play size={12} aria-hidden="true" /> Video walkaround · {videoSourceLabel(request.videoUrl)}
                </span>
              </a>
            ) : (
              <div className="mw-exchange-thumb is-file">
                <video src={request.videoUrl} muted playsInline preload="metadata" controls />
                <span className="mw-exchange-thumb-tag">
                  <Play size={12} aria-hidden="true" /> {videoSourceLabel(request.videoUrl)}
                </span>
              </div>
            )
          ) : (
            <p className="mw-exchange-no-video">No walkaround video added.</p>
          )}
          {request.photoUrls.length > 0 ? (
            <div className="mw-exchange-photos">
              {request.photoUrls.slice(0, 4).map((url, index) => (
                <img key={url} src={url} alt={`Old vehicle photo ${index + 1}`} loading="lazy" />
              ))}
            </div>
          ) : null}
        </div>

        <dl className="mw-exchange-facts">
          <div>
            <dt>Instant Exchange Quote</dt>
            <dd data-testid={`dealer-exchange-quote-${request.id}`}>
              {formatINR(request.valuationLow)} – {formatINR(request.valuationHigh)}
              <small>Final value may vary after inspection.</small>
            </dd>
          </div>
          <div>
            <dt>Wants to exchange for</dt>
            <dd>
              {request.newVehicleName || "—"}
              {request.newVehiclePrice > 0 ? (
                <small>
                  New price {formatINR(request.newVehiclePrice)} · Difference{" "}
                  {formatINR(request.difference)}
                </small>
              ) : null}
            </dd>
          </div>
          <div>
            <dt>Seller</dt>
            <dd>
              {request.name}
              {request.city ? ` · ${request.city}` : ""}
              <small>{request.mobile}</small>
            </dd>
          </div>
        </dl>
      </div>

      {offers.length > 0 ? (
        <div className="mw-exchange-offer-list" data-testid={`dealer-exchange-offers-${request.id}`}>
          <h3>Offers on this request ({offers.length})</h3>
          <ul>
            {offers
              .slice()
              .sort((a, b) => b.price - a.price)
              .map((offer) => (
                <li key={offer.id} data-testid={`dealer-exchange-offer-${offer.id}`}>
                  <span>
                    <strong>{offer.showroom || offer.dealerName}</strong>
                    <small>{offer.dealerName}</small>
                  </span>
                  <span className="mw-exchange-offer-amt">{formatINR(offer.price)}</span>
                  <span className={`mw-dealer-chip ${STATUS_CHIP[offer.status]}`}>{offer.status}</span>
                  {offer.notes ? <em>{offer.notes}</em> : null}
                </li>
              ))}
          </ul>
        </div>
      ) : null}

      {request.status === "Open" ? (
        <form className="mw-exchange-offer-form" onSubmit={send}>
          <h3>
            <HandCoins size={15} aria-hidden="true" /> {mine ? "Update your offer" : "Send an offer"}
          </h3>
          <div className="mw-exchange-offer-fields">
            <label className="mw-dealer-field">
              <span>Offer price (₹) *</span>
              <input
                type="number"
                min={1000}
                step={1000}
                required
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder="e.g. 350000"
                data-testid={`dealer-exchange-price-${request.id}`}
              />
            </label>
            <label className="mw-dealer-field mw-exchange-notes">
              <span>Notes for the seller</span>
              <textarea
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Inspection note, pickup, offer conditions…"
                data-testid={`dealer-exchange-notes-${request.id}`}
              />
            </label>
          </div>
          {error ? (
            <p className="mw-dealer-error" role="alert" data-testid={`dealer-exchange-error-${request.id}`}>
              {error}
            </p>
          ) : null}
          {flash ? (
            <p className="mw-dealer-flash" role="status" data-testid={`dealer-exchange-flash-${request.id}`}>
              {flash}
            </p>
          ) : null}
          <div className="mw-dealer-actions">
            <button
              type="submit"
              className="mw-dealer-btn is-primary"
              disabled={busy}
              data-testid={`dealer-exchange-submit-${request.id}`}
            >
              <Send size={13} /> {busy ? "Sending…" : mine ? "Update offer" : "Send offer"}
            </button>
          </div>
        </form>
      ) : null}
    </article>
  );
}

/**
 * Dealer portal → Exchange Offers. Dealers see open exchange requests in their
 * category (with the walkaround video and instant quote) and send a price + notes.
 */
export function DealerExchangeRequests({
  session,
  requests,
  offers,
  loading,
  missing,
  refresh,
}: {
  session: DealerSession;
  requests: ExchangeRequest[];
  offers: ExchangeOffer[];
  loading: boolean;
  missing: boolean;
  refresh: () => void;
}) {
  const visible = requests.filter(
    (request) => request.category === session.category && request.status !== "Closed",
  );

  return (
    <div data-testid="dealer-exchange">
      <div className="mw-dealer-head">
        <div>
          <h1>Exchange Offers</h1>
          <p>
            Customers who want to exchange a {session.category === "cars" ? "car" : "vehicle"} in
            your category. Send your price and notes — the seller sees every dealer offer side by
            side and picks the best one.
          </p>
        </div>
        <button
          type="button"
          className="mw-dealer-btn"
          onClick={refresh}
          data-testid="dealer-exchange-refresh"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {missing ? (
        <p className="mw-dealer-error" role="status" data-testid="dealer-exchange-missing">
          Exchange requests are stored on this device only until supabase/exchange-offers.sql is
          run in the Supabase SQL editor.
        </p>
      ) : null}

      {loading ? (
        <p className="mw-dealer-empty">Loading exchange requests…</p>
      ) : visible.length === 0 ? (
        <p className="mw-dealer-empty" data-testid="dealer-exchange-empty">
          No exchange requests in your category yet. New requests will appear here.
        </p>
      ) : (
        <div className="mw-exchange-list">
          {visible.map((request) => (
            <ExchangeRequestCard
              key={request.id}
              session={session}
              request={request}
              offers={offers.filter((offer) => offer.requestId === request.id)}
              refresh={refresh}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Small helper so the tab can point to the public exchange form. */
export function DealerExchangeLinkNote() {
  return (
    <a href="/exchange" target="_blank" rel="noopener noreferrer" className="mw-dealer-link">
      Public exchange form <ExternalLink size={12} aria-hidden="true" />
    </a>
  );
}
