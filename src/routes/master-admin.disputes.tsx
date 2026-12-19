import { createFileRoute } from "@tanstack/react-router";

import { AccessDenied } from "@/components/admin/AccessDenied";
import { WorkshopDisputes } from "@/components/admin/WorkshopDisputes";
import { useAdminSession } from "@/lib/admin-auth";
import { actorFromSession, can } from "@/lib/admin-rbac";

type DisputeStatusFilter = "All" | "Open" | "Resolved";

type DisputesSearch = { status?: DisputeStatusFilter | undefined };

const normalizeDisputeStatus = (value: unknown): DisputeStatusFilter | undefined => {
  if (typeof value !== "string") return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === "open") return "Open";
  if (lower === "resolved") return "Resolved";
  if (lower === "all") return "All";
  return undefined;
};

export const Route = createFileRoute("/master-admin/disputes")({
  validateSearch: (search: Record<string, unknown>): DisputesSearch => ({
    status: normalizeDisputeStatus(search["status"]),
  }),
  head: () => ({
    meta: [
      { title: "Workshop Disputes | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: DisputesRoute,
});

function DisputesRoute() {
  const { session } = useAdminSession();
  const search = Route.useSearch();
  if (!session) return null;
  if (!can(actorFromSession(session), "audit.view")) {
    return (
      <AccessDenied
        title="Payment disputes are restricted"
        description={`Your role (${session.role}) cannot open the dispute queue. Ask a super admin or manager if you need access.`}
      />
    );
  }
  return <WorkshopDisputes session={session} initialStatus={search.status ?? "All"} />;
}
