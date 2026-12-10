import { createFileRoute } from "@tanstack/react-router";
import { StoriesModeration } from "@/components/admin/StoriesModeration";

export const Route = createFileRoute("/master-admin/stories")({
  head: () => ({
    meta: [
      { title: "Stories Moderation | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: StoriesModerationRoute,
});

function StoriesModerationRoute() {
  return <StoriesModeration />;
}
