import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Dealers now live inside the merged Partners page. Keep this old URL working
 * by sending every visit to the Dealers tab.
 */
export const Route = createFileRoute("/master-admin/dealers")({
  beforeLoad: () => {
    throw redirect({
      to: "/master-admin/partners",
      search: { type: "dealers" },
    });
  },
  component: () => null,
});
