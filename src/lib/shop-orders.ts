import { replicaRead, replicaWrite } from "@/lib/cloud-store";

/**
 * Storefront order book for Parts and Decor.
 *
 * The website writes one row here when a prepaid order is confirmed. The
 * partner portal reads the same rows to pack the order, enter a Porter / Rapido
 * tracking ID (or mark it "Self Delivery"), update the status, and decide
 * exchange requests; the customer's dashboard reads the row again to show that
 * tracking ID, the delivery status and the return/exchange state.
 *
 * Auto-parts policy (strict, enforced on these rows):
 *  • NO REFUND on any auto part, new or used. There is no refund button and no
 *    refund status that can be set.
 *  • The customer must tick the doorstep-check box at checkout. While the
 *    delivery partner is at the door (status "out_for_delivery") a new part
 *    may be swapped only if the parcel is still sealed, a used part may be
 *    swapped, and a wrong part may be handed back. All of it is hand-to-hand.
 *  • The moment the partner leaves (status "delivered") the exchange window is
 *    closed and the part is accepted. Nothing can be returned or exchanged
 *    after that.
 *
 * Rows live in the on-device replica that every store in this project uses (and
 * behind it, the Supabase `app_records` copy), so a browser that clears its
 * cache restores the order book instead of losing it.
 */

const ORDERS_KEY = "mw_shop_orders_v1";

export const SHOP_ORDER_STATUSES = [
  "pending",
  "confirmed",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "returned",
  "cancelled",
] as const;

export type ShopOrderStatus = (typeof SHOP_ORDER_STATUSES)[number];

export const isShopOrderStatus = (value: unknown): value is ShopOrderStatus =>
  typeof value === "string" && (SHOP_ORDER_STATUSES as readonly string[]).includes(value);

export type ShopOrderLine = {
  productId: string;
  name: string;
  quantity: number;
  price: number;
};

export type ShopOrderFitter = {
  id: string;
  name: string;
  business: string;
  mobile: string;
  city: string;
  /** What the fitter charges for this installation, in rupees. */
  charge: number;
  /** "Assigned" until the fitter's desk confirms the job. */
  status: "Assigned" | "Confirmed";
  confirmedAt: string | null;
};

/** Kept for old rows only: the parts policy has no refund path. */
export type RefundStatus = "None" | "Initiated" | "Refunded";

export type ShopOrder = {
  /** MW-ORD-… / MW-DCR-… shown to the customer and the partner. */
  id: string;
  itemType: "parts" | "decor";
  status: ShopOrderStatus;
  items: ShopOrderLine[];
  total: number;
  customerName: string;
  mobile: string;
  city: string;
  /** Porter / Rapido consignment number, or "Self Delivery". */
  trackingId: string | null;
  deliveryMode: DeliveryMode | null;
  fitter: ShopOrderFitter | null;
  /** The customer ticked the "check the part on delivery" box at checkout. */
  inspectOnDelivery: boolean;
  /** Set when the customer handed the parcel back to the rider. */
  returnedOnDeliveryAt: string | null;
  refundStatus: RefundStatus;
  /** Set the moment the delivery is accepted — closes the return window. */
  deliveryAcceptedAt: string | null;
  placedAt: string;
  updatedAt: string;
  history: { status: ShopOrderStatus; at: string }[];
};

export type DeliveryMode = "Porter / Rapido" | "Self Delivery";

export const SELF_DELIVERY = "Self Delivery";

export type ShopOrderResult = { ok: true } | { ok: false; error: string };

const isOrder = (value: unknown): value is ShopOrder => {
  const order = value as ShopOrder | null;
  return Boolean(
    order &&
    typeof order.id === "string" &&
    (order.itemType === "parts" || order.itemType === "decor") &&
    Array.isArray(order.items),
  );
};

const refundOr = (value: unknown): RefundStatus =>
  value === "Initiated" || value === "Refunded" ? value : "None";

export function readShopOrders(): ShopOrder[] {
  const raw = replicaRead<unknown>(ORDERS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter(isOrder)
    .map((order) => ({
      ...order,
      status: isShopOrderStatus(order.status) ? order.status : "confirmed",
      trackingId: order.trackingId ?? null,
      deliveryMode: order.deliveryMode ?? null,
      fitter: order.fitter ?? null,
      inspectOnDelivery: Boolean(order.inspectOnDelivery),
      returnedOnDeliveryAt: order.returnedOnDeliveryAt ?? null,
      refundStatus: refundOr(order.refundStatus),
      deliveryAcceptedAt: order.deliveryAcceptedAt ?? null,
      history: Array.isArray(order.history) ? order.history : [],
    }))
    .sort((a, b) => b.placedAt.localeCompare(a.placedAt));
}

const write = (orders: ShopOrder[]): boolean => replicaWrite(ORDERS_KEY, orders.slice(0, 500));

export const shopOrdersOfType = (type: "parts" | "decor"): ShopOrder[] =>
  readShopOrders().filter((order) => order.itemType === type);

export const totalOf = (order: ShopOrder): number =>
  order.total || order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);

/**
 * Record a confirmed order. Called after the payment is verified; a repeat call
 * for the same id replaces nothing, so a retried confirmation cannot duplicate
 * the order.
 */
export function placeShopOrder(input: {
  id: string;
  itemType: "parts" | "decor";
  items: ShopOrderLine[];
  total: number;
  customerName: string;
  mobile: string;
  city: string;
  fitter?: Omit<ShopOrderFitter, "status" | "confirmedAt"> | null;
  /** Mandatory for parts: the customer agreed to check the part on delivery. */
  inspectOnDelivery?: boolean;
}): ShopOrderResult {
  const orders = readShopOrders();
  if (orders.some((order) => order.id === input.id)) return { ok: true };

  const now = new Date().toISOString();
  const order: ShopOrder = {
    id: input.id,
    itemType: input.itemType,
    status: "confirmed",
    items: input.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      quantity: Math.max(1, Math.round(item.quantity)),
      price: Math.round(item.price),
    })),
    total: Math.round(input.total),
    customerName: input.customerName.slice(0, 120),
    mobile: input.mobile.slice(0, 20),
    city: input.city.slice(0, 200),
    trackingId: null,
    deliveryMode: null,
    fitter: input.fitter ? { ...input.fitter, status: "Assigned", confirmedAt: null } : null,
    inspectOnDelivery: Boolean(input.inspectOnDelivery),
    returnedOnDeliveryAt: null,
    refundStatus: "None",
    deliveryAcceptedAt: null,
    placedAt: now,
    updatedAt: now,
    history: [{ status: "confirmed", at: now }],
  };

  if (!write([order, ...orders])) {
    return { ok: false, error: "The order could not be saved on this browser." };
  }
  return { ok: true };
}

function update(id: string, patch: (order: ShopOrder, now: string) => ShopOrder): ShopOrderResult {
  const orders = readShopOrders();
  const order = orders.find((item) => item.id === id);
  if (!order) return { ok: false, error: "That order no longer exists." };
  const now = new Date().toISOString();
  const next = patch(order, now);
  if (!write(orders.map((item) => (item.id === id ? next : item)))) {
    return { ok: false, error: "Storage is full or blocked, so the change was not saved." };
  }
  return { ok: true };
}

/**
 * True once the customer has accepted the delivery (or it was marked delivered),
 * which is the point where Rule 2 takes over: no returns any more.
 */
export const isReturnClosed = (order: ShopOrder): boolean =>
  Boolean(order.deliveryAcceptedAt) ||
  order.status === "delivered" ||
  order.status === "returned" ||
  order.status === "cancelled";

export function setShopOrderStatus(id: string, status: ShopOrderStatus): ShopOrderResult {
  if (!isShopOrderStatus(status)) return { ok: false, error: "Choose a valid order status." };
  return update(id, (order, now) => {
    if (order.status === status) return order;
    return {
      ...order,
      status,
      // Marking an order delivered means the rider handed it over, so the
      // return window closes then and there.
      deliveryAcceptedAt:
        status === "delivered" ? (order.deliveryAcceptedAt ?? now) : order.deliveryAcceptedAt,
      updatedAt: now,
      history: [...order.history, { status, at: now }],
    };
  });
}

/**
 * Wrong part handed back to the delivery partner at the door.
 *
 * Allowed only while the partner is present ("out_for_delivery"). There is no
 * refund: the part goes back with the rider and the order is closed as
 * "Returned on Delivery".
 */
export function returnOnDelivery(id: string): ShopOrderResult {
  return update(id, (order, now) => {
    if (order.status === "returned") return order;
    if (order.status !== "out_for_delivery") return order;
    return {
      ...order,
      status: "returned",
      returnedOnDeliveryAt: now,
      refundStatus: "None",
      updatedAt: now,
      history: [...order.history, { status: "returned", at: now }],
    };
  });
}

/** The customer keeps the part: the return window closes for good. */
export function acceptDelivery(id: string): ShopOrderResult {
  return update(id, (order, now) => ({
    ...order,
    status:
      order.status === "returned" || order.status === "cancelled" ? order.status : "delivered",
    deliveryAcceptedAt: order.deliveryAcceptedAt ?? now,
    updatedAt: now,
  }));
}

/** The delivery partner is at the customer's door: the exchange window is open. */
export const isAtDoorstep = (order: ShopOrder): boolean =>
  order.status === "out_for_delivery";

/**
 * Manual delivery tracking: a courier consignment number, or the shared
 * "Self Delivery" value when the partner's own rider drops the parcel.
 */
export function setShopOrderTracking(
  id: string,
  input: { trackingId: string; mode: DeliveryMode },
): ShopOrderResult {
  const orders = readShopOrders();
  const order = orders.find((item) => item.id === id);
  if (!order) return { ok: false, error: "That order no longer exists." };

  const selfDelivery = input.mode === "Self Delivery";
  const trackingId = selfDelivery
    ? SELF_DELIVERY
    : input.trackingId.trim().toUpperCase().replace(/\s+/g, "");

  if (!selfDelivery && trackingId.length < 4) {
    return {
      ok: false,
      error:
        "Enter the Porter / Rapido consignment number (at least 4 characters), or choose Self Delivery.",
    };
  }
  if (!selfDelivery && !/^[A-Z0-9-]{4,32}$/.test(trackingId)) {
    return { ok: false, error: "Use only letters, numbers and dashes in the tracking ID." };
  }

  if (
    !write(
      orders.map((item) =>
        item.id === id
          ? {
              ...item,
              trackingId,
              deliveryMode: input.mode,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    )
  ) {
    return { ok: false, error: "Storage is full or blocked, so the tracking ID was not saved." };
  }
  return { ok: true };
}

/** The customer changed nothing; the fitter's desk confirms the booked job. */
export function confirmShopOrderFitter(id: string): ShopOrderResult {
  return update(id, (order, now) => {
    if (!order.fitter) return order;
    return {
      ...order,
      updatedAt: now,
      fitter: { ...order.fitter, status: "Confirmed", confirmedAt: now },
    };
  });
}

/** Fitter jobs waiting on this desk, oldest booking first. */
export const pendingFitterJobs = (): ShopOrder[] =>
  readShopOrders()
    .filter((order) => order.fitter && order.fitter.status === "Assigned")
    .sort((a, b) => a.placedAt.localeCompare(b.placedAt));

/** The status shown to people: "delivered" but "Returned on Delivery". */
export const statusLabel = (status: ShopOrderStatus): string =>
  status === "returned" ? "Returned on Delivery" : status.charAt(0).toUpperCase() + status.slice(1);
