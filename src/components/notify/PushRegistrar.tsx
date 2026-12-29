import { useEffect, useRef } from "react";

import { useCustomerSession } from "@/lib/account-store";
import { ensurePushSubscription, pushSupported, registerPushWorker } from "@/lib/push";

/**
 * Keeps the customer's system push subscription in step with their login.
 *
 * Mounted once in the root route. On a fresh login it asks the browser for
 * Notification permission (when still undecided). If permission is already
 * granted it silently refreshes the subscription and saves the endpoint.
 * Denied or unsupported browsers do nothing here; the server falls back to
 * in-app alerts, email and SMS.
 */
export function PushRegistrar() {
  const { ready, signedIn, mobile, customer } = useCustomerSession();
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || !pushSupported()) return;
    void registerPushWorker();
  }, []);

  useEffect(() => {
    if (!ready || !pushSupported()) return;
    const justSignedIn = signedIn && !wasSignedIn.current;
    wasSignedIn.current = signedIn;
    if (!signedIn || !mobile) return;

    const promptKey = `mw_push_prompted_customer:${mobile}`;
    let asked = false;
    try {
      asked = window.sessionStorage.getItem(promptKey) === "1";
    } catch {
      asked = false;
    }
    const requestPermission = justSignedIn || !asked;
    if (requestPermission) {
      try {
        window.sessionStorage.setItem(promptKey, "1");
      } catch {
        /* private mode — the browser still limits the prompt itself */
      }
    }

    void ensurePushSubscription({
      audience: "customer",
      ownerId: mobile,
      email: customer?.email,
      mobile,
      requestPermission,
    });
  }, [ready, signedIn, mobile, customer?.email]);

  return null;
}
