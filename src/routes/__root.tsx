import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { useCloudSync } from "../lib/cloud-sync";
import { siteSettingsRevision, subscribeSiteSettings } from "../lib/site";
import { AlertWatcher } from "../components/notify/AlertWatcher";
import { ToastHost } from "../components/notify/ToastHost";
import { PushRegistrar } from "../components/notify/PushRegistrar";
import { CustomerLoginGate } from "../components/auth/CustomerLoginGate";
import { ConsentBanner } from "../components/site/ConsentBanner";
import { TransitionLoader } from "../components/loader/TransitionLoader";
import { bootAnalytics, trackPageView } from "../lib/analytics";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: import("@tanstack/react-router").ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Motor Wallah | Every Vehicle. One Marketplace." },
      {
        name: "description",
        content:
          "Motor Wallah is a marketplace for cars, bikes, 3-wheelers, commercial vehicles and tractors.",
      },
      { name: "author", content: "Motor Wallah" },
      // Search-console verification, set in the environment. Empty means no tag.
      ...(import.meta.env["VITE_GOOGLE_SITE_VERIFICATION"]
        ? [
            {
              name: "google-site-verification",
              content: String(import.meta.env["VITE_GOOGLE_SITE_VERIFICATION"]),
            },
          ]
        : []),
      ...(import.meta.env["VITE_BING_SITE_VERIFICATION"]
        ? [
            {
              name: "msvalidate.01",
              content: String(import.meta.env["VITE_BING_SITE_VERIFICATION"]),
            },
          ]
        : []),
      { property: "og:title", content: "Motor Wallah | Every Vehicle. One Marketplace." },
      {
        property: "og:description",
        content: "Discover, buy, sell, exchange, value and service vehicles with Motor Wallah.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Motor Wallah" },
      {
        property: "og:image",
        content: "https://motorwallahindia.com/images/og-image.png",
      },
      {
        property: "og:image:secure_url",
        content: "https://motorwallahindia.com/images/og-image.png",
      },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      {
        property: "og:image:alt",
        content: "Motor Wallah — Every Vehicle. One Marketplace.",
      },
      { name: "twitter:card", content: "summary_large_image" },
      {
        name: "twitter:image",
        content: "https://motorwallahindia.com/images/og-image.png",
      },
      {
        name: "twitter:image:alt",
        content: "Motor Wallah — Every Vehicle. One Marketplace.",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Barlow:wght@400;500;600;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      // The provided brand shield for the browser tab and installed app.
      { rel: "icon", href: "/images/MW-logo.png", type: "image/png" },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
    // LocalBusiness schema: the search engines need the business identity once,
    // not on every page.
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "LocalBusiness",
          "@id": "https://motorwallahindia.com/#business",
          name: "Motor Wallah",
          url: "https://motorwallahindia.com",
          image: "https://motorwallahindia.com/images/og-image.png",
          logo: "https://motorwallahindia.com/images/MW-logo.png",
          description:
            "Marketplace to buy, sell, exchange, value, finance, insure and service cars, bikes, 3-wheelers, commercial vehicles and tractors in India.",
          telephone: "+919691938533",
          email: "care@motorwallah.in",
          priceRange: "₹₹",
          address: {
            "@type": "PostalAddress",
            addressLocality: "Indore",
            addressRegion: "Madhya Pradesh",
            addressCountry: "IN",
          },
          areaServed: "IN",
          sameAs: [
            "https://www.instagram.com/",
            "https://www.facebook.com/",
            "https://www.youtube.com/",
          ],
        }),
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        {/* Cloudflare Turnstile CAPTCHA for login and signup forms. */}
        <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RouteAnalytics() {
  const location = useRouterState({ select: (state) => state.location });
  useEffect(() => {
    bootAnalytics();
  }, []);
  useEffect(() => {
    const path = `${location.pathname}${location.searchStr ?? ""}`;
    trackPageView(path, typeof document !== "undefined" ? document.title : undefined);
  }, [location.pathname, location.searchStr]);
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  // Starts the Supabase sync once and re-renders the tree when the cloud copy
  // lands, so every store that read the on-device replica during the first
  // render picks up the authoritative data without a page reload.
  const cloudState = useCloudSync();

  // Contact details are module bindings, so a page that rendered before the saved
  // settings arrived keeps the old number. Remounting the outlet once when they
  // change is what makes a saved phone/WhatsApp/email visible everywhere.
  const settingsRevision = useSyncExternalStore(
    subscribeSiteSettings,
    siteSettingsRevision,
    siteSettingsRevision,
  );

  return (
    <QueryClientProvider client={queryClient}>
      <RouteAnalytics />
      {cloudState === "offline" ? (
        <div
          role="status"
          data-testid="cloud-offline-banner"
          style={{
            position: "fixed",
            bottom: "12px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9999,
            background: "#111827",
            color: "#ffffff",
            fontSize: "12px",
            lineHeight: 1.4,
            padding: "6px 12px",
            borderRadius: "999px",
            boxShadow: "0 4px 14px rgba(0,0,0,0.25)",
            pointerEvents: "none",
          }}
        >
          Offline: data may not sync across devices.
        </div>
      ) : null}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet key={settingsRevision} />
      {/* New-message / order alerts, and the glass toast they appear in. */}
      <ToastHost />
      <AlertWatcher />
      <PushRegistrar />
      {/* Smart login: the pop-up only opens when a gated action asks for it. */}
      <CustomerLoginGate />
      <ConsentBanner />
      {/* Page-transition overlay: glass blur across the route change. */}
      <TransitionLoader />
    </QueryClientProvider>
  );
}
