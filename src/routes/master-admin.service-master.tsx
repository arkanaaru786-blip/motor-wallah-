import { createFileRoute } from "@tanstack/react-router";
import { ServiceMasterPanel } from "@/components/admin/ServiceMaster";
import { useAdminSession } from "@/lib/admin-auth";

export const Route = createFileRoute("/master-admin/service-master")({
  head: () => ({
    meta: [
      { title: "Service Master | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ServiceMasterRoute,
});

function ServiceMasterRoute() {
  const { session } = useAdminSession();
  if (!session) return null;
  return <ServiceMasterPanel session={session} />;
}
