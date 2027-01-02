import { useEffect, useRef, useState, type RefObject } from "react";

import { loadTurnstileScript, TURNSTILE_SITE_KEY } from "@/lib/turnstile";

export type TurnstileStatus = "loading" | "ready" | "error";

export type TurnstileWidgetState = {
  containerRef: RefObject<HTMLDivElement | null>;
  status: TurnstileStatus;
  token: string;
  /** Clear the token and ask Turnstile for a new challenge. */
  reset: () => void;
  /** Try again after the script or challenge failed. */
  retry: () => void;
};

/**
 * Render a visible Turnstile widget and track its token.
 *
 * `enabled` lets a form hide the widget (for example the dealer forgot-password
 * step) without losing the hook order.
 */
export function useTurnstileWidget(action: string, enabled = true): TurnstileWidgetState {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<TurnstileStatus>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setToken("");
      setStatus("loading");
      return;
    }

    let cancelled = false;
    setToken("");
    setStatus("loading");

    void loadTurnstileScript(attempt > 0).then((loaded) => {
      if (cancelled) return;
      const api = window.turnstile;
      if (!loaded || !api || !containerRef.current) {
        setStatus("error");
        return;
      }
      try {
        containerRef.current.replaceChildren();
        widgetId.current = api.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          callback: (value) => {
            if (cancelled) return;
            setToken(value);
            setStatus("ready");
          },
          "expired-callback": () => {
            if (!cancelled) setToken("");
          },
          "error-callback": () => {
            if (cancelled) return;
            setToken("");
            setStatus("error");
          },
          "timeout-callback": () => {
            if (!cancelled) setToken("");
          },
          theme: "light",
        });
        setStatus("ready");
      } catch {
        setStatus("error");
      }
    });

    return () => {
      cancelled = true;
      const id = widgetId.current;
      widgetId.current = null;
      if (id && window.turnstile) {
        try {
          window.turnstile.remove(id);
        } catch {
          /* widget already gone */
        }
      }
    };
  }, [action, attempt, enabled]);

  const reset = () => {
    setToken("");
    const id = widgetId.current;
    if (id && window.turnstile) {
      try {
        window.turnstile.reset(id);
      } catch {
        /* widget already gone */
      }
    }
  };

  const retry = () => {
    setAttempt((count) => count + 1);
  };

  return { containerRef, status, token, reset, retry };
}

/**
 * Visible Turnstile box with a load-failure message and a Retry button.
 * The token is read from `widget.token` when the form submits.
 */
export function TurnstileWidget({
  widget,
  testId = "turnstile-widget",
}: {
  widget: TurnstileWidgetState;
  testId?: string;
}) {
  return (
    <div data-testid={testId} data-status={widget.status} style={{ margin: "10px 0", minHeight: 65 }}>
      <div
        ref={widget.containerRef}
        style={{ display: widget.status === "error" ? "none" : undefined }}
      />
      {widget.status === "loading" ? (
        <p role="status" style={{ fontSize: 12, margin: "4px 0 0", opacity: 0.75 }}>
          Loading security check…
        </p>
      ) : null}
      {widget.status === "error" ? (
        <div
          role="alert"
          data-testid="turnstile-error"
          style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
        >
          <span>Security check could not load. Check your connection and try again.</span>
          <button
            type="button"
            onClick={widget.retry}
            data-testid="turnstile-retry"
            style={{ textDecoration: "underline", cursor: "pointer", background: "none", border: 0, padding: 0, font: "inherit", color: "inherit" }}
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
  );
}
