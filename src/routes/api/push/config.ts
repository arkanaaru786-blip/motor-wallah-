/**
 * GET /api/push/config — public Web Push setup for the browser.
 *
 * Returns only the VAPID public key (never the private key). The browser needs
 * it to create a PushManager subscription.
 */
import { createFileRoute } from "@tanstack/react-router";

import { json, methodNotAllowed, preflight } from "@/lib/api/http";
import { pushConfigured, vapidPublicKey } from "@/lib/server/push-service";

export const Route = createFileRoute("/api/push/config")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: () => {
        const publicKey = vapidPublicKey();
        return json({
          data: {
            publicKey,
            configured: pushConfigured(),
            enabled: Boolean(publicKey) && pushConfigured(),
          },
        });
      },
      POST: () => methodNotAllowed(["GET", "OPTIONS"]),
    },
  },
});
