import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  BadgeCheck,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";

import { useAdminSession } from "@/lib/admin-auth";
import {
  VEHICLE_CATEGORIES,
  listWorkshopProfiles,
  profileTrades,
  profileVehicles,
  setApprovalStatus,
  type ApprovalStatus,
  type WorkshopProfile,
} from "@/lib/workshop-services";
import {
  approveWorkshopRates,
  listWorkshopServices,
  loadWorkshopRates,
  ratesStatusFor,
  rejectWorkshopRates,
} from "@/lib/workshop-rates";

type VerifyStatus = "all" | "pending" | "approved" | "rejected";

type VerifySearch = { status?: VerifyStatus | undefined };

const normalizeVerifyStatus = (value: unknown): VerifyStatus | undefined =>
  value === "pending" || value === "approved" || value === "rejected" || value === "all"
    ? value
    : undefined;

export const Route = createFileRoute("/master-admin/verifications")({
  validateSearch: (search: Record<string, unknown>): VerifySearch => ({
    status: normalizeVerifyStatus(
      typeof search["status"] === "string" ? search["status"].toLowerCase() : undefined,
    ),
  }),
  head: () => ({
    meta: [
      { title: "Workshop Approvals | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: VerificationsRoute,
});

type StatusFilter = "all" | ApprovalStatus;

const CHIP: Record<ApprovalStatus, string> = {
  pending: "is-pending",
  approved: "is-active",
  rejected: "is-rejected",
};

const STATUS_LABEL: Record<ApprovalStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

const money = (value: number): string =>
  value > 0 ? `₹${Math.round(value).toLocaleString("en-IN")}` : "—";

function VerificationsRoute() {
  const { session } = useAdminSession();
  const search = Route.useSearch();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [vehicleFilter, setVehicleFilter] = useState("all");
  const [tradeFilter, setTradeFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(search.status ?? "all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rateReason, setRateReason] = useState("");

  const profiles = useMemo(() => {
    void version;
    return listWorkshopProfiles();
  }, [version]);

  useEffect(() => {
    let alive = true;
    void loadWorkshopRates().then(() => {
      if (alive) setVersion((value) => value + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setRejectReason("");
    setRateReason("");
  }, [selectedId]);

  useEffect(() => {
    if (search.status) setStatusFilter(search.status);
  }, [search.status]);

  const allVehicles = useMemo(() => {
    const set = new Set<string>(VEHICLE_CATEGORIES);
    for (const profile of profiles) {
      for (const vehicle of profileVehicles(profile)) if (vehicle) set.add(vehicle);
    }
    return [...set];
  }, [profiles]);

  const allTrades = useMemo(() => {
    const set = new Set<string>();
    for (const profile of profiles) {
      for (const trade of profileTrades(profile)) set.add(trade);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [profiles]);

  const allCities = useMemo(() => {
    const set = new Set<string>();
    for (const profile of profiles) if (profile.city?.trim()) set.add(profile.city.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [profiles]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return profiles
      .filter((profile) => statusFilter === "all" || profile.approvalStatus === statusFilter)
      .filter((profile) => {
        if (vehicleFilter === "all") return true;
        return profileVehicles(profile).some(
          (vehicle) => vehicle.toLowerCase() === vehicleFilter.toLowerCase(),
        );
      })
      .filter(
        (profile) =>
          tradeFilter === "all" ||
          profileTrades(profile).some((trade) => trade.toLowerCase() === tradeFilter.toLowerCase()),
      )
      .filter(
        (profile) =>
          cityFilter === "all" ||
          profile.city.trim().toLowerCase() === cityFilter.toLowerCase(),
      )
      .filter((profile) => {
        if (!needle) return true;
        return [
          profile.name,
          profile.partnerId,
          profile.city,
          profile.pincode,
          profile.state ?? "",
          profile.addressLine ?? "",
          profile.vehicleCategory ?? "",
          profileVehicles(profile).join(" "),
          profileTrades(profile).join(" "),
          profile.verificationStatus,
          profile.approvalStatus,
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }, [profiles, query, vehicleFilter, tradeFilter, cityFilter, statusFilter]);

  const counts = useMemo(
    () => ({
      pending: profiles.filter((profile) => profile.approvalStatus === "pending").length,
      approved: profiles.filter((profile) => profile.approvalStatus === "approved").length,
      rejected: profiles.filter((profile) => profile.approvalStatus === "rejected").length,
    }),
    [profiles],
  );

  const selected = selectedId
    ? (profiles.find((profile) => profile.partnerId === selectedId) ?? null)
    : null;
  void version;
  const selectedRates = selected ? listWorkshopServices(selected.partnerId) : [];
  const selectedRateServices = selectedRates.filter((row) => row.kind === "service");
  const selectedRateAddOns = selectedRates.filter((row) => row.kind === "addon");
  const selectedRatesStatus = selected ? ratesStatusFor(selected.partnerId) : null;

  if (!session) return null;

  const resetFilters = () => {
    setQuery("");
    setVehicleFilter("all");
    setTradeFilter("all");
    setCityFilter("all");
    setStatusFilter("all");
  };

  const decideRates = (profile: WorkshopProfile, status: "approved" | "rejected") => {
    const result =
      status === "approved"
        ? approveWorkshopRates(profile.partnerId)
        : rejectWorkshopRates(profile.partnerId, rateReason);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(
      status === "approved"
        ? `${profile.name} rates are approved. Customers now see these rates when they book this workshop.`
        : `${profile.name} rates are rejected. The workshop is asked to update its rates.`,
    );
    setRateReason("");
    setVersion((value) => value + 1);
  };

  const decide = (profile: WorkshopProfile, status: ApprovalStatus, reason = "") => {
    const result = setApprovalStatus(profile.partnerId, status, reason);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(
      status === "approved"
        ? `${profile.name} is approved and live. It can now get matching leads.`
        : `${profile.name} is rejected. It will not get leads.`,
    );
    setVersion((value) => value + 1);
  };

  const activeFilterCount =
    (query.trim() ? 1 : 0) +
    (vehicleFilter !== "all" ? 1 : 0) +
    (tradeFilter !== "all" ? 1 : 0) +
    (cityFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0);

  return (
    <div className="mw-admin-dash mw-crm" data-testid="workshop-approvals">
      <section className="mw-admin-bento mw-crm-kpis">
        <article className="mw-admin-kpi is-hero">
          <header>
            <span className="mw-admin-kpi-icon">
              <ShieldCheck size={16} />
            </span>
            <span className="mw-admin-kpi-label">Pending approvals</span>
          </header>
          <strong className="mw-admin-kpi-value" data-testid="workshop-pending-count">
            {counts.pending}
          </strong>
          <footer>
            <span>Waiting for a decision</span>
            <span className="mw-admin-kpi-sub">One queue for KYC and approval.</span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <BadgeCheck size={16} />
            </span>
            <span className="mw-admin-kpi-label">Approved</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.approved}</strong>
          <footer>
            <span className="mw-admin-kpi-sub">Live and eligible for leads.</span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <X size={16} />
            </span>
            <span className="mw-admin-kpi-label">Rejected</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.rejected}</strong>
          <footer>
            <span className="mw-admin-kpi-sub">Not shown to customers.</span>
          </footer>
        </article>
      </section>

      {flash ? (
        <p className="mw-admin-flash" role="status" data-testid="verify-flash">
          <BadgeCheck size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-admin-error" role="alert" data-testid="verify-error">
          {error}
        </p>
      ) : null}

      <section className="mw-admin-panel">
        <div className="mw-admin-panel-head">
          <div>
            <h2>
              <ShieldCheck size={15} /> Workshop Approvals
            </h2>
            <p>
              Every workshop onboarding profile is checked here. Approve a workshop to make it
              live. Reject it with an optional reason to stop leads.
            </p>
          </div>
        </div>

        <div className="mw-admin-toolbar mw-crm-toolbar" aria-label="Workshop approval filters">
          <div className="mw-admin-search">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, ID, city or pincode…"
              aria-label="Search workshops"
              data-testid="workshop-search"
            />
          </div>
          <div className="mw-admin-quickfilters">
            <label className="mw-admin-select">
              <span className="sr-only">Filter by vehicle category</span>
              <select
                value={vehicleFilter}
                onChange={(event) => setVehicleFilter(event.target.value)}
                data-testid="workshop-filter-vehicle"
              >
                <option value="all">All vehicle categories</option>
                {allVehicles.map((vehicle) => (
                  <option key={vehicle} value={vehicle}>
                    {vehicle}
                  </option>
                ))}
              </select>
            </label>
            <label className="mw-admin-select">
              <span className="sr-only">Filter by trade</span>
              <select
                value={tradeFilter}
                onChange={(event) => setTradeFilter(event.target.value)}
                data-testid="workshop-filter-trade"
              >
                <option value="all">All trades</option>
                {allTrades.map((trade) => (
                  <option key={trade} value={trade}>
                    {trade}
                  </option>
                ))}
              </select>
            </label>
            <label className="mw-admin-select">
              <span className="sr-only">Filter by city</span>
              <select
                value={cityFilter}
                onChange={(event) => setCityFilter(event.target.value)}
                aria-label="Filter workshops by city"
                data-testid="workshop-filter-city"
              >
                <option value="all">All cities</option>
                {allCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </label>
            <label className="mw-admin-select">
              <span className="sr-only">Filter by status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                data-testid="workshop-filter-status"
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                className="mw-admin-ghost is-subtle"
                onClick={resetFilters}
                data-testid="workshop-filter-reset"
              >
                <RotateCcw size={14} /> Reset
              </button>
            ) : null}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="mw-admin-empty" data-testid="verify-empty">
            {profiles.length === 0
              ? "No workshop profile has been submitted yet."
              : "No workshop matches these filters."}
          </p>
        ) : (
          <div className="mw-admin-tablewrap">
            <table className="mw-admin-table" data-testid="workshop-approval-table">
              <thead>
                <tr>
                  <th scope="col">Workshop</th>
                  <th scope="col">Vehicle</th>
                  <th scope="col">Trades</th>
                  <th scope="col">Level</th>
                  <th scope="col">Area / Parking</th>
                  <th scope="col">City</th>
                  <th scope="col">Pincode</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((profile) => {
                  const trades = profileTrades(profile);
                  const vehicles = profileVehicles(profile);
                  return (
                    <tr
                      key={profile.partnerId}
                      onClick={() => setSelectedId(profile.partnerId)}
                      data-testid={`workshop-approval-row-${profile.partnerId}`}
                    >
                      <td data-label="Workshop">
                        <strong>{profile.name}</strong>
                        <div className="is-muted">{profile.partnerId}</div>
                      </td>
                      <td data-label="Vehicle">
                        {profile.vehicleCategory ?? (vehicles.join(", ") || "—")}
                      </td>
                      <td data-label="Trades">{trades.join(", ") || "—"}</td>
                      <td data-label="Level">Level {profile.level}</td>
                      <td data-label="Area / Parking">
                        {profile.areaSqft} sqft / {profile.parkingCapacity}
                      </td>
                      <td data-label="City" data-testid={`workshop-city-${profile.partnerId}`}>
                        {profile.city || "—"}
                      </td>
                      <td data-label="Pincode" data-testid={`workshop-pincode-${profile.partnerId}`}>
                        {profile.pincode || "—"}
                      </td>
                      <td data-label="Status">
                        <span
                          className={`mw-dealer-chip ${CHIP[profile.approvalStatus]}`}
                          data-testid={`workshop-status-${profile.partnerId}`}
                        >
                          {STATUS_LABEL[profile.approvalStatus]}
                        </span>
                      </td>
                      <td data-label="Actions">
                        <div className="mw-dealer-actions">
                          {profile.approvalStatus !== "approved" ? (
                            <button
                              type="button"
                              className="mw-dealer-btn is-small is-primary"
                              onClick={(event) => {
                                event.stopPropagation();
                                decide(profile, "approved");
                              }}
                              data-testid={`workshop-approve-${profile.partnerId}`}
                            >
                              Approve
                            </button>
                          ) : null}
                          {profile.approvalStatus !== "rejected" ? (
                            <button
                              type="button"
                              className="mw-dealer-btn is-small is-danger"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedId(profile.partnerId);
                              }}
                              data-testid={`workshop-reject-${profile.partnerId}`}
                            >
                              Reject
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedId(profile.partnerId);
                            }}
                            data-testid={`workshop-kyc-${profile.partnerId}`}
                          >
                            KYC
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mw-admin-hint" data-testid="workshop-result-count">
          Showing {filtered.length} of {profiles.length} workshops.
        </p>
      </section>

      {selected ? (
        <div className="mw-admin-drawer-root" data-testid="workshop-kyc-drawer">
          <button
            type="button"
            className="mw-admin-drawer-backdrop"
            onClick={() => setSelectedId(null)}
            aria-label="Close workshop KYC details"
            tabIndex={-1}
          />
          <aside
            className="mw-admin-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="workshop-kyc-title"
          >
            <header className="mw-admin-drawer-head">
              <div>
                <span className={`mw-dealer-chip ${CHIP[selected.approvalStatus]}`}>
                  {STATUS_LABEL[selected.approvalStatus]}
                </span>
                <h2 id="workshop-kyc-title">{selected.name}</h2>
                <p>{selected.partnerId}</p>
              </div>
              <button
                type="button"
                className="mw-admin-drawer-close"
                onClick={() => setSelectedId(null)}
                aria-label="Close workshop KYC details"
                data-testid="workshop-kyc-close"
              >
                <X size={18} />
              </button>
            </header>
            <div className="mw-admin-drawer-body">
              <div className="mw-admin-factgrid">
                <div>
                  <span>Partner ID</span>
                  <strong>{selected.partnerId}</strong>
                </div>
                <div>
                  <span>Status</span>
                  <strong>{STATUS_LABEL[selected.approvalStatus]}</strong>
                </div>
                <div>
                  <span>Vehicle category</span>
                  <strong>
                    {selected.vehicleCategory ?? (profileVehicles(selected).join(", ") || "—")}
                  </strong>
                </div>
                <div>
                  <span>Workshop level</span>
                  <strong>Level {selected.level}</strong>
                </div>
                <div className="is-wide">
                  <span>Trades</span>
                  <strong>{profileTrades(selected).join(", ") || "—"}</strong>
                </div>
                <div>
                  <span>Area</span>
                  <strong>{selected.areaSqft} sqft</strong>
                </div>
                <div>
                  <span>Parking</span>
                  <strong>{selected.parkingCapacity}</strong>
                </div>
                <div className="is-wide">
                  <span>Rate card</span>
                  <strong>
                    {profileTrades(selected)
                      .map((trade) => `${trade}: ${money(selected.rateCard?.[trade] ?? 0)}`)
                      .join(" · ") || "—"}
                  </strong>
                </div>
                <div className="is-wide">
                  <span>
                    <MapPin size={12} /> Address
                  </span>
                  <strong>
                    {[selected.addressLine, selected.landmark, selected.state]
                      .filter(Boolean)
                      .join(", ") || "—"}
                  </strong>
                </div>
                <div>
                  <span>City</span>
                  <strong>{selected.city || "—"}</strong>
                </div>
                <div>
                  <span>Pincode</span>
                  <strong>{selected.pincode || "—"}</strong>
                </div>
                <div className="is-wide">
                  <span>
                    <Wrench size={12} /> Service types
                  </span>
                  <strong>{selected.serviceTypes.join(", ") || "—"}</strong>
                </div>
                {selected.rejectionReason ? (
                  <div className="is-wide">
                    <span>Reject reason</span>
                    <strong className="is-body">{selected.rejectionReason}</strong>
                  </div>
                ) : null}
              </div>

              <section className="mw-admin-drawersection" data-testid="workshop-rates-section">
                <h3>
                  <Wrench size={13} /> Services &amp; rates
                  {selectedRatesStatus && selectedRatesStatus.status !== "none" ? (
                    <span
                      className={`mw-dealer-chip ${
                        selectedRatesStatus.status === "approved"
                          ? "is-active"
                          : selectedRatesStatus.status === "rejected"
                            ? "is-rejected"
                            : "is-pending"
                      }`}
                      data-testid="workshop-rates-status"
                    >
                      {selectedRatesStatus.status === "approved"
                        ? "Approved"
                        : selectedRatesStatus.status === "rejected"
                          ? "Rejected"
                          : "Pending"}
                    </span>
                  ) : null}
                </h3>
                {selectedRates.length === 0 ? (
                  <p className="mw-admin-empty" data-testid="workshop-rates-empty">
                    This workshop has not added any services or rates yet.
                  </p>
                ) : (
                  <>
                    {selectedRateServices.length > 0 ? (
                      <div className="mw-admin-tablewrap">
                        <table className="mw-admin-table" data-testid="workshop-rates-table">
                          <thead>
                            <tr>
                              <th scope="col">Service</th>
                              <th scope="col">Trade</th>
                              <th scope="col">Rate</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedRateServices.map((row) => (
                              <tr key={row.id}>
                                <td>{row.serviceName}</td>
                                <td>{row.trade || "—"}</td>
                                <td className="is-num">
                                  {row.rate > 0 ? money(row.rate) : "Rate on request"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {selectedRateAddOns.length > 0 ? (
                      <p className="mw-admin-hint" data-testid="workshop-rates-addons">
                        Add-ons:{" "}
                        {selectedRateAddOns
                          .map(
                            (row) =>
                              `${row.addOnName}${row.addOnPrice > 0 ? ` (${money(row.addOnPrice)})` : ""}`,
                          )
                          .join(", ")}
                      </p>
                    ) : null}
                    {selectedRatesStatus?.status === "rejected" &&
                    selectedRatesStatus.rejectionReason ? (
                      <p className="mw-admin-hint" data-testid="workshop-rates-rejection-reason">
                        Reject reason: {selectedRatesStatus.rejectionReason}
                      </p>
                    ) : null}
                    <label className="mw-dealer-field">
                      <span>Rate reject reason (needed to reject)</span>
                      <textarea
                        rows={2}
                        value={rateReason}
                        onChange={(event) => setRateReason(event.target.value)}
                        placeholder="For example: Denting rate is too high. Lower it and resubmit."
                        data-testid="workshop-rates-reason"
                      />
                    </label>
                    <div className="mw-dealer-actions">
                      {selectedRatesStatus?.status !== "approved" ? (
                        <button
                          type="button"
                          className="mw-dealer-btn is-primary is-small"
                          onClick={() => decideRates(selected, "approved")}
                          data-testid="workshop-rates-approve"
                        >
                          <BadgeCheck size={13} /> Approve rates
                        </button>
                      ) : null}
                      {selectedRatesStatus?.status !== "rejected" ? (
                        <button
                          type="button"
                          className="mw-dealer-btn is-danger is-small"
                          onClick={() => decideRates(selected, "rejected")}
                          data-testid="workshop-rates-reject"
                        >
                          <X size={13} /> Reject rates
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </section>

              <section className="mw-admin-drawersection">
                <h3>Decision</h3>
                {selected.approvalStatus !== "rejected" ? (
                  <label className="mw-dealer-field">
                    <span>Reject reason (optional)</span>
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                      placeholder="For example: shop address proof is not clear."
                      data-testid="workshop-reject-reason"
                    />
                  </label>
                ) : null}
                <div className="mw-dealer-actions">
                  {selected.approvalStatus !== "approved" ? (
                    <button
                      type="button"
                      className="mw-dealer-btn is-primary"
                      onClick={() => decide(selected, "approved")}
                      data-testid={`workshop-drawer-approve-${selected.partnerId}`}
                    >
                      Approve
                    </button>
                  ) : null}
                  {selected.approvalStatus !== "rejected" ? (
                    <button
                      type="button"
                      className="mw-dealer-btn is-danger"
                      onClick={() => decide(selected, "rejected", rejectReason)}
                      data-testid={`workshop-drawer-reject-${selected.partnerId}`}
                    >
                      Reject
                    </button>
                  ) : null}
                </div>
              </section>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
