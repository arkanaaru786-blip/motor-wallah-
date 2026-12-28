import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  BadgeCheck,
  Ban,
  Building2,
  CheckCircle2,
  KeyRound,
  MapPin,
  PlusCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  Store,
  Wrench,
} from "lucide-react";

import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, can } from "@/lib/admin-rbac";
import {
  DEALER_CATEGORIES,
  dealerCategoryLabel,
  type DealerCategoryId,
} from "@/lib/dealer-categories";
import {
  createDealer,
  ensureDealers,
  listDealers,
  nextDealerId,
  rotateDealerPassword,
  setDealerStatus,
  subscribeToDealers,
  type Dealer,
  type DealerStatus,
} from "@/lib/dealers";
import { shortDate } from "@/lib/dealer-format";
import {
  createPartner,
  getPartnerType,
  listPartners,
  loadPartners,
  nextPartnerId,
  rotatePartnerPassword,
  setPartnerStatus,
  subscribeToPartners,
  PARTNER_TYPES,
  type Partner,
  type PartnerType,
} from "@/lib/partners";
import { dealerLoginId } from "@/lib/partner-ids";
import { getPartnerDetails, savePartnerDetails } from "@/lib/partner-details";
import {
  VEHICLE_CATEGORIES,
  canonicalVehicle,
  levelFromCapacity,
  listWorkshopProfiles,
  saveWorkshopProfile,
  serviceTypesForTrades,
  tradesForVehicle,
} from "@/lib/workshop-services";
import { confirmLoginOtp, requestLoginOtp } from "@/lib/otp-client";
import {
  saveWorkshopRates,
  type RateAddOnInput,
  type RateServiceInput,
} from "@/lib/workshop-rates";
import { ServiceRatesEditor } from "@/components/partner/ServiceRatesEditor";
import { IssuedCredentials } from "@/components/admin/IssuedCredentials";
import { PartnerPerformanceDrawer } from "@/components/admin/PartnerPerformanceDrawer";

type AccountType = "dealer" | PartnerType;
type TypeFilter = AccountType | "all";
type StatusFilter = DealerStatus | "all";

type AccountRow = {
  key: string;
  kind: "dealer" | "partner";
  type: AccountType;
  id: string;
  business: string;
  name: string;
  owner: string;
  mobile: string;
  email: string;
  city: string;
  detail: string;
  contact: string;
  status: DealerStatus;
  lastLoginAt: string | null;
  loginPath: string;
  /** What the partner types at sign-in, e.g. MW-DLR-1001 or MW-WRK-2001. */
  loginId: string;
  vehicleCategory: string;
  trades: string[];
  areaSqft: number;
  parkingCapacity: number;
  addressLine: string;
  pincode: string;
  state: string;
};

type IssuedCredential = {
  kind: AccountType;
  name: string;
  id: string;
  password: string;
  mobile: string;
};

const TYPE_LABEL: Record<AccountType, string> = {
  dealer: "Dealer",
  workshop: "Workshop",
  parts: "Auto Parts",
  decor: "Decor",
};

const TYPE_OPTIONS: { id: AccountType; label: string }[] = [
  { id: "dealer", label: "Dealer (vehicle sales)" },
  ...PARTNER_TYPES.map((type) => ({ id: type.id as AccountType, label: type.label })),
];

const TYPE_TABS: { id: TypeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "dealer", label: "Dealers" },
  { id: "workshop", label: "Workshops" },
  { id: "parts", label: "Parts Shops" },
  { id: "decor", label: "Decor Studios" },
];

const CHIP: Record<DealerStatus, string> = {
  Active: "is-active",
  Pending: "is-pending",
  Disabled: "is-rejected",
};

type FormState = {
  type: AccountType;
  name: string;
  ownerName: string;
  business: string;
  email: string;
  mobile: string;
  city: string;
  category: DealerCategoryId;
  password: string;
  vehicleCategory: string;
  trades: string[];
  areaSqft: string;
  parkingCapacity: string;
  rateCard: Record<string, string>;
  services: RateServiceInput[];
  addOns: RateAddOnInput[];
  addressLine: string;
  pincode: string;
  state: string;
};

const EMPTY_FORM: FormState = {
  type: "dealer",
  name: "",
  ownerName: "",
  business: "",
  email: "",
  mobile: "",
  city: "",
  category: "cars",
  password: "",
  vehicleCategory: "",
  trades: [],
  areaSqft: "",
  parkingCapacity: "",
  rateCard: {},
  services: [],
  addOns: [],
  addressLine: "",
  pincode: "",
  state: "",
};

const digitsOf = (value: string) => value.replace(/\D+/g, "");
const isMobile = (value: string) => /^[6-9]\d{9}$/.test(digitsOf(value).slice(-10));

/**
 * Admin control over every partner account — dealers plus the workshop, auto
 * parts and decor portals, now on one page with type tabs. Creating an account
 * still uses the original registries and ID prefixes; the extra Add Partner
 * details are stored beside them so old records keep working.
 */
export function PartnerDirectory({
  session,
  initialFilter = "all",
  initialQuery = "",
  initialStatus = "all",
  initialPartnerId = "",
}: {
  session: AdminSession;
  initialFilter?: TypeFilter;
  initialQuery?: string;
  initialStatus?: StatusFilter;
  initialPartnerId?: string;
}) {
  const actor = actorFromSession(session);
  const mayManage = can(actor, "employee.manage");

  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [filter, setFilter] = useState<TypeFilter>(initialFilter);
  const [query, setQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialStatus);
  const [cityFilter, setCityFilter] = useState("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const openedInitialPartner = useRef(false);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedCredential | null>(null);

  /* Optional mobile OTP check for the Add Partner form. */
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMessage, setOtpMessage] = useState<string | null>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setStatusFilter(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    void ensureDealers().then(() => setDealers(listDealers()));
    void loadPartners().then(() => setPartners(listPartners()));
    const offDealers = subscribeToDealers(() => setDealers(listDealers()));
    const offPartners = subscribeToPartners(() => setPartners(listPartners()));
    return () => {
      offDealers();
      offPartners();
    };
  }, []);

  const rows = useMemo<AccountRow[]>(() => {
    void version;
    const profiles = listWorkshopProfiles();
    const dealerRows: AccountRow[] = dealers.map((dealer) => {
      const key = `dealer:${dealer.id}`;
      const extra = getPartnerDetails(key);
      return {
        key,
        kind: "dealer" as const,
        type: "dealer" as const,
        id: dealer.id,
        business: dealer.showroom,
        name: dealer.name,
        owner: extra?.ownerName ?? "",
        mobile: dealer.mobile,
        email: dealer.email,
        city: dealer.city,
        detail: `${dealerCategoryLabel(dealer.category)} dealer`,
        contact: dealer.email,
        status: dealer.status,
        lastLoginAt: dealer.lastLoginAt,
        loginPath: "/dealer-login",
        loginId: dealerLoginId(dealer),
        vehicleCategory: dealerCategoryLabel(dealer.category),
        trades: [],
        areaSqft: extra?.areaSqft ?? 0,
        parkingCapacity: extra?.parkingCapacity ?? 0,
        addressLine: extra?.addressLine ?? "",
        pincode: extra?.pincode ?? "",
        state: extra?.state ?? "",
      };
    });

    const partnerRows: AccountRow[] = partners.map((partner) => {
      const key = `partner:${partner.id}`;
      const extra = getPartnerDetails(key);
      const profile =
        partner.type === "workshop"
          ? profiles.find((item) => item.partnerId === partner.id)
          : undefined;
      const trades = profile?.trades?.length
        ? profile.trades
        : extra?.trades?.length
          ? extra.trades
          : (profile?.skills ?? []);
      const vehicleCategory =
        profile?.vehicleCategory ?? extra?.vehicleCategory ?? "";
      const detailParts =
        partner.type === "workshop"
          ? [
              `${getPartnerType(partner.type).label} partner`,
              vehicleCategory,
              trades.slice(0, 3).join(", "),
            ].filter(Boolean)
          : [`${getPartnerType(partner.type).label} partner`];
      return {
        key,
        kind: "partner" as const,
        type: partner.type,
        id: partner.id,
        business: partner.business,
        name: partner.name,
        owner: extra?.ownerName ?? "",
        mobile: partner.mobile,
        email: partner.email,
        city: partner.city,
        detail: detailParts.join(" · "),
        contact: partner.email || partner.mobile,
        status: partner.status,
        lastLoginAt: partner.lastLoginAt,
        loginPath: getPartnerType(partner.type).loginPath,
        loginId: partner.id,
        vehicleCategory,
        trades,
        areaSqft: profile?.areaSqft ?? extra?.areaSqft ?? 0,
        parkingCapacity: profile?.parkingCapacity ?? extra?.parkingCapacity ?? 0,
        addressLine: profile?.addressLine ?? extra?.addressLine ?? "",
        pincode: profile?.pincode ?? extra?.pincode ?? "",
        state: profile?.state ?? extra?.state ?? "",
      };
    });

    return [...dealerRows, ...partnerRows].sort(
      (a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
    );
  }, [dealers, partners, version]);

  useEffect(() => {
    if (openedInitialPartner.current || !initialPartnerId || rows.length === 0) return;
    const needle = initialPartnerId.trim().toLowerCase();
    const match = rows.find(
      (row) =>
        row.id.toLowerCase() === needle ||
        row.key.toLowerCase() === needle ||
        row.loginId.toLowerCase() === needle,
    );
    if (match) {
      openedInitialPartner.current = true;
      setSelectedKey(match.key);
    }
  }, [initialPartnerId, rows]);

  const selectedRow = selectedKey
    ? (rows.find((row) => row.key === selectedKey) ?? null)
    : null;

  const typeCounts = useMemo(
    () => ({
      all: rows.length,
      dealer: rows.filter((row) => row.type === "dealer").length,
      workshop: rows.filter((row) => row.type === "workshop").length,
      parts: rows.filter((row) => row.type === "parts").length,
      decor: rows.filter((row) => row.type === "decor").length,
    }),
    [rows],
  );

  const cityOptions = useMemo(
    () =>
      Array.from(new Set(rows.map((row) => row.city.trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [rows],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows
      .filter((row) => filter === "all" || row.type === filter)
      .filter((row) => statusFilter === "all" || row.status === statusFilter)
      .filter(
        (row) =>
          cityFilter === "all" || row.city.trim().toLowerCase() === cityFilter.toLowerCase(),
      )
      .filter((row) => {
        if (!needle) return true;
        return [
          row.business,
          row.name,
          row.owner,
          row.id,
          row.loginId,
          row.city,
          row.pincode,
          row.mobile,
          row.email,
          row.vehicleCategory,
          row.trades.join(" "),
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      });
  }, [rows, filter, statusFilter, cityFilter, query]);

  const counts = useMemo(
    () => ({
      total: rows.length,
      active: rows.filter((row) => row.status === "Active").length,
      dealers: rows.filter((row) => row.kind === "dealer").length,
      partners: rows.filter((row) => row.kind === "partner").length,
    }),
    [rows],
  );

  const nextId = useMemo(() => {
    const type = form.type;
    if (type === "dealer") return nextDealerId(dealers);
    return nextPartnerId(type, partners);
  }, [form.type, dealers, partners]);

  const allowedTrades = useMemo(
    () => tradesForVehicle(form.vehicleCategory),
    [form.vehicleCategory],
  );
  const autoLevel = levelFromCapacity(
    Number(form.areaSqft) || 0,
    Number(form.parkingCapacity) || 0,
  );

  const resetFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setFilter("all");
    setCityFilter("all");
  };

  const clearForm = (type: AccountType) => {
    setForm({ ...EMPTY_FORM, type });
    setOtpSent(false);
    setOtpCode("");
    setOtpVerified(false);
    setOtpMessage(null);
  };

  const updateMobile = (mobile: string) => {
    setForm((prev) => ({ ...prev, mobile }));
    setOtpSent(false);
    setOtpCode("");
    setOtpVerified(false);
    setOtpMessage(null);
  };

  const sendOtp = async () => {
    setOtpMessage(null);
    if (!isMobile(form.mobile)) {
      setOtpMessage("Enter a valid 10-digit mobile number first.");
      return;
    }
    setOtpBusy(true);
    const result = await requestLoginOtp(digitsOf(form.mobile).slice(-10));
    setOtpBusy(false);
    if (!result.ok) {
      setOtpMessage(result.error);
      return;
    }
    setOtpSent(true);
    setOtpMessage(result.message);
  };

  const verifyOtp = async () => {
    setOtpMessage(null);
    if (!otpCode.trim()) {
      setOtpMessage("Enter the code you received.");
      return;
    }
    setOtpBusy(true);
    const result = await confirmLoginOtp(digitsOf(form.mobile).slice(-10), otpCode.trim());
    setOtpBusy(false);
    if (!result.ok) {
      setOtpMessage(result.error);
      return;
    }
    setOtpVerified(true);
    setOtpMessage("Mobile number verified.");
  };

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setFlash(null);
    setBusy(true);

    const mobile = digitsOf(form.mobile).slice(-10);
    const areaSqft = Math.max(0, Math.round(Number(form.areaSqft) || 0));
    const parkingCapacity = Math.max(0, Math.round(Number(form.parkingCapacity) || 0));
    const workshopTrades = form.type === "workshop" ? allowedTrades.filter((trade) => form.trades.includes(trade)) : [];
    const pincode = form.pincode.trim();

    if (form.type === "workshop") {
      if (!form.vehicleCategory) {
        setBusy(false);
        setError("Choose one vehicle category for the workshop.");
        return;
      }
      if (workshopTrades.length === 0) {
        setBusy(false);
        setError("Choose at least one trade for the selected vehicle.");
        return;
      }
      if (!/^\d{6}$/.test(pincode)) {
        setBusy(false);
        setError("Enter the 6-digit pincode for the workshop.");
        return;
      }
      for (const item of form.services) {
        if (!Number.isFinite(Number(item.rate)) || Number(item.rate) <= 0) {
          setBusy(false);
          setError(`Enter a rate for ${item.serviceName}.`);
          return;
        }
      }
    }

    const details = {
      ownerName: form.ownerName.trim(),
      vehicleCategory: form.type === "workshop" ? canonicalVehicle(form.vehicleCategory) : "",
      trades: workshopTrades,
      areaSqft,
      parkingCapacity,
      autoLevel,
      rateCard:
        form.type === "workshop"
          ? Object.fromEntries(
              workshopTrades.map((trade) => [
                trade,
                Math.max(0, Math.round(Number(form.rateCard[trade]) || 0)),
              ]),
            )
          : {},
      addressLine: form.addressLine.trim(),
      pincode,
      state: form.state.trim(),
      otpVerified,
    };

    if (form.type === "dealer") {
      const result = await createDealer({
        name: form.name,
        showroom: form.business,
        email: form.email,
        mobile: form.mobile,
        city: form.city,
        category: form.category,
        status: "Active",
        password: form.password,
      });
      setBusy(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const dealer = result.dealer;
      const detailsResult = savePartnerDetails({ id: `dealer:${dealer.id}`, ...details });
      if (!detailsResult.ok) setError(detailsResult.error ?? "Partner details were not saved.");
      const loginId = dealerLoginId(dealer);
      const password = result.password ?? form.password.trim();
      if (password) {
        setIssued({
          kind: "dealer",
          name: dealer.name,
          id: loginId,
          password,
          mobile: dealer.mobile,
        });
      }
      setFlash(
        `${dealer.showroom} created as ${loginId} — ${dealerCategoryLabel(dealer.category)} only. Share the credentials on WhatsApp.`,
      );
      setForm({ ...EMPTY_FORM, type: "dealer" });
      setOtpSent(false);
      setOtpCode("");
      setOtpVerified(false);
      setOtpMessage(null);
      setDealers(listDealers());
      setVersion((value) => value + 1);
      return;
    }

    const partnerType = form.type;
    const result = await createPartner({
      type: partnerType,
      name: form.name,
      business: form.business,
      email: form.email,
      mobile: form.mobile,
      city: form.city,
      status: "Active",
      password: form.password,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const partner = result.partner;
    const detailsResult = savePartnerDetails({ id: `partner:${partner.id}`, ...details });
    if (!detailsResult.ok) setError(detailsResult.error ?? "Partner details were not saved.");

    if (partner.type === "workshop") {
      const profileResult = saveWorkshopProfile({
        partnerId: partner.id,
        name: partner.business || partner.name,
        level: autoLevel,
        type: "Quick",
        skills: workshopTrades,
        vehicleCategories: [canonicalVehicle(form.vehicleCategory)],
        serviceTypes: serviceTypesForTrades(workshopTrades),
        city: partner.city,
        pincode,
        verificationStatus: "verified",
        approvalStatus: "approved",
        areaSqft,
        parkingCapacity,
        vehicleCategory: canonicalVehicle(form.vehicleCategory),
        trades: workshopTrades,
        rateCard: details.rateCard,
        addressLine: details.addressLine,
        landmark: "",
        state: details.state,
        mapsUrl: "",
        updatedAt: new Date().toISOString(),
      });
      if (!profileResult.ok) setError(profileResult.error);
      if (form.services.length > 0 || form.addOns.length > 0) {
        const ratesResult = saveWorkshopRates(partner.id, form.services, form.addOns, {
          status: "approved",
        });
        if (!ratesResult.ok) setError(ratesResult.error);
      }
    }

    const password = result.password ?? form.password.trim();
    if (password) {
      setIssued({
        kind: partner.type,
        name: partner.name,
        id: partner.id,
        password,
        mobile: partner.mobile,
      });
    }
    setFlash(
      `${partner.business} created as ${partner.id} — ${getPartnerType(partner.type).label} portal. Share the credentials on WhatsApp.`,
    );
    setForm({ ...EMPTY_FORM, type: partnerType });
    setOtpSent(false);
    setOtpCode("");
    setOtpVerified(false);
    setOtpMessage(null);
    setPartners(listPartners());
    setVersion((value) => value + 1);
  };

  return (
    <div className="mw-admin-dash mw-crm" data-testid="partner-directory">
      <section className="mw-admin-bento">
        <article className="mw-admin-kpi is-hero">
          <header>
            <span className="mw-admin-kpi-icon">
              <Building2 size={16} />
            </span>
            <span className="mw-admin-kpi-label">Partner accounts</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.total}</strong>
          <footer>
            <span>{counts.active} active</span>
            <span className="mw-admin-kpi-sub">Dealers, workshops, parts and decor.</span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <Store size={16} />
            </span>
            <span className="mw-admin-kpi-label">Dealers</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.dealers}</strong>
          <footer>
            <span className="mw-admin-kpi-sub">Existing vehicle dealer portal, unchanged.</span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <ShieldCheck size={16} />
            </span>
            <span className="mw-admin-kpi-label">Service partners</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.partners}</strong>
          <footer>
            <span className="mw-admin-kpi-sub">Workshop, auto parts and decor accounts.</span>
          </footer>
        </article>
      </section>

      {flash ? (
        <p className="mw-admin-flash" role="status" data-testid="partner-admin-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-admin-error" role="alert" data-testid="partner-admin-error">
          {error}
        </p>
      ) : null}

      {issued ? (
        <IssuedCredentials
          key={`${issued.kind}:${issued.id}:${issued.password}`}
          kind={issued.kind}
          name={issued.name}
          id={issued.id}
          password={issued.password}
          mobile={issued.mobile}
          onDismiss={() => setIssued(null)}
        />
      ) : null}

      {mayManage ? (
        <section className="mw-admin-panel">
          <div className="mw-admin-panel-head">
            <div>
              <h2>
                <PlusCircle size={15} /> Add Partner
              </h2>
              <p>
                Choose the type first. Dealers sign in with their MW-DLR ID or email; workshop,
                parts and decor partners use the auto-generated ID shown below. Leave the password
                blank to issue a temporary one.
              </p>
            </div>
          </div>

          <form
            className="mw-dealer-form mw-crm-partner-form"
            onSubmit={(event) => void submitForm(event)}
            data-testid="partner-create-form"
          >
            <label className="mw-dealer-field">
              <span>Partner type</span>
              <select
                value={form.type}
                onChange={(event) => {
                  clearForm(event.target.value as AccountType);
                  setError(null);
                }}
                data-testid="partner-create-type"
              >
                {TYPE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="mw-dealer-field">
              <span>Generated ID</span>
              <input
                value={nextId}
                readOnly
                aria-label="Generated partner ID"
                className="mw-partner-id-input"
              />
              <span className="mw-dealer-field-hint">
                Auto-generated from the partner type — cannot be edited.
              </span>
            </label>

            {form.type === "dealer" ? (
              <label className="mw-dealer-field">
                <span>Vehicle category (locked to this dealer)</span>
                <select
                  value={form.category}
                  onChange={(event) =>
                    setForm({ ...form, category: event.target.value as DealerCategoryId })
                  }
                  data-testid="partner-create-category"
                >
                  {DEALER_CATEGORIES.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="mw-dealer-field">
                <span>Portal</span>
                <input
                  value={`${getPartnerType(form.type).label} · ${getPartnerType(form.type).loginPath}`}
                  readOnly
                  aria-label="Partner portal"
                />
              </label>
            )}

            <label className="mw-dealer-field">
              <span>Contact name</span>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Imran Shaikh"
                required
                data-testid="partner-create-name"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Owner name</span>
              <input
                value={form.ownerName}
                onChange={(event) => setForm({ ...form, ownerName: event.target.value })}
                placeholder="Business owner"
                data-testid="partner-create-owner"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Business name</span>
              <input
                value={form.business}
                onChange={(event) => setForm({ ...form, business: event.target.value })}
                placeholder={form.type === "workshop" ? "Skyline Service Hub" : "Skyline Motors"}
                required
                data-testid="partner-create-business"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Mobile (WhatsApp)</span>
              <input
                value={form.mobile}
                onChange={(event) => updateMobile(event.target.value)}
                placeholder="9820011201"
                inputMode="tel"
                required
                data-testid="partner-create-mobile"
              />
            </label>
            <label className="mw-dealer-field">
              <span>{form.type === "dealer" ? "Login email" : "Email (optional)"}</span>
              <input
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                placeholder="partner@business.in"
                required={form.type === "dealer"}
                data-testid="partner-create-email"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Temporary password</span>
              <input
                type="password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                placeholder={
                  form.type === "dealer" ? "At least 10 characters" : "Leave blank to generate"
                }
                required={form.type === "dealer"}
                data-testid="partner-create-password"
              />
            </label>

            <div className="mw-dealer-field mw-crm-otp-field">
              <span>OTP verify (if needed)</span>
              <div className="mw-crm-otp-row">
                <button
                  type="button"
                  className="mw-dealer-btn is-small"
                  disabled={otpBusy || otpVerified}
                  onClick={() => void sendOtp()}
                  data-testid="partner-send-otp"
                >
                  {otpVerified ? "Verified" : otpBusy ? "Sending…" : "Send OTP"}
                </button>
                {otpSent && !otpVerified ? (
                  <>
                    <input
                      value={otpCode}
                      onChange={(event) => setOtpCode(event.target.value)}
                      placeholder="Enter OTP"
                      inputMode="numeric"
                      aria-label="OTP code"
                      data-testid="partner-otp-code"
                    />
                    <button
                      type="button"
                      className="mw-dealer-btn is-small is-primary"
                      disabled={otpBusy}
                      onClick={() => void verifyOtp()}
                      data-testid="partner-verify-otp"
                    >
                      Verify
                    </button>
                  </>
                ) : null}
              </div>
              <span className="mw-dealer-field-hint" data-testid="partner-otp-message">
                {otpVerified
                  ? "Mobile number verified."
                  : (otpMessage ?? "Optional. Verify the mobile number before saving.")}
              </span>
            </div>

            {form.type === "workshop" ? (
              <>
                <label className="mw-dealer-field">
                  <span>Vehicle category (single-select)</span>
                  <select
                    value={form.vehicleCategory}
                    onChange={(event) => {
                      const vehicle = event.target.value;
                      const allowed = tradesForVehicle(vehicle);
                      setForm((prev) => ({
                        ...prev,
                        vehicleCategory: vehicle,
                        trades: prev.trades.filter((trade) => allowed.includes(trade)),
                        services: prev.services.filter(
                          (item) => !item.trade || allowed.includes(item.trade),
                        ),
                      }));
                    }}
                    required
                    data-testid="partner-workshop-vehicle"
                  >
                    <option value="">Choose a vehicle category</option>
                    {VEHICLE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="mw-dealer-field mw-crm-wide">
                  <span>Trade category (multi-select, vehicle-wise)</span>
                  {form.vehicleCategory ? (
                    <div className="mw-crm-checks" data-testid="partner-workshop-trades">
                      {allowedTrades.map((trade) => {
                        const checked = form.trades.includes(trade);
                        return (
                          <label key={trade} className={`mw-crm-check${checked ? " is-on" : ""}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setForm((prev) => {
                                  const trades = checked
                                    ? prev.trades.filter((item) => item !== trade)
                                    : [...prev.trades, trade];
                                  const rateCard = { ...prev.rateCard };
                                  if (!checked && rateCard[trade] === undefined) rateCard[trade] = "";
                                  const services = checked
                                    ? prev.services.filter((item) => item.trade !== trade)
                                    : prev.services;
                                  return { ...prev, trades, rateCard, services };
                                })
                              }
                              data-testid={`partner-trade-${trade.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                            />
                            {trade}
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="mw-dealer-field-hint">
                      Choose the vehicle category first to see its trades.
                    </span>
                  )}
                </div>

                <label className="mw-dealer-field">
                  <span>Area (sq ft)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.areaSqft}
                    onChange={(event) => setForm({ ...form, areaSqft: event.target.value })}
                    placeholder="1200"
                    data-testid="partner-workshop-area"
                  />
                </label>
                <label className="mw-dealer-field">
                  <span>Parking capacity</span>
                  <input
                    type="number"
                    min={0}
                    value={form.parkingCapacity}
                    onChange={(event) =>
                      setForm({ ...form, parkingCapacity: event.target.value })
                    }
                    placeholder="4"
                    data-testid="partner-workshop-parking"
                  />
                </label>
                <label className="mw-dealer-field">
                  <span>Auto level</span>
                  <input
                    value={`Level ${autoLevel} — set automatically from area and parking`}
                    readOnly
                    aria-label="Auto workshop level"
                    data-testid="partner-workshop-auto-level"
                  />
                </label>

                {form.trades.length > 0 ? (
                  <div className="mw-dealer-field mw-crm-wide" data-testid="partner-services-rates">
                    <span>Services &amp; Rates</span>
                    <ServiceRatesEditor
                      trades={form.trades}
                      services={form.services}
                      addOns={form.addOns}
                      onChange={({ services, addOns }) =>
                        setForm((prev) => ({ ...prev, services, addOns }))
                      }
                      prefix="admin"
                    />
                  </div>
                ) : null}

                {form.trades.length > 0 ? (
                  <div className="mw-dealer-field mw-crm-wide">
                    <span>Rate card (starting rate per trade)</span>
                    <div className="mw-crm-rate-grid">
                      {form.trades.map((trade) => (
                        <label key={trade}>
                          <span>{trade}</span>
                          <input
                            type="number"
                            min={0}
                            value={form.rateCard[trade] ?? ""}
                            onChange={(event) =>
                              setForm((prev) => ({
                                ...prev,
                                rateCard: { ...prev.rateCard, [trade]: event.target.value },
                              }))
                            }
                            placeholder="₹ starting rate"
                            data-testid={`partner-rate-${trade.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            <label className="mw-dealer-field mw-crm-wide">
              <span>Full address</span>
              <input
                value={form.addressLine}
                onChange={(event) => setForm({ ...form, addressLine: event.target.value })}
                placeholder="Shop no, street, area"
                data-testid="partner-create-address"
              />
            </label>
            <label className="mw-dealer-field">
              <span>City</span>
              <input
                value={form.city}
                onChange={(event) => setForm({ ...form, city: event.target.value })}
                placeholder="Mumbai"
                required
                data-testid="partner-create-city"
              />
            </label>
            <label className="mw-dealer-field">
              <span>Pincode {form.type === "workshop" ? <em>*</em> : null}</span>
              <input
                value={form.pincode}
                onChange={(event) => setForm({ ...form, pincode: event.target.value })}
                placeholder="400001"
                inputMode="numeric"
                required={form.type === "workshop"}
                data-testid="partner-create-pincode"
              />
            </label>
            <label className="mw-dealer-field">
              <span>State</span>
              <input
                value={form.state}
                onChange={(event) => setForm({ ...form, state: event.target.value })}
                placeholder="Maharashtra"
                data-testid="partner-create-state"
              />
            </label>

            <div className="mw-dealer-form-actions mw-crm-wide">
              <button
                type="submit"
                className="mw-dealer-btn is-primary"
                disabled={busy}
                data-testid="partner-create-submit"
              >
                <PlusCircle size={15} /> {busy ? "Creating…" : "Create partner"}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <p className="mw-admin-flash" role="status">
          <ShieldCheck size={14} /> Your role can view partners but not create or change them.
        </p>
      )}

      <section className="mw-admin-panel">
        <div className="mw-admin-panel-head">
          <div>
            <h2>
              <Building2 size={15} /> Partners
            </h2>
            <p>
              One list for dealers, workshops, parts shops and decor studios. Search by business,
              contact, ID, city or mobile, and filter by type or status.
            </p>
          </div>
        </div>

        <div
          className="mw-crm-source-tabs"
          role="tablist"
          aria-label="Partner type"
          data-testid="partner-type-tabs"
        >
          {TYPE_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={`mw-crm-source-tab${filter === item.id ? " is-active" : ""}`}
              onClick={() => setFilter(item.id)}
              data-testid={`partner-type-tab-${item.id}`}
            >
              {item.label}
              <em>{typeCounts[item.id]}</em>
            </button>
          ))}
        </div>

        <div className="mw-admin-toolbar mw-crm-toolbar" aria-label="Partner filters">
          <div className="mw-admin-search">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search business, contact, ID, city, pincode or mobile…"
              aria-label="Search partners"
              data-testid="partner-search"
            />
          </div>
          <div className="mw-admin-quickfilters">
            <label className="mw-admin-select">
              <span className="sr-only">Filter by city</span>
              <select
                value={cityFilter}
                onChange={(event) => setCityFilter(event.target.value)}
                aria-label="Filter by city"
                data-testid="partner-filter-city"
              >
                <option value="all">All cities</option>
                {cityOptions.map((city) => (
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
                data-testid="partner-filter-status"
              >
                <option value="all">All statuses</option>
                <option value="Active">Active</option>
                <option value="Pending">Pending</option>
                <option value="Disabled">Disabled</option>
              </select>
            </label>
            {query.trim() || statusFilter !== "all" || filter !== "all" || cityFilter !== "all" ? (
              <button
                type="button"
                className="mw-admin-ghost is-subtle"
                onClick={resetFilters}
                data-testid="partner-filter-reset"
              >
                <RotateCcw size={14} /> Reset
              </button>
            ) : null}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="mw-admin-empty" data-testid="partner-list-empty">
            <p>
              {rows.length === 0
                ? "No partner accounts yet. Use the Add Partner form above to create the first one."
                : "No partner matches these filters."}
            </p>
          </div>
        ) : (
          <div className="mw-admin-tablewrap">
            <table className="mw-admin-table" data-testid="partner-admin-table">
              <thead>
                <tr>
                  <th scope="col">Partner</th>
                  <th scope="col">Type</th>
                  <th scope="col">Portal ID</th>
                  <th scope="col">Contact</th>
                  <th scope="col">City</th>
                  <th scope="col">Pincode</th>
                  <th scope="col">Location / KYC</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last login</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.key}
                    data-testid={`partner-admin-row-${row.id}`}
                    onClick={() => setSelectedKey(row.key)}
                    style={{ cursor: "pointer" }}
                  >
                    <td data-label="Partner">
                      <strong>{row.business}</strong>
                      <div className="is-muted">
                        {row.name}
                        {row.owner ? ` · Owner ${row.owner}` : ""} · {row.city}
                      </div>
                    </td>
                    <td data-label="Type">
                      <span className="mw-dealer-chip is-closed">{TYPE_LABEL[row.type]}</span>
                      <div className="is-muted">{row.detail}</div>
                    </td>
                    <td data-label="Portal ID">
                      <strong className="mw-partner-id">{row.loginId}</strong>
                      <div className="is-muted">{row.loginPath}</div>
                    </td>
                    <td data-label="Contact">
                      <div className="is-muted">{row.contact}</div>
                      <div className="is-muted">{row.mobile}</div>
                    </td>
                    <td data-label="City" data-testid={`partner-city-${row.id}`}>
                      {row.city || "—"}
                    </td>
                    <td data-label="Pincode" data-testid={`partner-pincode-${row.id}`}>
                      {row.pincode || "—"}
                    </td>
                    <td data-label="Location / KYC">
                      <div className="is-muted">
                        {[row.addressLine, row.city, row.pincode, row.state]
                          .filter(Boolean)
                          .join(", ") || "—"}
                      </div>
                      {row.type === "workshop" && row.areaSqft > 0 ? (
                        <div className="is-muted">
                          <Wrench size={11} /> {row.vehicleCategory} · {row.trades.join(", ")} ·{" "}
                          {row.areaSqft} sqft / {row.parkingCapacity}
                        </div>
                      ) : null}
                    </td>
                    <td data-label="Status">
                      <span className={`mw-dealer-chip ${CHIP[row.status]}`}>{row.status}</span>
                    </td>
                    <td data-label="Last login" className="is-muted">
                      {row.lastLoginAt ? shortDate(row.lastLoginAt) : "Never"}
                    </td>
                    <td data-label="Actions">
                      <div
                        className="mw-dealer-actions"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="mw-dealer-btn is-small"
                          disabled={!mayManage || busy}
                          title="Issue a new temporary password and share it on WhatsApp"
                          data-testid={`partner-share-${row.id}`}
                          onClick={() => {
                            void (async () => {
                              setBusy(true);
                              setError(null);
                              const result =
                                row.kind === "dealer"
                                  ? await rotateDealerPassword(row.id)
                                  : await rotatePartnerPassword(row.id);
                              setBusy(false);
                              if (!result.ok) {
                                setError(result.error);
                                return;
                              }
                              if (!result.password) {
                                setError("No password was generated. Please try again.");
                                return;
                              }
                              setIssued({
                                kind: row.type,
                                name: row.name,
                                id: row.loginId,
                                password: result.password,
                                mobile: row.mobile,
                              });
                              setFlash(
                                `New password issued for ${row.loginId}. Share it with the partner now.`,
                              );
                            })();
                          }}
                        >
                          <KeyRound size={12} /> Reset &amp; share
                        </button>

                        {row.status !== "Active" ? (
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            disabled={!mayManage}
                            onClick={() => {
                              if (row.kind === "dealer") {
                                void setDealerStatus(row.id, "Active").then((result) => {
                                  if (!result.ok) setError(result.error);
                                });
                              } else {
                                setPartnerStatus(row.id, "Active");
                              }
                              setFlash(`${row.business} approved.`);
                              setVersion((value) => value + 1);
                            }}
                          >
                            <BadgeCheck size={13} /> Approve
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="mw-dealer-btn is-small is-danger"
                            disabled={!mayManage}
                            onClick={() => {
                              if (row.kind === "dealer") {
                                void setDealerStatus(row.id, "Disabled").then((result) => {
                                  if (!result.ok) setError(result.error);
                                });
                              } else {
                                setPartnerStatus(row.id, "Disabled");
                              }
                              setFlash(
                                `${row.business} disabled — their session ends on next load.`,
                              );
                              setVersion((value) => value + 1);
                            }}
                          >
                            <Ban size={13} /> Disable
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mw-admin-hint" data-testid="partner-result-count">
          <MapPin size={12} /> Showing {visible.length} of {rows.length} partner accounts.
        </p>
      </section>

      {selectedRow ? (
        <PartnerPerformanceDrawer account={selectedRow} onClose={() => setSelectedKey(null)} />
      ) : null}
    </div>
  );
}
