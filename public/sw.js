/* Motor Wallah service worker: system-level push notifications. */
/* global self, clients */

const DEFAULT_ICON = "/favicon.ico";
const DEFAULT_TAG = "mw-push";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        await self.clients.claim();
      } catch {
        /* claim can fail on old browsers; the worker is still active */
      }
    })(),
  );
});

function readPayload(event) {
  if (!event.data) return {};
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    /* fall through to plain text */
  }
  try {
    return { body: event.data.text() };
  } catch {
    return {};
  }
}

self.addEventListener("push", (event) => {
  const data = readPayload(event);
  const title = typeof data.title === "string" && data.title.trim() ? data.title : "Motor Wallah";
  const body = typeof data.body === "string" ? data.body : "";
  const url = typeof data.url === "string" && data.url ? data.url : "/";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : DEFAULT_TAG;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: typeof data.icon === "string" && data.icon ? data.icon : DEFAULT_ICON,
      badge: DEFAULT_ICON,
      tag,
      renotify: true,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url;
  const target = new URL(typeof raw === "string" && raw ? raw : "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url === target && "focus" in client) return client.focus();
      }
      if (windows.length > 0 && "focus" in windows[0]) {
        await windows[0].focus();
        if ("navigate" in windows[0]) {
          try {
            await windows[0].navigate(target);
            return;
          } catch {
            /* some clients block navigate; open a new window below */
          }
        }
      }
      return clients.openWindow ? clients.openWindow(target) : undefined;
    })(),
  );
});
