import { createFileRoute } from "@tanstack/react-router";
import { RateCardPanel } from "@/components/admin/RateCard";
import { useAdminSession } from "@/lib/admin-auth";

export const Route = createFileRoute("/master-admin/rate-card")({
  head: () => ({
    meta: [
      { title: "Rate Card | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: RateCardRoute,
});

function RateCardRoute() {
  const { session } = useAdminSession();
  if (!session) return null;
  return <RateCardPanel session={session} />;
}
