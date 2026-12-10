/**
 * Login guard for lead-generation forms (finance, insurance, service, sell).
 *
 * A visitor may browse the whole site, but a lead that carries KYC details is
 * only accepted from a signed-in customer: the lead is then stamped with the
 * account mobile and profile ID, so the team always knows who applied.
 *
 * The guard is deliberately small and shared. Forms call `requireLogin()` at the
 * top of their submit handler; when nobody is signed in it stops the submit,
 * shows the reason next to the button and sends the visitor to /login with the
 * current page as `redirect`, so they land back on the same form.
 */
import { useCallback, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useCustomerSession, type CustomerProfile } from "@/lib/account-store";

/** Shown when a submit is stopped. */
export const LEAD_LOGIN_MESSAGE =
  "Please login to submit this application. Required for KYC and security.";

/** Shown under the button before the visitor tries to submit. */
export const LEAD_LOGIN_NOTICE = "You must be logged in to submit this form.";

/** Wait a moment after the message appears, so it can be read before the jump. */
const REDIRECT_DELAY_MS = 1200;

/**
 * Identity stamped on every accepted lead.
 *
 * Profiles are keyed by the 10-digit mobile number, so that number is the
 * profile ID as well — there is no separate profile number to reference.
 */
export function leadAccountFields(customer: CustomerProfile | null): Record<string, string> {
  if (!customer) return {};
  return {
    profileId: customer.mobile,
    accountMobile: customer.mobile,
    accountName: customer.name,
  };
}

export function useLeadLoginGate() {
  const navigate = useNavigate();
  const { ready, customer, mobile } = useCustomerSession();
  const [blocked, setBlocked] = useState<string | null>(null);
  const signedIn = Boolean(customer && customer.mobile);

  /**
   * True when the submit may go ahead. False stops it and starts the redirect.
   * During the first render (session not read yet) it only stops, so a signed-in
   * customer is never sent to the login page by a stale snapshot.
   */
  const requireLogin = useCallback(() => {
    if (blocked) setBlocked(null);
    if (!ready) return false;
    if (signedIn) return true;
    setBlocked(LEAD_LOGIN_MESSAGE);
    const here = `${window.location.pathname}${window.location.search}`;
    window.setTimeout(() => {
      navigate({ to: "/login", search: { redirect: here } });
    }, REDIRECT_DELAY_MS);
    return false;
  }, [blocked, ready, signedIn, navigate]);

  return {
    ready,
    signedIn,
    customer,
    mobile,
    blocked,
    requireLogin,
  };
}

/** The notice under the submit button, or the reason the submit was stopped. */
export function LeadLoginNotice({
  signedIn,
  blocked,
}: {
  signedIn: boolean;
  blocked: string | null;
}) {
  if (blocked) {
    return (
      <p className="mw-lead-login-notice mw-lead-login-notice--stop" role="alert" data-testid="lead-login-blocked">
        {blocked} Taking you to the login page…
      </p>
    );
  }
  if (signedIn) return null;
  return (
    <p className="mw-lead-login-notice" data-testid="lead-login-notice">
      {LEAD_LOGIN_NOTICE}
    </p>
  );
}
