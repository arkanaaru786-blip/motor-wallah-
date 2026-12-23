import { useEffect, useState } from "react";
import { BadgeCheck, Star } from "lucide-react";

import { workshopLiveStatus, type WorkshopLiveStatus } from "@/lib/workshop-live";
import { workshopTrust, type WorkshopTrust } from "@/lib/workshop-trust";

/** Re-render on a short timer so live status and trust score stay current. */
export function useLiveTick(ms = 5000): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return tick;
}

/** 🟢 Available Now · 🟡 Busy (X jobs active) · 🔴 Off Duty */
export function WorkshopStatusBadge({
  partnerId,
  status: given,
  className,
}: {
  partnerId: string;
  status?: WorkshopLiveStatus | undefined;
  className?: string | undefined;
}) {
  const tick = useLiveTick();
  void tick;
  const status = given ?? workshopLiveStatus(partnerId);
  return (
    <span
      className={`mw-status-badge is-${status.state}${className ? ` ${className}` : ""}`}
      data-testid={`workshop-live-status-${partnerId}`}
      data-state={status.state}
      title={`Live workshop status: ${status.label}`}
    >
      <span aria-hidden="true">{status.dot}</span> {status.label}
    </span>
  );
}

/** "⭐ 4.8 | 98% On-Time | ✅ Verified" */
export function TrustScoreBadge({
  partnerId,
  trust: given,
  className,
}: {
  partnerId: string;
  trust?: WorkshopTrust | undefined;
  className?: string | undefined;
}) {
  const tick = useLiveTick();
  void tick;
  const trust = given ?? workshopTrust(partnerId);
  return (
    <span
      className={`mw-trust-badge${className ? ` ${className}` : ""}`}
      data-testid={`workshop-trust-${partnerId}`}
      data-score={trust.score}
      title={`Trust Score ${trust.score}/100 · ${trust.jobs} delivered job${trust.jobs === 1 ? "" : "s"}`}
    >
      <span className="mw-trust-part">
        <Star size={12} aria-hidden="true" /> {trust.rating.toFixed(1)}
      </span>
      <span aria-hidden="true">|</span>
      <span className="mw-trust-part">{trust.onTimePct}% On-Time</span>
      <span aria-hidden="true">|</span>
      {trust.verified ? (
        <span className="mw-trust-part is-verified">
          <BadgeCheck size={12} aria-hidden="true" /> Verified
        </span>
      ) : (
        <span className="mw-trust-part is-pending">Verification pending</span>
      )}
    </span>
  );
}
