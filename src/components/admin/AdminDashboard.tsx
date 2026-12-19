import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BadgeIndianRupee,
  Building2,
  CalendarDays,
  ClipboardList,
  MessageCircle,
  Phone,
  ShieldCheck,
  Star,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, can, isSuperAdmin } from "@/lib/admin-rbac";
import {
  ensureAdminDatabase,
  inr,
  isOpenStatus,
  shortDate,
  subscribeToAdminData,
  visibleCases,
  type CrmCase,
} from "@/lib/admin-crm";
import { ensureDealers, listDealers, subscribeToDealers } from "@/lib/dealers";
import { ensurePartners, listPartners, subscribeToPartners } from "@/lib/partners";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import { reviewStats } from "@/lib/workshop-reviews";
import {
  listWorkshopProfiles,
  setApprovalStatus,
  workshopRating,
  type WorkshopProfile,
} from "@/lib/workshop-services";
import {
  DISPUTE_EVENT,
  resolveWorkshopDispute,
  workshopDisputes,
  type WorkshopDispute,
} from "@/lib/workshop-disputes";
import {
  decideApproval,
  loadApprovals,
  type VehicleApproval,
} from "@/lib/vehicle-approvals";
import { ADMIN_APPROVALS_EVENT, useAdminCity } from "./AdminShell";
import { AiAssistant } from "./AiAssistant";
import { ReliabilityCard } from "./ReliabilityCard";

type RangeId = "7d" | "30d" | "90d" | "all";

const RANGES: { id: RangeId; label: string; days: number }[] = [
  { id: "7d", label: "Last 7 Days", days: 7 },
  { id: "30d", label: "Last 30 Days", days: 30 },
  { id: "90d", label: "Last 90 Days", days: 90 },
  { id: "all", label: "All Time", days: 0 },
];

const DAY = 86_400_000;

const CITY_NAMES = [
  "Indore",
  "Bhopal",
  "Mumbai",
  "Pune",
  "Hyderabad",
  "Delhi",
  "Bengaluru",
  "Bangalore",
  "Jaipur",
  "Ahmedabad",
  "Chennai",
  "Kolkata",
  "Nagpur",
  "Surat",
  "Lucknow",
  "Chandigarh",
  "Noida",
  "Gurugram",
];

type TopPartner = {
  key: string;
  name: string;
  city: string;
  rating: number | null;
  jobs: number;
  status: string;
};

type PendingRow =
  | {
      key: string;
      type: "Workshop";
      title: string;
      detail: string;
      submittedBy: string;
      date: string;
      profile: WorkshopProfile;
    }
  | {
      key: string;
      type: "Vehicle";
      title: string;
      detail: string;
      submittedBy: string;
      date: string;
      approval: VehicleApproval;
    }
  | {
      key: string;
      type: "Dispute";
      title: string;
      detail: string;
      submittedBy: string;
      date: string;
      dispute: WorkshopDispute;
    };

function inWindow(iso: string | null | undefined, start: number, end: number): boolean {
  if (!iso) return false;
  const time = Date.parse(iso);
  return Number.isFinite(time) && time >= start && time < end;
}

function changePct(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

function buildBuckets(
  entries: { at: string; value?: number }[],
  start: number,
  end: number,
  count = 8,
): number[] {
  const buckets = Array.from({ length: count }, () => 0);
  const span = Math.max(1, end - start);
  for (const entry of entries) {
    const time = Date.parse(entry.at);
    if (!Number.isFinite(time) || time < start || time > end) continue;
    const index = Math.min(count - 1, Math.max(0, Math.floor(((time - start) / span) * count)));
    buckets[index] = (buckets[index] ?? 0) + (entry.value ?? 1);
  }
  return buckets;
}

function sparkPoints(values: number[]): string {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? 100 / (values.length - 1) : 100;
  return values
    .map((value, index) => {
      const x = index * step;
      const y = 28 - (value / max) * 24;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function cityForCase(item: CrmCase): string {
  const text = `${item.summary} ${item.vehicle ?? ""}`.toLowerCase();
  return CITY_NAMES.find((name) => text.includes(name.toLowerCase())) ?? "—";
}

function Trend({ pct }: { pct: number }) {
  const dir = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  const Icon = dir === "down" ? TrendingDown : TrendingUp;
  return (
    <span className={`mw-dash-trend is-${dir}`}>
      <Icon size={14} aria-hidden="true" />
      {dir === "flat" ? "0%" : `${pct > 0 ? "+" : ""}${pct}%`}
    </span>
  );
}

function initialsOf(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function AdminDashboard({ session }: { session: AdminSession }) {
  const actor = useMemo(() => actorFromSession(session), [session]);
  const superAdmin = isSuperAdmin(actor);
  const city = useAdminCity();

  const [tick, setTick] = useState(() => Date.now());
  const [version, setVersion] = useState(0);
  const [partnerVersion, setPartnerVersion] = useState(0);
  const [rangeId, setRangeId] = useState<RangeId>("30d");
  const [vehicleApprovals, setVehicleApprovals] = useState<VehicleApproval[]>([]);
  const [approvalsLoading, setApprovalsLoading] = useState(true);
  const [vehicleError, setVehicleError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setVersion((value) => value + 1);
    const unsubscribe = subscribeToAdminData(refresh);
    window.addEventListener(DISPUTE_EVENT, refresh);
    window.addEventListener(ADMIN_APPROVALS_EVENT, refresh);
    const timer = window.setInterval(() => setTick(Date.now()), 60_000);
    return () => {
      unsubscribe();
      window.removeEventListener(DISPUTE_EVENT, refresh);
      window.removeEventListener(ADMIN_APPROVALS_EVENT, refresh);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void ensureDealers().then(() => {
      if (active) setPartnerVersion((value) => value + 1);
    });
    void ensurePartners().then(() => {
      if (active) setPartnerVersion((value) => value + 1);
    });
    const offDealers = subscribeToDealers(() => setPartnerVersion((value) => value + 1));
    const offPartners = subscribeToPartners(() => setPartnerVersion((value) => value + 1));
    return () => {
      active = false;
      offDealers();
      offPartners();
    };
  }, []);

  const reloadApprovals = useCallback(async () => {
    if (!superAdmin) {
      setVehicleApprovals([]);
      setApprovalsLoading(false);
      return;
    }
    const result = await loadApprovals();
    setVehicleApprovals(result.approvals);
    setVehicleError(result.error);
    setApprovalsLoading(false);
  }, [superAdmin]);

  useEffect(() => {
    void reloadApprovals();
  }, [reloadApprovals, version]);

  const notify = (message: string) => {
    setFlash(message);
    window.setTimeout(() => setFlash((current) => (current === message ? null : current)), 3200);
  };

  const data = useMemo(() => {
    void version;
    return ensureAdminDatabase();
  }, [version]);

  const cases = useMemo(() => visibleCases(actor, data.cases), [actor, data]);

  const profiles = useMemo(() => {
    void version;
    return listWorkshopProfiles();
  }, [version]);

  const disputes = useMemo(() => {
    void version;
    return workshopDisputes();
  }, [version]);

  const dealers = useMemo(() => {
    void partnerVersion;
    return listDealers();
  }, [partnerVersion]);

  const partners = useMemo(() => {
    void partnerVersion;
    return listPartners();
  }, [partnerVersion]);

  const enquiries = useMemo(() => {
    void version;
    void partnerVersion;
    return allWorkshopEnquiries();
  }, [version, partnerVersion]);

  /* --------------------------------------------------------------- ranges */

  const range = RANGES.find((item) => item.id === rangeId) ?? RANGES[1]!;
  const now = Math.max(tick, Date.now());
  const windowStart = range.days > 0 ? now - range.days * DAY : 0;
  const prevEnd = range.days > 0 ? windowStart : now - 30 * DAY;
  const prevStart = range.days > 0 ? windowStart - range.days * DAY : prevEnd - 30 * DAY;
  const periodStart = range.days > 0 ? windowStart : 0;
  const sparkStart = range.days > 0 ? windowStart : now - 90 * DAY;

  const matchesCity = (value: string | null | undefined) =>
    city === "all" || (value ?? "").toLowerCase().includes(city.toLowerCase());

  /* ----------------------------------------------------------------- leads */

  const periodCases = cases.filter((item) => inWindow(item.createdAt, periodStart, now));
  const leadCur = cases.filter((item) => inWindow(item.createdAt, windowStart, now)).length;
  const leadPrev = cases.filter((item) => inWindow(item.createdAt, prevStart, prevEnd)).length;
  const leadSpark = sparkPoints(
    buildBuckets(
      periodCases.map((item) => ({ at: item.createdAt })),
      sparkStart,
      now,
    ),
  );

  const recentLeads = useMemo(
    () =>
      [...periodCases]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 6),
    [periodCases],
  );

  /* -------------------------------------------------------------- partners */

  const approvedWorkshops = profiles.filter((profile) => profile.approvalStatus === "approved");
  const activeWorkshops = approvedWorkshops.filter((profile) => matchesCity(profile.city));
  const activeDealers = dealers.filter(
    (dealer) => dealer.status === "Active" && matchesCity(dealer.city),
  );
  const activePartners = partners.filter(
    (partner) => partner.status === "Active" && matchesCity(partner.city),
  );

  const activeIds = new Set<string>();
  for (const dealer of activeDealers) activeIds.add(dealer.id);
  for (const partner of activePartners) activeIds.add(partner.id);
  for (const profile of activeWorkshops) activeIds.add(profile.partnerId);

  const partnerDates = [
    ...activeDealers.map((dealer) => ({ at: dealer.createdAt })),
    ...activePartners.map((partner) => ({ at: partner.createdAt })),
    ...activeWorkshops.map((profile) => ({ at: profile.updatedAt })),
  ];
  const partnerCur = partnerDates.filter((entry) => inWindow(entry.at, windowStart, now)).length;
  const partnerPrev = partnerDates.filter((entry) =>
    inWindow(entry.at, prevStart, prevEnd),
  ).length;
  const partnerSpark = sparkPoints(buildBuckets(partnerDates, sparkStart, now));

  const topPartners: TopPartner[] = [];
  for (const profile of activeWorkshops) {
    const stats = workshopRating(profile.partnerId, enquiries);
    const reviews = reviewStats(profile.partnerId);
    const rating = stats.jobs > 0 ? stats.rating : reviews.count > 0 ? reviews.rating : null;
    topPartners.push({
      key: `workshop:${profile.partnerId}`,
      name: profile.name,
      city: profile.city || "—",
      rating,
      jobs: stats.jobs,
      status: "Active",
    });
  }
  for (const dealer of activeDealers) {
    topPartners.push({
      key: `dealer:${dealer.id}`,
      name: dealer.showroom || dealer.name,
      city: dealer.city || "—",
      rating: null,
      jobs: 0,
      status: "Active",
    });
  }
  for (const partner of activePartners) {
    topPartners.push({
      key: `partner:${partner.id}`,
      name: partner.business || partner.name,
      city: partner.city || "—",
      rating: null,
      jobs: 0,
      status: "Active",
    });
  }
  topPartners.sort(
    (a, b) =>
      (b.rating ?? -1) - (a.rating ?? -1) ||
      b.jobs - a.jobs ||
      a.name.localeCompare(b.name),
  );
  const topPartnersList = topPartners.slice(0, 5);

  /* ----------------------------------------------------- pending approvals */

  const pendingRows: PendingRow[] = [];
  if (superAdmin) {
    for (const profile of profiles) {
      if (profile.approvalStatus !== "pending" || !matchesCity(profile.city)) continue;
      const trades = (profile.trades ?? profile.skills).slice(0, 3).join(", ");
      pendingRows.push({
        key: `workshop:${profile.partnerId}`,
        type: "Workshop",
        title: profile.name,
        detail: [profile.vehicleCategory, trades, profile.city].filter(Boolean).join(" · "),
        submittedBy: "Workshop onboarding",
        date: profile.updatedAt,
        profile,
      });
    }
    for (const row of vehicleApprovals) {
      if (row.status !== "Pending" || !matchesCity(row.city)) continue;
      pendingRows.push({
        key: `vehicle:${row.id}`,
        type: "Vehicle",
        title: row.vehicleName,
        detail: [row.city || "—", inr(row.price), `${row.brand} ${row.model}`].join(" · "),
        submittedBy: row.dealerName || (row.sellerType === "customer" ? "Customer" : "Dealer"),
        date: row.createdAt,
        approval: row,
      });
    }
  }
  if (can(actor, "audit.view")) {
    for (const dispute of disputes) {
      if (dispute.status !== "Open") continue;
      if (city !== "all") {
        const profile = profiles.find((item) => item.partnerId === dispute.partnerId);
        if (!profile || !matchesCity(profile.city)) continue;
      }
      pendingRows.push({
        key: `dispute:${dispute.id}`,
        type: "Dispute",
        title: `${dispute.workshopName} · ${inr(dispute.amount)}`,
        detail: `${dispute.trackingId} · ${dispute.reason}`,
        submittedBy: dispute.customerName,
        date: dispute.createdAt,
        dispute,
      });
    }
  }
  pendingRows.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  const pendingDates = pendingRows.map((row) => ({ at: row.date }));
  const pendingCur = pendingDates.filter((entry) => inWindow(entry.at, windowStart, now)).length;
  const pendingPrev = pendingDates.filter((entry) =>
    inWindow(entry.at, prevStart, prevEnd),
  ).length;
  const pendingSpark = sparkPoints(buildBuckets(pendingDates, sparkStart, now));

  /* --------------------------------------------------------------- revenue */

  const wonCases = cases.filter((item) => item.status === "Won");
  const periodWon =
    range.days > 0 ? wonCases.filter((item) => inWindow(item.updatedAt, windowStart, now)) : wonCases;
  const revenue = periodWon.reduce((sum, item) => sum + item.value, 0);
  const revenueCur = wonCases
    .filter((item) => inWindow(item.updatedAt, windowStart, now))
    .reduce((sum, item) => sum + item.value, 0);
  const revenuePrev = wonCases
    .filter((item) => inWindow(item.updatedAt, prevStart, prevEnd))
    .reduce((sum, item) => sum + item.value, 0);
  const revenueSpark = sparkPoints(
    buildBuckets(
      wonCases.map((item) => ({ at: item.updatedAt, value: item.value })),
      sparkStart,
      now,
    ),
  );

  /* ------------------------------------------------------------------- KPIs */

  const kpis = [
    {
      key: "leads",
      label: "Total Leads",
      icon: ClipboardList,
      value: String(periodCases.length),
      trend: changePct(leadCur, leadPrev),
      spark: leadSpark,
      sub: `${periodCases.filter((item) => isOpenStatus(item.status)).length} open`,
      testId: "kpi-leads",
      tone: "blue",
    },
    {
      key: "partners",
      label: "Active Partners",
      icon: Building2,
      value: String(activeIds.size),
      trend: changePct(partnerCur, partnerPrev),
      spark: partnerSpark,
      sub: `${activeDealers.length + activePartners.length} accounts · ${activeWorkshops.length} workshops`,
      testId: "kpi-partners",
      tone: "green",
    },
    {
      key: "approvals",
      label: "Pending Approvals",
      icon: ShieldCheck,
      value: String(pendingRows.length),
      trend: changePct(pendingCur, pendingPrev),
      spark: pendingSpark,
      sub: "Workshops, vehicles and disputes",
      testId: "kpi-approvals",
      tone: "amber",
    },
    {
      key: "revenue",
      label: "Revenue",
      icon: BadgeIndianRupee,
      value: inr(revenue),
      trend: changePct(revenueCur, revenuePrev),
      spark: revenueSpark,
      sub: `${periodWon.length} won ${periodWon.length === 1 ? "deal" : "deals"}`,
      testId: "kpi-revenue",
      tone: "green",
    },
  ];

  /* -------------------------------------------------------------- actions */

  const dispatchApprovals = () => {
    window.dispatchEvent(new Event(ADMIN_APPROVALS_EVENT));
  };

  const decideWorkshop = (profile: WorkshopProfile, status: "approved" | "rejected") => {
    setError(null);
    const result = setApprovalStatus(profile.partnerId, status);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    notify(
      status === "approved"
        ? `${profile.name} approved and live. It can now get matching leads.`
        : `${profile.name} rejected. It will not get leads.`,
    );
    setVersion((value) => value + 1);
    dispatchApprovals();
  };

  const decideVehicle = async (row: VehicleApproval, status: "Approved" | "Rejected") => {
    const key = `vehicle:${row.id}`;
    setBusyKey(key);
    setError(null);
    const result = await decideApproval(row.id, status);
    setBusyKey(null);
    if (!result.ok) {
      setError(result.error ?? "Could not update this listing.");
      return;
    }
    setVehicleApprovals((current) =>
      current.map((item) =>
        item.id === row.id
          ? { ...item, status, decidedAt: new Date().toISOString() }
          : item,
      ),
    );
    notify(
      status === "Approved"
        ? `${row.vehicleName} approved and live on the marketplace.`
        : `${row.vehicleName} rejected.`,
    );
    dispatchApprovals();
  };

  const resolveDispute = (dispute: WorkshopDispute) => {
    setError(null);
    const result = resolveWorkshopDispute(
      dispute.id,
      session.name,
      "Resolved from the admin dashboard.",
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    notify(`Dispute ${dispute.id} resolved.`);
    setVersion((value) => value + 1);
    dispatchApprovals();
  };

  return (
    <div className="mw-admin-dash mw-dash" data-testid="admin-dashboard">
      <header className="mw-admin-pagehead mw-dash-head">
        <div>
          <h1 data-testid="admin-page-title">Dashboard</h1>
          <p>Welcome back! Here's what's happening with Motor Wallah.</p>
        </div>
        <label className="mw-dash-range">
          <CalendarDays size={15} aria-hidden="true" />
          <span className="sr-only">Date range</span>
          <select
            value={rangeId}
            onChange={(event) => setRangeId(event.target.value as RangeId)}
            data-testid="dash-range"
          >
            {RANGES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      {flash ? (
        <p className="mw-admin-flash" role="status">
          {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-admin-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="mw-dash-kpis" aria-label="Key performance indicators">
        {kpis.map((kpi) => (
          <article key={kpi.key} className={`mw-dash-kpi is-${kpi.tone}`}>
            <header>
              <span className="mw-dash-kpi-icon">
                <kpi.icon size={19} />
              </span>
              <span className="mw-dash-kpi-label">{kpi.label}</span>
            </header>
            <div className="mw-dash-kpi-main">
              <p className="mw-dash-kpi-value" data-testid={kpi.testId}>
                {kpi.value}
              </p>
              <svg
                className="mw-dash-spark"
                viewBox="0 0 100 32"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <polyline
                  points={kpi.spark}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </div>
            <footer>
              <Trend pct={kpi.trend} />
              <span className="mw-dash-kpi-sub">{kpi.sub}</span>
            </footer>
          </article>
        ))}
      </section>

      <div className="mw-dash-grid">
        <div className="mw-dash-col-main">
          {/* ---------------------------------------------- recent leads */}
          <section className="mw-dash-card" aria-labelledby="dash-recent-leads">
            <header className="mw-dash-card-head">
              <div>
                <h2 id="dash-recent-leads">CRM – Recent Leads</h2>
                <p>Latest leads across every business line.</p>
              </div>
              <Link to="/master-admin/tracker" className="mw-admin-link">
                View All <ArrowUpRight size={14} />
              </Link>
            </header>

            {recentLeads.length === 0 ? (
              <p className="mw-admin-empty">No leads in this date range yet.</p>
            ) : (
              <div className="mw-dash-tablewrap">
                <table className="mw-admin-table mw-dash-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Name</th>
                      <th scope="col">Vehicle Interest</th>
                      <th scope="col">City</th>
                      <th scope="col">Priority</th>
                      <th scope="col">Status</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentLeads.map((item, index) => {
                      const digits = item.mobile.replace(/\D/g, "");
                      const dialable = item.mobile !== "—" && digits.length >= 10;
                      const telHref = `tel:${item.mobile}`;
                      const chatHref = `https://wa.me/${
                        digits.length === 10 ? `91${digits}` : digits
                      }`;
                      return (
                        <tr key={item.id}>
                          <td data-label="#" className="mw-dash-index">
                            {index + 1}
                          </td>
                          <td data-label="Name">
                            <Link
                              to="/master-admin/tracker"
                              search={{ case: item.id }}
                              className="mw-dash-leadname"
                            >
                              <strong>{item.customerName}</strong>
                              <small>
                                {item.id} · {item.type}
                              </small>
                            </Link>
                          </td>
                          <td data-label="Vehicle Interest">
                            <span className="mw-dash-vehicle">{item.vehicle ?? "—"}</span>
                          </td>
                          <td data-label="City">{cityForCase(item)}</td>
                          <td data-label="Priority">
                            <span className={`mw-dash-chip is-pri-${item.priority.toLowerCase()}`}>
                              {item.priority}
                            </span>
                          </td>
                          <td data-label="Status">
                            <span
                              className={`mw-dash-chip is-status-${item.status
                                .toLowerCase()
                                .replace(/\s+/g, "-")}`}
                            >
                              {item.status}
                            </span>
                          </td>
                          <td data-label="Action">
                            <div className="mw-dash-actions">
                              <a
                                {...(dialable ? { href: telHref } : {})}
                                className={`mw-dash-act${dialable ? "" : " is-disabled"}`}
                                aria-label={`Call ${item.customerName}`}
                                title={`Call ${item.customerName}`}
                                data-testid={`lead-call-${item.id}`}
                                onClick={(event) => {
                                  if (!dialable) event.preventDefault();
                                }}
                              >
                                <Phone size={15} />
                              </a>
                              <a
                                {...(dialable ? { href: chatHref } : {})}
                                {...(dialable ? { target: "_blank", rel: "noreferrer" } : {})}
                                className={`mw-dash-act is-chat${dialable ? "" : " is-disabled"}`}
                                aria-label={`Chat with ${item.customerName}`}
                                title={`Chat with ${item.customerName}`}
                                data-testid={`lead-chat-${item.id}`}
                                onClick={(event) => {
                                  if (!dialable) event.preventDefault();
                                }}
                              >
                                <MessageCircle size={15} />
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* ------------------------------------------ pending approvals */}
          <section className="mw-dash-card" aria-labelledby="dash-pending-approvals">
            <header className="mw-dash-card-head">
              <div>
                <h2 id="dash-pending-approvals">Pending Approvals</h2>
                <p>Workshops, vehicle listings and disputes waiting for a decision.</p>
              </div>
              <Link to="/master-admin/verifications" className="mw-admin-link">
                View All <ArrowUpRight size={14} />
              </Link>
            </header>

            {pendingRows.length === 0 ? (
              <p className="mw-admin-empty">
                {superAdmin && approvalsLoading
                  ? "Loading pending approvals…"
                  : "Nothing is pending. You are all caught up."}
              </p>
            ) : (
              <div className="mw-dash-tablewrap">
                <table className="mw-admin-table mw-dash-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Type</th>
                      <th scope="col">Details</th>
                      <th scope="col">Submitted By</th>
                      <th scope="col">Date</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingRows.slice(0, 6).map((row, index) => {
                      const busy = busyKey === row.key;
                      return (
                        <tr key={row.key}>
                          <td data-label="#" className="mw-dash-index">
                            {index + 1}
                          </td>
                          <td data-label="Type">
                            <span className={`mw-dash-chip is-type-${row.type.toLowerCase()}`}>
                              {row.type}
                            </span>
                          </td>
                          <td data-label="Details">
                            <span className="mw-dash-detail">
                              <strong>{row.title}</strong>
                              <small>{row.detail}</small>
                            </span>
                          </td>
                          <td data-label="Submitted By">{row.submittedBy}</td>
                          <td data-label="Date">{shortDate(row.date)}</td>
                          <td data-label="Action">
                            <div className="mw-dash-actions">
                              {row.type === "Workshop" ? (
                                <>
                                  <button
                                    type="button"
                                    className="mw-dash-btn is-primary"
                                    disabled={busy}
                                    onClick={() => decideWorkshop(row.profile, "approved")}
                                    data-testid={`dash-approve-workshop-${row.profile.partnerId}`}
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="mw-dash-btn is-danger"
                                    disabled={busy}
                                    onClick={() => decideWorkshop(row.profile, "rejected")}
                                    data-testid={`dash-reject-workshop-${row.profile.partnerId}`}
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : null}
                              {row.type === "Vehicle" ? (
                                <>
                                  <button
                                    type="button"
                                    className="mw-dash-btn is-primary"
                                    disabled={busy}
                                    onClick={() => void decideVehicle(row.approval, "Approved")}
                                    data-testid={`dash-approve-vehicle-${row.approval.id}`}
                                  >
                                    {busy ? "Saving…" : "Approve"}
                                  </button>
                                  <button
                                    type="button"
                                    className="mw-dash-btn is-danger"
                                    disabled={busy}
                                    onClick={() => void decideVehicle(row.approval, "Rejected")}
                                    data-testid={`dash-reject-vehicle-${row.approval.id}`}
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : null}
                              {row.type === "Dispute" ? (
                                <button
                                  type="button"
                                  className="mw-dash-btn is-primary"
                                  disabled={busy}
                                  onClick={() => resolveDispute(row.dispute)}
                                  data-testid={`dash-resolve-dispute-${row.dispute.id}`}
                                >
                                  Resolve
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {superAdmin && vehicleError ? (
                  <p className="mw-dash-note">
                    Vehicle approvals could not be loaded from the database right now.
                  </p>
                ) : null}
              </div>
            )}
          </section>
        </div>

        <div className="mw-dash-col-side">
          {/* ---------------------------------------------- top partners */}
          <section className="mw-dash-card" aria-labelledby="dash-top-partners">
            <header className="mw-dash-card-head">
              <div>
                <h2 id="dash-top-partners">Top Partners</h2>
                <p>Top-rated approved workshops and active partners.</p>
              </div>
              <Link to="/master-admin/partners" className="mw-admin-link">
                View All <ArrowUpRight size={14} />
              </Link>
            </header>

            {topPartnersList.length === 0 ? (
              <p className="mw-admin-empty">No active partners yet.</p>
            ) : (
              <ul className="mw-dash-partners">
                {topPartnersList.map((partner) => (
                  <li key={partner.key}>
                    <span className="mw-dash-partner-icon" aria-hidden="true">
                      {partner.name ? initialsOf(partner.name) : <Building2 size={16} />}
                    </span>
                    <div className="mw-dash-partner-main">
                      <strong>{partner.name}</strong>
                      <small>{partner.city}</small>
                    </div>
                    <div className="mw-dash-partner-stats">
                      <span className="mw-dash-rating">
                        <Star size={13} aria-hidden="true" />
                        {partner.rating !== null ? partner.rating.toFixed(1) : "New"}
                      </span>
                      <small>
                        {partner.jobs} {partner.jobs === 1 ? "job" : "jobs"}
                      </small>
                    </div>
                    <span className="mw-dash-chip is-active">{partner.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ------------------------------------------------ branding card */}
          <aside className="mw-dash-brand" aria-label="Motor Wallah marketplace">
            <img
              src="/images/workshop/cover.jpg"
              alt="Vehicles at a Motor Wallah partner workshop"
              className="mw-dash-brand-img"
              loading="lazy"
            />
            <div className="mw-dash-brand-body">
              <p className="mw-dash-brand-kicker">MOTOR WALLAH</p>
              <h2>Drive Trust. Drive Quality.</h2>
              <Link to="/buy" className="mw-dash-brandbtn">
                Go to Marketplace <ArrowUpRight size={15} />
              </Link>
            </div>
          </aside>
        </div>
      </div>

      <div className="mw-admin-bento mw-dash-ops" data-testid="intelligence-row">
        <AiAssistant session={session} />
        <ReliabilityCard session={session} />
      </div>
    </div>
  );
}
