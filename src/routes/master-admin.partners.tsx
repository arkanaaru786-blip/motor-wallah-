import { createFileRoute } from "@tanstack/react-router";

import { AccessDenied } from "@/components/admin/AccessDenied";
import { PartnerDirectory } from "@/components/admin/PartnerDirectory";
import { useAdminSession } from "@/lib/admin-auth";
import { actorFromSession, can } from "@/lib/admin-rbac";

type PartnerTypeFilter = "all" | "dealer" | "workshop" | "parts" | "decor";

type PartnersSearch = { type?: PartnerTypeFilter | undefined };

export const Route = createFileRoute("/master-admin/partners")({
  validateSearch: (search: Record<string, unknown>): PartnersSearch => ({
    type:
      search["type"] === "dealer" ||
      search["type"] === "workshop" ||
      search["type"] === "parts" ||
      search["type"] === "decor" ||
      search["type"] === "all"
        ? (search["type"] as PartnerTypeFilter)
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Partners | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PartnersRoute,
});

function PartnersRoute() {
  const { session } = useAdminSession();
  const search = Route.useSearch();
  if (!session) return null;
  if (!can(actorFromSession(session), "employee.view")) {
    return (
      <AccessDenied
        title="Partner accounts are restricted"
        description={`Your role (${session.role}) cannot open partner accounts. Ask a super admin if you need it.`}
      />
    );
  }
  return <PartnerDirectory session={session} initialFilter={search.type ?? "all"} />;
}
