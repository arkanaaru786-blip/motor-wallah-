import { createFileRoute } from "@tanstack/react-router";

import { AccessDenied } from "@/components/admin/AccessDenied";
import { PartnerDirectory } from "@/components/admin/PartnerDirectory";
import { useAdminSession } from "@/lib/admin-auth";
import { actorFromSession, can } from "@/lib/admin-rbac";

type PartnerTypeFilter = "all" | "dealer" | "workshop" | "parts" | "decor";
type PartnerTypeParam = PartnerTypeFilter | "dealers" | "workshops" | "parts-shops" | "decor-studios";

type PartnerStatusFilter = "all" | "Active" | "Pending" | "Disabled";

type PartnersSearch = {
  type?: PartnerTypeParam | undefined;
  q?: string | undefined;
  status?: PartnerStatusFilter | undefined;
  partner?: string | undefined;
};

function normalizePartnerStatus(value: unknown): PartnerStatusFilter | undefined {
  if (typeof value !== "string") return undefined;
  switch (value.trim().toLowerCase()) {
    case "all":
      return "all";
    case "active":
      return "Active";
    case "pending":
      return "Pending";
    case "disabled":
      return "Disabled";
    default:
      return undefined;
  }
}

const KEEP_PARAMS = new Set<string>([
  "all",
  "dealer",
  "dealers",
  "workshop",
  "workshops",
  "parts",
  "parts-shops",
  "decor",
  "decor-studios",
]);

/** Accept both the old singular values and the new plural tab values. */
function normalizePartnerType(value: unknown): PartnerTypeFilter | undefined {
  if (typeof value !== "string") return undefined;
  switch (value.trim().toLowerCase()) {
    case "all":
      return "all";
    case "dealer":
    case "dealers":
      return "dealer";
    case "workshop":
    case "workshops":
      return "workshop";
    case "parts":
    case "parts-shop":
    case "parts-shops":
      return "parts";
    case "decor":
    case "decor-studio":
    case "decor-studios":
      return "decor";
    default:
      return undefined;
  }
}

export const Route = createFileRoute("/master-admin/partners")({
  validateSearch: (search: Record<string, unknown>): PartnersSearch => {
    const raw = typeof search["type"] === "string" ? search["type"].trim().toLowerCase() : "";
    const normalized = normalizePartnerType(raw);
    return {
      // Keep the value the visitor typed (e.g. ?type=dealers from the old URL)
      // when it is a known tab name; otherwise use the normalised tab id.
      type: normalized ? (KEEP_PARAMS.has(raw) ? (raw as PartnerTypeParam) : normalized) : undefined,
      q: typeof search["q"] === "string" && search["q"].trim() ? search["q"].trim() : undefined,
      status: normalizePartnerStatus(search["status"]),
      partner:
        typeof search["partner"] === "string" && search["partner"].trim()
          ? search["partner"].trim()
          : undefined,
    };
  },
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
  return (
    <PartnerDirectory
      session={session}
      initialFilter={normalizePartnerType(search.type) ?? "all"}
      initialQuery={search.q ?? ""}
      initialStatus={search.status ?? "all"}
      initialPartnerId={search.partner ?? ""}
    />
  );
}
