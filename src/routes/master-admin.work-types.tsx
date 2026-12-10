import { createFileRoute } from "@tanstack/react-router";
import { WorkTypesPanel } from "@/components/admin/WorkTypes";
import { useAdminSession } from "@/lib/admin-auth";

export const Route = createFileRoute("/master-admin/work-types")({
  head: () => ({
    meta: [
      { title: "Work Types | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: WorkTypesRoute,
});

function WorkTypesRoute() {
  const { session } = useAdminSession();
  if (!session) return null;
  return <WorkTypesPanel session={session} />;
}
