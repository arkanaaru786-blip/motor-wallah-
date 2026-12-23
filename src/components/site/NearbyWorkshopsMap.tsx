import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { Navigation, Star, Wrench } from "lucide-react";

import { TrustScoreBadge, WorkshopStatusBadge } from "@/components/site/WorkshopBadges";
import { formatKm, type LatLng } from "@/lib/workshop-geo";
import type { NearbyResult, NearbyWorkshop } from "@/lib/workshop-nearby";

const escapeText = (text: string) => text.replace(/[<>&]/g, "");

function markerElement(label: string, meta: string, kind: "customer" | "workshop" | "picked") {
  const wrap = document.createElement("span");
  wrap.className = `mw-nmap-pin is-${kind}`;
  const dot = document.createElement("span");
  dot.className = "mw-nmap-dot";
  const text = document.createElement("span");
  text.className = "mw-nmap-label";
  const name = document.createElement("strong");
  name.textContent = label;
  const sub = document.createElement("small");
  sub.textContent = meta;
  text.append(name, sub);
  wrap.append(dot, text);
  return wrap;
}

/**
 * Live nearby workshops map (Part 2). Leaflet + OpenStreetMap tiles, free and
 * key-less. Each marker shows the workshop name and distance. Clicking a
 * marker (or a card in the list) opens its profile preview.
 */
export function NearbyWorkshopsMap({
  center,
  result,
  radiusKm,
  note,
  selectedId,
  onSelect,
  onBook,
}: {
  center: LatLng;
  result: NearbyResult;
  radiusKm?: number | undefined;
  note?: string | null | undefined;
  selectedId: string | null;
  onSelect: (partnerId: string) => void;
  onBook?: ((partnerId: string) => void) | undefined;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const fittedRef = useRef<string>("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;
    void (async () => {
      const leaflet = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;
      map = leaflet.map(containerRef.current, {
        center: [center.lat, center.lng],
        zoom: 12,
        minZoom: 3,
        maxZoom: 18,
        scrollWheelZoom: false,
      });
      leaflet
        .tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
        })
        .addTo(map);
      mapRef.current = map;
      layerRef.current = leaflet.layerGroup().addTo(map);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map?.remove();
      map = null;
      mapRef.current = null;
      layerRef.current = null;
      setReady(false);
    };
    // The map is created once; centre updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw the customer pin and workshop pins whenever the list changes.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const leaflet = (await import("leaflet")).default;
      const layer = layerRef.current;
      const map = mapRef.current;
      if (cancelled || !layer || !map) return;
      layer.clearLayers();

      const customerIcon = leaflet.divIcon({
        className: "mw-nmap-icon",
        html: markerElement("You", "Pickup location", "customer"),
        iconSize: [160, 34],
        iconAnchor: [10, 17],
      });
      leaflet
        .marker([center.lat, center.lng], { icon: customerIcon, title: "Your location" })
        .addTo(layer);

      for (const shop of result.items) {
        const icon = leaflet.divIcon({
          className: "mw-nmap-icon",
          html: markerElement(
            escapeText(shop.name),
            `${formatKm(shop.distanceKm)} · ${shop.live.dot} ${shop.live.label}`,
            shop.partnerId === selectedId ? "picked" : "workshop",
          ),
          iconSize: [190, 38],
          iconAnchor: [10, 19],
        });
        const marker = leaflet.marker([shop.lat, shop.lng], {
          icon,
          title: `${shop.name} · ${formatKm(shop.distanceKm)}`,
          riseOnHover: true,
        });
        const popup = document.createElement("div");
        popup.className = "mw-nmap-popup";
        const title = document.createElement("strong");
        title.textContent = shop.name;
        const meta = document.createElement("span");
        meta.textContent = `${formatKm(shop.distanceKm)} away · ${shop.live.label}`;
        const trust = document.createElement("span");
        trust.textContent = `Trust ${shop.trust.rating.toFixed(1)} · ${shop.trust.onTimePct}% on time${shop.trust.verified ? " · Verified" : ""}`;
        popup.append(title, meta, trust);
        marker.bindPopup(popup);
        marker.on("click", () => onSelect(shop.partnerId));
        marker.addTo(layer);
      }

      const fitKey = `${center.lat},${center.lng}|${result.items
        .map((shop) => `${shop.partnerId}:${shop.distanceKm}`)
        .join(",")}`;
      if (fittedRef.current !== fitKey) {
        fittedRef.current = fitKey;
        const points: [number, number][] = [
          [center.lat, center.lng],
          ...result.items.map((shop) => [shop.lat, shop.lng] as [number, number]),
        ];
        if (points.length > 1) {
          map.fitBounds(leaflet.latLngBounds(points).pad(0.35), { maxZoom: 14, animate: false });
        } else {
          map.setView([center.lat, center.lng], 12, { animate: false });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, center.lat, center.lng, result.items, selectedId, onSelect]);

  const selected = result.items.find((shop) => shop.partnerId === selectedId) ?? null;

  return (
    <div className="mw-nmap" data-testid="nearby-workshops-map">
      <div className="mw-nmap-head">
        <div>
          <strong>
            <Navigation size={14} /> Nearby workshops
          </strong>
          <p data-testid="nearby-workshops-summary">
            {result.items.length === 0
              ? (note ?? "No workshop available nearby.")
              : `${result.items.length} workshop${result.items.length === 1 ? "" : "s"} within ${radiusKm ?? result.radiusKm ?? 5} km of your location. Tap a marker for the workshop preview.`}
          </p>
        </div>
        <span className="mw-nmap-radius">{radiusKm ?? result.radiusKm ?? 5} km</span>
      </div>
      {note && result.items.length > 0 ? (
        <p className="mw-nmap-note" role="status" data-testid="nearby-workshops-note">
          {note}
        </p>
      ) : null}

      <div ref={containerRef} className="mw-nmap-canvas" aria-label="Nearby workshops map" />

      {result.items.length > 0 ? (
        <div className="mw-nmap-list" data-testid="nearby-workshops-list">
          {result.items.map((shop) => (
            <button
              key={shop.partnerId}
              type="button"
              className={`mw-nmap-row${shop.partnerId === selectedId ? " is-active" : ""}`}
              onClick={() => onSelect(shop.partnerId)}
              data-testid={`nearby-workshop-${shop.partnerId}`}
            >
              <span className="mw-nmap-row-main">
                <strong>{shop.name}</strong>
                <small>
                  <Star size={11} /> {formatKm(shop.distanceKm)} away · {shop.city}
                </small>
              </span>
              <span className="mw-nmap-row-badges">
                <WorkshopStatusBadge partnerId={shop.partnerId} status={shop.live} />
                <TrustScoreBadge partnerId={shop.partnerId} trust={shop.trust} />
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {selected ? (
        <div className="mw-nmap-preview" data-testid="nearby-workshop-preview">
          <div>
            <strong data-testid="nearby-workshop-preview-name">{selected.name}</strong>
            <p>
              <Wrench size={12} /> {selected.address || `${selected.city} ${selected.pincode}`}
            </p>
            <p data-testid="nearby-workshop-preview-distance">
              {formatKm(selected.distanceKm)} away from your location
            </p>
            <div className="mw-nmap-preview-badges">
              <WorkshopStatusBadge partnerId={selected.partnerId} status={selected.live} />
              <TrustScoreBadge partnerId={selected.partnerId} trust={selected.trust} />
            </div>
          </div>
          <div className="mw-nmap-preview-actions">
            <a
              className="mw-sell-ghost-btn"
              href={`/workshop/${encodeURIComponent(selected.partnerId)}`}
              data-testid="nearby-workshop-profile-link"
            >
              View profile
            </a>
            {onBook ? (
              <button
                type="button"
                className="mw-sell-submit"
                onClick={() => onBook(selected.partnerId)}
                data-testid="nearby-workshop-book"
              >
                Book with this workshop
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Live pickup map for the customer (Part 4): pickup person → customer. */
export function PickupTrackingMap({
  pickup,
  customer,
  pickupName,
  arrived,
}: {
  pickup: LatLng;
  customer: LatLng;
  pickupName: string;
  arrived: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;
    void (async () => {
      const leaflet = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;
      map = leaflet.map(containerRef.current, {
        center: [customer.lat, customer.lng],
        zoom: 13,
        minZoom: 3,
        maxZoom: 18,
        scrollWheelZoom: false,
      });
      leaflet
        .tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
        })
        .addTo(map);
      mapRef.current = map;
      layerRef.current = leaflet.layerGroup().addTo(map);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map?.remove();
      map = null;
      mapRef.current = null;
      layerRef.current = null;
      setReady(false);
    };
  }, [customer.lat, customer.lng]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const leaflet = (await import("leaflet")).default;
      const layer = layerRef.current;
      const map = mapRef.current;
      if (cancelled || !layer || !map) return;
      layer.clearLayers();

      layer.addLayer(
        leaflet.polyline(
          [
            [pickup.lat, pickup.lng],
            [customer.lat, customer.lng],
          ],
          { color: "#16a34a", weight: 4, opacity: 0.65, dashArray: "8 8" },
        ),
      );

      const pickupIcon = leaflet.divIcon({
        className: "mw-nmap-icon",
        html: markerElement(
          arrived ? "Pickup arrived" : pickupName,
          arrived ? "At your location" : "On the way",
          arrived ? "customer" : "picked",
        ),
        iconSize: [180, 36],
        iconAnchor: [10, 18],
      });
      leaflet
        .marker([pickup.lat, pickup.lng], { icon: pickupIcon, title: pickupName })
        .addTo(layer);

      const customerIcon = leaflet.divIcon({
        className: "mw-nmap-icon",
        html: markerElement("You", "Pickup location", "customer"),
        iconSize: [160, 34],
        iconAnchor: [10, 17],
      });
      leaflet
        .marker([customer.lat, customer.lng], { icon: customerIcon, title: "Your location" })
        .addTo(layer);

      const bounds = leaflet.latLngBounds([
        [pickup.lat, pickup.lng],
        [customer.lat, customer.lng],
      ]);
      map.fitBounds(bounds.pad(0.4), { maxZoom: 15, animate: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, pickup.lat, pickup.lng, customer.lat, customer.lng, pickupName, arrived]);

  return (
    <div
      ref={containerRef}
      className="mw-pickup-map"
      aria-label="Live pickup tracking map"
      data-testid="pickup-tracking-map"
    />
  );
}

export type { NearbyWorkshop };
