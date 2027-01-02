import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Hammer,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { LoyaltyCheckout, commitLoyaltyRedemption } from "@/components/site/LoyaltyCheckout";
import { PLATFORM_FEE, earnFromOrder } from "@/lib/loyalty";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { BUY_CATEGORY_LIST, getBuyCategory, type BuyCategoryId } from "@/lib/buy-catalog";
import { registeredFitters, fitterOptionLabel, type Fitter } from "@/lib/fitters";
import { LocationFilterBar } from "@/components/site/LocationFilterBar";
import {
  sameCity,
  useLocationPrefs,
  withinNearbyRadius,
} from "@/lib/location-prefs";
import { submitLead } from "@/lib/leads";
import { placeOrder as saveOrderToApi } from "@/lib/orders-api";
import { placeShopOrder } from "@/lib/shop-orders";
import { payPrepaid } from "@/lib/razorpay-checkout";
import {
  buildDecorProducts,
  decorCategoriesFor,
  decorCategoryFor,
  decorIconFor,
  cartCount,
  cartTotal,
  newDecorOrderId,
  readDecorCart,
  rupees,
  writeDecorCart,
  type DecorCartLine,
} from "@/lib/decor-store";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";

const TITLE = "Vehicle Decor — Interior, Exterior & Accessories with Fitters | Motor Wallah";
const DESCRIPTION =
  "Pick your vehicle, choose a decor category and shop seat covers, body kits, LEDs and audio — with a Contact Fitter button for professional installation from Motor Wallah.";

export const Route = createFileRoute("/decor")({
  validateSearch: (search: Record<string, unknown>): DecorSearch => {
    const step = search["step"];
    const cat = search["cat"];
    const dec = search["dec"];
    return {
      step:
        step === "decor" || step === "shop" || step === "checkout" || step === "done"
          ? step
          : undefined,
      cat: isCategoryId(cat) ? cat : undefined,
      dec: typeof dec === "string" ? dec : undefined,
    };
  },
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
  component: Page,
});

type DecorSearch = {
  /** URL-driven steps: /decor = vehicle grid, then decor categories,
   *  shop, checkout, done — always in that order. */
  step?: "decor" | "shop" | "checkout" | "done" | undefined;
  cat?: BuyCategoryId | undefined;
  dec?: string | undefined;
};

const isCategoryId = (value: unknown): value is BuyCategoryId =>
  typeof value === "string" && BUY_CATEGORY_LIST.some((c) => c.id === value);

const STEP_STRIP = ["Vehicle", "Decor Category", "Products", "Cart & Fitter"] as const;

type Step = "vehicle" | "decor" | "shop" | "checkout" | "done";

type Order = {
  id: string;
  name: string;
  mobile: string;
  total: number;
  items: number;
  paymentId?: string | undefined;
  /** Server-side `MW-DCR-…` reference once the order row exists. */
  orderRef?: string | undefined;
  /** Why the order row could not be saved, when that happened. */
  syncNote?: string | undefined;
  /** The fitter the customer booked for the installation. */
  fitterName?: string | undefined;
  fitterCharge?: number | undefined;
};

type PriceBand = "all" | "u1000" | "1000-5000" | "o5000";

const PRICE_BANDS: { id: PriceBand; label: string }[] = [
  { id: "all", label: "All prices" },
  { id: "u1000", label: "Under ₹1,000" },
  { id: "1000-5000", label: "₹1,000 – ₹5,000" },
  { id: "o5000", label: "Above ₹5,000" },
];

const inBand = (price: number, band: PriceBand) =>
  band === "all"
    ? true
    : band === "u1000"
      ? price < 1000
      : band === "1000-5000"
        ? price >= 1000 && price <= 5000
        : price > 5000;

function Page() {
  const navigate = useNavigate();
  const { step, cat, dec } = Route.useSearch();
  const prefs = useLocationPrefs();
  const savedCity = prefs.city;

  const [cart, setCart] = useState<DecorCartLine[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [band, setBand] = useState<PriceBand>("all");
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [minRating, setMinRating] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [paying, setPaying] = useState(false);
  // Rupees of platform fee the customer chose to waive with loyalty points.
  const [loyaltyDiscount, setLoyaltyDiscount] = useState(0);

  // Decor must be fitted: checkout collects a registered fitter and shows the
  // fitting charge that fitter quoted.
  const [allFitters, setAllFitters] = useState<Fitter[]>([]);
  const [fitterId, setFitterId] = useState("");
  useEffect(() => setAllFitters(registeredFitters()), []);

  // Decor partners are filtered by the saved city. Nearby (10 km / 20 km) is
  // offered only when the selected city has no decor partner.
  const cityFitters = useMemo(
    () => (savedCity ? allFitters.filter((f) => sameCity(f.city, savedCity)) : allFitters),
    [allFitters, savedCity],
  );
  const nearby10Fitters = useMemo(
    () =>
      savedCity
        ? allFitters.filter((f) => withinNearbyRadius({ city: f.city }, prefs, 10))
        : [],
    [allFitters, savedCity, prefs],
  );
  const nearby20Fitters = useMemo(
    () =>
      savedCity
        ? allFitters.filter((f) => withinNearbyRadius({ city: f.city }, prefs, 20))
        : [],
    [allFitters, savedCity, prefs],
  );
  const useNearbyFitters = Boolean(
    savedCity && cityFitters.length === 0 && prefs.radius,
  );
  const visibleFitters = useMemo(() => {
    if (!savedCity) return allFitters;
    if (cityFitters.length > 0 || !prefs.radius) return cityFitters;
    return prefs.radius === 10 ? nearby10Fitters : nearby20Fitters;
  }, [allFitters, savedCity, cityFitters, prefs.radius, nearby10Fitters, nearby20Fitters]);
  const chosenFitter = visibleFitters.find((fitter) => fitter.id === fitterId) ?? null;

  // A previous pick from another city must not stay selected.
  useEffect(() => {
    if (fitterId && !visibleFitters.some((fitter) => fitter.id === fitterId)) setFitterId("");
  }, [fitterId, visibleFitters]);

  // Contact Fitter modal (exclusive to Vehicle Decor).
  const [fitterOpen, setFitterOpen] = useState(false);
  const [fitterSent, setFitterSent] = useState(false);
  const [fitterProduct, setFitterProduct] = useState<string | null>(null);

  // Seller / fitter enrollment modal.
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerSent, setRegisterSent] = useState(false);

  const pendingScroll = useRef<string | null>(null);

  // Cart survives step navigation (per device).
  useEffect(() => setCart(readDecorCart()), []);
  const updateCart = (lines: DecorCartLine[]) => {
    setCart(lines);
    writeDecorCart(lines);
  };

  const vehicle = getBuyCategory(cat) ?? null;
  // Without an explicit step the first screen is ALWAYS the vehicle grid.
  const activeStep: Step = step ?? "vehicle";
  // Only categories actually offered for this vehicle (Bikes/Tractors differ).
  const vehicleDecorCategories = vehicle ? decorCategoriesFor(vehicle.id) : [];
  const decorCat = decorCategoryFor(vehicle?.id, dec) ?? null;

  const products = useMemo(
    () =>
      activeStep === "shop" && decorCat && vehicle
        ? buildDecorProducts(decorCat.id, vehicle.id)
        : [],
    [activeStep, decorCat, vehicle],
  );

  // Glass filter chips available for the current shelf.
  const brands = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand))).sort(),
    [products],
  );

  const shownProducts = useMemo(
    () =>
      products.filter(
        (p) =>
          inBand(p.price, band) &&
          (brandFilter === "all" || p.brand === brandFilter) &&
          p.rating >= minRating,
      ),
    [products, band, brandFilter, minRating],
  );

  const stepIndex =
    activeStep === "vehicle" ? 0 : activeStep === "decor" ? 1 : activeStep === "shop" ? 2 : 3;

  // Deferred scroll: runs only after the step change has actually rendered.
  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activeStep, cat, dec]);

  // Defensive fallback — every step requires the previous selections.
  useEffect(() => {
    const invalid =
      (activeStep === "decor" && !vehicle) ||
      (activeStep === "shop" && (!vehicle || !decorCat)) ||
      (activeStep === "checkout" && cart.length === 0 && !order) ||
      (activeStep === "done" && !order);
    if (!invalid) return;
    const timer = window.setTimeout(() => {
      navigate({ to: "/decor", search: {}, replace: true });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [activeStep, vehicle, decorCat, cart.length, order, navigate]);

  const go = (search: DecorSearch) => {
    setError(null);
    navigate({ to: "/decor", search });
  };

  const resetFilters = () => {
    setBand("all");
    setBrandFilter("all");
    setMinRating(0);
  };

  const pickVehicle = (id: BuyCategoryId) => {
    pendingScroll.current = "decor-step";
    go({ step: "decor", cat: id });
  };

  const pickDecor = (id: string) => {
    pendingScroll.current = "decor-step";
    resetFilters();
    go({ step: "shop", cat: cat!, dec: id });
  };

  const addLine = (productId: string) => {
    const product = shownProducts.find((p) => p.id === productId);
    if (!product || !decorCat) return;
    const key = `${decorCat.id}:${product.id}`;
    const existing = cart.find((l) => l.key === key);
    const lines = existing
      ? cart.map((l) => (l.key === key ? { ...l, qty: Math.min(9, l.qty + 1) } : l))
      : [
          ...cart,
          {
            key,
            productId: product.id,
            name: product.name,
            price: product.price,
            qty: 1,
            categoryLabel: decorCat.label,
          },
        ];
    updateCart(lines);
    setError(null);
  };

  const setQty = (key: string, delta: number) =>
    updateCart(
      cart
        .map((l) => (l.key === key ? { ...l, qty: Math.max(0, Math.min(9, l.qty + delta)) } : l))
        .filter((l) => l.qty > 0),
    );

  const buyNow = (productId: string) => {
    addLine(productId);
    pendingScroll.current = "decor-step";
    go({ step: "checkout", cat: cat!, dec: dec! });
  };

  const openFitter = (productName?: string) => {
    setFitterProduct(productName ?? null);
    setFitterSent(false);
    setFitterOpen(true);
  };

  const submitFitter = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) =>
      String(data.get(key) ?? "")
        .trim()
        .slice(0, 500);
    const name = value("name");
    const mobile = value("mobile");
    const model = value("model");
    const location = value("location");
    const date = value("date");

    if (!name || !model || !location) {
      setError("Please fill in your name, vehicle model and location.");
      return;
    }
    if (!/^[0-9+ ]{10,15}$/.test(mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    // Saved to the project's lead queue (and CRM endpoint when configured).
    await submitLead({
      type: "decor_fitter",
      source: "vehicle_decor_fitter",
      vehicleName: fitterProduct ? `${fitterProduct}` : `${vehicle?.label ?? ""} decor`,
      name,
      mobile,
      location,
      fields: {
        vehicleCategory: vehicle?.label ?? "",
        vehicleModel: model,
        preferredDate: date,
        product: fitterProduct ?? "General decor installation",
        decorCategory: decorCat?.label ?? "",
      },
    });

    setError(null);
    setFitterSent(true);
  };

  const submitRegistration = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) =>
      String(data.get(key) ?? "")
        .trim()
        .slice(0, 500);
    const name = value("name");
    const shop = value("shop");
    const mobile = value("mobile");
    const role = value("role");

    if (!name || !shop) {
      setError("Please fill in your name and shop name.");
      return;
    }
    if (!/^[0-9+ ]{10,15}$/.test(mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    await submitLead({
      type: "decor_partner",
      source: "vehicle_decor_enrollment",
      name,
      mobile,
      fields: { shopName: shop, role },
    });

    setError(null);
    setRegisterSent(true);
  };

  const placeOrder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) =>
      String(data.get(key) ?? "")
        .trim()
        .slice(0, 500);
    const name = value("name");
    const mobile = value("mobile");
    const city = value("city");
    const email = value("email");

    if (!name || !city) return setError("Please fill in your name and delivery city.");
    if (!/^[0-9+ ]{10,15}$/.test(mobile))
      return setError("Please enter a valid 10-digit mobile number.");
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return setError("That email address does not look right — fix it or leave it blank.");
    if (cart.length === 0) return setError("Your cart is empty.");
    if (visibleFitters.length > 0 && !chosenFitter) {
      return setError("Choose the fitter who will install your decor before paying.");
    }

    // The platform fee is charged on every order, and points waive it — never
    // the price of a product, so the platform's net revenue never drops.
    const grossTotal = cartTotal(cart) + PLATFORM_FEE;
    const total = Math.max(0, grossTotal - loyaltyDiscount);
    const id = newDecorOrderId();

    // Razorpay order -> checkout modal -> signature check on the server. The
    // order is only recorded once the gateway confirms the payment.
    setError(null);
    setPaying(true);
    const payment = await payPrepaid({
      amount: total,
      receipt: id,
      description: `Vehicle decor · ${vehicle?.label ?? "Motor Wallah"}`,
      customer: { name, mobile, city },
      notes: { orderId: id, vehicle: vehicle?.label ?? "" },
      items: cart.map((line) => ({ productId: line.productId, quantity: line.qty })),
      itemType: "decor",
      ...(loyaltyDiscount > 0 ? { loyaltyMobile: mobile } : {}),
    });
    setPaying(false);

    if (payment.status === "cancelled")
      return setError("Payment cancelled — nothing was charged and your cart is still saved.");
    if (payment.status === "unavailable") return setError(payment.message);

    // The paid cart becomes a real order row, which is what the customer's
    // dashboard reads. Money is already captured, so a failure here is reported
    // on the confirmation screen instead of blocking it.
    const placed = await saveOrderToApi({
      itemType: "decor",
      lines: cart.map((line) => ({
        productId: line.productId,
        name: line.name,
        quantity: line.qty,
        price: line.price,
      })),
      delivery: { name, mobile, city, ...(email ? { email } : {}) },
      notes: `Prepaid · Razorpay ${payment.paymentId}`,
    });

    // The order book the decor partner fulfils from, with the booked fitter so
    // the fitter's desk can confirm the job and the customer can track it.
    placeShopOrder({
      id: placed.ok ? placed.order.order_ref : id,
      itemType: "decor",
      items: cart.map((line) => ({
        productId: line.productId,
        name: line.name,
        quantity: line.qty,
        price: line.price,
      })),
      total,
      customerName: name,
      mobile,
      city,
      fitter: chosenFitter
        ? {
            id: chosenFitter.id,
            name: chosenFitter.name,
            business: chosenFitter.business,
            mobile: chosenFitter.mobile,
            city: chosenFitter.city,
            charge: chosenFitter.charge,
          }
        : null,
    });

    // Loyalty: spend the waived fee against this order, then credit 2% of what
    // was actually paid. Idempotent per order id.
    if (loyaltyDiscount > 0) {
      void commitLoyaltyRedemption(mobile, loyaltyDiscount, `decor:${id}`);
    }
    // 2% points are credited by the server in /api/orders from the order total.
    setLoyaltyDiscount(0);

    await submitLead({
      type: "decor_order",
      source: "decor_checkout",
      vehicleName: vehicle?.label ?? undefined,
      name,
      mobile,
      fields: {
        orderId: id,
        payment: "Prepaid only (UPI / Card / Net Banking)",
        vehicleCategory: vehicle?.label ?? "",
        city,
        ...(email ? { email } : {}),
        total: String(total),
        items: cart.map((l) => `${l.name} x${l.qty} (${rupees(l.price)})`).join("; "),
        itemLines: String(cartCount(cart)),
        paymentStatus: "Paid",
        paymentId: payment.paymentId,
        razorpayOrderId: payment.orderId,
        ...(chosenFitter
          ? {
              fitter: `${chosenFitter.name} (${chosenFitter.id})`,
              fittingCharge: String(chosenFitter.charge),
            }
          : {}),
      },
    });

    setOrder({
      id,
      name,
      mobile,
      total,
      items: cartCount(cart),
      paymentId: payment.paymentId,
      orderRef: placed.ok ? placed.order.order_ref : undefined,
      syncNote: placed.ok ? undefined : placed.message,
      ...(chosenFitter ? { fitterName: chosenFitter.name, fitterCharge: chosenFitter.charge } : {}),
    });
    updateCart([]);
    pendingScroll.current = "decor-step";
    go({ step: "done", cat: cat! });
  };

  const whatsapp = whatsappLink("Hi Motor Wallah, I need help with vehicle decor.");
  const count = cartCount(cart);

  return (
    <div id="top" className="mw-sell mw-parts mw-decor min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        {/* ---------------- Hero + step strip ---------------- */}
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Vehicle Decor · Motor Wallah marketplace
            </p>
            <h1 className="mw-sell-hero-title">
              Vehicle <em>Decor</em>
            </h1>
            <p className="mw-sell-hero-text">
              Interior, exterior, lighting, audio and care accessories for every vehicle — order
              online or tap "Contact Fitter" and a nearby fitter will quote the installation.
            </p>
            <div className="mw-sell-hero-actions">
              <button
                type="button"
                className="mw-sell-ghost-btn"
                data-testid="register-open"
                onClick={() => {
                  setRegisterSent(false);
                  setRegisterOpen(true);
                }}
              >
                <Store size={14} /> Register as a Decor Shop / Fitter
              </button>
              <a
                className="mw-sell-ghost-btn"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> WhatsApp Us
              </a>
              <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                <Phone size={14} /> Call {PHONE_DISPLAY}
              </a>
            </div>
            <div className="mw-sell-steps" aria-label="Shopping flow steps">
              {STEP_STRIP.map((label, i) => (
                <span
                  key={label}
                  className={`mw-sell-step${i === stepIndex ? " mw-sell-step--active" : ""}`}
                >
                  {i + 1}. {label}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Floating glass cart button — visible across every step. */}
        <button
          type="button"
          data-testid="cart-button"
          className="mw-parts-cartbtn"
          onClick={() => setDrawerOpen(true)}
          aria-label={`Open cart, ${count} item${count === 1 ? "" : "s"}`}
        >
          <ShoppingCart size={17} aria-hidden="true" />
          <span>Cart</span>
          <strong data-testid="cart-count">{count}</strong>
        </button>

        {/* ---------------- Step 1: vehicle category grid (FIRST screen) ---------------- */}
        {activeStep === "vehicle" && (
          <section
            id="decor-step"
            className="mw-sell-section"
            aria-labelledby="decor-vehicle-title"
          >
            <div className="home-container">
              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 1 · Choose your vehicle
              </p>
              <h2 id="decor-vehicle-title" className="mw-sell-title">
                What are you <span>decorating?</span>
              </h2>
              <p className="mw-sell-text">
                Pick a vehicle category first — we then show decor categories that fit it.
              </p>

              <div className="mw-sell-grid">
                {BUY_CATEGORY_LIST.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-category={item.id}
                    className="mw-sell-cat"
                    onClick={() => pickVehicle(item.id)}
                    aria-label={`Shop decor for ${item.label}`}
                  >
                    <span className="mw-sell-cat-media">
                      <img
                        src={item.image}
                        alt={`${item.label} illustrative vehicle photograph`}
                        width={720}
                        height={450}
                        loading="lazy"
                      />
                    </span>
                    <span className="mw-sell-cat-body">
                      <span className="mw-sell-cat-name">{item.label}</span>
                      <span className="mw-sell-cat-blurb">{item.blurb}</span>
                    </span>
                    <span className="mw-sell-cat-arrow" aria-hidden="true">
                      <ArrowRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 2: decor category grid ---------------- */}
        {activeStep === "decor" && vehicle && (
          <section id="decor-step" className="mw-sell-section" aria-labelledby="decor-cat-title">
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button type="button" className="mw-sell-back" onClick={() => go({})}>
                  <ArrowLeft size={14} /> Change vehicle
                </button>
                <span className="mw-sell-chip">
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>
                    Decor for <small>{vehicle.label}</small>
                  </span>
                </span>
              </div>

              {/* Glass breadcrumb — Bug 1: always name the selected vehicle. */}
              <nav
                className="mw-parts-crumbs"
                aria-label="Store path"
                data-testid="decor-breadcrumb"
              >
                <button type="button" onClick={() => go({})}>
                  Vehicle: {vehicle.label}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <span aria-current="page">Choose Decor Category</span>
              </nav>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 2 · Choose a decor category
              </p>
              <h2 id="decor-cat-title" className="mw-sell-title" data-testid="decor-heading">
                Pick your decor style <span>for {vehicle.label}</span>
              </h2>
              <p className="mw-sell-text">
                Every category opens a storefront of products for {vehicle.label} — with
                professional fitting available.
              </p>

              <div className="mw-parts-cats" data-testid="decor-category-grid">
                {vehicleDecorCategories.map((item) => {
                  const Icon = decorIconFor(item, vehicle.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid="decor-card"
                      className="mw-parts-cat"
                      onClick={() => pickDecor(item.id)}
                    >
                      <span className="mw-parts-cat-icon">
                        <Icon size={30} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                      <span className="mw-parts-cat-name">{item.label}</span>
                      <span className="mw-parts-cat-blurb">{item.blurb}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 3: product listing (e-commerce grid) ---------------- */}
        {activeStep === "shop" && vehicle && decorCat && (
          <section id="decor-step" className="mw-sell-section" aria-labelledby="decor-shop-title">
            <div className="home-container">
              {/* Glass breadcrumb — every earlier step is one click away. */}
              <nav
                className="mw-parts-crumbs"
                aria-label="Store path"
                data-testid="decor-breadcrumb"
              >
                <button type="button" onClick={() => go({})}>
                  Vehicle: {vehicle.label}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <button type="button" onClick={() => go({ step: "decor", cat: cat! })}>
                  Choose Decor Category
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <span aria-current="page">{decorCat.label}</span>
              </nav>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 3 · {decorCat.label}
              </p>
              <h2 id="decor-shop-title" className="mw-sell-title">
                {decorCat.label} <span>for {vehicle.label}</span>
              </h2>

              {/* Glass filter bar — price range, brand and rating. */}
              <div className="mw-parts-filters mw-decor-filters">
                <div className="mw-parts-filter-group" role="group" aria-label="Price range">
                  <span>Price</span>
                  {PRICE_BANDS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      data-testid={`price-${b.id}`}
                      className={band === b.id ? "is-active" : ""}
                      onClick={() => setBand(b.id)}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
                <div className="mw-parts-filter-group" role="group" aria-label="Brand">
                  <span>Brand</span>
                  <button
                    type="button"
                    className={brandFilter === "all" ? "is-active" : ""}
                    onClick={() => setBrandFilter("all")}
                  >
                    All
                  </button>
                  {brands.map((b) => (
                    <button
                      key={b}
                      type="button"
                      className={brandFilter === b ? "is-active" : ""}
                      onClick={() => setBrandFilter(b)}
                    >
                      {b}
                    </button>
                  ))}
                </div>
                <div className="mw-parts-filter-group" role="group" aria-label="Rating">
                  <span>Rating</span>
                  {([0, 4, 4.5] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={minRating === r ? "is-active" : ""}
                      onClick={() => setMinRating(r)}
                    >
                      {r === 0 ? "All" : `${r}★ & above`}
                    </button>
                  ))}
                </div>
                <span className="mw-parts-filter-count" data-testid="product-count">
                  {shownProducts.length} product{shownProducts.length === 1 ? "" : "s"}
                </span>
              </div>

              {shownProducts.length === 0 ? (
                <p className="mw-parts-empty">
                  No products match these filters — reset the price, brand or rating.
                </p>
              ) : (
                <div className="mw-parts-products" data-testid="product-grid">
                  {shownProducts.map((product) => {
                    const Icon = decorIconFor(decorCat, vehicle.id);
                    return (
                      <article
                        key={product.id}
                        className="mw-parts-product"
                        data-testid="product-card"
                      >
                        <div className="mw-parts-product-media" aria-hidden="true">
                          <Icon size={54} strokeWidth={1.2} />
                          <span className="mw-parts-badge">-{product.discount}%</span>
                        </div>
                        <div className="mw-parts-product-body">
                          <h3 className="mw-parts-product-name">{product.name}</h3>
                          <p className="mw-decor-seller">
                            {product.brand} · Sold by <strong>{product.seller}</strong>
                          </p>
                          <p className="mw-parts-product-meta">
                            <span className="mw-parts-rating">
                              ★ {product.rating} ★ <small>({product.reviews})</small>
                            </span>
                            <span className="mw-decor-fitchip">
                              {product.installation === "Fitter available" ? (
                                <>
                                  <Wrench size={11} aria-hidden="true" /> Fitter available
                                </>
                              ) : (
                                <>
                                  <Package size={11} aria-hidden="true" /> DIY product
                                </>
                              )}
                            </span>
                          </p>
                          <p className="mw-parts-product-price">
                            <strong>{rupees(product.price)}</strong>
                            <del>{rupees(product.mrp)}</del>
                            <em>{product.discount}% off</em>
                          </p>
                          <p className="mw-parts-product-eta">
                            Free delivery by{" "}
                            {new Date(Date.now() + product.etaDays * 86400000).toLocaleDateString(
                              "en-IN",
                              { day: "numeric", month: "short" },
                            )}
                          </p>
                          <div className="mw-parts-product-actions">
                            <button
                              type="button"
                              data-testid="add-to-cart"
                              className="mw-parts-addcart"
                              onClick={() => addLine(product.id)}
                            >
                              <ShoppingCart size={14} /> Add to Cart
                            </button>
                            <button
                              type="button"
                              data-testid="buy-now"
                              className="mw-parts-buynow"
                              onClick={() => buyNow(product.id)}
                            >
                              Buy Now
                            </button>
                          </div>
                          <div className="mw-parts-product-actions">
                            <button
                              type="button"
                              data-testid="contact-fitter"
                              className="mw-decor-fitter"
                              onClick={() => openFitter(product.name)}
                            >
                              <Hammer size={14} /> Contact Fitter
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <p className="mw-parts-prepaid-note" data-testid="prepaid-notice">
                Prepaid only — UPI, Card or Net Banking. Cash on Delivery is not available.
              </p>

              {/* Enrollment CTA under the shelf. */}
              <div className="mw-decor-enroll" data-testid="register-banner">
                <div>
                  <h3>Sell or fit decor with Motor Wallah</h3>
                  <p>
                    Run a decor shop or install accessories? Join our fitter network and get
                    installation leads from customers near you.
                  </p>
                </div>
                <button
                  type="button"
                  className="mw-decor-fitter"
                  data-testid="register-open"
                  onClick={() => {
                    setRegisterSent(false);
                    setRegisterOpen(true);
                  }}
                >
                  <Store size={14} /> Register as a Decor Shop / Fitter
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 4: prepaid checkout ---------------- */}
        {activeStep === "checkout" && cart.length > 0 && (
          <section
            id="decor-step"
            className="mw-sell-form-section"
            aria-labelledby="decor-checkout-title"
          >
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button
                  type="button"
                  className="mw-sell-back"
                  onClick={() => go({ step: "shop", cat: cat!, dec: dec! })}
                >
                  <ArrowLeft size={14} /> Back to products
                </button>
                <span className="mw-sell-chip">
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>
                    Checkout{" "}
                    <small>
                      {count} item{count === 1 ? "" : "s"}
                    </small>
                  </span>
                </span>
              </div>

              <form className="mw-sell-form" onSubmit={placeOrder}>
                <h2 id="decor-checkout-title" className="mw-sell-form-title">
                  Prepaid <span>Checkout</span>
                </h2>
                <p className="mw-sell-form-sub">
                  {vehicle?.label} decor. Fields marked * are required.
                </p>

                <ul className="mw-parts-orderlines">
                  {cart.map((line) => (
                    <li key={line.key}>
                      <span className="mw-parts-orderline-name">{line.name}</span>
                      <span className="mw-parts-qty">
                        <button
                          type="button"
                          aria-label={`Reduce quantity of ${line.name}`}
                          onClick={() => setQty(line.key, -1)}
                        >
                          <Minus size={12} />
                        </button>
                        <b>{line.qty}</b>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${line.name}`}
                          onClick={() => setQty(line.key, 1)}
                        >
                          <Plus size={12} />
                        </button>
                      </span>
                      <span className="mw-parts-orderline-price">
                        {rupees(line.price * line.qty)}
                      </span>
                      <button
                        type="button"
                        className="mw-parts-orderline-remove"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => setQty(line.key, -line.qty)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  ))}
                  <li className="mw-parts-orderline-total">
                    <span>Decor subtotal</span>
                    <strong>{rupees(cartTotal(cart))}</strong>
                  </li>
                  <li
                    className="mw-parts-orderline-total mw-parts-orderline-fee"
                    data-testid="platform-fee-line"
                  >
                    <span>Platform fee</span>
                    <strong>{rupees(PLATFORM_FEE)}</strong>
                  </li>
                  {loyaltyDiscount > 0 ? (
                    <li className="mw-parts-orderline-total mw-parts-orderline-loyalty">
                      <span>Platform fee waived with loyalty points</span>
                      <strong data-testid="loyalty-discount">−{rupees(loyaltyDiscount)}</strong>
                    </li>
                  ) : null}
                  <li className="mw-parts-orderline-total">
                    <span>Order Total</span>
                    <strong data-testid="order-total">
                      {rupees(Math.max(0, cartTotal(cart) + PLATFORM_FEE - loyaltyDiscount))}
                    </strong>
                  </li>
                </ul>

                <LoyaltyCheckout
                  total={cartTotal(cart) + PLATFORM_FEE}
                  onDiscountChange={setLoyaltyDiscount}
                />

                <div className="mw-parts-payment" data-testid="prepaid-notice">
                  <strong>Payment: Prepaid only</strong>
                  <p>
                    Pay online with UPI, Card, Net Banking or Wallet. Cash on Delivery is not
                    available for decor orders.
                  </p>
                </div>

                {/* Decor is fitted — the customer must book a registered fitter. */}
                <div className="mw-decor-fitter-pick" data-testid="decor-fitter-pick">
                  <h3>
                    <Hammer size={15} aria-hidden="true" /> Choose your fitter *
                  </h3>
                  <LocationFilterBar
                    cityCount={cityFitters.length}
                    nearby10Count={nearby10Fitters.length}
                    nearby20Count={nearby20Fitters.length}
                    testId="decor-location-bar"
                  />
                  {visibleFitters.length === 0 ? (
                    <p data-testid="decor-fitter-empty">
                      {savedCity
                        ? useNearbyFitters
                          ? "No listings nearby. Try changing city."
                          : `No listings in ${savedCity} yet.`
                        : "No decor fitter is registered in the network yet. Place the order and our team will assign the nearest fitter — the name and fitting charge appear on this order once assigned."}
                    </p>
                  ) : (
                    <>
                      <select
                        value={fitterId}
                        onChange={(event) => setFitterId(event.target.value)}
                        aria-label="Choose your fitter"
                        data-testid="decor-fitter-select"
                      >
                        <option value="">Select a registered fitter…</option>
                        {visibleFitters.map((fitter) => (
                          <option key={fitter.id} value={fitter.id}>
                            {fitterOptionLabel(fitter)}
                          </option>
                        ))}
                      </select>
                      <p data-testid="decor-fitter-charge">
                        {chosenFitter
                          ? `${chosenFitter.speciality} · Fitting charge ${rupees(
                              chosenFitter.charge,
                            )}, paid directly to the fitter. They receive the order details and confirm the job — your order then shows “Fitter Assigned”.`
                          : "Your fitter receives the order details and their fitting charge, then confirms the job."}
                      </p>
                    </>
                  )}
                </div>

                <div className="mw-sell-fields">
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Customer Name *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="name"
                      required
                      maxLength={80}
                      placeholder="Your full name"
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Mobile Number *</span>
                    <input
                      className="mw-sell-input"
                      type="tel"
                      name="mobile"
                      required
                      maxLength={15}
                      pattern="[0-9+ ]{10,15}"
                      placeholder="10-digit mobile"
                    />
                  </label>
                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">
                      Delivery city / address <small>*</small>
                    </span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="city"
                      required
                      maxLength={140}
                      placeholder="City or full delivery address"
                    />
                  </label>
                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">
                      Email for the order confirmation <small>optional</small>
                    </span>
                    <input
                      className="mw-sell-input"
                      type="email"
                      name="email"
                      maxLength={200}
                      placeholder="you@example.com"
                    />
                  </label>
                </div>

                {error && (
                  <p className="mw-sell-error" role="alert">
                    {error}
                  </p>
                )}

                <div className="mw-sell-form-foot">
                  <button
                    type="submit"
                    className="mw-sell-submit"
                    data-testid="place-order"
                    disabled={paying}
                  >
                    {paying
                      ? "Opening secure payment…"
                      : `Pay ${rupees(
                          Math.max(0, cartTotal(cart) + PLATFORM_FEE - loyaltyDiscount),
                        )} securely`}
                  </button>
                  <p className="mw-sell-form-sub">
                    UPI, card, net banking or wallet — paid through Razorpay. Need help fitting it?
                    Use "Contact Fitter" on any product — our network quotes installation
                    separately.
                  </p>
                </div>
              </form>
            </div>
          </section>
        )}

        {/* ---------------- Order success ---------------- */}
        {activeStep === "done" && order && (
          <section id="decor-step" className="home-container">
            <div className="mw-sell-done">
              <CheckCircle2
                className="mw-sell-done-icon"
                size={44}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h2 className="mw-sell-done-title">
                Payment received! Our team will confirm stock and dispatch your decor order.
              </h2>
              <p className="mw-sell-done-text">
                Thanks {order.name} — order <strong>{order.orderRef ?? order.id}</strong> for{" "}
                {order.items} item
                {order.items === 1 ? "" : "s"} ({rupees(order.total)}) is paid and saved with the
                Motor Wallah team. We will contact you on {order.mobile}.
              </p>
              <div className="mw-parts-orderid" data-testid="order-id">
                <span>Order ID</span>
                <strong>{order.orderRef ?? order.id}</strong>
              </div>
              {order.paymentId && (
                <div className="mw-parts-orderid" data-testid="payment-id">
                  <span>Razorpay Payment ID</span>
                  <strong>{order.paymentId}</strong>
                </div>
              )}
              {order.syncNote && (
                <p className="mw-order-sync-note" data-testid="order-sync-note">
                  {order.syncNote} Quote your payment id when you contact us.
                </p>
              )}
              {order.fitterName && (
                <div className="mw-parts-orderid" data-testid="order-fitter">
                  <span>Fitter assigned</span>
                  <strong>
                    {order.fitterName} · fitting {rupees(order.fitterCharge ?? 0)}
                  </strong>
                </div>
              )}
              <div className="mw-sell-done-actions">
                <Link to="/account" search={{ tab: "orders" }} className="mw-sell-submit">
                  View my orders
                </Link>
                <button
                  type="button"
                  className="mw-sell-ghost-btn"
                  onClick={() => {
                    setOrder(null);
                    go({});
                  }}
                >
                  Continue Shopping
                </button>
                <a
                  className="mw-sell-ghost-btn"
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>
                <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                  <Phone size={14} /> Call {PHONE_DISPLAY}
                </a>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* ---------------- Contact Fitter modal (Vehicle Decor only) ---------------- */}
      {fitterOpen && (
        <div className="mw-parts-overlay" role="presentation" onClick={() => setFitterOpen(false)}>
          <div
            className="mw-decor-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Contact a nearby fitter"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="mw-decor-modal-head">
              <h2>
                <Hammer size={17} aria-hidden="true" /> Contact Fitter
              </h2>
              <button type="button" aria-label="Close" onClick={() => setFitterOpen(false)}>
                <X size={17} />
              </button>
            </header>

            {fitterSent ? (
              <div className="mw-decor-modal-done" data-testid="fitter-success">
                <CheckCircle2 size={38} strokeWidth={1.6} aria-hidden="true" />
                <p className="mw-decor-modal-done-title">
                  Fitter Request Sent! Nearby fitters will contact you with their quotes.
                </p>
                <p className="mw-decor-modal-done-text">
                  Keep your mobile handy — fitters usually respond within a few hours. You can also
                  call {PHONE_DISPLAY}.
                </p>
                <button
                  type="button"
                  className="mw-sell-submit"
                  onClick={() => setFitterOpen(false)}
                >
                  Done
                </button>
              </div>
            ) : (
              <form className="mw-decor-modal-form" onSubmit={submitFitter}>
                <p className="mw-decor-modal-sub">
                  {fitterProduct
                    ? `Get an installation quote for "${fitterProduct}".`
                    : `Tell us what you'd like fitted on your ${vehicle?.label ?? "vehicle"}.`}{" "}
                  Fields marked * are required.
                </p>

                <div className="mw-sell-fields">
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Customer Name *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="name"
                      required
                      maxLength={80}
                      placeholder="Your full name"
                      data-testid="fitter-name"
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Mobile Number *</span>
                    <input
                      className="mw-sell-input"
                      type="tel"
                      name="mobile"
                      required
                      maxLength={15}
                      pattern="[0-9+ ]{10,15}"
                      placeholder="10-digit mobile"
                      data-testid="fitter-mobile"
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Vehicle Model *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="model"
                      required
                      maxLength={80}
                      placeholder={`e.g. ${vehicle?.label ?? "Swift VXI"}`}
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Location *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="location"
                      required
                      maxLength={140}
                      placeholder="City or area"
                    />
                  </label>
                  <label className="mw-sell-field mw-sell-field--full">
                    <span className="mw-sell-field-label">Preferred Date</span>
                    <input className="mw-sell-input" type="date" name="date" />
                  </label>
                </div>

                {error && (
                  <p className="mw-sell-error" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="mw-sell-submit"
                  data-testid="fitter-submit"
                  style={{ width: "100%" }}
                >
                  Send Fitter Request
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ---------------- Register as Decor Shop / Fitter modal ---------------- */}
      {registerOpen && (
        <div
          className="mw-parts-overlay"
          role="presentation"
          onClick={() => setRegisterOpen(false)}
        >
          <div
            className="mw-decor-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Register as a Decor Shop or Fitter"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="mw-decor-modal-head">
              <h2>
                <Store size={17} aria-hidden="true" /> Register as a Decor Shop / Fitter
              </h2>
              <button type="button" aria-label="Close" onClick={() => setRegisterOpen(false)}>
                <X size={17} />
              </button>
            </header>

            {registerSent ? (
              <div className="mw-decor-modal-done" data-testid="register-success">
                <CheckCircle2 size={38} strokeWidth={1.6} aria-hidden="true" />
                <p className="mw-decor-modal-done-title">
                  Registration Received! Our team will contact you to verify and onboard you.
                </p>
                <p className="mw-decor-modal-done-text">
                  You will start receiving decor and installation leads for your area once verified.
                </p>
                <button
                  type="button"
                  className="mw-sell-submit"
                  onClick={() => setRegisterOpen(false)}
                >
                  Done
                </button>
              </div>
            ) : (
              <form className="mw-decor-modal-form" onSubmit={submitRegistration}>
                <p className="mw-decor-modal-sub">
                  Join the Motor Wallah decor network. Fields marked * are required.
                </p>

                <div className="mw-sell-fields">
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Name *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="name"
                      required
                      maxLength={80}
                      placeholder="Your full name"
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Shop Name *</span>
                    <input
                      className="mw-sell-input"
                      type="text"
                      name="shop"
                      required
                      maxLength={100}
                      placeholder="Shop / business name"
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Mobile Number *</span>
                    <input
                      className="mw-sell-input"
                      type="tel"
                      name="mobile"
                      required
                      maxLength={15}
                      pattern="[0-9+ ]{10,15}"
                      placeholder="10-digit mobile"
                      data-testid="register-mobile"
                    />
                  </label>
                  <label className="mw-sell-field">
                    <span className="mw-sell-field-label">Category *</span>
                    <select
                      className="mw-sell-input"
                      name="role"
                      defaultValue="Decor Shop"
                      data-testid="register-role"
                    >
                      <option>Decor Shop</option>
                      <option>Fitter</option>
                      <option>Wholesaler</option>
                    </select>
                  </label>
                </div>

                {error && (
                  <p className="mw-sell-error" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="mw-sell-submit"
                  data-testid="register-submit"
                  style={{ width: "100%" }}
                >
                  Submit Registration
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ---------------- Glass cart drawer ---------------- */}
      {drawerOpen && (
        <div className="mw-parts-overlay" role="presentation" onClick={() => setDrawerOpen(false)}>
          <aside
            className="mw-parts-drawer"
            role="dialog"
            aria-label="Shopping cart"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="mw-parts-drawer-head">
              <h2>
                <ShoppingCart size={17} aria-hidden="true" /> Your Cart{" "}
                <small>
                  ({count} item{count === 1 ? "" : "s"})
                </small>
              </h2>
              <button type="button" aria-label="Close cart" onClick={() => setDrawerOpen(false)}>
                <X size={17} />
              </button>
            </header>

            {cart.length === 0 ? (
              <div className="mw-parts-drawer-empty">
                <ShoppingBag size={34} strokeWidth={1.4} aria-hidden="true" />
                <p>Your cart is empty.</p>
                <button
                  type="button"
                  className="mw-parts-buynow"
                  onClick={() => {
                    setDrawerOpen(false);
                    navigate({ to: "/decor", search: {} });
                  }}
                >
                  Start Shopping
                </button>
              </div>
            ) : (
              <>
                <ul className="mw-parts-drawer-lines">
                  {cart.map((line) => (
                    <li key={line.key}>
                      <div>
                        <p>{line.name}</p>
                        <small>
                          {line.categoryLabel} · {rupees(line.price)}
                        </small>
                      </div>
                      <span className="mw-parts-qty">
                        <button
                          type="button"
                          aria-label={`Reduce quantity of ${line.name}`}
                          onClick={() => setQty(line.key, -1)}
                        >
                          <Minus size={12} />
                        </button>
                        <b>{line.qty}</b>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${line.name}`}
                          onClick={() => setQty(line.key, 1)}
                        >
                          <Plus size={12} />
                        </button>
                      </span>
                      <strong>{rupees(line.price * line.qty)}</strong>
                      <button
                        type="button"
                        className="mw-parts-orderline-remove"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => setQty(line.key, -line.qty)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="mw-parts-drawer-foot">
                  <p className="mw-parts-drawer-total">
                    <span>Total payable (incl. ₹{PLATFORM_FEE} platform fee)</span>
                    <strong>{rupees(cartTotal(cart) + PLATFORM_FEE)}</strong>
                  </p>
                  <p className="mw-parts-drawer-prepaid" data-testid="prepaid-notice">
                    Prepaid only — no Cash on Delivery.
                  </p>
                  <button
                    type="button"
                    className="mw-sell-submit"
                    onClick={() => {
                      setDrawerOpen(false);
                      pendingScroll.current = "decor-step";
                      go({ step: "checkout", cat: cat!, dec: dec! });
                    }}
                  >
                    Proceed to Buy
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      <SiteFooter />
      <StickyActions />
    </div>
  );
}
