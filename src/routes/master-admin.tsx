import { useEffect, useMemo, useState } from "react";
import {
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { ADMIN_APPROVALS_EVENT, AdminShell } from "@/components/admin/AdminShell";
import { currentAdmin, useAdminSession } from "@/lib/admin-auth";
import {
  ensureAdminDatabase,
  isOpenStatus,
  openCasesFor,
  subscribeToAdminData,
  visibleCases,
  visibleEmployees,
} from "@/lib/admin-crm";
import { actorFromSession } from "@/lib/admin-rbac";
import { ensureAutopilot, listRules, visibleRules } from "@/lib/admin-automation";
import { DISPUTE_EVENT, openDisputeCount } from "@/lib/workshop-disputes";
import { listWorkshopProfiles } from "@/lib/workshop-services";

/**
 * Master control room layout.
 *
 * Access control lives here, so it applies to every child route: a synchronous
 * session read in `beforeLoad` (the panel's equivalent of middleware) plus the
 * reactive session in the layout component, which handles the hydration pass
 * where `beforeLoad` ran without a browser.
 *
 * This is the door, not the policy: role and department checks are repeated in
 * `src/lib/admin-crm.ts` inside every mutation that touches a case or an
 * employee, so a route guard is never the only thing standing in the way.
 */
export const Route = createFileRoute("/master-admin")({
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    if (!currentAdmin()) throw redirect({ to: "/master-admin/login" });
    // Server-side role check: verify the staff JWT and public.staff role.
    try {
      const { staffAccessToken } = await import("@/lib/staff-auth");
      const token = await staffAccessToken();
      if (!token) throw new Error("no-session");
      const response = await fetch("/api/admin-check", {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`admin-check-${response.status}`);
    } catch {
      throw redirect({ to: "/master-admin/login" });
    }
  },
  head: () => ({
    meta: [
      { title: "Master Control Room | Motor Wallah" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: MasterAdminLayout,
});

const HEADINGS: Record<string, { title: string; subtitle: string }> = {
  overview: {
    title: "Dashboard",
    subtitle: "Welcome back! Here's what's happening with Motor Wallah.",
  },
  crm: {
    title: "Unified CRM",
    subtitle: "Customer leads and partner requests in one desk, with priority, status and decisions.",
  },
  tracker: {
    title: "Master Tracker",
    subtitle: "Every business case you can access — one table, one owner, one status.",
  },
  employees: {
    title: "Employee Directory",
    subtitle: "Who works here, which desk they own and what they are allowed to do.",
  },
  dealers: {
    title: "Dealer Accounts",
    subtitle: "Every dealer and the single vehicle category their portal is bound to.",
  },
  partners: {
    title: "Partner Accounts",
    subtitle:
      "Dealers, workshops, auto parts shops and decor studios — one desk, four portal types.",
  },
  disputes: {
    title: "Workshop Disputes",
    subtitle: "Cash and offline payment reports, with the prepaid-only rule enforced.",
  },
  audit: {
    title: "Audit Log",
    subtitle: "Every sensitive action, attributed to a person and a role.",
  },
  automation: {
    title: "MW Autopilot",
    subtitle: "Rules that run themselves — and a check that no submission goes missing.",
  },
  customers: {
    title: "Customers",
    subtitle: "Every registered customer account — name, mobile, email, city and sign-up date.",
  },
  parts: {
    title: "Parts Inventory",
    subtitle: "Add new and second-hand parts in seconds — photo, name, brand, price and category.",
  },
  orders: {
    title: "Orders",
    subtitle: "Every auto parts and decor order, with payment and fulfilment in one table.",
  },
  "approvals-inbox": {
    title: "Approvals Inbox",
    subtitle: "Every pending approval and open dispute in one place, with one-click links to each queue.",
  },
  "vehicle-approvals": {
    title: "Vehicle Approvals",
    subtitle: "Review dealer submissions before they go live on the public marketplace.",
  },
  "job-vacancies": {
    title: "Job Vacancies",
    subtitle: "The roles published on the public careers page, managed from one desk.",
  },
  banners: {
    title: "Banners & Ads",
    subtitle: "Every ad slot on the site — artwork, link, on/off switch and click count.",
  },
  "ad-leads": {
    title: "Ad Leads",
    subtitle: "Every customer who clicked an advertisement — call, WhatsApp or forward the lead.",
  },
  payouts: {
    title: "Payouts & Commission",
    subtitle: "Commission per department — Parts, Decor, Service and Finance — with partner payouts.",
  },
  stories: {
    title: "Stories Moderation",
    subtitle: "Customer photos and clips — approve before they appear on /stories.",
  },
  verifications: {
    title: "Workshop Approvals",
    subtitle: "Workshop onboarding profiles and their verification status in one queue.",
  },
  "work-types": {
    title: "Work Types",
    subtitle: "Manage the work types and skills used in workshop registration.",
  },
  "service-master": {
    title: "Service Master",
    subtitle:
      "Add any service by typing its name and price — it shows on the booking form and the workshop estimate checklist.",
  },
  settings: {
    title: "Site Settings",
    subtitle: "The support number and inbox shown across the public site.",
  },
};

function headingFor(pathname: string) {
  if (pathname.startsWith("/master-admin/crm")) return HEADINGS["crm"]!;
  if (pathname.startsWith("/master-admin/tracker")) return HEADINGS["tracker"]!;
  if (pathname.startsWith("/master-admin/employees")) return HEADINGS["employees"]!;
  if (pathname.startsWith("/master-admin/dealers")) return HEADINGS["dealers"]!;
  if (pathname.startsWith("/master-admin/partners")) return HEADINGS["partners"]!;
  if (pathname.startsWith("/master-admin/disputes")) return HEADINGS["disputes"]!;
  if (pathname.startsWith("/master-admin/audit")) return HEADINGS["audit"]!;
  if (pathname.startsWith("/master-admin/automation")) return HEADINGS["automation"]!;
  if (pathname.startsWith("/master-admin/customers")) return HEADINGS["customers"]!;
  if (pathname.startsWith("/master-admin/parts")) return HEADINGS["parts"]!;
  if (pathname.startsWith("/master-admin/orders")) return HEADINGS["orders"]!;
  if (pathname.startsWith("/master-admin/vehicle-approvals")) return HEADINGS["vehicle-approvals"]!;
  if (pathname.startsWith("/master-admin/job-vacancies")) return HEADINGS["job-vacancies"]!;
  if (pathname.startsWith("/master-admin/banners")) return HEADINGS["banners"]!;
  if (pathname.startsWith("/master-admin/ad-leads")) return HEADINGS["ad-leads"]!;
  if (pathname.startsWith("/master-admin/payouts")) return HEADINGS["payouts"]!;
  if (pathname.startsWith("/master-admin/stories")) return HEADINGS["stories"]!;
  if (pathname.startsWith("/master-admin/approvals-inbox")) return HEADINGS["approvals-inbox"]!;
  if (pathname.startsWith("/master-admin/verifications")) return HEADINGS["verifications"]!;
  if (pathname.startsWith("/master-admin/work-types")) return HEADINGS["work-types"]!;
  if (pathname.startsWith("/master-admin/service-master")) return HEADINGS["service-master"]!;
  if (pathname.startsWith("/master-admin/settings")) return HEADINGS["settings"]!;
  return HEADINGS["overview"]!;
}

function MasterAdminLayout() {
  const { ready, session } = useAdminSession();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (ready && !session) {
      void navigate({ to: "/master-admin/login", replace: true });
    }
  }, [ready, session, navigate]);

  useEffect(() => subscribeToAdminData(() => setVersion((value) => value + 1)), []);
  useEffect(() => {
    const refresh = () => setVersion((value) => value + 1);
    window.addEventListener(DISPUTE_EVENT, refresh);
    window.addEventListener(ADMIN_APPROVALS_EVENT, refresh);
    return () => {
      window.removeEventListener(DISPUTE_EVENT, refresh);
      window.removeEventListener(ADMIN_APPROVALS_EVENT, refresh);
    };
  }, []);

  const counts = useMemo(() => {
    void version;
    if (!session) return { open: 0, mine: 0, employees: 0, rules: 0, disputes: 0, workshops: 0 };
    const data = ensureAdminDatabase();
    ensureAutopilot();
    const actor = actorFromSession(session);
    const cases = visibleCases(actor, data.cases);
    return {
      open: cases.filter((item) => isOpenStatus(item.status)).length,
      mine: openCasesFor(cases, actor.id).length,
      employees: visibleEmployees(actor, data.employees).length,
      rules: visibleRules(actor, listRules()).filter((rule) => rule.enabled).length,
      disputes: openDisputeCount(),
      workshops: listWorkshopProfiles().filter((profile) => profile.approvalStatus === "pending")
        .length,
    };
  }, [session, version]);

  if (!ready || !session) {
    return (
      <div className="mw-admin mw-admin-loading" aria-busy="true">
        <span className="mw-admin-loading-dot" />
        Opening the control room…
      </div>
    );
  }

  const heading = headingFor(pathname);

  return (
    <AdminShell
      session={session}
      title={heading.title}
      subtitle={heading.subtitle}
      openCount={counts.open}
      myCount={counts.mine}
      employeeCount={counts.employees}
      ruleCount={counts.rules}
      disputeCount={counts.disputes}
      workshopCount={counts.workshops}
    >
      <Outlet />
    </AdminShell>
  );
}
