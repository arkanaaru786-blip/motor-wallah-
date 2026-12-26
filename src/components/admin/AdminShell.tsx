import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  BadgeCheck,
  Building2,
  ChevronDown,
  ClipboardList,
  Contact,
  Images,
  Inbox,
  LayoutDashboard,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Package,
  Palette,
  ScrollText,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  UserRound,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import {
  ADMIN_SOURCE_LABEL,
  sessionRoleLabel,
  signOutAdmin,
  type AdminSession,
} from "@/lib/admin-auth";
import { actorFromSession, can, isSuperAdmin } from "@/lib/admin-rbac";
import { ensureAdminDatabase, visibleCases } from "@/lib/admin-crm";
import {
  primeRequestSources,
  searchRequests,
  subscribeRequestSources,
} from "@/lib/admin-requests";
import { leadTrackingId } from "@/lib/crm-leads";
import { ensureDealers, listDealers, subscribeToDealers } from "@/lib/dealers";
import { listPartners, loadPartners, subscribeToPartners } from "@/lib/partners";
import { loadPayouts } from "@/lib/payouts";
import { loadStories } from "@/lib/stories";
import { listWorkshopProfiles } from "@/lib/workshop-services";
import { allWorkshopEnquiries, loadWorkshopEnquiries } from "@/lib/workshop-enquiries";
import { loadApprovals } from "@/lib/vehicle-approvals";

/** Fired after a dashboard approval action so sidebar/bell badges refresh. */
export const ADMIN_APPROVALS_EVENT = "mw-admin-approvals";

const AdminCityContext = createContext<string>("all");

/** The city picked in the top header bar. Dashboard widgets filter by it. */
export function useAdminCity() {
  return useContext(AdminCityContext);
}

type IconType = typeof LayoutDashboard;

type NavItem = {
  to: string;
  label: string;
  icon: IconType;
  testId: string;
  exact?: boolean;
  search?: { scope: "my" | "all" };
  partnerType?: "dealer" | "workshop" | "parts" | "decor";
  count?: number;
  countTone?: "danger" | "neutral";
  /** Some links share a path (tracker scopes); keep them from both lighting up. */
  quietActive?: boolean;
};

type NavGroup = {
  id: string;
  label: string;
  icon: IconType;
  items: NavItem[];
};

type SearchHit =
  | { key: string; kind: "Lead"; title: string; detail: string; caseId: string }
  | {
      key: string;
      kind: "Partner";
      title: string;
      detail: string;
      partnerType: "dealer" | "workshop" | "parts" | "decor";
      query: string;
    }
  | { key: string; kind: "Request"; title: string; detail: string; requestId: string }
  | { key: string; kind: "Tracking"; title: string; detail: string; trackingId: string };

const BASE_CITIES = [
  "Indore",
  "Bhopal",
  "Mumbai",
  "Pune",
  "Hyderabad",
  "Delhi",
  "Bengaluru",
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

const navTestId = (value: string) => `admin-nav-${value}`;

/** Which sidebar group holds the active route. */
function groupForPath(pathname: string): string {
  if (pathname === "/master-admin" || pathname === "/master-admin/") return "overview";
  if (
    pathname.startsWith("/master-admin/crm") ||
    pathname.startsWith("/master-admin/tracker")
  ) {
    return "crm";
  }
  if (
    pathname.startsWith("/master-admin/approvals-inbox") ||
    pathname.startsWith("/master-admin/verifications") ||
    pathname.startsWith("/master-admin/vehicle-approvals") ||
    pathname.startsWith("/master-admin/disputes")
  ) {
    return "approvals";
  }
  if (
    pathname.startsWith("/master-admin/partners") ||
    pathname.startsWith("/master-admin/dealers")
  ) {
    return "partners";
  }
  if (pathname.startsWith("/master-admin/service-master")) return "pricing";
  if (
    pathname.startsWith("/master-admin/orders") ||
    pathname.startsWith("/master-admin/payouts")
  ) {
    return "commerce";
  }
  if (
    pathname.startsWith("/master-admin/ad-leads") ||
    pathname.startsWith("/master-admin/stories")
  ) {
    return "content";
  }
  if (
    pathname.startsWith("/master-admin/employees") ||
    pathname.startsWith("/master-admin/audit") ||
    pathname.startsWith("/master-admin/settings")
  ) {
    return "system";
  }
  return "";
}

const CITY_KEY = "mw_admin_city";
const COLLAPSE_KEY = "mw_admin_sidebar_collapsed";

export function AdminShell({
  session,
  title,
  subtitle,
  actions,
  children,
  openCount,
  disputeCount,
  workshopCount,
}: {
  session: AdminSession;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  children: ReactNode;
  openCount?: number;
  myCount?: number;
  employeeCount?: number;
  ruleCount?: number;
  disputeCount?: number;
  workshopCount?: number;
}) {
  const actor = useMemo(() => actorFromSession(session), [session]);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isOverview = pathname === "/master-admin" || pathname === "/master-admin/";

  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [city, setCity] = useState(() => {
    if (typeof window === "undefined") return "all";
    return window.localStorage.getItem(CITY_KEY) ?? "all";
  });
  const [cities, setCities] = useState<string[]>(BASE_CITIES);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<"notify" | "profile" | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [vehiclePending, setVehiclePending] = useState(0);
  const [requestVersion, setRequestVersion] = useState(0);

  const topbarRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLDivElement | null>(null);

  const superAdmin = isSuperAdmin(actor);

  /* ---------------------------------------------------------- city dropdown */

  useEffect(() => {
    let active = true;
    const collect = () => {
      if (!active) return;
      const names = new Set<string>(BASE_CITIES);
      for (const dealer of listDealers()) if (dealer.city.trim()) names.add(dealer.city.trim());
      for (const partner of listPartners()) if (partner.city.trim()) names.add(partner.city.trim());
      for (const profile of listWorkshopProfiles()) {
        if (profile.city.trim()) names.add(profile.city.trim());
      }
      setCities([...names].sort((a, b) => a.localeCompare(b)));
    };
    collect();
    void ensureDealers()
      .then(collect)
      .catch((error) => console.error("[AdminShell] dealer city load failed:", error));
    void loadPartners()
      .then(collect)
      .catch((error) => console.error("[AdminShell] partner city load failed:", error));
    const offDealers = subscribeToDealers(collect);
    const offPartners = subscribeToPartners(collect);
    return () => {
      active = false;
      offDealers();
      offPartners();
    };
  }, []);

  /* ---------------------------------------------------- request search cache */

  useEffect(() => {
    void primeRequestSources();
    return subscribeRequestSources(() => setRequestVersion((value) => value + 1));
  }, []);

  /* ---------------------------------------- shared cross-device hydration */

  useEffect(() => {
    // Load the real Supabase tables once the control room opens so every admin
    // screen sees rows created on other devices.
    void loadWorkshopEnquiries().catch((error) =>
      console.error("[AdminShell] workshop enquiries load failed:", error),
    );
    void loadPartners().catch((error) => console.error("[AdminShell] partners load failed:", error));
    void loadPayouts().catch((error) => console.error("[AdminShell] payouts load failed:", error));
    void loadStories().catch((error) => console.error("[AdminShell] stories load failed:", error));
  }, []);

  /* --------------------------------------------------- pending vehicle count */

  useEffect(() => {
    if (!superAdmin) {
      setVehiclePending(0);
      return;
    }
    let active = true;
    const refresh = () => {
      void loadApprovals()
        .then((result) => {
          if (!active) return;
          setVehiclePending(result.approvals.filter((row) => row.status === "Pending").length);
        })
        .catch((error) => console.error("[AdminShell] approvals load failed:", error));
    };
    refresh();
    window.addEventListener(ADMIN_APPROVALS_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(ADMIN_APPROVALS_EVENT, refresh);
    };
  }, [superAdmin]);

  /* ------------------------------------------------------- outside click/esc */

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (topbarRef.current && !topbarRef.current.contains(target)) setMenu(null);
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(null);
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  /* -------------------------------------------------------- route reactions */

  useEffect(() => {
    setMobileOpen(false);
    setMenu(null);
    setSearchOpen(false);
    const groupId = groupForPath(pathname);
    if (!groupId) return;
    setOpenGroups((prev) => (prev[groupId] === false ? { ...prev, [groupId]: true } : prev));
  }, [pathname]);

  const toggleSidebar = () => {
    if (typeof window !== "undefined" && window.innerWidth <= 1024) {
      setMobileOpen((value) => !value);
      return;
    }
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* preference is best-effort */
      }
      return next;
    });
  };

  const chooseCity = (value: string) => {
    setCity(value);
    try {
      window.localStorage.setItem(CITY_KEY, value);
    } catch {
      /* preference is best-effort */
    }
  };

  /* ------------------------------------------------------- grouped sidebar */

  const groups = useMemo<NavGroup[]>(() => {
    const list: NavGroup[] = [
      {
        id: "overview",
        label: "Overview",
        icon: LayoutDashboard,
        items: [
          {
            to: "/master-admin",
            label: "Dashboard",
            icon: LayoutDashboard,
            exact: true,
            testId: "dashboard",
          },
        ],
      },
      {
        id: "crm",
        label: "CRM",
        icon: Contact,
        items: [
          {
            to: "/master-admin/crm",
            label: "Unified CRM",
            icon: Contact,
            testId: "unified-crm",
            ...(typeof openCount === "number" && openCount > 0
              ? { count: openCount, countTone: "neutral" as const }
              : {}),
          },
          {
            to: "/master-admin/tracker",
            label: "Master Tracker",
            icon: ClipboardList,
            testId: "master-tracker",
          },
        ],
      },
      {
        id: "approvals",
        label: "Approvals",
        icon: ShieldCheck,
        items: [
          {
            to: "/master-admin/approvals-inbox",
            label: "Approvals Inbox",
            icon: Inbox,
            testId: "approvals-inbox",
          },
          ...(superAdmin
            ? [
                {
                  to: "/master-admin/verifications",
                  label: "Workshop Approvals",
                  icon: BadgeCheck,
                  testId: "workshop-approvals",
                  ...(typeof workshopCount === "number" && workshopCount > 0
                    ? { count: workshopCount, countTone: "danger" as const }
                    : {}),
                },
                {
                  to: "/master-admin/vehicle-approvals",
                  label: "Vehicle Approvals",
                  icon: ShieldCheck,
                  testId: "vehicle-approvals",
                  ...(vehiclePending > 0
                    ? { count: vehiclePending, countTone: "danger" as const }
                    : {}),
                },
              ]
            : []),
          ...(can(actor, "audit.view")
            ? [
                {
                  to: "/master-admin/disputes",
                  label: "Disputes",
                  icon: ShieldAlert,
                  testId: "disputes",
                  ...(typeof disputeCount === "number" && disputeCount > 0
                    ? { count: disputeCount, countTone: "danger" as const }
                    : {}),
                },
              ]
            : []),
        ],
      },
      {
        id: "partners",
        label: "Partners",
        icon: Building2,
        items: can(actor, "employee.view")
          ? [
              {
                to: "/master-admin/partners",
                label: "Partners",
                icon: Building2,
                testId: "partners",
              },
            ]
          : [],
      },
      {
        id: "pricing",
        label: "Pricing",
        icon: Tag,
        items: superAdmin
          ? [
              {
                to: "/master-admin/service-master",
                label: "Service Master",
                icon: Wrench,
                testId: "service-master",
              },
            ]
          : [],
      },
      {
        id: "commerce",
        label: "Commerce",
        icon: ShoppingBag,
        items: superAdmin
          ? [
              {
                to: "/master-admin/orders",
                label: "Orders",
                icon: ShoppingBag,
                testId: "orders",
              },
              {
                to: "/master-admin/payouts",
                label: "Payouts",
                icon: Wallet,
                testId: "payouts",
              },
            ]
          : [],
      },
      {
        id: "content",
        label: "Content",
        icon: Megaphone,
        items: superAdmin
          ? [
              {
                to: "/master-admin/ad-leads",
                label: "Ad Leads",
                icon: Megaphone,
                testId: "ad-leads",
              },
              {
                to: "/master-admin/stories",
                label: "Stories Moderation",
                icon: Images,
                testId: "stories-moderation",
              },
            ]
          : [],
      },
      {
        id: "system",
        label: "System",
        icon: Settings,
        items: [
          ...(can(actor, "employee.view")
            ? [
                {
                  to: "/master-admin/employees",
                  label: "Employees",
                  icon: Users,
                  testId: "employees",
                },
              ]
            : []),
          ...(can(actor, "audit.view")
            ? [
                {
                  to: "/master-admin/audit",
                  label: "Audit Log",
                  icon: ScrollText,
                  testId: "audit-log",
                },
              ]
            : []),
          ...(superAdmin
            ? [
                {
                  to: "/master-admin/settings",
                  label: "Settings",
                  icon: Settings,
                  testId: "settings",
                },
              ]
            : []),
        ],
      },
    ];
    return list.filter((group) => group.items.length > 0);
  }, [actor, superAdmin, openCount, workshopCount, vehiclePending, disputeCount]);

  /* --------------------------------------------------------- global search */

  const trimmed = query.trim().toLowerCase();
  const hits = useMemo<SearchHit[]>(() => {
    void requestVersion;
    if (trimmed.length < 2) return [];
    const out: SearchHit[] = [];
    const matches = (...values: (string | null | undefined)[]) =>
      values.some((value) => (value ?? "").toLowerCase().includes(trimmed));

    // Leads: every case type, including AI Mechanic, with case and tracking IDs.
    let leadHits = 0;
    for (const item of visibleCases(actor, ensureAdminDatabase().cases)) {
      if (
        matches(
          item.customerName,
          item.mobile,
          item.id,
          leadTrackingId(item),
          item.vehicle,
          item.summary,
          item.type,
          item.source,
        )
      ) {
        out.push({
          key: `case:${item.id}`,
          kind: "Lead",
          title: item.customerName,
          detail: `${item.id} · ${item.type}${item.vehicle ? ` · ${item.vehicle}` : ""}`,
          caseId: item.id,
        });
        leadHits += 1;
        if (leadHits >= 5) break;
      }
    }

    // Partners: dealers, workshops, parts shops and decor studios.
    let partnerHits = 0;
    for (const dealer of listDealers()) {
      if (partnerHits >= 4) break;
      if (matches(dealer.showroom, dealer.name, dealer.id, dealer.city, dealer.mobile, dealer.email)) {
        out.push({
          key: `dealer:${dealer.id}`,
          kind: "Partner",
          title: dealer.showroom || dealer.name,
          detail: `Dealer · ${dealer.id} · ${dealer.city}`,
          partnerType: "dealer",
          query: dealer.id,
        });
        partnerHits += 1;
      }
    }
    for (const partner of listPartners()) {
      if (partnerHits >= 8) break;
      if (
        matches(partner.business, partner.name, partner.id, partner.city, partner.mobile, partner.email)
      ) {
        out.push({
          key: `partner:${partner.id}`,
          kind: "Partner",
          title: partner.business || partner.name,
          detail: `${partner.type} partner · ${partner.id} · ${partner.city}`,
          partnerType: partner.type,
          query: partner.id,
        });
        partnerHits += 1;
      }
    }
    for (const profile of listWorkshopProfiles()) {
      if (partnerHits >= 10) break;
      if (matches(profile.name, profile.partnerId, profile.city, profile.trades?.join(" "), profile.skills.join(" "))) {
        out.push({
          key: `workshop:${profile.partnerId}`,
          kind: "Partner",
          title: profile.name,
          detail: `Workshop profile · ${profile.partnerId} · ${profile.city}`,
          partnerType: "workshop",
          query: profile.partnerId,
        });
        partnerHits += 1;
      }
    }

    // Business requests: workshop onboarding, franchise, partners, ads, spins, stories.
    for (const request of searchRequests(trimmed, actor)) {
      out.push({
        key: `request:${request.id}`,
        kind: "Request",
        title: request.name,
        detail: `${request.type} · ${request.sourceId} · ${request.status}`,
        requestId: request.id,
      });
    }

    // Workshop tracking IDs.
    let trackHits = 0;
    for (const enquiry of allWorkshopEnquiries()) {
      if (trackHits >= 3) break;
      if (matches(enquiry.trackingId, enquiry.customerName, enquiry.vehicleNumber, enquiry.mobile)) {
        out.push({
          key: `track:${enquiry.id}`,
          kind: "Tracking",
          title: enquiry.trackingId,
          detail: `${enquiry.customerName} · ${enquiry.vehicle || enquiry.vehicleNumber || "Service"} · ${enquiry.status}`,
          trackingId: enquiry.trackingId,
        });
        trackHits += 1;
      }
    }
    return out;
  }, [trimmed, actor, requestVersion]);

  const workshopPending = workshopCount ?? 0;
  const disputePending = disputeCount ?? 0;
  const pendingTotal = workshopPending + vehiclePending + disputePending;

  const cityOptions = city !== "all" && !cities.includes(city) ? [city, ...cities] : cities;

  return (
    <AdminCityContext.Provider value={city}>
      <div
        className={`mw-admin mw-admin-shell${collapsed ? " is-collapsed" : ""}${
          mobileOpen ? " is-mobile-open" : ""
        }`}
      >
        {mobileOpen ? (
          <button
            type="button"
            className="mw-admin-side-backdrop"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
        ) : null}

        <aside className="mw-admin-side" id="mw-admin-sidebar">
          <Link to="/master-admin" className="mw-admin-brand" aria-label="Master control room home">
            <span className="mw-admin-brandmark">MW</span>
            <span className="mw-admin-brandtext">
              <strong>Motor Wallah</strong>
              <small>Master Control</small>
            </span>
          </Link>

          <nav className="mw-admin-nav" aria-label="Control room sections">
            {groups.map((group) => {
              const open = openGroups[group.id] !== false;
              return (
                <div
                  key={group.id}
                  className={`mw-admin-navgroup${open ? " is-open" : ""}`}
                  data-testid={`admin-group-${group.id}`}
                >
                  <button
                    type="button"
                    className="mw-admin-navgroup-head"
                    aria-expanded={open}
                    onClick={() =>
                      setOpenGroups((prev) => ({ ...prev, [group.id]: !(prev[group.id] !== false) }))
                    }
                  >
                    <span className="mw-admin-navgroup-title">
                      <group.icon size={16} />
                      <span>{group.label}</span>
                    </span>
                    <ChevronDown size={14} className="mw-admin-navgroup-chev" />
                  </button>
                  <div className="mw-admin-navgroup-panel">
                    <div className="mw-admin-navgroup-items">
                      {group.items.map((item) => {
                        const common = {
                          to: item.to,
                          title: item.label,
                          "data-testid": navTestId(item.testId),
                          onClick: () => {
                            if (typeof window !== "undefined" && window.innerWidth <= 1024) {
                              setMobileOpen(false);
                            }
                          },
                        } as const;
                        const body = (
                          <>
                            <item.icon size={17} />
                            <span>{item.label}</span>
                            {typeof item.count === "number" && item.count > 0 ? (
                              <em
                                className={`mw-admin-navcount${
                                  item.countTone === "neutral" ? " is-neutral" : " is-danger"
                                }`}
                              >
                                {item.count > 99 ? "99+" : item.count}
                              </em>
                            ) : null}
                          </>
                        );
                        if (item.partnerType) {
                          return (
                            <Link
                              key={`${item.to}-${item.label}`}
                              {...common}
                              search={{ type: item.partnerType }}
                              activeOptions={{ exact: true, includeSearch: true }}
                              className="mw-admin-navlink"
                              activeProps={{
                                className: "mw-admin-navlink is-active",
                                "aria-current": "page",
                              }}
                              inactiveProps={{ className: "mw-admin-navlink" }}
                            >
                              {body}
                            </Link>
                          );
                        }
                        if (item.quietActive) {
                          return (
                            <Link
                              key={`${item.to}-${item.label}`}
                              {...common}
                              {...(item.search ? { search: item.search } : {})}
                              activeOptions={{ exact: item.exact ?? false }}
                              activeProps={{ className: "mw-admin-navlink" }}
                              inactiveProps={{ className: "mw-admin-navlink" }}
                            >
                              {body}
                            </Link>
                          );
                        }
                        return (
                          <Link
                            key={`${item.to}-${item.label}`}
                            {...common}
                            {...(item.search ? { search: item.search } : {})}
                            activeOptions={{ exact: item.exact ?? false }}
                            className="mw-admin-navlink"
                            activeProps={{
                              className: "mw-admin-navlink is-active",
                              "aria-current": "page",
                            }}
                            inactiveProps={{ className: "mw-admin-navlink" }}
                          >
                            {body}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="mw-admin-sidefoot" data-testid="admin-role-foot">
            <ShieldCheck size={15} />
            <div>
              <strong>{sessionRoleLabel(session)}</strong>
              <span>{ADMIN_SOURCE_LABEL[session.source]}</span>
            </div>
          </div>
        </aside>

        <div className="mw-admin-body">
          <header className="mw-admin-topbar" ref={topbarRef}>
            <div className="mw-admin-topbar-left">
              <button
                type="button"
                className="mw-admin-iconbtn"
                onClick={toggleSidebar}
                aria-label={mobileOpen ? "Close navigation" : "Toggle navigation"}
                aria-controls="mw-admin-sidebar"
                aria-expanded={mobileOpen || !collapsed}
                data-testid="admin-sidebar-toggle"
              >
                {mobileOpen ? <X size={19} /> : <Menu size={19} />}
              </button>

              <label className="mw-admin-city" title="Filter dashboard by city">
                <MapPin size={15} />
                <span className="sr-only">City</span>
                <select
                  value={city}
                  onChange={(event) => chooseCity(event.target.value)}
                  data-testid="admin-city-filter"
                >
                  <option value="all">All Cities</option>
                  {cityOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mw-admin-globalsearch" ref={searchRef}>
              <Search size={16} />
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search across admin..."
                aria-label="Search across admin"
                data-testid="admin-global-search"
              />
              {searchOpen ? (
                <div className="mw-admin-searchpanel" role="listbox" aria-label="Search results">
                  {trimmed.length < 2 ? (
                    <p className="mw-admin-searchhint">
                      Search leads, partners, requests, tracking IDs and case IDs. Type at least 2 characters.
                    </p>
                  ) : hits.length === 0 ? (
                    <p className="mw-admin-searchhint">No results for “{query.trim()}”.</p>
                  ) : (
                    <ul>
                      {hits.map((hit) => {
                        const content = (
                          <>
                            <span className="mw-admin-searchkind">{hit.kind}</span>
                            <span className="mw-admin-searchtext">
                              <strong>{hit.title}</strong>
                              <small>{hit.detail}</small>
                            </span>
                          </>
                        );
                        if (hit.kind === "Lead") {
                          return (
                            <li key={hit.key}>
                              <Link
                                to="/master-admin/crm"
                                search={{ tab: "leads", lead: hit.caseId }}
                                onClick={() => {
                                  setSearchOpen(false);
                                  setQuery("");
                                }}
                              >
                                {content}
                              </Link>
                            </li>
                          );
                        }
                        if (hit.kind === "Partner") {
                          return (
                            <li key={hit.key}>
                              <Link
                                to="/master-admin/partners"
                                search={{ type: hit.partnerType, q: hit.query, partner: hit.query }}
                                onClick={() => {
                                  setSearchOpen(false);
                                  setQuery("");
                                }}
                              >
                                {content}
                              </Link>
                            </li>
                          );
                        }
                        if (hit.kind === "Request") {
                          return (
                            <li key={hit.key}>
                              <Link
                                to="/master-admin/crm"
                                search={{ tab: "requests", request: hit.requestId }}
                                onClick={() => {
                                  setSearchOpen(false);
                                  setQuery("");
                                }}
                              >
                                {content}
                              </Link>
                            </li>
                          );
                        }
                        return (
                          <li key={hit.key}>
                            <Link
                              to="/master-admin/crm"
                              search={{ tab: "leads", q: hit.trackingId }}
                              onClick={() => {
                                setSearchOpen(false);
                                setQuery("");
                              }}
                            >
                              {content}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>

            <div className="mw-admin-topbar-right" data-testid="admin-topbar">
              <div className="mw-admin-menu-wrap">
                <button
                  type="button"
                  className="mw-admin-iconbtn"
                  aria-label={`Notifications, ${pendingTotal} pending`}
                  aria-expanded={menu === "notify"}
                  onClick={() => setMenu((value) => (value === "notify" ? null : "notify"))}
                  data-testid="admin-bell"
                >
                  <Bell size={18} />
                  {pendingTotal > 0 ? (
                    <span className="mw-admin-bellbadge" data-testid="admin-bell-count">
                      {pendingTotal > 99 ? "99+" : pendingTotal}
                    </span>
                  ) : null}
                </button>
                {menu === "notify" ? (
                  <div className="mw-admin-dropdown mw-admin-dropdown--notify">
                    <p className="mw-admin-dropdown-title">Pending work</p>
                    <ul className="mw-admin-notifylist">
                      {superAdmin ? (
                        <>
                          <li>
                            <Link to="/master-admin/verifications" onClick={() => setMenu(null)}>
                              <ShieldCheck size={15} />
                              <span>Workshop approvals</span>
                              <b>{workshopPending}</b>
                            </Link>
                          </li>
                          <li>
                            <Link to="/master-admin/vehicle-approvals" onClick={() => setMenu(null)}>
                              <BadgeCheck size={15} />
                              <span>Vehicle approvals</span>
                              <b>{vehiclePending}</b>
                            </Link>
                          </li>
                        </>
                      ) : null}
                      {can(actor, "audit.view") ? (
                        <li>
                          <Link to="/master-admin/disputes" onClick={() => setMenu(null)}>
                            <ShieldAlert size={15} />
                            <span>Open disputes</span>
                            <b>{disputePending}</b>
                          </Link>
                        </li>
                      ) : null}
                    </ul>
                    {pendingTotal === 0 ? (
                      <p className="mw-admin-searchhint">You are all caught up. Nothing is pending.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="mw-admin-menu-wrap">
                <button
                  type="button"
                  className="mw-admin-profilebtn"
                  aria-label="Admin profile"
                  aria-expanded={menu === "profile"}
                  onClick={() => setMenu((value) => (value === "profile" ? null : "profile"))}
                  data-testid="admin-profile-button"
                >
                  <span className="mw-admin-avatar" aria-hidden="true">
                    {initials(session.name)}
                  </span>
                  <span className="mw-admin-usertext">
                    <strong>{session.name}</strong>
                    <small data-testid="admin-user-role">{sessionRoleLabel(session)}</small>
                  </span>
                  <ChevronDown size={14} />
                </button>
                {menu === "profile" ? (
                  <div className="mw-admin-dropdown mw-admin-dropdown--profile">
                    <div className="mw-admin-profilecard">
                      <span className="mw-admin-avatar" aria-hidden="true">
                        {initials(session.name)}
                      </span>
                      <div>
                        <strong>{session.name}</strong>
                        <small>{sessionRoleLabel(session)}</small>
                        <small>{session.email}</small>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="mw-admin-dropdown-action"
                      onClick={() => signOutAdmin()}
                      data-testid="admin-signout"
                    >
                      <LogOut size={15} /> Logout
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </header>

          <main className="mw-admin-main">
            {session.database === "not-staff" ? (
              <div className="mw-admin-dbwarn" role="status" data-testid="admin-db-warning">
                <ShieldAlert size={17} />
                <div>
                  <strong>This browser has no staff database session</strong>
                  <span>
                    You are signed in to the panel on this device, but Supabase did not accept{" "}
                    <b>{session.email}</b> as a staff user, so Storage uploads and settings saves
                    will be refused with a row-level-security error. Banners &amp; Ads and Site
                    Settings show the database sign-in for exactly this reason.
                  </span>
                </div>
              </div>
            ) : null}

            {isOverview ? null : (
              <div className="mw-admin-pagehead">
                <div>
                  <h1 data-testid="admin-page-title">{title}</h1>
                  <p>{subtitle}</p>
                </div>
                {actions ? <div className="mw-admin-pagehead-actions">{actions}</div> : null}
              </div>
            )}

            {children}
          </main>
        </div>
      </div>
    </AdminCityContext.Provider>
  );
}
