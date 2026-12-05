import { createFileRoute } from "@tanstack/react-router";

import { PartsInventory } from "@/components/admin/PartsInventory";
import { useAdminSession } from "@/lib/admin-auth";

export const Route = createFileRoute("/master-admin/parts")({
  head: () => ({
    meta: [
      { title: "Parts Inventory | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PartsRoute,
});

function PartsRoute() {
  const { session } = useAdminSession();
  if (!session) return null;
  return <PartsInventory session={session} />;
}
