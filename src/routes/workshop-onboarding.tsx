import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { WorkshopOnboarding } from "@/components/partner/WorkshopOnboarding";
import { usePartnerSession } from "@/lib/partner-session";

export const Route = createFileRoute("/workshop-onboarding")({
  head: () => ({
    meta: [
      { title: "Workshop Onboarding | Motor Wallah" },
      {
        name: "description",
        content:
          "Complete your workshop onboarding: vehicle category, trades, capacity, rate card, location and submit for approval.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: WorkshopOnboardingRoute,
});

function WorkshopOnboardingRoute() {
  const { ready, session } = usePartnerSession("workshop");
  const navigate = useNavigate();

  useEffect(() => {
    if (ready && !session) void navigate({ to: "/workshop-login", replace: true });
  }, [ready, session, navigate]);

  if (!ready || !session) {
    return (
      <div className="mw-dealer mw-dealer-loading mw-partner" aria-busy="true">
        <span className="mw-dealer-loading-dot" />
        Opening workshop onboarding…
      </div>
    );
  }

  return (
    <main className="mw-dealer mw-partner">
      <div className="mw-dealer-head">
        <div>
          <h1>Workshop onboarding</h1>
          <p>
            Submit your workshop for approval. You receive leads only after the master admin
            approves it.{" "}
            <Link to="/workshop" className="mw-dealer-btn is-small">
              Back to portal
            </Link>
          </p>
        </div>
      </div>
      <WorkshopOnboarding session={session} />
    </main>
  );
}
