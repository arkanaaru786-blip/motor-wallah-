import { createFileRoute } from "@tanstack/react-router";
import { StoriesModeration } from "@/components/admin/StoriesModeration";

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
  const search = Route.useSearch();
  return <StoriesModeration initialFilter={search.status ?? "pending"} />;
}
