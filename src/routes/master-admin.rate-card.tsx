import { createFileRoute, redirect } from "@tanstack/react-router";

// The old Rate Card page is now part of Service Master. Keep this path as a
// redirect so old bookmarks and links land on the single rate list.
export const Route = createFileRoute("/master-admin/rate-card")({
  beforeLoad: () => {
    throw redirect({ to: "/master-admin/service-master" });
  },
});
