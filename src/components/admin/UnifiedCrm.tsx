import { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  Ban,
  CalendarDays,
  Check,
  ClipboardList,
  Contact,
  Inbox,
  MessageSquarePlus,
  Phone,
  RotateCcw,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";

import type { AdminSession } from "@/lib/admin-auth";
import {
  CASE_PRIORITIES,
  CASE_STATUSES,
  addCaseNote,
  assignCase,
  assignableEmployees,
  employeeName,
  ensureAdminDatabase,
  isOpenStatus,
  relativeTime,
  setCasePriority,
  shortDate,
  subscribeToAdminData,
  updateCaseStatus,
  visibleCases,
  type AdminEmployee,
  type CasePriority,
  type CaseStatus,
  type CrmCase,
} from "@/lib/admin-crm";
import {
  REQUEST_STATUSES,
  REQUEST_TYPES,
  collectRequests,
  decideRequest,
  primeRequestSources,
  subscribeRequestSources,
  visibleRequests,
  type RequestStatus,
  type RequestType,
  type UnifiedRequest,
} from "@/lib/admin-requests";
import {
  ROLE_LABEL,
  actorFromSession,
  can,
  canAssignCase,
  canEditCase,
  DEPARTMENTS,
  type Actor,
  type Department,
} from "@/lib/admin-rbac";
import {
  LEAD_SOURCES,
  leadSourceOf,
  leadTrackingId,
  leadVehicleLabel,
  type LeadSource,
} from "@/lib/crm-leads";
import { syncLeadQueueFromCloud } from "@/lib/leads";
import { CITY_NAMES } from "@/lib/location-prefs";
import { videoSourceLabel, videoThumbnailUrl } from "@/lib/vehicle-video";

type CrmTab = "leads" | "requests";

const PRIORITY_FILTERS = ["all", "High", "Medium", "Low", "Critical"] as const;
const STATUS_FILTERS = [
  "all",
  "New",
  "In Progress",
  "Awaiting Customer",
  "Won",
  "Lost",
] as const;

const STATUS_CHIP: Record<RequestStatus, string> = {
  Pending: "is-pending",
  Approved: "is-active",
  Rejected: "is-rejected",
};

const PRIORITY_CHIP: Record<string, string> = {
  Low: "is-low",
  Medium: "is-medium",
  High: "is-high",
  Critical: "is-critical",
};

const STATUS_CHIP_CASE: Record<string, string> = {
  New: "is-new",
  "In Progress": "is-progress",
  "Awaiting Customer": "is-pending",
  "Awaiting Approval": "is-pending",
  Won: "is-active",
  Closed: "is-closed",
  Lost: "is-rejected",
};

const inDateRange = (iso: string, from: string, to: string): boolean => {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return true;
  if (from && time < Date.parse(`${from}T00:00:00`)) return false;
  if (to && time > Date.parse(`${to}T23:59:59`)) return false;
  return true;
};

export function UnifiedCrm({
  session,
  initialTab,
  initialLeadId,
  initialRequestId,
  initialQuery,
}: {
  session: AdminSession;
  initialTab: CrmTab;
  initialLeadId: string | null;
  initialRequestId: string | null;
  initialQuery: string;
}) {
  const actor = useMemo(() => actorFromSession(session), [session]);
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<CrmTab>(initialTab);

  /* --------------------------------------------------------------- leads */
  const [leadQuery, setLeadQuery] = useState(initialQuery);
  const [leadSource, setLeadSource] = useState<LeadSource>("All");
  const [leadDepartment, setLeadDepartment] = useState<Department | "all" | "Unassigned">("all");
  const [leadPriority, setLeadPriority] =
    useState<(typeof PRIORITY_FILTERS)[number]>("all");
  const [leadStatus, setLeadStatus] = useState<(typeof STATUS_FILTERS)[number]>("all");
  const [leadCity, setLeadCity] = useState("all");
  const [leadFrom, setLeadFrom] = useState("");
  const [leadTo, setLeadTo] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(initialLeadId);

  /* ------------------------------------------------------------ requests */
  const [requestQuery, setRequestQuery] = useState("");
  const [requestType, setRequestType] = useState<RequestType | "All">("All");
  const [requestStatus, setRequestStatus] = useState<RequestStatus | "all">("all");
  const [requestFrom, setRequestFrom] = useState("");
  const [requestTo, setRequestTo] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(initialRequestId);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!initialLeadId) return;
    setTab("leads");
    setSelectedLeadId(initialLeadId);
  }, [initialLeadId]);

  useEffect(() => {
    if (!initialRequestId) return;
    setTab("requests");
    setSelectedRequestId(initialRequestId);
  }, [initialRequestId]);

  useEffect(() => {
    if (!initialQuery) return;
    setTab("leads");
    setLeadQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const refresh = () => setVersion((value) => value + 1);
    const offAdmin = subscribeToAdminData(refresh);
    const offRequests = subscribeRequestSources(refresh);
    return () => {
      offAdmin();
      offRequests();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void syncLeadQueueFromCloud().then((added) => {
      if (active && added > 0) setVersion((value) => value + 1);
    });
    void primeRequestSources();
    return () => {
      active = false;
    };
  }, []);

  const data = useMemo(() => {
    void version;
    return ensureAdminDatabase();
  }, [version]);

  const permitted = useMemo(() => visibleCases(actor, data.cases), [actor, data.cases]);
  const requests = useMemo(() => {
    void version;
    return visibleRequests(actor, collectRequests(permitted));
  }, [actor, permitted, version]);

  const leadSources = useMemo(() => {
    const set = new Set(LEAD_SOURCES);
    for (const item of permitted) set.add(leadSourceOf(item));
    return [...set];
  }, [permitted]);

  const filteredLeads = useMemo(() => {
    const needle = leadQuery.trim().toLowerCase();
    return permitted
      .filter((item) => leadSource === "All" || leadSourceOf(item) === leadSource)
      .filter((item) => {
        if (leadDepartment === "all") return true;
        const owner = item.assignedTo
          ? data.employees.find((employee) => employee.id === item.assignedTo)
          : null;
        if (leadDepartment === "Unassigned") return !owner;
        return owner?.department === leadDepartment;
      })
      .filter((item) => leadPriority === "all" || item.priority === leadPriority)
      .filter((item) => leadStatus === "all" || item.status === leadStatus)
      .filter(
        (item) =>
          leadCity === "all" || (item.city ?? "").toLowerCase() === leadCity.toLowerCase(),
      )
      .filter((item) => inDateRange(item.createdAt, leadFrom, leadTo))
      .filter((item) => {
        if (!needle) return true;
        return [
          item.customerName,
          item.mobile,
          leadTrackingId(item),
          item.id,
          item.vehicle ?? "",
          item.city ?? "",
          item.source,
          item.type,
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [
    permitted,
    data.employees,
    leadQuery,
    leadSource,
    leadDepartment,
    leadPriority,
    leadStatus,
    leadCity,
    leadFrom,
    leadTo,
  ]);

  const requestTypes = useMemo(() => {
    const set = new Set<RequestType>(REQUEST_TYPES);
    for (const row of requests) set.add(row.type);
    return [...set];
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const needle = requestQuery.trim().toLowerCase();
    return requests
      .filter((row) => requestType === "All" || row.type === requestType)
      .filter((row) => requestStatus === "all" || row.status === requestStatus)
      .filter((row) => inDateRange(row.createdAt, requestFrom, requestTo))
      .filter((row) => {
        if (!needle) return true;
        return [row.name, row.mobile, row.type, row.id, row.sourceId]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      });
  }, [requests, requestQuery, requestType, requestStatus, requestFrom, requestTo]);

  const selectedLead = selectedLeadId
    ? (permitted.find((item) => item.id === selectedLeadId) ?? null)
    : null;
  const selectedRequest = selectedRequestId
    ? (requests.find((row) => row.id === selectedRequestId) ?? null)
    : null;

  const mayDecide = can(actor, "employee.manage") || can(actor, "audit.view");
  const bump = () => setVersion((value) => value + 1);

  const resetLeadFilters = () => {
    setLeadQuery("");
    setLeadSource("All");
    setLeadDepartment("all");
    setLeadPriority("all");
    setLeadStatus("all");
    setLeadCity("all");
    setLeadFrom("");
    setLeadTo("");
  };

  const resetRequestFilters = () => {
    setRequestQuery("");
    setRequestType("All");
    setRequestStatus("all");
    setRequestFrom("");
    setRequestTo("");
  };

  const leadFilterCount =
    (leadQuery.trim() ? 1 : 0) +
    (leadSource !== "All" ? 1 : 0) +
    (leadDepartment !== "all" ? 1 : 0) +
    (leadPriority !== "all" ? 1 : 0) +
    (leadStatus !== "all" ? 1 : 0) +
    (leadCity !== "all" ? 1 : 0) +
    (leadFrom ? 1 : 0) +
    (leadTo ? 1 : 0);

  const requestFilterCount =
    (requestQuery.trim() ? 1 : 0) +
    (requestType !== "All" ? 1 : 0) +
    (requestStatus !== "all" ? 1 : 0) +
    (requestFrom ? 1 : 0) +
    (requestTo ? 1 : 0);

  return (
    <div className="mw-admin-dash mw-crm" data-testid="unified-crm">
      <div className="mw-crm-tabs" role="tablist" aria-label="Unified CRM sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "leads"}
          className={`mw-crm-tab${tab === "leads" ? " is-active" : ""}`}
          onClick={() => setTab("leads")}
          data-testid="crm-tab-leads"
        >
          <Contact size={16} />
          <span>
            <strong>Leads</strong>
            <small>{permitted.length} customer leads</small>
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "requests"}
          className={`mw-crm-tab${tab === "requests" ? " is-active" : ""}`}
          onClick={() => setTab("requests")}
          data-testid="crm-tab-requests"
        >
          <Inbox size={16} />
          <span>
            <strong>Requests</strong>
            <small>
              {requests.filter((row) => row.status === "Pending").length} pending ·{" "}
              {requests.length} total
            </small>
          </span>
        </button>
      </div>

      {tab === "leads" ? (
        <section className="mw-admin-panel" data-testid="crm-leads-panel">
          <div className="mw-admin-panel-head">
            <div>
              <h2>
                <ClipboardList size={15} /> Customer Leads
              </h2>
              <p>
                Every customer enquiry in one table. Click a row to set priority, change status,
                assign an employee or add an internal note.
              </p>
            </div>
            <span className="mw-admin-chip">
              {filteredLeads.length} of {permitted.length}
            </span>
          </div>

          <div className="mw-crm-source-tabs" role="tablist" aria-label="Lead source">
            {leadSources.map((source) => (
              <button
                key={source}
                type="button"
                role="tab"
                aria-selected={leadSource === source}
                className={`mw-crm-source-tab${leadSource === source ? " is-active" : ""}`}
                onClick={() => setLeadSource(source)}
                data-testid={`crm-source-${source.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {source}
                <em>
                  {source === "All"
                    ? permitted.length
                    : permitted.filter((item) => leadSourceOf(item) === source).length}
                </em>
              </button>
            ))}
          </div>

          <div className="mw-admin-toolbar mw-crm-toolbar" aria-label="Lead filters">
            <div className="mw-admin-search">
              <Search size={16} />
              <input
                type="search"
                value={leadQuery}
                onChange={(event) => setLeadQuery(event.target.value)}
                placeholder="Search name, mobile, tracking ID or case ID…"
                aria-label="Search leads"
                data-testid="crm-lead-search"
              />
            </div>
            <div className="mw-admin-quickfilters">
              <label className="mw-admin-select">
                <span className="sr-only">Filter by assigned department</span>
                <select
                  value={leadDepartment}
                  onChange={(event) =>
                    setLeadDepartment(
                      event.target.value as Department | "all" | "Unassigned",
                    )
                  }
                  aria-label="Filter by assigned department"
                  data-testid="crm-lead-filter-department"
                >
                  <option value="all">All departments</option>
                  {DEPARTMENTS.map((department) => (
                    <option key={department} value={department}>
                      {department}
                    </option>
                  ))}
                  <option value="Unassigned">Unassigned</option>
                </select>
              </label>
              <label className="mw-admin-select">
                <span className="sr-only">Filter by priority</span>
                <select
                  value={leadPriority}
                  onChange={(event) =>
                    setLeadPriority(event.target.value as (typeof PRIORITY_FILTERS)[number])
                  }
                  data-testid="crm-lead-filter-priority"
                >
                  <option value="all">All priorities</option>
                  {PRIORITY_FILTERS.filter((value) => value !== "all").map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mw-admin-select">
                <span className="sr-only">Filter by status</span>
                <select
                  value={leadStatus}
                  onChange={(event) =>
                    setLeadStatus(event.target.value as (typeof STATUS_FILTERS)[number])
                  }
                  data-testid="crm-lead-filter-status"
                >
                  <option value="all">All statuses</option>
                  {STATUS_FILTERS.filter((value) => value !== "all").map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mw-admin-select">
                <span className="sr-only">Filter by city</span>
                <select
                  value={leadCity}
                  onChange={(event) => setLeadCity(event.target.value)}
                  aria-label="Filter leads by city"
                  data-testid="crm-lead-filter-city"
                >
                  <option value="all">All cities</option>
                  {CITY_NAMES.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </label>
              {leadFilterCount > 0 ? (
                <button
                  type="button"
                  className="mw-admin-ghost is-subtle"
                  onClick={resetLeadFilters}
                  data-testid="crm-lead-filter-reset"
                >
                  <RotateCcw size={14} /> Reset
                </button>
              ) : null}
            </div>
          </div>

          <div className="mw-crm-dates" aria-label="Lead date range">
            <label>
              <span>From</span>
              <div className="mw-admin-date">
                <CalendarDays size={14} />
                <input
                  type="date"
                  value={leadFrom}
                  onChange={(event) => setLeadFrom(event.target.value)}
                  data-testid="crm-lead-date-from"
                />
              </div>
            </label>
            <label>
              <span>To</span>
              <div className="mw-admin-date">
                <CalendarDays size={14} />
                <input
                  type="date"
                  value={leadTo}
                  onChange={(event) => setLeadTo(event.target.value)}
                  data-testid="crm-lead-date-to"
                />
              </div>
            </label>
            <span className="mw-crm-quickstat">
              <strong>{filteredLeads.filter((item) => isOpenStatus(item.status)).length}</strong>{" "}
              open leads
            </span>
          </div>

          {filteredLeads.length === 0 ? (
            <p className="mw-admin-empty" data-testid="crm-leads-empty">
              {permitted.length === 0
                ? "No customer lead has been captured yet."
                : "No lead matches these filters. Try a different source, priority, status or date."}
            </p>
          ) : (
            <div className="mw-admin-tablewrap">
              <table className="mw-admin-table" data-testid="crm-leads-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Mobile</th>
                    <th scope="col">City</th>
                    <th scope="col">Vehicle / Category</th>
                    <th scope="col">Source</th>
                    <th scope="col">Priority</th>
                    <th scope="col">Status</th>
                    <th scope="col">Date</th>
                    <th scope="col">Tracking ID</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeads.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedLeadId(item.id)}
                      data-testid={`crm-lead-row-${item.id}`}
                    >
                      <td data-label="Name">
                        <strong>{item.customerName}</strong>
                        <div className="is-muted">{item.id}</div>
                      </td>
                      <td data-label="Mobile">
                        <a
                          href={`tel:${item.mobile}`}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {item.mobile}
                        </a>
                      </td>
                      <td data-label="City" data-testid={`crm-lead-city-${item.id}`}>
                        {item.city || "—"}
                      </td>
                      <td data-label="Vehicle / Category">{leadVehicleLabel(item)}</td>
                      <td data-label="Source">
                        <span className="mw-admin-type">{leadSourceOf(item)}</span>
                      </td>
                      <td data-label="Priority">
                        <span
                          className={`mw-admin-priority is-${item.priority.toLowerCase()}`}
                        >
                          {item.priority}
                        </span>
                      </td>
                      <td data-label="Status">
                        <span
                          className={`mw-dealer-chip ${
                            STATUS_CHIP_CASE[item.status] ?? "is-closed"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td data-label="Date">{shortDate(item.createdAt)}</td>
                      <td data-label="Tracking ID">
                        <strong className="mw-admin-caseid">{leadTrackingId(item)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="mw-admin-panel" data-testid="crm-requests-panel">
          <div className="mw-admin-panel-head">
            <div>
              <h2>
                <Inbox size={15} /> Partner &amp; Business Requests
              </h2>
              <p>
                Workshop onboarding, franchise, dealer, partner, ad, spin and story requests in one
                queue. Click a row to view details and approve or reject it.
              </p>
            </div>
            <span className="mw-admin-chip">
              {filteredRequests.length} of {requests.length}
            </span>
          </div>

          <div className="mw-crm-source-tabs" role="tablist" aria-label="Request type">
            <button
              type="button"
              role="tab"
              aria-selected={requestType === "All"}
              className={`mw-crm-source-tab${requestType === "All" ? " is-active" : ""}`}
              onClick={() => setRequestType("All")}
              data-testid="crm-request-type-all"
            >
              All <em>{requests.length}</em>
            </button>
            {requestTypes.map((type) => (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={requestType === type}
                className={`mw-crm-source-tab${requestType === type ? " is-active" : ""}`}
                onClick={() => setRequestType(type)}
                data-testid={`crm-request-type-${type.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {type}
                <em>{requests.filter((row) => row.type === type).length}</em>
              </button>
            ))}
          </div>

          <div className="mw-admin-toolbar mw-crm-toolbar" aria-label="Request filters">
            <div className="mw-admin-search">
              <Search size={16} />
              <input
                type="search"
                value={requestQuery}
                onChange={(event) => setRequestQuery(event.target.value)}
                placeholder="Search name or mobile…"
                aria-label="Search requests"
                data-testid="crm-request-search"
              />
            </div>
            <div className="mw-admin-quickfilters">
              <label className="mw-admin-select">
                <span className="sr-only">Filter by request status</span>
                <select
                  value={requestStatus}
                  onChange={(event) =>
                    setRequestStatus(event.target.value as RequestStatus | "all")
                  }
                  data-testid="crm-request-filter-status"
                >
                  <option value="all">All statuses</option>
                  {REQUEST_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>
              {requestFilterCount > 0 ? (
                <button
                  type="button"
                  className="mw-admin-ghost is-subtle"
                  onClick={resetRequestFilters}
                  data-testid="crm-request-filter-reset"
                >
                  <RotateCcw size={14} /> Reset
                </button>
              ) : null}
            </div>
          </div>

          <div className="mw-crm-dates" aria-label="Request date range">
            <label>
              <span>From</span>
              <div className="mw-admin-date">
                <CalendarDays size={14} />
                <input
                  type="date"
                  value={requestFrom}
                  onChange={(event) => setRequestFrom(event.target.value)}
                  data-testid="crm-request-date-from"
                />
              </div>
            </label>
            <label>
              <span>To</span>
              <div className="mw-admin-date">
                <CalendarDays size={14} />
                <input
                  type="date"
                  value={requestTo}
                  onChange={(event) => setRequestTo(event.target.value)}
                  data-testid="crm-request-date-to"
                />
              </div>
            </label>
            <span className="mw-crm-quickstat">
              <strong>{requests.filter((row) => row.status === "Pending").length}</strong> pending
              requests
            </span>
          </div>

          {filteredRequests.length === 0 ? (
            <p className="mw-admin-empty" data-testid="crm-requests-empty">
              {requests.length === 0
                ? "No business request has arrived yet."
                : "No request matches these filters."}
            </p>
          ) : (
            <div className="mw-admin-tablewrap">
              <table className="mw-admin-table" data-testid="crm-requests-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Mobile</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status</th>
                    <th scope="col">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRequests.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedRequestId(row.id)}
                      data-testid={`crm-request-row-${row.id}`}
                    >
                      <td data-label="Name">
                        <strong>{row.name}</strong>
                        <div className="is-muted">{row.sourceId}</div>
                      </td>
                      <td data-label="Mobile">{row.mobile || "—"}</td>
                      <td data-label="Type">
                        <span className="mw-admin-type">{row.type}</span>
                      </td>
                      <td data-label="Status">
                        <span className={`mw-dealer-chip ${STATUS_CHIP[row.status]}`}>
                          {row.status}
                        </span>
                      </td>
                      <td data-label="Date">{shortDate(row.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {selectedLead ? (
        <LeadDrawer
          key={selectedLead.id}
          item={selectedLead}
          employees={data.employees}
          actor={actor}
          onClose={() => setSelectedLeadId(null)}
        />
      ) : null}

      {selectedRequest ? (
        <RequestDrawer
          key={selectedRequest.id}
          request={selectedRequest}
          actor={actor}
          mayDecide={mayDecide}
          onClose={() => setSelectedRequestId(null)}
          onChanged={bump}
        />
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- lead drawer */

function LeadDrawer({
  item,
  employees,
  actor,
  onClose,
}: {
  item: CrmCase;
  employees: AdminEmployee[];
  actor: Actor;
  onClose: () => void;
}) {
  const [priority, setPriority] = useState<CasePriority>(item.priority);
  const [status, setStatus] = useState<CaseStatus>(item.status);
  const [assignee, setAssignee] = useState(item.assignedTo ?? "");
  const [note, setNote] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const mayEdit = canEditCase(actor, item);
  const mayAssign = canAssignCase(actor, item);
  const canTakeWork = assignableEmployees(actor, employees, item.type);

  const say = (message: string) => {
    setFlash(message);
    setError(null);
    window.setTimeout(() => setFlash(null), 2600);
  };

  const savePriority = () => {
    const result = setCasePriority(item.id, priority, actor);
    if (!result.ok) return setError(result.error ?? "Could not update the priority.");
    say(`Priority saved as ${priority}.`);
  };

  const saveStatus = () => {
    const result = updateCaseStatus(item.id, status, actor);
    if (!result.ok) return setError(result.error ?? "Could not update the status.");
    say(`Status saved as ${status}.`);
  };

  const saveAssignee = () => {
    const result = assignCase(item.id, assignee || null, actor);
    if (!result.ok) return setError(result.error ?? "Could not update the assignee.");
    say(assignee ? "Lead assigned." : "Lead moved back to the unassigned queue.");
  };

  const saveNote = () => {
    const result = addCaseNote(item.id, note, actor);
    if (!result.ok) return setError(result.error ?? "Could not save that note.");
    setNote("");
    say("Note saved to the lead.");
  };

  return (
    <div className="mw-admin-drawer-root" data-testid="crm-lead-drawer">
      <button
        type="button"
        className="mw-admin-drawer-backdrop"
        onClick={onClose}
        aria-label="Close lead details"
        tabIndex={-1}
      />
      <aside
        className="mw-admin-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="crm-lead-title"
      >
        <header className="mw-admin-drawer-head">
          <div>
            <span className="mw-admin-type">{leadSourceOf(item)}</span>
            <h2 id="crm-lead-title">{item.customerName}</h2>
            <p>
              {item.id} · {relativeTime(item.createdAt)}
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            className="mw-admin-drawer-close"
            onClick={onClose}
            aria-label="Close lead details"
            data-testid="crm-lead-close"
          >
            <X size={18} />
          </button>
        </header>

        <div className="mw-admin-drawer-body">
          <div className="mw-admin-factgrid">
            <div>
              <span>Lead</span>
              <strong>{item.customerName}</strong>
            </div>
            <div>
              <span>Mobile</span>
              <strong>
                <a href={`tel:${item.mobile}`}>
                  <Phone size={13} /> {item.mobile}
                </a>
              </strong>
            </div>
            <div>
              <span>Case ID</span>
              <strong>{item.id}</strong>
            </div>
            <div>
              <span>Tracking ID</span>
              <strong>{leadTrackingId(item)}</strong>
            </div>
            <div>
              <span>Source</span>
              <strong>{item.source}</strong>
            </div>
            <div>
              <span>Type</span>
              <strong>{item.type}</strong>
            </div>
            <div>
              <span>Priority</span>
              <strong>
                <span className={`mw-admin-priority ${PRIORITY_CHIP[item.priority] ?? ""}`}>
                  {item.priority}
                </span>
              </strong>
            </div>
            <div>
              <span>Status</span>
              <strong>{item.status}</strong>
            </div>
            <div>
              <span>Created</span>
              <strong>{shortDate(item.createdAt)}</strong>
            </div>
            <div>
              <span>Assigned to</span>
              <strong>{employeeName(employees, item.assignedTo) ?? "Unassigned"}</strong>
            </div>
            <div className="is-wide">
              <span>Vehicle / category</span>
              <strong>{leadVehicleLabel(item)}</strong>
            </div>
            <div className="is-wide">
              <span>Summary</span>
              <strong className="is-body">{item.summary}</strong>
            </div>
          </div>

          {flash ? (
            <p className="mw-admin-flash" role="status" data-testid="crm-lead-flash">
              <Check size={14} /> {flash}
            </p>
          ) : null}
          {error ? (
            <p className="mw-admin-error" role="alert" data-testid="crm-lead-error">
              {error}
            </p>
          ) : null}
          {!mayEdit ? (
            <p className="mw-admin-readonly" data-testid="crm-lead-readonly">
              <ShieldCheck size={14} /> {ROLE_LABEL[actor.role]} access — you can read this lead
              but not change it.
            </p>
          ) : null}

          <section className="mw-admin-drawersection">
            <h3>Manual priority</h3>
            <div className="mw-admin-inline">
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value as CasePriority)}
                aria-label="Lead priority"
                disabled={!mayEdit}
                data-testid="crm-lead-priority"
              >
                {CASE_PRIORITIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mw-admin-primary"
                onClick={savePriority}
                disabled={!mayEdit || priority === item.priority}
                data-testid="crm-lead-save-priority"
              >
                Save priority
              </button>
            </div>
          </section>

          <section className="mw-admin-drawersection">
            <h3>Status change</h3>
            <div className="mw-admin-inline">
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as CaseStatus)}
                aria-label="Lead status"
                disabled={!mayEdit}
                data-testid="crm-lead-status"
              >
                {CASE_STATUSES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mw-admin-primary"
                onClick={saveStatus}
                disabled={!mayEdit || status === item.status}
                data-testid="crm-lead-save-status"
              >
                Save status
              </button>
            </div>
          </section>

          <section className="mw-admin-drawersection">
            <h3>
              <UserPlus size={15} /> Assign to employee
            </h3>
            {mayAssign ? (
              <>
                <div className="mw-admin-inline">
                  <select
                    value={assignee}
                    onChange={(event) => setAssignee(event.target.value)}
                    aria-label="Assigned employee"
                    data-testid="crm-lead-assignee"
                  >
                    <option value="">Unassigned</option>
                    {canTakeWork.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name} — {employee.id} · {employee.department}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="mw-admin-primary"
                    onClick={saveAssignee}
                    disabled={(item.assignedTo ?? "") === assignee}
                    data-testid="crm-lead-save-assignee"
                  >
                    Assign
                  </button>
                </div>
                <p className="mw-admin-hint">
                  Only {item.type} desk employees can take this lead.
                </p>
              </>
            ) : (
              <p className="mw-admin-hint">
                <ShieldCheck size={13} /> Your role cannot reassign work.
              </p>
            )}
          </section>

          <section className="mw-admin-drawersection">
            <h3>
              <MessageSquarePlus size={15} /> Notes
            </h3>
            <ul className="mw-admin-notes" data-testid="crm-lead-notes">
              {item.notes.length === 0 ? (
                <li className="is-empty">
                  No notes yet. Notes are internal — the customer never sees them.
                </li>
              ) : (
                item.notes.map((entry) => (
                  <li key={entry.id}>
                    <p>{entry.text}</p>
                    <small>
                      {entry.by} · {relativeTime(entry.at)}
                    </small>
                  </li>
                ))
              )}
            </ul>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              placeholder={mayEdit ? "Add context for the team…" : "Your role cannot add notes."}
              aria-label="New note"
              disabled={!mayEdit}
              data-testid="crm-lead-note-input"
            />
            <button
              type="button"
              className="mw-admin-secondary"
              onClick={saveNote}
              disabled={!mayEdit || note.trim().length < 2}
              data-testid="crm-lead-save-note"
            >
              <MessageSquarePlus size={15} /> Add note
            </button>
          </section>
        </div>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------ request drawer */

function RequestDrawer({
  request,
  actor,
  mayDecide,
  onClose,
  onChanged,
}: {
  request: UnifiedRequest;
  actor: Actor;
  mayDecide: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [reason, setReason] = useState(request.reason);
  const [busy, setBusy] = useState<"approved" | "rejected" | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const decide = async (decision: "approved" | "rejected") => {
    setBusy(decision);
    setError(null);
    const result = await decideRequest(request, decision, actor, reason);
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? "Could not save this decision.");
      return;
    }
    setFlash(
      decision === "approved" ? `${request.name} approved.` : `${request.name} rejected.`,
    );
    onChanged();
  };

  return (
    <div className="mw-admin-drawer-root" data-testid="crm-request-drawer">
      <button
        type="button"
        className="mw-admin-drawer-backdrop"
        onClick={onClose}
        aria-label="Close request details"
        tabIndex={-1}
      />
      <aside
        className="mw-admin-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="crm-request-title"
      >
        <header className="mw-admin-drawer-head">
          <div>
            <span className="mw-admin-type">{request.type}</span>
            <h2 id="crm-request-title">{request.name}</h2>
            <p>
              {request.sourceId} · {relativeTime(request.createdAt)}
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            className="mw-admin-drawer-close"
            onClick={onClose}
            aria-label="Close request details"
            data-testid="crm-request-close"
          >
            <X size={18} />
          </button>
        </header>

        <div className="mw-admin-drawer-body">
          <div className="mw-crm-request-status">
            <span className={`mw-dealer-chip ${STATUS_CHIP[request.status]}`}>
              {request.status}
            </span>
            <span className="mw-admin-hint">{request.type}</span>
          </div>

          {request.videoUrl ? (
            <div className="mw-crm-request-media" data-testid="crm-request-video">
              {videoThumbnailUrl(request.videoUrl) ? (
                <a
                  href={request.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mw-crm-request-thumb"
                >
                  <img src={videoThumbnailUrl(request.videoUrl) ?? ""} alt="Exchange walkaround video thumbnail" />
                </a>
              ) : (
                <div className="mw-crm-request-thumb is-video">
                  <video src={request.videoUrl} muted playsInline preload="metadata" controls />
                </div>
              )}
              <div className="mw-crm-request-media-meta">
                <span>Video Walkaround · {videoSourceLabel(request.videoUrl)}</span>
                <a href={request.videoUrl} target="_blank" rel="noopener noreferrer">
                  Open video
                </a>
              </div>
            </div>
          ) : null}

          {request.photoUrls && request.photoUrls.length > 0 ? (
            <div className="mw-crm-request-photos" data-testid="crm-request-photos">
              {request.photoUrls.slice(0, 6).map((url, index) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                  <img src={url} alt={`Old vehicle photo ${index + 1}`} loading="lazy" />
                </a>
              ))}
            </div>
          ) : null}

          <div className="mw-admin-factgrid">
            {request.details.map((detail, index) => (
              <div
                key={`${detail.label}:${index}`}
                className={detail.value.length > 40 ? "is-wide" : ""}
              >
                <span>{detail.label}</span>
                <strong className={detail.value.length > 40 ? "is-body" : ""}>
                  {detail.value}
                </strong>
              </div>
            ))}
          </div>

          {flash ? (
            <p className="mw-admin-flash" role="status" data-testid="crm-request-flash">
              <Check size={14} /> {flash}
            </p>
          ) : null}
          {error ? (
            <p className="mw-admin-error" role="alert" data-testid="crm-request-error">
              {error}
            </p>
          ) : null}

          {mayDecide ? (
            <section className="mw-admin-drawersection">
              <h3>Decision</h3>
              <label className="mw-dealer-field">
                <span>Reject reason (optional)</span>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Add a short note for the team."
                  data-testid="crm-request-reason"
                />
              </label>
              <div className="mw-dealer-actions">
                <button
                  type="button"
                  className="mw-dealer-btn is-primary"
                  disabled={busy !== null}
                  onClick={() => void decide("approved")}
                  data-testid="crm-request-approve"
                >
                  <BadgeCheck size={14} /> {busy === "approved" ? "Saving…" : "Approve"}
                </button>
                <button
                  type="button"
                  className="mw-dealer-btn is-danger"
                  disabled={busy !== null}
                  onClick={() => void decide("rejected")}
                  data-testid="crm-request-reject"
                >
                  <Ban size={14} /> {busy === "rejected" ? "Saving…" : "Reject"}
                </button>
              </div>
            </section>
          ) : (
            <p className="mw-admin-readonly">
              <ShieldCheck size={14} /> {ROLE_LABEL[actor.role]} access — you can view this request
              but not approve or reject it.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
