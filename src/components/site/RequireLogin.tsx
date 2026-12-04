import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useCustomerSession } from "@/lib/account-store";

/**
 * Login gate for customer forms (vehicle valuation, sell your car).
 *
 * A visitor who is not signed in is sent to /login with the current path and
 * query as `redirect`, so signing in returns them to the same form instead of
 * the account dashboard. Nothing renders until the session is known, which
 * keeps the form from flashing before the redirect.
 */
export function RequireLogin({ children }: { children: ReactNode }) {
  const { ready, customer } = useCustomerSession();
  const navigate = useNavigate();
  const here = useRouterState({
    select: (state) => `${state.location.pathname}${state.location.searchStr ?? ""}`,
  });

  useEffect(() => {
    if (!ready || customer) return;
    navigate({ to: "/login", search: { redirect: here }, replace: true });
  }, [ready, customer, here, navigate]);

  if (ready && customer) return <>{children}</>;

  return (
    <section className="mw-sell-section" aria-live="polite">
      <div className="home-container">
        <p className="mw-sell-text">Checking your session — taking you to sign in…</p>
      </div>
    </section>
  );
}
