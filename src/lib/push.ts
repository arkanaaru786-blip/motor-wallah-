/**
 * Browser Web Push registration for customers and partners.
 *
 * Registers /sw.js, asks for Notification permission, creates a PushManager
 * subscription with the server's VAPID public key, and saves it through
 * /api/push/subscribe. All calls are safe when push is unsupported or blocked:
 * the function simply returns a status and the rest of the site continues.
 */
export type PushAudience = "customer" | "partner";

export type PushSubscribeResult =
  | { status: "subscribed"; endpoint: string }
  | { status: "denied" }
  | { status: "default" }
  | { status: "unsupported" }
  | { status: "not_configured" }
  | { status: "error" };

type EnsureInput = {
  audience: PushAudience;
  ownerId: string;
  email?: string | undefined;
  mobile?: string | undefined;
  requestPermission?: boolean | undefined;
};

const SUPPORTED_FLAG = "__mwPushWorkerPromise";

type FlagRoot = Record<string, Promise<ServiceWorkerRegistration | null> | undefined>;

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array<ArrayBuffer>): boolean {
  if (!a) return false;
  const left = new Uint8Array(a);
  if (left.length !== b.length) return false;
  for (let i = 0; i < left.length; i += 1) if (left[i] !== b[i]) return false;
  return true;
}

export async function registerPushWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  const root = globalThis as unknown as FlagRoot;
  if (!root[SUPPORTED_FLAG]) {
    root[SUPPORTED_FLAG] = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .catch((error) => {
        console.warn("[push] service worker registration failed:", error);
        root[SUPPORTED_FLAG] = undefined;
        return null;
      });
  }
  return root[SUPPORTED_FLAG] ?? null;
}

async function fetchVapidPublicKey(): Promise<string> {
  try {
    const response = await fetch("/api/push/config", { headers: { accept: "application/json" } });
    if (!response.ok) return "";
    const body = (await response.json().catch(() => null)) as {
      data?: { publicKey?: unknown };
    } | null;
    return typeof body?.data?.publicKey === "string" ? body.data.publicKey : "";
  } catch {
    return "";
  }
}

export async function ensurePushSubscription(input: EnsureInput): Promise<PushSubscribeResult> {
  if (!input.ownerId) return { status: "error" };
  if (!pushSupported()) return { status: "unsupported" };

  let permission: NotificationPermission = Notification.permission;
  if (permission === "default" && input.requestPermission) {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = "denied";
    }
  }
  if (permission === "denied") return { status: "denied" };
  if (permission !== "granted") return { status: "default" };

  const registration = await registerPushWorker();
  if (!registration) return { status: "unsupported" };

  const publicKey = await fetchVapidPublicKey();
  if (!publicKey) return { status: "not_configured" };
  const applicationServerKey = urlBase64ToUint8Array(publicKey);

  try {
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options?.applicationServerKey as ArrayBuffer | null, applicationServerKey)) {
      await subscription.unsubscribe().catch(() => undefined);
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
    const json = subscription.toJSON();
    const endpoint = json.endpoint ?? subscription.endpoint;
    const p256dh = json.keys?.["p256dh"];
    const auth = json.keys?.["auth"];
    if (!endpoint || !p256dh || !auth) return { status: "error" };

    const response = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        audience: input.audience,
        ownerId: input.ownerId,
        subscription: { endpoint, keys: { p256dh, auth } },
        email: input.email,
        mobile: input.mobile,
      }),
    });
    if (!response.ok) return { status: "error" };
    try {
      window.localStorage.setItem(
        `mw_push_sub_${input.audience}`,
        JSON.stringify({ ownerId: input.ownerId, endpoint }),
      );
    } catch {
      /* storage blocked — the server copy is what delivers push */
    }
    return { status: "subscribed", endpoint };
  } catch (error) {
    console.warn("[push] subscription failed:", error);
    return { status: "error" };
  }
}
