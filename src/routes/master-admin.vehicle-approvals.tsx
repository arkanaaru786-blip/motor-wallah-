import { createFileRoute } from "@tanstack/react-router";
import { VehicleApprovalsPanel } from "@/components/admin/VehicleApprovals";
import { useAdminSession } from "@/lib/admin-auth";

type VehicleStatus = "Pending" | "Approved" | "Rejected" | "All";

type VehicleSearch = { status?: VehicleStatus | undefined };

const normalizeVehicleStatus = (value: unknown): VehicleStatus | undefined => {
  if (typeof value !== "string") return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === "pending") return "Pending";
  if (lower === "approved") return "Approved";
  if (lower === "rejected") return "Rejected";
  if (lower === "all") return "All";
  return undefined;
};

export const Route = createFileRoute("/master-admin/vehicle-approvals")({
  validateSearch: (search: Record<string, unknown>): VehicleSearch => ({
    status: normalizeVehicleStatus(search["status"]),
  }),
  head: () => ({
    meta: [
      { title: "Vehicle Approvals | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: VehicleApprovalsRoute,
});

function VehicleApprovalsRoute() {
  const { session } = useAdminSession();
  const search = Route.useSearch();
  if (!session) return null;
  return <VehicleApprovalsPanel session={session} initialFilter={search.status ?? "Pending"} />;
}
