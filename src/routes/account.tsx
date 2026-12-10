import { useEffect, useState } from "react";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeIndianRupee,
  Check,
  ChevronRight,
  ClipboardList,
  Heart,
  Inbox,
  LifeBuoy,
  LogOut,
  MessageSquare,
  PackageSearch,
  Pencil,
  ShoppingBag,
  Store,
  Trash2,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { LoyaltyWalletCard } from "@/components/site/LoyaltyWalletCard";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import {
  useCustomerSession,
  maskMobile,
  signInWithOAuthProfile,
  signOut,
  updateProfile,
} from "@/lib/account-store";
import { supabaseClient } from "@/lib/supabase";
import type { CustomerProfile } from "@/lib/account-store";
import { ChatThreadView, BUYER_QUICK_REPLIES } from "@/components/chat/ChatThreadView";
import { OrderPolicyBlock } from "@/components/account/OrderPolicyBlock";
import { GarageTab } from "@/components/account/GarageTab";
import { NotificationPermissionButton } from "@/components/notify/NotificationPermissionButton";
import { useChatInbox, useUnreadChats } from "@/lib/live-chat";
import { requestExchange, type ExchangeReason } from "@/lib/returns";
import {
  dashboardCounts,
  deleteOwnListing,
  ownListings,
  setOwnListingStatus,
  trackedLeads,
  updateOwnListing,
  type OwnListing,
  type TrackedLead,
} from "@/lib/account-data";
import { listOffers, type ListingOffer, type OfferStatus } from "@/lib/listing-offers";
import {
  ISSUE_TYPES,
  issueLabel,
  listMyOrders,
  orderDate,
  orderRefLabel,
  reportOrderIssue,
  rupeesFrom,
  statusLabel,
  statusTone,
  type IssueType,
  type Order,
} from "@/lib/orders-api";
import { useShortlist } from "@/lib/shortlist";
import { buyListingName, getBuyListing, lakhLabel, rupees } from "@/lib/buy-catalog";

const TITLE = "My Dashboard — Ads, Favorites & Requests | Motor Wallah";
const DESCRIPTION =
  "Your Motor Wallah dashboard: edit your profile, see favourites, seller chats, your ads for sale and every finance, insurance, service or franchise request with its reference ID.";

const TABS = [
  { id: "profile", label: "My Profile", blurb: "Name, email, city, mobile", icon: UserRound },
  { id: "orders", label: "My Orders", blurb: "Parts & decor history", icon: ShoppingBag },
  { id: "favorites", label: "My Favorites", blurb: "Vehicles you hearted", icon: Heart },
  { id: "chats", label: "My Chats", blurb: "Seller conversations", icon: MessageSquare },
  { id: "ads", label: "My Ads", blurb: "Vehicles you listed", icon: Store },
  { id: "requests", label: "My Requests", blurb: "Forms & reference IDs", icon: ClipboardList },
  { id: "garage", label: "Garage", blurb: "Badges & coins", icon: Trophy },
] as const;

type AccountTab = (typeof TABS)[number]["id"];
const TAB_IDS = TABS.map((tab) => tab.id) as string[];

/** Old tab ids keep working so existing links do not break. */
const LEGACY_TABS: Record<string, AccountTab> = {
  saved: "favorites",
  listings: "ads",
  leads: "requests",
  offers: "requests",
};

type AccountSearch = { tab?: AccountTab | undefined; chat?: string | undefined };

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): AccountSearch => {
    const raw = search["tab"];
    const mapped = typeof raw === "string" ? (LEGACY_TABS[raw] ?? raw) : undefined;
    const tab =
      typeof mapped === "string" && TAB_IDS.includes(mapped) ? (mapped as AccountTab) : undefined;
    const chat = typeof search["chat"] === "string" ? search["chat"] : undefined;
    return { tab, chat };
  },
  component: AccountPage,
});

const formatWhen = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const priceLabel = (value: string) =>
  /^\d+$/.test(value) ? `₹${Number(value).toLocaleString("en-IN")}` : `₹${value}`;

const OFFER_CLASS: Record<OfferStatus, string> = {
  Pending: "buy-offer-badge buy-offer-badge--pending",
  "Counter Offer": "buy-offer-badge buy-offer-badge--counter",
  Accepted: "buy-offer-badge buy-offer-badge--accepted",
  Rejected: "buy-offer-badge buy-offer-badge--rejected",
};

function AccountPage() {
  const { ready, customer } = useCustomerSession();
  const { tab: tabParam, chat } = Route.useSearch();
  const tab = tabParam ?? "profile";
  const [counts, setCounts] = useState({
    saved: 0,
    chats: 0,
    offers: 0,
    listings: 0,
    leads: 0,
  });
  // Unread dealer messages drive the red badge on My Chats.
  const unreadChats = useUnreadChats("buyer");
  // A Google session can arrive a moment after the local profile bridge. Give
  // Supabase one look before treating the visitor as signed out.
  const [authFallbackChecked, setAuthFallbackChecked] = useState(false);

  useEffect(() => {
    setCounts(dashboardCounts());
  }, [tab, customer]);

  useEffect(() => {
    if (!ready || customer) {
      setAuthFallbackChecked(true);
      return;
    }
    const client = supabaseClient();
    if (!client) {
      setAuthFallbackChecked(true);
      return;
    }
    let active = true;
    void client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        const user = data.session?.user;
        if (user?.app_metadata?.provider === "google" && user.email) {
          signInWithOAuthProfile({
            email: user.email,
            name: (user.user_metadata?.["full_name"] as string) ?? user.user_metadata?.["name"],
          });
        }
        setAuthFallbackChecked(true);
      })
      .catch(() => {
        if (active) setAuthFallbackChecked(true);
      });
    return () => {
      active = false;
    };
  }, [ready, customer]);

  if (!ready || (!customer && !authFallbackChecked)) {
    return (
      <div className="mw-sell mw-acct">
        <SiteHeader pills />
        <main className="mw-acct-main">
          <div className="home-container">
            <div className="mw-acct-gate" data-testid="account-loading">
              <p className="mw-acct-gate-text">Checking your account…</p>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  // Route protection: no session → the login screen, never the dashboard.
  if (!customer) return <Navigate to="/login" replace />;

  const firstName = customer.name.split(" ")[0] ?? customer.name;
  const countFor = (id: AccountTab) => {
    if (id === "favorites") return counts.saved;
    if (id === "ads") return counts.listings;
    if (id === "requests") return counts.leads;
    if (id === "chats") return unreadChats;
    return null;
  };

  return (
    <div className="mw-sell mw-acct">
      <SiteHeader pills />
      <main className="mw-acct-main" data-testid="account-dashboard">
        <div className="home-container">
          <header className="mw-acct-hero">
            <div>
              <p className="mw-sell-hero-kicker">
                <span /> My account
              </p>
              <h1 className="mw-sell-hero-title">
                Hello, <em>{firstName}</em>
              </h1>
              <p className="mw-acct-hero-sub">
                {customer.mobile ? maskMobile(customer.mobile) : customer.email} · {customer.city}
              </p>
            </div>
            <div className="mw-acct-hero-actions">
              <NotificationPermissionButton />
              <button
                type="button"
                className="mw-acct-ghostbtn"
                data-testid="sign-out"
                onClick={() => signOut()}
              >
                <LogOut size={15} aria-hidden="true" /> Sign out
              </button>
            </div>
          </header>

          <div className="mw-acct-grid">
            <nav className="mw-acct-nav" aria-label="Dashboard sections">
              {TABS.map((item) => {
                const Icon = item.icon;
                const count = countFor(item.id);
                return (
                  <Link
                    key={item.id}
                    to="/account"
                    search={{ tab: item.id }}
                    className="mw-acct-nav-btn"
                    data-testid="account-tab"
                    data-tab={item.id}
                    data-active={tab === item.id ? "true" : "false"}
                    aria-current={tab === item.id ? "page" : undefined}
                  >
                    <span className="mw-acct-nav-icon">
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <span className="mw-acct-nav-text">
                      <span className="mw-acct-nav-label">{item.label}</span>
                      <span className="mw-acct-nav-blurb">{item.blurb}</span>
                    </span>
                    {count !== null && count > 0 && (
                      <span
                        className="mw-acct-nav-count"
                        data-alert={item.id === "chats" ? "true" : "false"}
                        data-testid={`account-tab-count-${item.id}`}
                      >
                        {count}
                      </span>
                    )}
                  </Link>
                );
              })}

              <div className="mw-acct-nav-foot">
                <span className="mw-acct-avatar mw-acct-avatar--sm" aria-hidden="true">
                  {customer.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="mw-acct-nav-foot-text">
                  <span className="mw-acct-nav-foot-name">{customer.name}</span>
                  <span className="mw-acct-nav-foot-meta">
                    {customer.mobile ? maskMobile(customer.mobile) : customer.email}
                  </span>
                </span>
              </div>
            </nav>

            <section className="mw-acct-panel" data-testid="account-panel" data-panel={tab}>
              {tab === "profile" && <ProfileTab customer={customer} />}
              {tab === "orders" && <OrdersTab />}
              {tab === "favorites" && <FavoritesTab />}
              {tab === "chats" && <ChatsTab selectedId={chat} />}
              {tab === "ads" && <AdsTab />}
              {tab === "requests" && <RequestsTab />}
              {tab === "garage" && <GarageTab mobile={customer.mobile} />}
            </section>
          </div>
        </div>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}

/* ------------------------------------------------------------- tab: profile */

function ProfileTab({ customer }: { customer: CustomerProfile }) {
  const [form, setForm] = useState({
    name: customer.name,
    email: customer.email,
    city: customer.city,
    mobile: customer.mobile,
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm({
      name: customer.name,
      email: customer.email,
      city: customer.city,
      mobile: customer.mobile,
    });
  }, [customer]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = updateProfile({
      currentMobile: customer.mobile,
      currentEmail: customer.email,
      ...form,
    });
    if (!result.ok) {
      setError(result.error);
      setSaved(false);
      return;
    }
    setError(null);
    setSaved(true);
  };

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">My Profile</h2>
          <p className="mw-acct-panel-sub">
            Your name, email, city and mobile number — used on everything you send us.
          </p>
        </div>
      </div>

      <LoyaltyWalletCard mobile={customer.mobile} />

      <form className="mw-acct-form" onSubmit={submit} noValidate>
        <div className="mw-acct-field">
          <label className="mw-acct-label" htmlFor="account-name">
            Full name
          </label>
          <input
            id="account-name"
            data-testid="profile-name"
            className="mw-acct-input"
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value });
              setSaved(false);
              setError(null);
            }}
          />
        </div>
        <div className="mw-acct-field">
          <label className="mw-acct-label" htmlFor="account-mobile">
            Mobile number <span className="mw-acct-required">Required</span>
          </label>
          <input
            id="account-mobile"
            data-testid="profile-mobile"
            className="mw-acct-input"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={10}
            placeholder="98765 43210"
            required
            value={form.mobile}
            onChange={(event) => {
              setForm({ ...form, mobile: event.target.value.replace(/\D/g, "").slice(0, 10) });
              setSaved(false);
              setError(null);
            }}
          />
          {!customer.mobile ? (
            <p className="mw-acct-note">
              Add your mobile once so dealers and our team can reach you about offers and enquiries.
            </p>
          ) : null}
        </div>
        <div className="mw-acct-field">
          <label className="mw-acct-label" htmlFor="account-email">
            Email
          </label>
          <input
            id="account-email"
            data-testid="profile-email"
            className="mw-acct-input"
            type="email"
            value={form.email}
            onChange={(event) => {
              setForm({ ...form, email: event.target.value });
              setSaved(false);
              setError(null);
            }}
          />
        </div>
        <div className="mw-acct-field">
          <label className="mw-acct-label" htmlFor="account-city">
            City
          </label>
          <input
            id="account-city"
            data-testid="profile-city"
            className="mw-acct-input"
            value={form.city}
            onChange={(event) => {
              setForm({ ...form, city: event.target.value });
              setSaved(false);
              setError(null);
            }}
          />
        </div>

        <div className="mw-acct-form-foot">
          <button
            type="submit"
            className="mw-acct-cta mw-acct-cta--inline"
            data-testid="save-profile"
          >
            Save changes <Check size={16} aria-hidden="true" />
          </button>
          <p className="mw-acct-note">Member since {formatWhen(customer.createdAt)}</p>
        </div>

        {error && (
          <p className="mw-acct-error" role="alert" data-testid="profile-error">
            {error}
          </p>
        )}
        {saved && !error && (
          <p className="mw-acct-success" role="status" data-testid="profile-saved">
            Profile updated.
          </p>
        )}
      </form>
    </>
  );
}

/* ----------------------------------------------------------- tab: favorites */

function FavoritesTab() {
  const { ids, ready, toggle } = useShortlist();

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">My Favorites</h2>
          <p className="mw-acct-panel-sub">Every vehicle you hearted on the Buy page.</p>
        </div>
        <Link to="/buy" className="mw-acct-inline-link">
          Browse vehicles <ChevronRight size={15} aria-hidden="true" />
        </Link>
      </div>

      {!ready ? (
        <p className="mw-acct-note">Loading your favorites…</p>
      ) : ids.length === 0 ? (
        <div className="mw-acct-empty" data-testid="favorites-empty">
          <Heart size={26} aria-hidden="true" />
          <p className="mw-acct-empty-title">No favorites yet</p>
          <p className="mw-acct-empty-text">
            Tap the heart on any listing and it appears here — ready to compare or make an offer.
          </p>
          <Link to="/buy" className="mw-acct-cta mw-acct-cta--inline">
            Explore the marketplace <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <ul className="mw-acct-rows" data-testid="favorites-list">
          {ids.map((id) => {
            const listing = getBuyListing(id);
            return (
              <li key={id} className="mw-acct-row" data-saved-id={id}>
                <span className="mw-acct-thumb">
                  {listing?.images[0] ? (
                    <img src={listing.images[0]} alt="" aria-hidden="true" loading="lazy" />
                  ) : (
                    <Inbox size={18} aria-hidden="true" />
                  )}
                </span>
                <span className="mw-acct-row-main">
                  <span className="mw-acct-row-title">
                    {listing ? buyListingName(listing) : "Listing no longer available"}
                  </span>
                  <span className="mw-acct-row-meta">
                    {listing
                      ? [
                          lakhLabel(listing.priceLakh),
                          listing.year,
                          listing.kilometres !== null
                            ? `${listing.kilometres.toLocaleString("en-IN")} km`
                            : null,
                          listing.city,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : "This vehicle is no longer in the catalogue."}
                  </span>
                </span>
                <span className="mw-acct-row-actions">
                  {listing && (
                    <Link
                      to="/buy/vehicle/$id"
                      params={{ id: listing.id }}
                      className="mw-acct-row-link"
                    >
                      View <ChevronRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                  <button
                    type="button"
                    className="mw-acct-iconbtn"
                    aria-label={
                      listing
                        ? `Remove ${buyListingName(listing)} from favorites`
                        : "Remove favourite"
                    }
                    data-testid="favorites-remove"
                    onClick={() => toggle(id)}
                  >
                    <Heart size={16} fill="currentColor" aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/* --------------------------------------------------------------- tab: chats */

function ChatsTab({ selectedId }: { selectedId?: string | undefined }) {
  // Real, stored conversations — the dealer's replies land in this list.
  const { chats, loading, error } = useChatInbox("buyer");
  const activeId = selectedId ?? chats[0]?.id ?? null;
  const active = chats.find((chat) => chat.id === activeId) ?? null;
  const listing = active ? getBuyListing(active.vehicleId) : undefined;

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">My Chats</h2>
          <p className="mw-acct-panel-sub">
            Conversations you started with sellers from a listing.
          </p>
        </div>
        <Link
          to="/seller"
          className="mw-acct-cta mw-acct-cta--inline"
          data-testid="chats-seller-desk"
        >
          Seller desk <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <p className="mw-acct-note">Loading your chats…</p>
      ) : error ? (
        <p className="mw-acct-note" data-testid="chats-error">
          {error}
        </p>
      ) : chats.length === 0 ? (
        <div className="mw-acct-empty" data-testid="chats-empty">
          <MessageSquare size={26} aria-hidden="true" />
          <p className="mw-acct-empty-title">No seller chats yet</p>
          <p className="mw-acct-empty-text">
            Open any vehicle and use “Chat with seller” — the conversation appears here.
          </p>
          <Link to="/buy" className="mw-acct-cta mw-acct-cta--inline">
            Find a vehicle <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="mw-acct-chat">
          <ul className="mw-acct-chat-list" data-testid="chat-list">
            {chats.map((chat) => {
              const chatListing = getBuyListing(chat.vehicleId);
              const name = chatListing ? buyListingName(chatListing) : chat.vehicleLabel;
              return (
                <li key={chat.id}>
                  <Link
                    to="/account"
                    search={{ tab: "chats", chat: chat.id }}
                    className="mw-acct-chat-thread"
                    data-testid="chat-thread"
                    data-chat-id={chat.id}
                    data-unread={chat.unread}
                    data-active={chat.id === activeId ? "true" : "false"}
                  >
                    <span className="mw-acct-chat-avatar" aria-hidden="true">
                      {name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="mw-acct-chat-thread-main">
                      <span className="mw-acct-chat-name">{name}</span>
                      <span className="mw-acct-chat-preview">
                        {chat.lastSenderRole === "dealer" ? "Seller: " : ""}
                        {chat.lastMessage}
                      </span>
                    </span>
                    {chat.unread > 0 ? (
                      <span className="mw-chat-badge" data-testid="chat-unread">
                        {chat.unread}
                      </span>
                    ) : null}
                    <span className="mw-acct-chat-time">{formatWhen(chat.lastMessageAt)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="mw-acct-chat-window" data-testid="chat-window">
            <div className="mw-acct-chat-head">
              <span className="mw-acct-chat-avatar" aria-hidden="true">
                {(listing ? buyListingName(listing) : "S").slice(0, 1).toUpperCase()}
              </span>
              <span className="mw-acct-chat-head-text">
                <span className="mw-acct-chat-name">
                  {listing ? buyListingName(listing) : "Seller"}
                </span>
                <span className="mw-acct-chat-status">
                  {listing ? `${listing.model} Seller · replies appear live` : "Seller"}
                </span>
              </span>
            </div>

            {listing ? (
              <ChatThreadView
                listing={listing}
                chatId={active?.id ?? null}
                role="buyer"
                quickReplies={BUYER_QUICK_REPLIES}
              />
            ) : (
              <p className="mw-acct-chat-hint">Select a conversation to continue.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/* ----------------------------------------------------------------- tab: ads */

const EMPTY_EDIT = { name: "", price: "", city: "", category: "" };

function AdsTab() {
  const [ads, setAds] = useState<OwnListing[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState(EMPTY_EDIT);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = () => setAds(ownListings());

  useEffect(() => {
    refresh();
  }, []);

  const startEdit = (ad: OwnListing) => {
    setEditingId(ad.id);
    setDraft({
      name: ad.name,
      price: ad.expectedPrice,
      city: ad.location,
      category: ad.category,
    });
    setConfirmId(null);
    setError(null);
    setNotice(null);
  };

  const saveEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingId) return;
    const result = updateOwnListing(editingId, draft);
    if (!result.ok) {
      setError(result.error ?? "Your changes could not be saved.");
      return;
    }
    setEditingId(null);
    setError(null);
    setNotice("Ad updated.");
    refresh();
  };

  const remove = (id: string) => {
    const result = deleteOwnListing(id);
    if (!result.ok) {
      setError(result.error ?? "This ad could not be deleted.");
      return;
    }
    setConfirmId(null);
    setError(null);
    setNotice("Ad deleted.");
    refresh();
  };

  const toggleStatus = (ad: OwnListing) => {
    const next = ad.status === "Active" ? "Sold" : "Active";
    const result = setOwnListingStatus(ad.id, next);
    if (!result.ok) {
      setError(result.error ?? "The status could not be saved.");
      return;
    }
    setError(null);
    refresh();
  };

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">My Ads</h2>
          <p className="mw-acct-panel-sub">Vehicles you listed for sale from the Sell page.</p>
        </div>
        <Link to="/sell-your-car" className="mw-acct-inline-link">
          Post an ad <ChevronRight size={15} aria-hidden="true" />
        </Link>
      </div>

      {ads.length === 0 ? (
        <div className="mw-acct-empty" data-testid="ads-empty">
          <Store size={26} aria-hidden="true" />
          <p className="mw-acct-empty-title">No ads yet</p>
          <p className="mw-acct-empty-text">
            Post a vehicle on the Sell page — it shows here with its price and status.
          </p>
          <Link to="/sell-your-car" className="mw-acct-cta mw-acct-cta--inline">
            Sell a vehicle <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <ul className="mw-acct-rows" data-testid="ads-list">
          {ads.map((ad) => {
            const editing = editingId === ad.id;
            const confirming = confirmId === ad.id;
            return (
              <li key={ad.id} className="mw-acct-row" data-ad-id={ad.id}>
                <span className="mw-acct-thumb">
                  {ad.photo ? (
                    <img src={ad.photo} alt="" aria-hidden="true" loading="lazy" />
                  ) : (
                    <Store size={18} aria-hidden="true" />
                  )}
                </span>

                {editing ? (
                  <form className="mw-acct-edit" onSubmit={saveEdit} data-testid="ad-edit-form">
                    <div className="mw-acct-field">
                      <label className="mw-acct-label" htmlFor={`ad-title-${ad.id}`}>
                        Title
                      </label>
                      <input
                        id={`ad-title-${ad.id}`}
                        className="mw-acct-input"
                        data-testid="ad-edit-name"
                        value={draft.name}
                        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                      />
                    </div>
                    <div className="mw-acct-field">
                      <label className="mw-acct-label" htmlFor={`ad-price-${ad.id}`}>
                        Price
                      </label>
                      <input
                        id={`ad-price-${ad.id}`}
                        className="mw-acct-input"
                        data-testid="ad-edit-price"
                        inputMode="numeric"
                        value={draft.price}
                        onChange={(event) => setDraft({ ...draft, price: event.target.value })}
                      />
                    </div>
                    <div className="mw-acct-field">
                      <label className="mw-acct-label" htmlFor={`ad-city-${ad.id}`}>
                        City
                      </label>
                      <input
                        id={`ad-city-${ad.id}`}
                        className="mw-acct-input"
                        data-testid="ad-edit-city"
                        value={draft.city}
                        onChange={(event) => setDraft({ ...draft, city: event.target.value })}
                      />
                    </div>
                    <div className="mw-acct-field">
                      <label className="mw-acct-label" htmlFor={`ad-category-${ad.id}`}>
                        Category
                      </label>
                      <input
                        id={`ad-category-${ad.id}`}
                        className="mw-acct-input"
                        data-testid="ad-edit-category"
                        value={draft.category}
                        onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                      />
                    </div>
                    <div className="mw-acct-edit-actions">
                      <button
                        type="submit"
                        className="mw-acct-cta mw-acct-cta--inline"
                        data-testid="ad-edit-save"
                      >
                        Save ad
                      </button>
                      <button
                        type="button"
                        className="mw-acct-ghostbtn mw-acct-ghostbtn--sm"
                        data-testid="ad-edit-cancel"
                        onClick={() => {
                          setEditingId(null);
                          setError(null);
                        }}
                      >
                        <X size={14} aria-hidden="true" /> Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <span className="mw-acct-row-main">
                      <span className="mw-acct-row-title">
                        {ad.name || "Vehicle"}
                        <span
                          className={`mw-acct-status mw-acct-status--${ad.status === "Sold" ? "done" : "progress"}`}
                          data-testid="ad-status"
                        >
                          {ad.status}
                        </span>
                      </span>
                      <span className="mw-acct-row-meta">
                        {[ad.category, ad.year, ad.location].filter(Boolean).join(" · ")}
                      </span>
                      <span className="mw-acct-row-note">
                        {ad.expectedPrice ? priceLabel(ad.expectedPrice) : "Price on request"} ·
                        Posted {formatWhen(ad.createdAt)}
                      </span>
                    </span>
                    <span className="mw-acct-row-actions">
                      <button
                        type="button"
                        className="mw-acct-ghostbtn mw-acct-ghostbtn--sm"
                        data-testid="ad-edit"
                        onClick={() => startEdit(ad)}
                      >
                        <Pencil size={13} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="mw-acct-ghostbtn mw-acct-ghostbtn--sm"
                        data-testid="ad-toggle-status"
                        onClick={() => toggleStatus(ad)}
                      >
                        {ad.status === "Active" ? "Mark sold" : "Mark active"}
                      </button>
                      {confirming ? (
                        <span className="mw-acct-confirm">
                          <button
                            type="button"
                            className="mw-acct-ghostbtn mw-acct-ghostbtn--sm mw-acct-ghostbtn--danger"
                            data-testid="ad-delete-confirm"
                            onClick={() => remove(ad.id)}
                          >
                            <Trash2 size={13} aria-hidden="true" /> Delete
                          </button>
                          <button
                            type="button"
                            className="mw-acct-ghostbtn mw-acct-ghostbtn--sm"
                            data-testid="ad-delete-cancel"
                            onClick={() => setConfirmId(null)}
                          >
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="mw-acct-ghostbtn mw-acct-ghostbtn--sm"
                          data-testid="ad-delete"
                          onClick={() => {
                            setConfirmId(ad.id);
                            setError(null);
                            setNotice(null);
                          }}
                        >
                          <Trash2 size={13} aria-hidden="true" /> Delete
                        </button>
                      )}
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p className="mw-acct-error" role="alert" data-testid="ads-error">
          {error}
        </p>
      )}
      {notice && !error && (
        <p className="mw-acct-success" role="status" data-testid="ads-notice">
          {notice}
        </p>
      )}
    </>
  );
}

/* ------------------------------------------------------------ tab: requests */

/* -------------------------------------------------------------- tab: orders */

const ticketStatus = (status: string) => (status === "resolved" ? "Resolved" : "With our team");

function OrdersTab() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [issueType, setIssueType] = useState<IssueType>("wrong_item");
  const [detail, setDetail] = useState("");
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // History comes from the API, not from this device: the server decides which
  // orders belong to the signed-in customer.
  useEffect(() => {
    let live = true;
    setOrders(null);
    setError(null);
    void listMyOrders().then((result) => {
      if (!live) return;
      if (result.ok) {
        setOrders(result.data);
      } else {
        setOrders([]);
        setError(result.message);
      }
    });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  /** Re-read the order book after a policy action (return, exchange, accept). */
  const refreshOrders = async () => {
    const result = await listMyOrders();
    if (result.ok) setOrders(result.data);
  };

  const submitExchange = async (input: { orderId: string; reason: string; note: string }) => {
    const result = requestExchange({
      orderId: input.orderId,
      reason: input.reason as ExchangeReason,
      note: input.note,
    });
    if (!result.ok) return result.error;
    await refreshOrders();
    setNotice(
      `Doorstep exchange requested for ${input.orderId} — the delivery partner swaps the part before leaving. No refund.`,
    );
    return null;
  };

  const openReport = (orderId: string) => {
    setReportFor(orderId);
    setIssueType("wrong_item");
    setDetail("");
    setFormError(null);
    setNotice(null);
  };

  const submitReport = async (order: Order) => {
    if (detail.trim().length < 10) {
      setFormError("Tell us what went wrong in at least 10 characters.");
      return;
    }
    setSending(true);
    setFormError(null);
    const result = await reportOrderIssue({
      orderId: order.id,
      issueType,
      description: detail.trim(),
    });
    setSending(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    // The endpoint returns the new ticket, so re-read the history to show it
    // beside the order together with anything else the shop changed.
    const refreshed = await listMyOrders();
    if (refreshed.ok) setOrders(refreshed.data);
    setReportFor(null);
    setNotice(
      `Report sent for ${orderRefLabel(order)}. Our team will get back to you on your mobile.`,
    );
  };

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">My Orders</h2>
          <p className="mw-acct-panel-sub">
            Every parts and vehicle-decor order you have paid for, with its status — and a help desk
            report if something arrived wrong or damaged.
          </p>
        </div>
      </div>

      {notice && (
        <p className="mw-acct-success" data-testid="order-notice">
          {notice}
        </p>
      )}

      {error ? (
        <div className="mw-acct-empty" data-testid="orders-error">
          <PackageSearch size={26} aria-hidden="true" />
          <p className="mw-acct-empty-title">Order history is unavailable</p>
          <p className="mw-acct-empty-text">{error}</p>
          <button
            type="button"
            className="mw-acct-cta mw-acct-cta--inline"
            onClick={() => setReloadKey((key) => key + 1)}
          >
            Try again
          </button>
        </div>
      ) : orders === null ? (
        <p className="mw-acct-note">Loading your orders…</p>
      ) : orders.length === 0 ? (
        <div className="mw-acct-empty" data-testid="orders-empty">
          <ShoppingBag size={26} aria-hidden="true" />
          <p className="mw-acct-empty-title">No orders yet</p>
          <p className="mw-acct-empty-text">
            Parts and decor you buy with prepaid checkout appear here with their order ID.
          </p>
          <Link to="/accessories" className="mw-acct-cta mw-acct-cta--inline">
            Shop parts <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <ul className="mw-orders" data-testid="orders-list">
          {orders.map((order) => {
            const reporting = reportFor === order.id;
            return (
              <li
                className="mw-order-card"
                key={order.id}
                data-testid="order-card"
                data-order-ref={orderRefLabel(order)}
                data-order-status={order.status}
              >
                <div className="mw-order-head">
                  <span className="mw-order-ref">{orderRefLabel(order)}</span>
                  <span
                    className={`mw-acct-status mw-acct-status--${statusTone(order.status)}`}
                    data-testid="order-status"
                  >
                    {statusLabel(order.status)}
                  </span>
                  <span className="mw-order-total">{rupeesFrom(order.total_amount)}</span>
                </div>

                <p className="mw-order-meta">
                  {order.item_type === "decor" ? "Vehicle decor" : "Parts"}
                  {order.created_at ? ` · ${orderDate(order.created_at)}` : ""}
                  {order.shop?.name ? ` · ${order.shop.name}` : ""}
                </p>

                <ul className="mw-order-items">
                  {order.items.map((item) => (
                    <li key={item.id}>
                      <span className="mw-order-item-name">{item.name ?? item.product_id}</span>
                      <span className="mw-order-item-qty">×{item.quantity}</span>
                      <span className="mw-order-item-price">
                        {rupeesFrom(item.price * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.tracking || order.fitter ? (
                  <div className="mw-order-delivery" data-testid="order-delivery">
                    <span className="mw-order-delivery-label">Delivery</span>
                    {order.tracking ? (
                      <span data-testid="order-tracking">
                        Tracking ID <strong>{order.tracking}</strong>
                        {order.tracking === "Self Delivery" ? " · partner rider" : ""}
                      </span>
                    ) : (
                      <span>Tracking ID is added by the shop when it dispatches.</span>
                    )}
                    {order.fitter ? (
                      <span data-testid="order-fitter">
                        Fitter assigned: <strong>{order.fitter.name}</strong>
                        {order.fitter.business ? ` (${order.fitter.business})` : ""} · fitting{" "}
                        {rupeesFrom(order.fitter.charge)} ·{" "}
                        {order.fitter.status === "Confirmed"
                          ? "job confirmed"
                          : "awaiting confirmation"}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <OrderPolicyBlock
                  order={order}
                  onAction={(message) => {
                    setNotice(message);
                    void refreshOrders();
                  }}
                  onExchange={submitExchange}
                />

                {order.tickets.length > 0 && (
                  <ul className="mw-order-tickets" data-testid="order-tickets">
                    {order.tickets.map((ticket) => (
                      <li
                        key={ticket.id}
                        className="mw-order-ticket"
                        data-ticket-status={ticket.status}
                      >
                        <span className="mw-order-ticket-title">
                          <LifeBuoy size={14} aria-hidden="true" /> {issueLabel(ticket.issue_type)}
                          <span
                            className={`mw-acct-status mw-acct-status--${
                              ticket.status === "resolved" ? "done" : "pending"
                            }`}
                          >
                            {ticketStatus(ticket.status)}
                          </span>
                        </span>
                        {ticket.resolution_note && (
                          <span className="mw-order-ticket-note">
                            Our reply: {ticket.resolution_note}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {reporting ? (
                  <div className="mw-order-report" data-testid="report-issue-form">
                    <label className="mw-order-field">
                      <span>What went wrong?</span>
                      <select
                        value={issueType}
                        onChange={(event) => setIssueType(event.target.value as IssueType)}
                        data-testid="report-issue-type"
                      >
                        {ISSUE_TYPES.map((type) => (
                          <option key={type.id} value={type.id}>
                            {type.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="mw-order-field">
                      <span>Tell us more</span>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={detail}
                        placeholder="e.g. The left tail lamp arrived cracked."
                        onChange={(event) => setDetail(event.target.value)}
                        data-testid="report-issue-text"
                      />
                    </label>
                    {formError && (
                      <p className="mw-acct-error" data-testid="report-issue-error">
                        {formError}
                      </p>
                    )}
                    <div className="mw-order-report-actions">
                      <button
                        type="button"
                        className="mw-acct-cta mw-acct-cta--inline"
                        disabled={sending}
                        onClick={() => void submitReport(order)}
                        data-testid="report-issue-submit"
                      >
                        {sending ? "Sending…" : "Send to help desk"}
                      </button>
                      <button
                        type="button"
                        className="mw-order-cancel"
                        onClick={() => setReportFor(null)}
                      >
                        <X size={14} aria-hidden="true" /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mw-order-report-btn"
                    onClick={() => openReport(order.id)}
                    data-testid="report-issue-open"
                  >
                    <LifeBuoy size={15} aria-hidden="true" /> Report a wrong or damaged item
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mw-acct-hint">
        Orders are stored server-side against your Motor Wallah account on this browser, so they
        survive clearing the cache. Help desk reports reach our team with the order ID attached.
      </p>
    </>
  );
}

function RequestsTab() {
  const [leads, setLeads] = useState<TrackedLead[]>([]);
  const [offers, setOffers] = useState<ListingOffer[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLeads(trackedLeads());
    setOffers(listOffers());
    setLoaded(true);
  }, []);

  return (
    <>
      <div className="mw-acct-panel-head">
        <div>
          <h2 className="mw-acct-panel-title">My Requests</h2>
          <p className="mw-acct-panel-sub">
            Everything you have sent us — finance, insurance, service, franchise and offers — with
            its reference ID and status.
          </p>
        </div>
      </div>

      {!loaded ? (
        <p className="mw-acct-note">Loading your requests…</p>
      ) : leads.length === 0 && offers.length === 0 ? (
        <div className="mw-acct-empty" data-testid="requests-empty">
          <ClipboardList size={26} aria-hidden="true" />
          <p className="mw-acct-empty-title">No requests yet</p>
          <p className="mw-acct-empty-text">
            Submit a finance, insurance, service or franchise form — its reference ID and status are
            tracked here.
          </p>
          <Link to="/finance" className="mw-acct-cta mw-acct-cta--inline">
            Check finance eligibility <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <>
          {leads.length > 0 && (
            <ul className="mw-acct-rows" data-testid="requests-list">
              {leads.map((lead) => (
                <li key={lead.id} className="mw-acct-row" data-lead-kind={lead.kind}>
                  <span className="mw-acct-row-main">
                    <span className="mw-acct-row-title">
                      {lead.label}
                      <span
                        className={`mw-acct-status mw-acct-status--${lead.tone}`}
                        data-testid="lead-status"
                        data-status={lead.status}
                      >
                        {lead.status}
                      </span>
                    </span>
                    <span className="mw-acct-row-meta">
                      {[lead.title, lead.detail].filter(Boolean).join(" · ")}
                    </span>
                    <span className="mw-acct-row-note">
                      {lead.reference ? (
                        <>
                          Reference <strong className="mw-acct-ref">{lead.reference}</strong>
                        </>
                      ) : (
                        "Reference ID shared by our team"
                      )}{" "}
                      {lead.estimateTotal !== null ? (
                        <>
                          · Final estimate{" "}
                          <strong className="mw-acct-ref">{rupees(lead.estimateTotal)}</strong>
                        </>
                      ) : null}
                      {lead.workshopName ? <> · {lead.workshopName}</> : null} ·{" "}
                      {formatWhen(lead.createdAt)}
                    </span>
                  </span>
                  <span className="mw-acct-row-actions">
                    <a href={lead.href} className="mw-acct-row-link">
                      Track <ChevronRight size={15} aria-hidden="true" />
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {offers.length > 0 && (
            <div className="mw-acct-section">
              <h3 className="mw-acct-section-title">
                <BadgeIndianRupee size={16} aria-hidden="true" /> Offers you made
              </h3>
              <ul className="mw-acct-rows" data-testid="offers-list">
                {offers.map((offer) => (
                  <li key={offer.id} className="mw-acct-row" data-offer-id={offer.id}>
                    <span className="mw-acct-row-main">
                      <span className="mw-acct-row-title">
                        {offer.listingName}
                        <span className={OFFER_CLASS[offer.status]} data-testid="offer-status">
                          {offer.status}
                        </span>
                      </span>
                      <span className="mw-acct-row-meta">
                        {rupees(offer.amount)} · asking {lakhLabel(offer.askingLakh)} ·{" "}
                        {offer.categoryLabel} · {offer.city}
                      </span>
                      <span className="mw-acct-row-note">
                        Offered on {formatWhen(offer.createdAt)}
                      </span>
                    </span>
                    <span className="mw-acct-row-actions">
                      <Link
                        to="/buy/vehicle/$id"
                        params={{ id: offer.listingId }}
                        className="mw-acct-row-link"
                      >
                        View <ChevronRight size={15} aria-hidden="true" />
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <p className="mw-acct-hint">
        Workshop enquiries and estimates come from the records stored on this device. Service
        bookings without a workshop checklist keep the mock timeline; our team confirms the rest
        when they contact you.
      </p>
    </>
  );
}
