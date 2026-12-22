/**
 * Unified business requests for the CRM Requests tab and global search.
 *
 * Reads the existing stores (workshop onboarding, franchise cases, partner
 * accounts, ad leads, spin leads and stories) and presents one list with one
 * status flow: Pending -> Approved / Rejected. Decisions call the original
 * store functions, so every existing page keeps seeing the same truth.
 */
import { ensureAdminDatabase, updateCaseStatus, type CrmCase } from "@/lib/admin-crm";
import { loadAdLeads, setAdLeadStatus, type AdLead } from "@/lib/ad-leads";
import {
  loadExchangeHub,
  setExchangeRequestStatus,
  type ExchangeOffer,
  type ExchangeRequest,
} from "@/lib/exchange-data";
import { isSuperAdmin, type Actor, type Department } from "@/lib/admin-rbac";
import { listDealers, setDealerStatus } from "@/lib/dealers";
import { getPartnerType, listPartners, setPartnerStatus, type Partner } from "@/lib/partners";
import {
  listStories,
  reviewStory,
  type Story,
} from "@/lib/stories";
import {
  loadSpinLeads,
  readSpinLeads,
  saveSpinLeadStatus,
  type SpinLead,
} from "@/lib/spin-win";
import {
  listWorkshopProfiles,
  setApprovalStatus,
  type WorkshopProfile,
} from "@/lib/workshop-services";

export const REQUEST_TYPES = [
  "Workshop Onboarding",
  "Franchise",
  "Dealer",
  "Parts Shop",
  "Decor Partner",
  "Ad Request",
  "Spin & Win",
  "Exchange Request",
  "Stories",
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const REQUEST_STATUSES = ["Pending", "Approved", "Rejected"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type RequestSource =
  | "workshop"
  | "franchise"
  | "dealer"
  | "parts"
  | "decor"
  | "ad"
  | "spin"
  | "story"
  | "exchange";

export type RequestDetail = { label: string; value: string };

export type UnifiedRequest = {
  /** Stable key: <source>:<id>, used in the drawer URL. */
  id: string;
  source: RequestSource;
  sourceId: string;
  type: RequestType;
  name: string;
  mobile: string;
  status: RequestStatus;
  createdAt: string;
  reason: string;
  details: RequestDetail[];
  /** Walkaround video (Exchange requests) — shown as a thumbnail in the drawer. */
  videoUrl?: string | undefined;
  /** Uploaded photos (Exchange requests) shown under the video. */
  photoUrls?: string[] | undefined;
};

/* ------------------------------------------------------------ async caches */

let adCache: AdLead[] = [];
let spinCache: SpinLead[] | null = null;
let exchangeCache: { requests: ExchangeRequest[]; offers: ExchangeOffer[] } = {
  requests: [],
  offers: [],
};
const cacheListeners = new Set<() => void>();

export function subscribeRequestSources(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => cacheListeners.delete(listener);
}

/**
 * Pull shared ad and spin rows. Safe to call often: failures keep the last
 * cached copy and never block the CRM page.
 */
export async function primeRequestSources(): Promise<void> {
  const [adResult, spinResult, exchangeResult] = await Promise.allSettled([
    loadAdLeads(),
    loadSpinLeads(),
    loadExchangeHub(),
  ]);
  if (adResult.status === "fulfilled") adCache = adResult.value.leads;
  if (spinResult.status === "fulfilled") spinCache = spinResult.value.leads;
  if (exchangeResult.status === "fulfilled") {
    exchangeCache = {
      requests: exchangeResult.value.requests,
      offers: exchangeResult.value.offers,
    };
  }
  for (const listener of [...cacheListeners]) listener();
}

/** Used by the admin dashboard after a mutation on the same page. */
export function refreshRequestCaches(): void {
  spinCache = readSpinLeads();
  for (const listener of [...cacheListeners]) listener();
}

/* --------------------------------------------------------------- mapping */

const mapAccountStatus = (status: Partner["status"]): RequestStatus =>
  status === "Active" ? "Approved" : status === "Disabled" ? "Rejected" : "Pending";

const mapLeadStatus = (status: AdLead["status"]): RequestStatus =>
  status === "Contacted" ? "Approved" : status === "Closed" ? "Rejected" : "Pending";

const mapStoryStatus = (status: Story["status"]): RequestStatus =>
  status === "approved" ? "Approved" : status === "rejected" ? "Rejected" : "Pending";

function caseStatusToRequest(status: CrmCase["status"]): RequestStatus {
  if (status === "Won" || status === "Closed") return "Approved";
  if (status === "Lost") return "Rejected";
  return "Pending";
}

const money = (value: number): string =>
  value > 0 ? `₹${Math.round(value).toLocaleString("en-IN")}` : "—";

function workshopRow(profile: WorkshopProfile, partners: Partner[]): UnifiedRequest {
  const partner = partners.find((item) => item.id === profile.partnerId);
  const trades = profile.trades?.length ? profile.trades : profile.skills;
  const rateLines = trades
    .map((trade) => `${trade}: ${money(profile.rateCard?.[trade] ?? 0)}`)
    .join(" · ");
  const status: RequestStatus =
    profile.approvalStatus === "approved"
      ? "Approved"
      : profile.approvalStatus === "rejected"
        ? "Rejected"
        : "Pending";
  return {
    id: `workshop:${profile.partnerId}`,
    source: "workshop",
    sourceId: profile.partnerId,
    type: "Workshop Onboarding",
    name: profile.name,
    mobile: partner?.mobile ?? "",
    status,
    createdAt: profile.updatedAt,
    reason: profile.rejectionReason ?? "",
    details: [
      { label: "Partner ID", value: profile.partnerId },
      { label: "Contact", value: partner?.name ?? "—" },
      { label: "Mobile", value: partner?.mobile ?? "—" },
      {
        label: "Vehicle category",
        value: (profile.vehicleCategory ?? profile.vehicleCategories.join(", ")) || "—",
      },
      { label: "Trades", value: trades.join(", ") || "—" },
      { label: "Level", value: `Level ${profile.level}` },
      { label: "Area / parking", value: `${profile.areaSqft} sqft / ${profile.parkingCapacity}` },
      { label: "Rate card", value: rateLines || "—" },
      { label: "Address", value: [profile.addressLine, profile.landmark].filter(Boolean).join(", ") || "—" },
      { label: "City / pincode / state", value: [profile.city, profile.pincode, profile.state].filter(Boolean).join(" · ") || "—" },
      { label: "Reject reason", value: profile.rejectionReason || "—" },
    ],
  };
}

function franchiseRow(item: CrmCase): UnifiedRequest {
  return {
    id: `franchise:${item.id}`,
    source: "franchise",
    sourceId: item.id,
    type: "Franchise",
    name: item.customerName,
    mobile: item.mobile,
    status: caseStatusToRequest(item.status),
    createdAt: item.createdAt,
    reason: "",
    details: [
      { label: "Case ID", value: item.id },
      { label: "Mobile", value: item.mobile },
      { label: "Status", value: item.status },
      { label: "Vehicle / subject", value: item.vehicle ?? "—" },
      { label: "Summary", value: item.summary },
    ],
  };
}

function accountRow(
  source: "dealer" | "parts" | "decor",
  type: RequestType,
  id: string,
  business: string,
  contact: string,
  mobile: string,
  status: Partner["status"],
  createdAt: string,
  details: RequestDetail[],
): UnifiedRequest {
  return {
    id: `${source}:${id}`,
    source,
    sourceId: id,
    type,
    name: business || contact,
    mobile,
    status: mapAccountStatus(status),
    createdAt,
    reason: "",
    details: [
      { label: "ID", value: id },
      { label: "Contact", value: contact || "—" },
      { label: "Mobile", value: mobile || "—" },
      ...details,
    ],
  };
}

function adRow(lead: AdLead): UnifiedRequest {
  return {
    id: `ad:${lead.id}`,
    source: "ad",
    sourceId: lead.id,
    type: "Ad Request",
    name: lead.name,
    mobile: lead.mobile,
    status: mapLeadStatus(lead.status),
    createdAt: lead.createdAt,
    reason: "",
    details: [
      { label: "Mobile", value: lead.mobile },
      { label: "Ad", value: lead.bannerTitle || lead.bannerSection },
      { label: "Advertiser", value: lead.advertiserName || "—" },
      { label: "Requirement", value: lead.requirement || "—" },
      { label: "Source page", value: lead.sourcePath || "—" },
    ],
  };
}

function spinRow(lead: SpinLead): UnifiedRequest {
  return {
    id: `spin:${lead.id}`,
    source: "spin",
    sourceId: lead.id,
    type: "Spin & Win",
    name: "Spin & Win visitor",
    mobile: lead.mobile,
    status: mapLeadStatus(lead.status),
    createdAt: lead.createdAt,
    reason: "",
    details: [
      { label: "Mobile", value: lead.mobile },
      { label: "Prize", value: lead.prize || "—" },
      { label: "Coupon code", value: lead.code || "—" },
      { label: "Points", value: String(lead.points) },
    ],
  };
}

const exchangeRequestStatus = (status: ExchangeRequest["status"]): RequestStatus =>
  status === "Confirmed" || status === "Offer Accepted"
    ? "Approved"
    : status === "Closed"
      ? "Rejected"
      : "Pending";

function exchangeRow(request: ExchangeRequest, offers: ExchangeOffer[]): UnifiedRequest {
  const mine = offers
    .filter((offer) => offer.requestId === request.id)
    .sort((a, b) => b.price - a.price);
  const chosen = mine.find((offer) => offer.id === request.chosenOfferId) ?? null;
  const offerLabel = (offer: ExchangeOffer) =>
    `Offer — ${offer.showroom || offer.dealerName} (${offer.dealerId || "dealer"})`;
  const offerValue = (offer: ExchangeOffer) =>
    [
      money(offer.price),
      offer.status,
      offer.notes ? offer.notes : "",
      offer.dealerName && offer.showroom ? `Contact: ${offer.dealerName}` : "",
    ]
      .filter(Boolean)
      .join(" · ");

  const details: RequestDetail[] = [
    {
      label: "Old vehicle",
      value: [request.year, request.brand, request.model].filter(Boolean).join(" ") || "—",
    },
    {
      label: "Category / condition",
      value: [request.categoryLabel || request.category, `${request.km.toLocaleString("en-IN")} km`, request.fuel, request.transmission, request.condition]
        .filter(Boolean)
        .join(" · "),
    },
    {
      label: "Instant exchange quote",
      value:
        request.valuationHigh > 0
          ? `${money(request.valuationLow)} – ${money(request.valuationHigh)} (final value may vary after inspection)`
          : "—",
    },
    {
      label: "AI condition notes",
      value: request.photoNotes.length ? request.photoNotes.join(" ") : "No photos added — not a physical inspection.",
    },
    {
      label: "Video walkaround",
      value: request.videoUrl
        ? `${request.videoSummary || "Walkaround video added"} — ${request.videoUrl}`
        : "No video added",
    },
    {
      label: "Wants to exchange for",
      value: [request.newVehicleName, request.newVehiclePrice > 0 ? money(request.newVehiclePrice) : "", request.difference > 0 ? `Pays ${money(request.difference)}` : ""]
        .filter(Boolean)
        .join(" · ") || "—",
    },
    {
      label: "City",
      value: request.city || "—",
    },
    {
      label: "Chosen offer",
      value: chosen ? `${chosen.showroom || chosen.dealerName} — ${money(chosen.price)}` : "No offer chosen yet",
    },
    ...(mine.length > 0
      ? mine.map((offer) => ({ label: offerLabel(offer), value: offerValue(offer) }))
      : [{ label: "Dealer offers", value: "No offers yet. Dealers will contact you." }]),
  ];

  return {
    id: `exchange:${request.id}`,
    source: "exchange",
    sourceId: request.id,
    type: "Exchange Request",
    name: request.name || "Website visitor",
    mobile: request.mobile,
    status: exchangeRequestStatus(request.status),
    createdAt: request.createdAt,
    reason: "",
    details,
    ...(request.videoUrl ? { videoUrl: request.videoUrl } : {}),
    ...(request.photoUrls.length ? { photoUrls: request.photoUrls } : {}),
  };
}

function storyRow(story: Story): UnifiedRequest {
  return {
    id: `story:${story.id}`,
    source: "story",
    sourceId: story.id,
    type: "Stories",
    name: story.name || "Story upload",
    mobile: story.mobile || "",
    status: mapStoryStatus(story.status),
    createdAt: story.createdAt,
    reason: story.reviewNote || "",
    details: [
      { label: "Mobile", value: story.mobile || "—" },
      { label: "Caption", value: story.caption || "—" },
      { label: "Media", value: `${story.media?.kind ?? "file"} · ${story.media?.name ?? "—"}` },
      { label: "Review note", value: story.reviewNote || "—" },
    ],
  };
}

/** All request rows, newest first. */
export function collectRequests(casesOverride?: CrmCase[]): UnifiedRequest[] {
  const cases = casesOverride ?? ensureAdminDatabase().cases;
  const partners = listPartners();
  const rows: UnifiedRequest[] = [];

  for (const profile of listWorkshopProfiles()) rows.push(workshopRow(profile, partners));

  for (const item of cases) {
    if (item.type === "Franchise") rows.push(franchiseRow(item));
  }

  for (const dealer of listDealers()) {
    rows.push(
      accountRow(
        "dealer",
        "Dealer",
        dealer.id,
        dealer.showroom,
        dealer.name,
        dealer.mobile,
        dealer.status,
        dealer.createdAt,
        [
          { label: "Category", value: dealer.category },
          { label: "Email", value: dealer.email || "—" },
          { label: "City", value: dealer.city || "—" },
        ],
      ),
    );
  }

  for (const partner of partners) {
    if (partner.type === "workshop") continue;
    const source = partner.type === "parts" ? "parts" : "decor";
    const type: RequestType = partner.type === "parts" ? "Parts Shop" : "Decor Partner";
    rows.push(
      accountRow(
        source,
        type,
        partner.id,
        partner.business,
        partner.name,
        partner.mobile,
        partner.status,
        partner.createdAt,
        [
          { label: "Portal", value: getPartnerType(partner.type).label },
          { label: "Email", value: partner.email || "—" },
          { label: "City", value: partner.city || "—" },
        ],
      ),
    );
  }

  for (const lead of adCache) rows.push(adRow(lead));
  for (const lead of spinCache ?? readSpinLeads()) rows.push(spinRow(lead));
  for (const request of exchangeCache.requests) {
    rows.push(exchangeRow(request, exchangeCache.offers));
  }
  for (const story of listStories()) rows.push(storyRow(story));

  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/* -------------------------------------------------------------- decisions */

export async function decideRequest(
  request: UnifiedRequest,
  decision: "approved" | "rejected",
  actor: Actor,
  reason = "",
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = reason.trim().slice(0, 300);
  switch (request.source) {
    case "workshop": {
      const result = setApprovalStatus(request.sourceId, decision, trimmed);
      if (result.ok && typeof window !== "undefined") {
        window.dispatchEvent(new Event("mw-admin-approvals"));
      }
      return result;
    }
    case "franchise": {
      return updateCaseStatus(request.sourceId, decision === "approved" ? "Won" : "Lost", actor);
    }
    case "dealer": {
      const result = await setDealerStatus(
        request.sourceId,
        decision === "approved" ? "Active" : "Disabled",
      );
      return result.ok
        ? { ok: true }
        : { ok: false, error: result.error ?? "Could not update this dealer." };
    }
    case "parts":
    case "decor": {
      const result = setPartnerStatus(
        request.sourceId,
        decision === "approved" ? "Active" : "Disabled",
      );
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    }
    case "ad": {
      return setAdLeadStatus(request.sourceId, decision === "approved" ? "Contacted" : "Closed");
    }
    case "spin": {
      const result = await saveSpinLeadStatus(
        request.sourceId,
        decision === "approved" ? "Contacted" : "Closed",
      );
      if (result.ok) refreshRequestCaches();
      return result;
    }
    case "story": {
      const result = reviewStory(
        request.sourceId,
        decision === "approved" ? "approved" : "rejected",
        trimmed,
      );
      return result.ok
        ? { ok: true }
        : { ok: false, error: result.error ?? "Could not update this story." };
    }
    case "exchange": {
      const result = await setExchangeRequestStatus(
        request.sourceId,
        decision === "approved" ? "Confirmed" : "Closed",
      );
      if (result.ok) await primeRequestSources();
      return result;
    }
  }
}

/** Which desk owns each request type. */
export const REQUEST_DEPARTMENT: Record<RequestType, Department> = {
  "Workshop Onboarding": "Service",
  Franchise: "Operations",
  Dealer: "Sales",
  "Parts Shop": "Auto Parts",
  "Decor Partner": "Decor",
  "Ad Request": "Marketing",
  "Spin & Win": "Marketing",
  "Exchange Request": "Sales",
  Stories: "Marketing",
};

export const requestDepartment = (row: UnifiedRequest): Department =>
  REQUEST_DEPARTMENT[row.type];

/** Employees only see requests that belong to their department. */
export function visibleRequests(actor: Actor, rows: UnifiedRequest[]): UnifiedRequest[] {
  if (isSuperAdmin(actor)) return rows;
  if (!actor.department) return [];
  return rows.filter((row) => requestDepartment(row) === actor.department);
}

/** Global search helper: requests matching a query string. */
export function searchRequests(query: string, actor?: Actor): UnifiedRequest[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const rows = actor ? visibleRequests(actor, collectRequests()) : collectRequests();
  return rows
    .filter((row) =>
      [
        row.id,
        row.sourceId,
        row.type,
        row.name,
        row.mobile,
        row.status,
        ...row.details.map((detail) => detail.value),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    )
    .slice(0, 6);
}
