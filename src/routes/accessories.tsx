import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  ImageOff,
  ImagePlus,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { PartChatDialog } from "@/components/parts/PartChatDialog";
import { LoyaltyCheckout, commitLoyaltyRedemption } from "@/components/site/LoyaltyCheckout";
import { PLATFORM_FEE, earnFromOrder } from "@/lib/loyalty";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { BrandArt } from "@/components/buy/BrandArt";
import {
  BUY_CATEGORY_LIST,
  brandTilesFor,
  catalogModelsFor,
  getBuyCategory,
  type BuyCategoryId,
} from "@/lib/buy-catalog";
import { submitLead } from "@/lib/leads";
import { placeOrder as saveOrderToApi } from "@/lib/orders-api";
import {
  conditionLabel,
  consumeListingStock,
  listingCompatibility,
  readPartnerListings,
  stockLabel,
  visiblePartnerListings,
  type PartnerListing,
} from "@/lib/partner-listings";
import { placeShopOrder } from "@/lib/shop-orders";
import { payPrepaid } from "@/lib/razorpay-checkout";
import {
  partCategoryLabel,
  useShopParts,
  visibleShopParts,
  type ShopPart,
} from "@/lib/parts-listings";
import {
  PART_CATEGORY_LIST,
  buildProducts,
  cartCount,
  cartTotal,
  getPartCategory,
  newOrderId,
  readCart,
  rupees,
  writeCart,
  type CartLine,
} from "@/lib/parts-store";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";
import { listPartners } from "@/lib/partners";
import { LocationFilterBar } from "@/components/site/LocationFilterBar";
import {
  sameCity,
  useLocationPrefs,
  withinNearbyRadius,
} from "@/lib/location-prefs";

const TITLE = "Auto Parts Store — Car & Bike Parts Online | Motor Wallah";
const DESCRIPTION =
  "Pick your vehicle, brand and model, choose a parts category and shop from a Flipkart-style grid of parts — prepaid checkout with delivery across India from Motor Wallah.";

export const Route = createFileRoute("/accessories")({
  validateSearch: (search: Record<string, unknown>): PartsSearch => {
    const step = search["step"];
    const cat = search["cat"];
    return {
      step:
        step === "brand" ||
        step === "model" ||
        step === "parts" ||
        step === "shop" ||
        step === "checkout" ||
        step === "done"
          ? step
          : undefined,
      cat: isCategoryId(cat) ? cat : undefined,
      brand: typeof search["brand"] === "string" ? search["brand"] : undefined,
      model: typeof search["model"] === "string" ? search["model"] : undefined,
      part: typeof search["part"] === "string" ? search["part"] : undefined,
      year: /^(19|20)\d{2}$/.test(String(search["year"] ?? ""))
        ? Number(search["year"])
        : undefined,
      type:
        search["type"] === "new" || search["type"] === "used" ? search["type"] : undefined,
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
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Motor Wallah auto parts store",
          description:
            "New and used car and bike spare parts, filtered by vehicle, brand, model and year, with prepaid delivery across India.",
          brand: { "@type": "Brand", name: "Motor Wallah" },
          category: "Vehicle parts and accessories",
          image: "https://motorwallahindia.com/images/og-image.png",
          url: "https://motorwallahindia.com/accessories",
          offers: {
            "@type": "AggregateOffer",
            priceCurrency: "INR",
            lowPrice: "199",
            offerCount: "1000",
            availability: "https://schema.org/InStock",
            seller: { "@id": "https://motorwallahindia.com/#business" },
          },
        }),
      },
    ],
  }),
  component: Page,
});

type PartsSearch = {
  /** URL-driven e-commerce steps: /accessories = vehicle grid, then brand,
   *  model, parts, shop, checkout, done — always in that order. */
  step?: "brand" | "model" | "parts" | "shop" | "checkout" | "done" | undefined;
  cat?: BuyCategoryId | undefined;
  brand?: string | undefined;
  model?: string | undefined;
  part?: string | undefined;
  /** Model year of the customer's vehicle — parts outside it are hidden. */
  year?: number | undefined;
  /** Spare-part shelf from the menu: New Spare Parts or Used Spare Parts. */
  type?: "new" | "used" | undefined;
};

const isCategoryId = (value: unknown): value is BuyCategoryId =>
  typeof value === "string" && BUY_CATEGORY_LIST.some((c) => c.id === value);

const STEP_STRIP = ["Vehicle", "Brand & Model", "Part Category", "Products", "Order"] as const;

/** Model years offered in the vehicle filter, newest first. */
const YEAR_OPTIONS = Array.from({ length: 37 }, (_, index) => 2026 - index);

type Step = "vehicle" | "brand" | "model" | "parts" | "shop" | "checkout" | "done";

type Order = {
  id: string;
  name: string;
  mobile: string;
  total: number;
  items: number;
  paymentId?: string | undefined;
  /** Server-side `MW-ORD-…` reference once the order row exists. */
  orderRef?: string | undefined;
  /** Why the order row could not be saved, when that happened. */
  syncNote?: string | undefined;
};

function Page() {
  const navigate = useNavigate();
  const { step, cat, brand, model, part, year, type } = Route.useSearch();
  const yearNumber = year ?? null;

  const [cart, setCart] = useState<CartLine[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [condition, setCondition] = useState<"all" | "New" | "Used">("all");
  // VIN / registration search and the photo search (UI only for now).
  const [vin, setVin] = useState("");
  const [vinQuery, setVinQuery] = useState<string | null>(null);
  const [findNotice, setFindNotice] = useState<string | null>(null);
  const [photoReady, setPhotoReady] = useState(false);
  const [sort, setSort] = useState<"price" | "discount">("price");
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [paying, setPaying] = useState(false);
  // Rule 1 of the return policy: the customer checks the part at the door.
  const [inspectOk, setInspectOk] = useState(false);
  // Rupees of platform fee the customer chose to waive with loyalty points.
  const [loyaltyDiscount, setLoyaltyDiscount] = useState(0);
  const [chatListing, setChatListing] = useState<PartnerListing | null>(null);
  const pendingScroll = useRef<string | null>(null);

  // Parts that real shops have listed from the control room.
  const { parts: shopParts } = useShopParts();
  const prefs = useLocationPrefs();
  const savedCity = prefs.city;

  // Partner city lookup: quick listings carry the partner id, shop-published
  // parts carry the shop name. A part with no city is hidden in a city view.
  const partnerLocations = useMemo(() => {
    const partners = listPartners();
    const byId = new Map<string, string>();
    const byName = new Map<string, string>();
    for (const partner of partners) {
      byId.set(partner.id, partner.city);
      if (partner.business) byName.set(partner.business, partner.city);
      if (partner.name) byName.set(partner.name, partner.city);
    }
    return { byId, byName };
  }, []);

  // Quick listings a partner shop added without a photo (and new-part stock).
  const [listings, setListings] = useState<PartnerListing[]>([]);
  useEffect(() => {
    const load = () => setListings(readPartnerListings());
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, []);

  // Cart survives step navigation (per device).
  useEffect(() => setCart(readCart()), []);
  const updateCart = (lines: CartLine[]) => {
    setCart(lines);
    writeCart(lines);
  };

  const vehicle = getBuyCategory(cat) ?? null;
  // Without an explicit step the first screen is ALWAYS the vehicle grid.
  const activeStep: Step = step ?? "vehicle";

  // The menu shelf (?type=new|used) wins over the in-page toggle, so a link
  // from the header always opens the right parts.
  const shelf: "all" | "New" | "Used" =
    type === "new" ? "New" : type === "used" ? "Used" : condition;

  const brands = vehicle ? brandTilesFor(vehicle.id) : [];
  const brandOk = Boolean(vehicle && brand && brands.some((b) => b.brand === brand));
  const models = vehicle && brandOk ? catalogModelsFor(vehicle.id, brand!) : [];
  const modelOk = Boolean(model && models.includes(model));
  const partCat = getPartCategory(part);
  const products = useMemo(
    () =>
      activeStep === "shop" && partCat && brandOk && modelOk
        ? buildProducts(partCat.id, brand!, model!)
        : [],
    [activeStep, partCat, brandOk, modelOk, brand, model],
  );

  // Shop-listed parts for this category, filtered by the New Parts / Used Parts
  // switch, shown above the illustrative catalogue.
  const baseShopParts = useMemo(
    () =>
      activeStep === "shop" && partCat ? visibleShopParts(shopParts, partCat.id, shelf) : [],
    [activeStep, partCat, shopParts, shelf],
  );

  // Partner quick listings for this category, with their live stock counts, and
  // only the ones filed for the vehicle (brand → model → year) being shopped.
  const baseListings = useMemo(
    () =>
      activeStep === "shop" && partCat
        ? visiblePartnerListings(listings, partCat.id, shelf, {
            categoryId: cat,
            brand,
            model,
            year: yearNumber,
          })
        : [],
    [activeStep, partCat, listings, shelf, cat, brand, model, yearNumber],
  );

  const listingCity = (listing: PartnerListing) =>
    partnerLocations.byId.get(listing.partnerId) ??
    partnerLocations.byName.get(listing.shopName) ??
    "";
  const shopPartCity = (part: ShopPart) => partnerLocations.byName.get(part.shopName) ?? "";

  const cityListings = useMemo(
    () =>
      savedCity
        ? baseListings.filter((listing) => sameCity(listingCity(listing), savedCity))
        : baseListings,
    [baseListings, savedCity, partnerLocations],
  );
  const cityShopParts = useMemo(
    () =>
      savedCity
        ? baseShopParts.filter((part) => sameCity(shopPartCity(part), savedCity))
        : baseShopParts,
    [baseShopParts, savedCity, partnerLocations],
  );
  const nearListings = (radius: number) =>
    savedCity
      ? baseListings.filter((listing) =>
          withinNearbyRadius({ city: listingCity(listing) }, prefs, radius),
        )
      : [];
  const nearShopParts = (radius: number) =>
    savedCity
      ? baseShopParts.filter((part) =>
          withinNearbyRadius({ city: shopPartCity(part) }, prefs, radius),
        )
      : [];

  // City first. Nearby (10 km / 20 km) only when the city has no parts at all.
  const useNearby = Boolean(savedCity && cityListings.length + cityShopParts.length === 0 && prefs.radius);
  const shownListings = useNearby
    ? prefs.radius === 10
      ? nearListings(10)
      : nearListings(20)
    : cityListings;
  const shownShopParts = useNearby
    ? prefs.radius === 10
      ? nearShopParts(10)
      : nearShopParts(20)
    : cityShopParts;
  const nearbyListings10 = nearListings(10);
  const nearbyListings20 = nearListings(20);
  const nearbyShop10 = nearShopParts(10);
  const nearbyShop20 = nearShopParts(20);

  // Step strip index for the hero progress bar.
  const stepIndex =
    activeStep === "vehicle"
      ? 0
      : activeStep === "brand" || activeStep === "model"
        ? 1
        : activeStep === "parts"
          ? 2
          : activeStep === "shop"
            ? 3
            : 4;

  // Deferred scroll: runs only after the step change has actually rendered.
  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activeStep, cat, brand, model, part]);

  // Defensive fallback — every step requires the previous selections, and the
  // checkout/done steps require something to exist. Always returns to the grid.
  useEffect(() => {
    const invalid =
      (activeStep === "brand" && !vehicle) ||
      (activeStep === "model" && (!vehicle || !brandOk)) ||
      (activeStep === "parts" && (!vehicle || !brandOk || !modelOk)) ||
      (activeStep === "shop" && (!vehicle || !brandOk || !modelOk || !partCat)) ||
      (activeStep === "checkout" && cart.length === 0 && !order) ||
      (activeStep === "done" && !order);
    if (!invalid) return;
    const timer = window.setTimeout(() => {
      navigate({ to: "/accessories", search: {}, replace: true });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [activeStep, vehicle, brandOk, modelOk, partCat, cart.length, order, navigate]);

  const go = (search: PartsSearch) => {
    setError(null);
    // Keep the chosen shelf across every step of the flow.
    navigate({ to: "/accessories", search: type ? { ...search, type } : search });
  };

  /** Switch the New / Used shelf from the page and keep the URL in sync. */
  const chooseShelf = (next: "all" | "New" | "Used") => {
    setCondition(next);
    setError(null);
    navigate({
      to: "/accessories",
      search: {
        step,
        cat,
        brand,
        model,
        part,
        year,
        type: next === "all" ? undefined : next === "New" ? "new" : "used",
      },
    });
  };

  /** VIN / registration search. Fitment by VIN is not live yet, so we say so. */
  const searchByVin = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = vin.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (value.length < 6 || value.length > 17) {
      setVinQuery(null);
      setFindNotice(
        "Enter a VIN or registration number with 6 to 17 letters and digits, for example MH12AB1234.",
      );
      return;
    }
    setVinQuery(value);
    setFindNotice(
      brandOk && model
        ? `VIN ${value} saved. Showing the parts listed for ${brand} ${model}. Coming soon: exact fitment check by VIN.`
        : `VIN ${value} saved. Coming soon: exact fitment by VIN — pick your brand and model below to see the parts that fit.`,
    );
    document.getElementById("parts-step")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const pickVehicle = (id: BuyCategoryId) => {
    pendingScroll.current = "parts-step";
    go({ step: "brand", cat: id });
  };
  const pickBrand = (value: string) => {
    pendingScroll.current = "parts-step";
    go({ step: "model", cat: cat!, brand: value });
  };
  const pickModel = (value: string) => {
    pendingScroll.current = "parts-step";
    go({ step: "parts", cat: cat!, brand: brand!, model: value });
  };
  const pickPart = (id: string) => {
    pendingScroll.current = "parts-step";
    if (!type) setCondition("all");
    setSort("price");
    go({ step: "shop", cat: cat!, brand: brand!, model: model!, part: id, year });
  };

  const addLine = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product || !partCat) return;
    const key = `${partCat.id}:${product.id}`;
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
            partLabel: partCat.label,
          },
        ];
    updateCart(lines);
    setError(null);
  };

  const addShopPartLine = (shopPart: ShopPart) => {
    const key = `shop:${shopPart.id}`;
    const existing = cart.find((line) => line.key === key);
    const lines = existing
      ? cart.map((line) => (line.key === key ? { ...line, qty: Math.min(9, line.qty + 1) } : line))
      : [
          ...cart,
          {
            key,
            productId: `shop-${shopPart.id}`,
            name: shopPart.brand ? `${shopPart.brand} ${shopPart.name}` : shopPart.name,
            price: shopPart.price,
            qty: 1,
            partLabel: `${partCategoryLabel(shopPart.category)} · ${shopPart.condition}`,
          },
        ];
    updateCart(lines);
    setError(null);
  };

  const buyShopPart = (shopPart: ShopPart) => {
    addShopPartLine(shopPart);
    pendingScroll.current = "parts-step";
    go({ step: "checkout", cat: cat!, brand: brand!, model: model!, part: part! });
  };

  /** Quick listing → cart, never past the units actually on the shelf. */
  const addListingLine = (listing: PartnerListing) => {
    if (listing.soldOut || listing.stock <= 0 || !partCat) {
      setError("That part is sold out — it was the only unit the shop had.");
      return;
    }
    const key = `listing:${listing.id}`;
    const existing = cart.find((line) => line.key === key);
    const qty = Math.min(listing.stock, (existing?.qty ?? 0) + 1);
    const lines = existing
      ? cart.map((line) => (line.key === key ? { ...line, qty } : line))
      : [
          ...cart,
          {
            key,
            productId: `listing:${listing.id}`,
            name: listing.name,
            price: listing.price,
            qty: 1,
            partLabel: `${partCat.label} · ${conditionLabel(listing)}`,
          },
        ];
    updateCart(lines);
    setError(null);
  };

  const buyListing = (listing: PartnerListing) => {
    addListingLine(listing);
    pendingScroll.current = "parts-step";
    go({ step: "checkout", cat: cat!, brand: brand!, model: model!, part: part! });
  };

  const setQty = (key: string, delta: number) => {
    const listing = key.startsWith("listing:")
      ? listings.find((item) => key === `listing:${item.id}`)
      : undefined;
    // A quick listing cannot sell more units than the shop has on the shelf.
    const max = listing ? Math.max(1, listing.stock) : 9;
    updateCart(
      cart
        .map((l) => (l.key === key ? { ...l, qty: Math.max(0, Math.min(max, l.qty + delta)) } : l))
        .filter((l) => l.qty > 0),
    );
  };

  const buyNow = (productId: string) => {
    addLine(productId);
    pendingScroll.current = "parts-step";
    go({ step: "checkout", cat: cat!, brand: brand!, model: model!, part: part! });
  };

  const openCheckout = () => {
    pendingScroll.current = "parts-step";
    go({ step: "checkout", cat: cat!, brand: brand!, model: model!, part: part! });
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

    if (!inspectOk) {
      return setError(
        "Please confirm you will open and check the part while the delivery partner is present. There is no refund — exchange only at the doorstep.",
      );
    }

    // The platform fee is charged on every order, and points waive it — never
    // the price of a part, so the platform's net revenue never drops.
    const grossTotal = cartTotal(cart) + PLATFORM_FEE;
    const total = Math.max(0, grossTotal - loyaltyDiscount);
    const id = newOrderId();

    // Razorpay order -> checkout modal -> signature check on the server. The
    // order is only recorded once the gateway confirms the payment.
    setError(null);
    setPaying(true);
    const payment = await payPrepaid({
      amount: total,
      receipt: id,
      description: `${brand ?? ""} ${model ?? ""}`.trim() || "Motor Wallah parts",
      customer: { name, mobile, city },
      notes: { orderId: id, vehicle: `${brand ?? ""} ${model ?? ""}`.trim() },
      items: cart.map((line) => ({ productId: line.productId, quantity: line.qty })),
      itemType: "parts",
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
      itemType: "parts",
      lines: cart.map((line) => ({
        productId: line.productId,
        name: line.name,
        quantity: line.qty,
        price: line.price,
      })),
      delivery: { name, mobile, city, ...(email ? { email } : {}) },
      notes: `Prepaid · Razorpay ${payment.paymentId}`,
    });

    // The order book the partner portal fulfils from and the customer's
    // dashboard tracks: delivery starts with no tracking ID, and the shop adds
    // one (or marks it Self Delivery) when it dispatches.
    placeShopOrder({
      id: placed.ok ? placed.order.order_ref : id,
      itemType: "parts",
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
      inspectOnDelivery: true,
    });
    // New parts lose the units sold; a used part is marked Sold Out.
    consumeListingStock(cart.map((line) => ({ productId: line.productId, quantity: line.qty })));

    // Loyalty: spend the waived fee against this order, then credit 2% of what
    // was actually paid. Both calls are idempotent per order id, so a retried
    // confirmation cannot spend or credit twice.
    if (loyaltyDiscount > 0) {
      void commitLoyaltyRedemption(mobile, loyaltyDiscount, `parts:${id}`);
    }
    // 2% points are credited by the server in /api/orders from the order total.
    setLoyaltyDiscount(0);

    // Saved to the project's lead queue (and CRM endpoint when configured).
    await submitLead({
      type: "parts_enquiry",
      source: "accessories_checkout",
      vehicleName: `${brand ?? ""} ${model ?? ""}`.trim() || undefined,
      name,
      mobile,
      fields: {
        orderId: id,
        payment: "Prepaid only (UPI / Card / Net Banking)",
        vehicleCategory: vehicle?.label ?? "",
        brand: brand ?? "",
        model: model ?? "",
        city,
        ...(email ? { email } : {}),
        total: String(total),
        items: cart.map((l) => `${l.name} x${l.qty} (${rupees(l.price)})`).join("; "),
        itemLines: String(cartCount(cart)),
        paymentStatus: "Paid",
        paymentId: payment.paymentId,
        razorpayOrderId: payment.orderId,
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
    });
    updateCart([]);
    pendingScroll.current = "parts-step";
    go({ step: "done", cat: cat!, brand: brand!, model: model! });
  };

  const whatsapp = whatsappLink("Hi Motor Wallah, I want to order vehicle parts.");
  // The bundled catalogue is not a partner listing and has no city, so a city
  // filter hides it instead of mixing in other-city stock.
  const catalogueProducts = products
    .filter((p) => shelf === "all" || p.condition === shelf)
    // A VIN search keeps only parts whose listing names the selected model.
    .filter((p) =>
      vinQuery && brandOk && model
        ? `${p.name} ${p.vendor}`.toLowerCase().includes(model!.toLowerCase())
        : true,
    )
    .sort((a, b) => (sort === "price" ? a.price - b.price : b.discount - a.discount));
  const shownProducts = savedCity ? [] : catalogueProducts;
  const count = cartCount(cart);

  return (
    <div id="top" className="mw-sell mw-parts min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      {chatListing ? (
        <PartChatDialog listing={chatListing} onClose={() => setChatListing(null)} />
      ) : null}
      <main>
        {/* ---------------- Hero + step strip ---------------- */}
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Auto Parts Store · Motor Wallah marketplace
            </p>
            <h1 className="mw-sell-hero-title">
              Parts & <em>Accessories</em>
            </h1>
            <p className="mw-sell-hero-text">
              Choose your vehicle, brand and model — see only the parts that fit it. Prepaid
              checkout with fast delivery, backed by the Motor Wallah team.
            </p>
            <div className="mw-sell-hero-actions">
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

        {/* ---------------- Find parts: New / Used shelf + VIN or photo search ---------------- */}
        <section className="mw-parts-finder" aria-labelledby="parts-finder-title">
          <div className="home-container">
            <div className="mw-parts-finder-card">
              <div className="mw-parts-finder-head">
                <p className="mw-sell-kicker">
                  <span aria-hidden="true" /> Parts shelf
                </p>
                <h2 id="parts-finder-title" className="mw-parts-finder-title">
                  Find parts for <span>your vehicle</span>
                </h2>
                <p className="mw-parts-finder-text">
                  Choose New or Used parts, then search by VIN, registration number or a photo.
                </p>
              </div>

              <div className="mw-parts-finder-tabs" role="group" aria-label="New or used parts">
                {(["all", "New", "Used"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    data-testid={`shelf-${c.toLowerCase()}`}
                    className={shelf === c ? "is-active" : ""}
                    aria-pressed={shelf === c}
                    onClick={() => chooseShelf(c)}
                  >
                    {c === "all" ? "All Parts" : c === "New" ? "New Parts" : "Used Parts"}
                  </button>
                ))}
              </div>

              <form className="mw-parts-vin" onSubmit={searchByVin}>
                <label className="mw-parts-vin-field">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="text"
                    name="vin"
                    value={vin}
                    maxLength={17}
                    autoComplete="off"
                    placeholder="Search by VIN / Registration Number (e.g. MH12AB1234)"
                    aria-label="Search by VIN or registration number"
                    data-testid="parts-vin-input"
                    onChange={(event) => setVin(event.target.value.toUpperCase())}
                  />
                </label>
                <button type="submit" className="mw-parts-vin-submit" data-testid="parts-vin-submit">
                  Find Parts
                </button>
                <label className="mw-parts-vin-photo" data-testid="parts-photo-search">
                  <ImagePlus size={16} aria-hidden="true" />
                  <span>{photoReady ? "Photo added" : "Search by Photo"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      setPhotoReady(true);
                      setFindNotice(
                        `Photo received: ${file.name}. Photo search is coming soon — our team confirms the exact part from your photo after you enquire.`,
                      );
                    }}
                  />
                </label>
              </form>

              {findNotice ? (
                <p className="mw-parts-vin-note" data-testid="parts-find-note" role="status">
                  {findNotice}
                </p>
              ) : null}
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
            id="parts-step"
            className="mw-sell-section"
            aria-labelledby="parts-vehicle-title"
          >
            <div className="home-container">
              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 1 · Choose your vehicle
              </p>
              <h2 id="parts-vehicle-title" className="mw-sell-title">
                What do you need <span>parts for?</span>
              </h2>
              <p className="mw-sell-text">
                Pick a vehicle category first — we then show brands and models so you only see parts
                that actually fit.
              </p>

              <div className="mw-sell-grid">
                {BUY_CATEGORY_LIST.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-category={item.id}
                    className="mw-sell-cat"
                    onClick={() => pickVehicle(item.id)}
                    aria-label={`Shop parts for ${item.label}`}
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

        {/* ---------------- Step 2a: brand selection with logos ---------------- */}
        {activeStep === "brand" && vehicle && (
          <section id="parts-step" className="mw-sell-section" aria-labelledby="parts-brand-title">
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button type="button" className="mw-sell-back" onClick={() => go({})}>
                  <ArrowLeft size={14} /> Change vehicle
                </button>
                <span className="mw-sell-chip">
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>
                    Shopping for <small>{vehicle.label}</small>
                  </span>
                </span>
              </div>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 2 · Choose your brand
              </p>
              <h2 id="parts-brand-title" className="mw-sell-title">
                Select a <span>brand</span>
              </h2>
              <p className="mw-sell-text">
                Brands for {vehicle.label} — pick one to choose its models.
              </p>

              <div className="mw-parts-brands">
                {brands.map((item) => (
                  <button
                    key={item.brand}
                    type="button"
                    data-testid="brand-card"
                    className="mw-parts-brand"
                    onClick={() => pickBrand(item.brand)}
                  >
                    <span className="mw-parts-brand-logo">
                      <BrandArt brand={item.brand} />
                    </span>
                    <span className="mw-parts-brand-name">
                      {item.brand.replace(/\s*\(.*?\)\s*/g, "")}
                    </span>
                    <span className="mw-parts-brand-count">
                      {item.count} listing{item.count === 1 ? "" : "s"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 2b: model selection ---------------- */}
        {activeStep === "model" && vehicle && brandOk && (
          <section id="parts-step" className="mw-sell-section" aria-labelledby="parts-model-title">
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button
                  type="button"
                  className="mw-sell-back"
                  onClick={() => go({ step: "brand", cat: cat! })}
                >
                  <ArrowLeft size={14} /> Change brand
                </button>
                <span className="mw-sell-chip">
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>
                    {brand} <small>{vehicle.label}</small>
                  </span>
                </span>
              </div>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 2 · Choose your model
              </p>
              <h2 id="parts-model-title" className="mw-sell-title">
                Select a <span>model</span>
              </h2>
              <p className="mw-sell-text">Only parts listed for {brand} models will be shown.</p>

              <div className="mw-parts-models" data-testid="model-list">
                {models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    data-testid="model-chip"
                    className="mw-parts-model"
                    onClick={() => pickModel(m)}
                  >
                    {m} <ChevronRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ---------------- Step 3: parts category grid ---------------- */}
        {activeStep === "parts" && vehicle && brandOk && modelOk && (
          <section id="parts-step" className="mw-sell-section" aria-labelledby="parts-cat-title">
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button
                  type="button"
                  className="mw-sell-back"
                  onClick={() => go({ step: "model", cat: cat!, brand: brand! })}
                >
                  <ArrowLeft size={14} /> Change model
                </button>
                <span className="mw-sell-chip">
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>
                    {brand} {model} <small>{vehicle.label}</small>
                  </span>
                </span>
              </div>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 3 · Choose a parts category
              </p>
              <h2 id="parts-cat-title" className="mw-sell-title">
                What does your <span>{model}</span> need?
              </h2>
              <p className="mw-sell-text">
                Every category opens a storefront of parts made for {brand} {model}.
              </p>

              {/* Brand → Model → Year: the year narrows the parts to that build. */}
              <div className="mw-parts-year" data-testid="parts-year">
                <label>
                  <span>Your {model} model year</span>
                  <select
                    value={year ?? ""}
                    onChange={(event) =>
                      go({
                        step: "parts",
                        cat: cat!,
                        brand: brand!,
                        model: model!,
                        ...(event.target.value ? { year: Number(event.target.value) } : {}),
                      })
                    }
                    data-testid="parts-year-select"
                  >
                    <option value="">Any year — show every compatible part</option>
                    {YEAR_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  Parts listed for {brand} {model}
                  {year ? ` (${year})` : ""} only. Pick the year to hide parts that do not fit your
                  build.
                </p>
              </div>

              <div className="mw-parts-cats">
                {PART_CATEGORY_LIST.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid="part-card"
                      className="mw-parts-cat"
                      onClick={() => pickPart(item.id)}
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

        {/* ---------------- Step 4: product listing (storefront) ---------------- */}
        {activeStep === "shop" && vehicle && brandOk && modelOk && partCat && (
          <section id="parts-step" className="mw-sell-section" aria-labelledby="parts-shop-title">
            <div className="home-container">
              {/* Glass breadcrumb — every earlier step is one click away. */}
              <nav className="mw-parts-crumbs" aria-label="Store path">
                <button type="button" onClick={() => go({})}>
                  Vehicle
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <button type="button" onClick={() => go({ step: "brand", cat: cat! })}>
                  {vehicle.label}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => go({ step: "model", cat: cat!, brand: brand! })}
                >
                  {brand}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => go({ step: "parts", cat: cat!, brand: brand!, model: model! })}
                >
                  {model}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <span aria-current="page">{partCat.label}</span>
              </nav>

              <p className="mw-sell-kicker">
                <span aria-hidden="true" /> Step 4 · {partCat.label}
              </p>
              <h2 id="parts-shop-title" className="mw-sell-title">
                {partCat.label} <span>for {model}</span>
              </h2>

              <LocationFilterBar
                cityCount={cityListings.length + cityShopParts.length}
                nearby10Count={nearbyListings10.length + nearbyShop10.length}
                nearby20Count={nearbyListings20.length + nearbyShop20.length}
                testId="parts-location-bar"
              />

              {/* Glass filter bar */}
              <div className="mw-parts-filters">
                <div className="mw-parts-filter-group" role="group" aria-label="New or used parts">
                  <span>Parts</span>
                  {(["all", "New", "Used"] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      data-testid={`condition-${c.toLowerCase()}`}
                      className={shelf === c ? "is-active" : ""}
                      aria-pressed={shelf === c}
                      onClick={() => chooseShelf(c)}
                    >
                      {c === "all" ? "All Parts" : c === "New" ? "New Parts" : "Used Parts"}
                    </button>
                  ))}
                </div>
                <div className="mw-parts-filter-group" role="group" aria-label="Sort">
                  <span>Sort</span>
                  <button
                    type="button"
                    className={sort === "price" ? "is-active" : ""}
                    onClick={() => setSort("price")}
                  >
                    Price ↑
                  </button>
                  <button
                    type="button"
                    className={sort === "discount" ? "is-active" : ""}
                    onClick={() => setSort("discount")}
                  >
                    Discount ↓
                  </button>
                </div>
                <span className="mw-parts-filter-count">
                  {shownListings.length + shownShopParts.length + shownProducts.length} part
                  {shownListings.length + shownShopParts.length + shownProducts.length === 1
                    ? ""
                    : "s"}
                </span>
              </div>

              {/* Quick listings from partner shops — a photo is optional. */}
              {shownListings.length > 0 && (
                <div data-testid="quick-listings">
                  <p className="mw-sell-kicker">
                    <span aria-hidden="true" /> Quick-listed by partner shops
                  </p>
                  <div className="mw-parts-products">
                    {shownListings.map((listing) => (
                      <article
                        key={listing.id}
                        className="mw-parts-product"
                        data-testid="quick-listing-card"
                        data-stock={listing.soldOut ? "sold-out" : "available"}
                      >
                        <div className="mw-parts-product-media">
                          {listing.photoUrl ? (
                            <img
                              src={listing.photoUrl}
                              alt={listing.name}
                              width={480}
                              height={320}
                              loading="lazy"
                              style={{
                                width: "100%",
                                height: 170,
                                objectFit: "cover",
                                display: "block",
                              }}
                            />
                          ) : (
                            <span className="mw-part-photo-missing">
                              <Package size={46} strokeWidth={1.2} aria-hidden="true" />
                              <span className="mw-part-photo-missing-label">
                                <ImageOff size={11} aria-hidden="true" /> Photo not available
                              </span>
                            </span>
                          )}
                          <span
                            className={`mw-parts-badge${listing.condition === "New" ? "" : " is-used"}`}
                            data-testid="quick-listing-condition"
                          >
                            {conditionLabel(listing)}
                          </span>
                        </div>
                        <div className="mw-parts-product-body">
                          <h3 className="mw-parts-product-name">{listing.name}</h3>
                          <p className="mw-parts-product-meta">
                            <span className="mw-parts-assured">
                              {listing.shopName || "Partner parts shop"}
                            </span>
                          </p>
                          <p className="mw-parts-product-eta" data-testid="quick-listing-compat">
                            Fits {listingCompatibility(listing) || "any vehicle"}
                          </p>
                          {listing.fits ? (
                            <p className="mw-parts-product-eta">Note: {listing.fits}</p>
                          ) : null}
                          <button
                            type="button"
                            className="mw-parts-chatbtn"
                            onClick={() => setChatListing(listing)}
                            data-testid="quick-listing-chat"
                          >
                            <Camera size={13} aria-hidden="true" /> Ask for actual photos
                          </button>
                          <p className="mw-parts-product-price">
                            <strong>{rupees(listing.price)}</strong>
                            {listing.mrp && listing.mrp > listing.price ? (
                              <del>{rupees(listing.mrp)}</del>
                            ) : null}
                          </p>
                          <p
                            className={`mw-parts-stock${listing.soldOut ? " is-sold-out" : ""}`}
                            data-testid="quick-listing-stock"
                          >
                            {stockLabel(listing)}
                          </p>
                          <div className="mw-parts-product-actions">
                            <button
                              type="button"
                              className="mw-parts-addcart"
                              onClick={() => addListingLine(listing)}
                              disabled={listing.soldOut}
                              data-testid="quick-listing-add"
                            >
                              <ShoppingCart size={14} /> Add to Cart
                            </button>
                            <button
                              type="button"
                              className="mw-parts-buynow"
                              onClick={() => buyListing(listing)}
                              disabled={listing.soldOut}
                              data-testid="quick-listing-buy"
                            >
                              {listing.soldOut ? "Sold Out" : "Buy Now"}
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {/* Parts published by real shops from the control room. */}
              {shownShopParts.length > 0 && (
                <div data-testid="shop-parts">
                  <p className="mw-sell-kicker">
                    <span aria-hidden="true" /> From shops on Motor Wallah
                  </p>
                  <div className="mw-parts-products">
                    {shownShopParts.map((part) => (
                      <article
                        key={part.id}
                        className="mw-parts-product"
                        data-testid="shop-part-card"
                      >
                        <div className="mw-parts-product-media">
                          {part.photoUrl ? (
                            <img
                              src={part.photoUrl}
                              alt={`${part.brand} ${part.name}`.trim()}
                              width={480}
                              height={320}
                              loading="lazy"
                              style={{
                                width: "100%",
                                height: 170,
                                objectFit: "cover",
                                display: "block",
                              }}
                            />
                          ) : (
                            <ShoppingBag size={54} strokeWidth={1.2} aria-hidden="true" />
                          )}
                          <span
                            className={`mw-parts-badge${part.condition === "Used" ? " is-used" : ""}`}
                            data-testid="shop-part-condition"
                          >
                            {part.condition === "Used" ? "Used Parts" : "New Parts"}
                          </span>
                        </div>
                        <div className="mw-parts-product-body">
                          <h3 className="mw-parts-product-name">
                            {part.brand} {part.name}
                          </h3>
                          <p className="mw-parts-product-meta">
                            <span className="mw-parts-assured">
                              {part.shopName || "Motor Wallah partner shop"}
                            </span>
                          </p>
                          {part.fits ? (
                            <p className="mw-parts-product-eta">Fits {part.fits}</p>
                          ) : null}
                          <p className="mw-parts-product-price">
                            <strong>{rupees(part.price)}</strong>
                            {part.mrp && part.mrp > part.price ? (
                              <del>{rupees(part.mrp)}</del>
                            ) : null}
                          </p>
                          <div className="mw-parts-product-actions">
                            <button
                              type="button"
                              className="mw-parts-addcart"
                              onClick={() => addShopPartLine(part)}
                              data-testid="shop-part-add"
                            >
                              <ShoppingCart size={14} /> Add to Cart
                            </button>
                            <button
                              type="button"
                              className="mw-parts-buynow"
                              onClick={() => buyShopPart(part)}
                              data-testid="shop-part-buy"
                            >
                              Buy Now
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {shownProducts.length + shownShopParts.length + shownListings.length === 0 ? (
                <p className="mw-parts-empty">
                  {savedCity
                    ? useNearby
                      ? `No listings nearby. Try changing city.`
                      : `No listings in ${savedCity} yet.`
                    : `No ${shelf === "New" ? "new" : shelf === "Used" ? "used" : ""} parts in this category yet — try "All Parts".`}
                </p>
              ) : shownProducts.length === 0 ? null : (
                <div className="mw-parts-products">
                  {shownProducts.map((product) => {
                    const Icon = partCat.icon;
                    return (
                      <article
                        key={product.id}
                        className="mw-parts-product"
                        data-testid="product-card"
                      >
                        <div className="mw-parts-product-media" aria-hidden="true">
                          <Icon size={54} strokeWidth={1.2} />
                          <span
                            className={`mw-parts-badge${product.condition === "Used" ? " is-used" : ""}`}
                          >
                            {product.condition}
                          </span>
                        </div>
                        <div className="mw-parts-product-body">
                          <h3 className="mw-parts-product-name">{product.name}</h3>
                          <p className="mw-parts-product-meta">
                            <span className="mw-parts-rating">
                              ★ {product.rating} ★ <small>({product.reviews})</small>
                            </span>
                            {product.assured && (
                              <span className="mw-parts-assured">Motor Wallah Assured</span>
                            )}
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
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <p className="mw-parts-prepaid-note" data-testid="prepaid-notice">
                Prepaid only — UPI, Card or Net Banking. Cash on Delivery is not available.
              </p>
            </div>
          </section>
        )}

        {/* ---------------- Step 5: prepaid checkout ---------------- */}
        {activeStep === "checkout" && cart.length > 0 && (
          <section
            id="parts-step"
            className="mw-sell-form-section"
            aria-labelledby="parts-checkout-title"
          >
            <div className="home-container">
              <div className="mw-sell-form-head">
                <button
                  type="button"
                  className="mw-sell-back"
                  onClick={() =>
                    go({ step: "shop", cat: cat!, brand: brand!, model: model!, part: part! })
                  }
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

              <form className="mw-sell-form mw-parts-checkout" onSubmit={placeOrder}>
                <h2 id="parts-checkout-title" className="mw-sell-form-title">
                  Prepaid <span>Checkout</span>
                </h2>
                <p className="mw-sell-form-sub">
                  {brand} {model} · {vehicle?.label} parts. Fields marked * are required.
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
                    <span>Parts subtotal</span>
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
                    available for parts orders. Your parts are dispatched after payment is
                    confirmed.
                  </p>
                </div>

                {/* Auto-parts policy: no refund, doorstep exchange only. */}
                <div className="mw-parts-policy">
                  <p className="mw-parts-policy-title">
                    <ShieldCheck size={15} aria-hidden="true" /> No refund · exchange at the door
                  </p>
                  <ul>
                    <li>
                      <strong>No refund on any part</strong>, new or used. Your remedy is an
                      exchange at your doorstep.
                    </li>
                    <li>
                      <strong>New part:</strong> the parcel must still be sealed and the delivery
                      partner must still be at your door — then the part can be swapped
                      hand-to-hand.
                    </li>
                    <li>
                      <strong>Used part:</strong> exchange hand-to-hand while the delivery partner
                      is present.
                    </li>
                    <li>
                      <strong>Wrong part:</strong> hand it back to the delivery partner at the door.
                      No exchange after the partner leaves.
                    </li>
                  </ul>
                  <label className="mw-parts-check">
                    <input
                      type="checkbox"
                      checked={inspectOk}
                      onChange={(event) => setInspectOk(event.target.checked)}
                      required
                      data-testid="inspect-checkbox"
                    />
                    <span>
                      I will open and check the part while the delivery partner is present. No
                      refund. Exchange only at the doorstep. *
                    </span>
                  </label>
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
                    UPI, card, net banking or wallet — paid through Razorpay. Your order is
                    confirmed only after the payment is verified, then the team calls you about
                    fitment and delivery.
                  </p>
                </div>
              </form>
            </div>
          </section>
        )}

        {/* ---------------- Order success ---------------- */}
        {activeStep === "done" && order && (
          <section id="parts-step" className="home-container">
            <div className="mw-sell-done">
              <CheckCircle2
                className="mw-sell-done-icon"
                size={44}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h2 className="mw-sell-done-title">
                Payment received! Our team will confirm fitment and dispatch your parts.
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
                    navigate({ to: "/accessories", search: {} });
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
                          {line.partLabel} · {rupees(line.price)}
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
                      openCheckout();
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
