import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Building2,
  ChevronRight,
  Images,
  Inbox,
  ShieldAlert,
  ShieldCheck,
  Store,
} from "lucide-react";

import {
  ensureAdminDatabase,
  subscribeToAdminData,
} from "@/lib/admin-crm";
import { ensureDealers, listDealers, subscribeToDealers } from "@/lib/dealers";
import { ensurePartners, listPartners, subscribeToPartners } from "@/lib/partners";
import { listStories } from "@/lib/stories";
import { DISPUTE_EVENT, openDisputeCount } from "@/lib/workshop-disputes";
import { listWorkshopProfiles } from "@/lib/workshop-services";
import { loadApprovals } from "@/lib/vehicle-approvals";
import { ADMIN_APPROVALS_EVENT } from "@/components/admin/AdminShell";

type InboxCard = {
  key: string;
  title: string;
  detail: string;
  count: number;
  countLabel: string;
  testId: string;
  icon: typeof Inbox;
  to:
    | "/master-admin/verifications"
    | "/master-admin/vehicle-approvals"
    | "/master-admin/partners"
    | "/master-admin/disputes"
    | "/master-admin/stories";
  search: Record<string, string>;
  tone: "amber" | "blue" | "green" | "red" | "purple";
};

export function ApprovalsInbox() {
  const [version, setVersion] = useState(0);
  const [vehiclePending, setVehiclePending] = useState(0);
  const [vehicleReady, setVehicleReady] = useState(false);

  useEffect(() => {
    const refresh = () => setVersion((value) => value + 1);
    const offAdmin = subscribeToAdminData(refresh);
    const offDealers = subscribeToDealers(refresh);
    const offPartners = subscribeToPartners(refresh);
    window.addEventListener(DISPUTE_EVENT, refresh);
    window.addEventListener(ADMIN_APPROVALS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    void ensureDealers();
    void ensurePartners();
    return () => {
      offAdmin();
      offDealers();
      offPartners();
      window.removeEventListener(DISPUTE_EVENT, refresh);
      window.removeEventListener(ADMIN_APPROVALS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => {
      void loadApprovals()
        .then((result) => {
          if (!active) return;
          setVehiclePending(
            result.approvals.filter((row) => row.status === "Pending").length,
          );
          setVehicleReady(true);
        })
        .catch(() => {
          if (active) setVehicleReady(true);
        });
    };
    load();
    window.addEventListener(ADMIN_APPROVALS_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(ADMIN_APPROVALS_EVENT, load);
    };
  }, [version]);

  const counts = useMemo(() => {
    void version;
    ensureAdminDatabase();
    const workshop = listWorkshopProfiles().filter(
      (profile) => profile.approvalStatus === "pending",
    ).length;
    const dealerPending = listDealers().filter((dealer) => dealer.status === "Pending").length;
    const partnerPending = listPartners().filter((partner) => partner.status === "Pending").length;
    const stories = listStories().filter((story) => story.status === "pending").length;
    return {
      workshop,
      partner: dealerPending + partnerPending,
      disputes: openDisputeCount(),
      stories,
    };
  }, [version]);

  const cards: InboxCard[] = [
    {
      key: "workshop",
      title: "Workshop Approvals",
      detail: "Workshop KYC and onboarding profiles waiting for a decision.",
      count: counts.workshop,
      countLabel: "pending",
      testId: "inbox-workshop",
      icon: BadgeCheck,
      to: "/master-admin/verifications",
      search: { status: "pending" },
      tone: "blue",
    },
    {
      key: "vehicle",
      title: "Vehicle Approvals",
      detail: "Customer and dealer vehicle listings waiting to go live on BUY.",
      count: vehiclePending,
      countLabel: vehicleReady ? "pending" : "loading",
      testId: "inbox-vehicle",
      icon: ShieldCheck,
      to: "/master-admin/vehicle-approvals",
      search: { status: "Pending" },
      tone: "green",
    },
    {
      key: "partner",
      title: "Partner Approvals",
      detail: "Dealer, workshop, parts and decor partner accounts still pending.",
      count: counts.partner,
      countLabel: "pending",
      testId: "inbox-partner",
      icon: Building2,
      to: "/master-admin/partners",
      search: { type: "all", status: "Pending" },
      tone: "amber",
    },
    {
      key: "disputes",
      title: "Disputes",
      detail: "Cash or offline payment reports raised by customers.",
      count: counts.disputes,
      countLabel: "open",
      testId: "inbox-disputes",
      icon: ShieldAlert,
      to: "/master-admin/disputes",
      search: { status: "Open" },
      tone: "red",
    },
    {
      key: "stories",
      title: "Stories",
      detail: "Customer photos and clips waiting for moderation.",
      count: counts.stories,
      countLabel: "pending",
      testId: "inbox-stories",
      icon: Images,
      to: "/master-admin/stories",
      search: { status: "pending" },
      tone: "purple",
    },
  ];

  const total = cards.reduce((sum, card) => sum + card.count, 0);

  return (
    <div className="mw-admin-dash mw-crm" data-testid="approvals-inbox">
      <section className="mw-admin-bento mw-crm-kpis">
        <article className="mw-admin-kpi is-hero">
          <header>
            <span className="mw-admin-kpi-icon">
              <Inbox size={16} />
            </span>
            <span className="mw-admin-kpi-label">All pending work</span>
          </header>
          <strong className="mw-admin-kpi-value" data-testid="inbox-total">
            {total}
          </strong>
          <footer>
            <span>Across five approval queues</span>
            <span className="mw-admin-kpi-sub">Open any card to see only the pending items.</span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <Store size={16} />
            </span>
            <span className="mw-admin-kpi-label">Queues with work</span>
          </header>
          <strong className="mw-admin-kpi-value">
            {cards.filter((card) => card.count > 0).length}
          </strong>
          <footer>
            <span className="mw-admin-kpi-sub">of {cards.length} queues need a look.</span>
          </footer>
        </article>
      </section>

      <section className="mw-admin-panel">
        <div className="mw-admin-panel-head">
          <div>
            <h2>
              <Inbox size={15} /> Approvals Inbox
            </h2>
            <p>
              One place for every pending approval. Click a card to open that page with the
              pending filter already applied.
            </p>
          </div>
        </div>

        <div className="mw-inbox-grid" data-testid="inbox-grid">
          {cards.map((card) => (
            <Link
              key={card.key}
              to={card.to}
              search={card.search}
              className={`mw-inbox-card is-${card.tone}`}
              data-testid={`${card.testId}-link`}
            >
              <span className="mw-inbox-icon">
                <card.icon size={20} />
              </span>
              <span className="mw-inbox-body">
                <strong>{card.title}</strong>
                <small>{card.detail}</small>
              </span>
              <span className="mw-inbox-count">
                <b data-testid={`${card.testId}-count`}>{card.count}</b>
                <small>{card.countLabel}</small>
              </span>
              <ChevronRight size={18} className="mw-inbox-arrow" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
