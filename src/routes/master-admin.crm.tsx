import { createFileRoute } from "@tanstack/react-router";

import { UnifiedCrm } from "@/components/admin/UnifiedCrm";
import { useAdminSession } from "@/lib/admin-auth";

type CrmTab = "leads" | "requests";

type CrmSearch = {
  tab?: CrmTab | undefined;
  lead?: string | undefined;
  request?: string | undefined;
  q?: string | undefined;
};

const clean = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

export const Route = createFileRoute("/master-admin/crm")({
  validateSearch: (search: Record<string, unknown>): CrmSearch => ({
    tab: search["tab"] === "requests" || search["tab"] === "leads" ? search["tab"] : undefined,
    lead: clean(search["lead"]),
    request: clean(search["request"]),
    q: clean(search["q"]),
  }),
  head: () => ({
    meta: [
      { title: "Unified CRM | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CrmRoute,
});

function CrmRoute() {
  const { session } = useAdminSession();
  const search = Route.useSearch();
  if (!session) return null;
  const tab: CrmTab = search.lead ? "leads" : search.request ? "requests" : (search.tab ?? "leads");
  return (
    <UnifiedCrm
      session={session}
      initialTab={tab}
      initialLeadId={search.lead ?? null}
      initialRequestId={search.request ?? null}
      initialQuery={search.q ?? ""}
    />
  );
}
