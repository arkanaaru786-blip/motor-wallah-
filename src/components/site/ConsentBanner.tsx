import { useEffect, useState } from "react";
import { Cookie, ShieldCheck } from "lucide-react";
import { analyticsConsent, setAnalyticsConsent } from "@/lib/analytics";

export function ConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(analyticsConsent() === "unset");
    const onChange = () => setVisible(analyticsConsent() === "unset");
    window.addEventListener("mw:analytics-consent", onChange as EventListener);
    return () => window.removeEventListener("mw:analytics-consent", onChange as EventListener);
  }, []);

  if (!visible) return null;

  return (
    <div className="mw-consent" role="dialog" aria-live="polite" aria-label="Cookie consent">
      <div className="mw-consent-card">
        <div className="mw-consent-icon" aria-hidden="true">
          <Cookie size={18} />
        </div>
        <div className="mw-consent-copy">
          <p className="mw-consent-title">
            <ShieldCheck size={14} /> Cookies
          </p>
          <p className="mw-consent-text" data-testid="cookie-consent-text">
            Hum aapke experience ko behtar banane ke liye cookies use karte hain. Allow karein?
          </p>
        </div>
        <div className="mw-consent-actions">
          <button
            type="button"
            className="mw-consent-btn is-secondary"
            onClick={() => {
              setAnalyticsConsent("denied");
              setVisible(false);
            }}
            data-testid="cookie-consent-no"
          >
            No Thanks
          </button>
          <button
            type="button"
            className="mw-consent-btn is-primary"
            onClick={() => {
              setAnalyticsConsent("granted");
              setVisible(false);
            }}
            data-testid="cookie-consent-allow"
          >
            Allow
          </button>
        </div>
      </div>
    </div>
  );
}
