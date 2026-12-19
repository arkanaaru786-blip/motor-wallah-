import { createFileRoute } from "@tanstack/react-router";

import { ApprovalsInbox } from "@/components/admin/ApprovalsInbox";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { useAdminSession } from "@/lib/admin-auth";
import { actorFromSession, can } from "@/lib/admin-rbac";

export const Route = createFileRoute("/master-admin/approvals-inbox")({
  head: () => ({
    meta: [
      { title: "Approvals Inbox | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ApprovalsInboxRoute,
});

function ApprovalsInboxRoute() {
  const { session } = useAdminSession();
  if (!session) return null;
  if (!can(actorFromSession(session), "employee.view") && !can(actorFromSession(session), "audit.view")) {
    return (
      <AccessDenied
        title="Approvals Inbox is restricted"
        description={`Your role (${session.role}) cannot open the approval queues. Ask a super admin if you need access.`}
      />
    );
  }
  return <ApprovalsInbox />;
}
