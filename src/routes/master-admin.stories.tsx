import { createFileRoute } from "@tanstack/react-router";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { StoriesModeration } from "@/components/admin/StoriesModeration";
import { useAdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";

type StoryStatusFilter = "pending" | "approved" | "rejected" | "all";

type StoriesSearch = { status?: StoryStatusFilter | undefined };

const normalizeStoryStatus = (value: unknown): StoryStatusFilter | undefined =>
  value === "pending" || value === "approved" || value === "rejected" || value === "all"
    ? value
    : undefined;

export const Route = createFileRoute("/master-admin/stories")({
  validateSearch: (search: Record<string, unknown>): StoriesSearch => ({
    status: normalizeStoryStatus(
      typeof search["status"] === "string" ? search["status"].toLowerCase() : undefined,
    ),
  }),
  head: () => ({
    meta: [
      { title: "Stories Moderation | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: StoriesModerationRoute,
});

function StoriesModerationRoute() {
  const { session } = useAdminSession();
  const search = Route.useSearch();
  if (!session) return null;
  if (!isSuperAdmin(actorFromSession(session))) {
    return (
      <AccessDenied
        title="Stories moderation is restricted"
        description="Only a super admin can approve, reject or delete customer stories."
      />
    );
  }
  return <StoriesModeration initialFilter={search.status ?? "pending"} />;
}
