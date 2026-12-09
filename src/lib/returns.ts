import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { readShopOrders } from "@/lib/shop-orders";

/**
 * Doorstep exchange requests — the only remedy in the auto-parts policy.
 *
 * There are NO refunds on parts. An exchange is allowed only while the delivery
 * partner is still at the door (order status `out_for_delivery`):
 *  • new part — only when the parcel is still sealed;
 *  • used part — hand-to-hand at the doorstep;
 *  • wrong part — hand it back to the partner before they leave.
 *
 * Once the order is delivered the window is closed and the part is accepted.
 * No money moves, so there is no shipping fee.
 */

const EXCHANGES_KEY = "mw_exchange_requests_v1";

/** Doorstep exchanges cost nothing: hands swap at the door. */
export const EXCHANGE_SHIPPING_FEE = 0;

export const EXCHANGE_REASONS = ["Does not fit", "Wrong part", "Defective part"] as const;

export type ExchangeReason = (typeof EXCHANGE_REASONS)[number];

export const EXCHANGE_STATUSES = [
  "Awaiting partner approval",
  "Approved",
  "Rejected",
  "Completed",
] as const;

export type ExchangeStatus = (typeof EXCHANGE_STATUSES)[number];

export type ExchangeRequest = {
  id: string;
  orderId: string;
  itemType: "parts" | "decor";
  reason: ExchangeReason;
  note: string;
  /** Kept at 0: the swap happens at the door, so nothing is shipped. */
  shippingFee: number;
  shippingPaidBy: "Customer";
  items: string[];
  status: ExchangeStatus;
  partnerNote: string;
  createdAt: string;
  updatedAt: string;
};

export type ExchangeResult = { ok: true } | { ok: false; error: string };

const isRequest = (value: unknown): value is ExchangeRequest => {
  const request = value as ExchangeRequest | null;
  return Boolean(
    request &&
    typeof request.id === "string" &&
    typeof request.orderId === "string" &&
    (EXCHANGE_REASONS as readonly string[]).includes(request.reason),
  );
};

export function readExchangeRequests(): ExchangeRequest[] {
  const raw = replicaRead<unknown>(EXCHANGES_KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter(isRequest)
    .map((request) => ({
      ...request,
      status: (EXCHANGE_STATUSES as readonly string[]).includes(request.status)
        ? request.status
        : "Awaiting partner approval",
      shippingFee: Number(request.shippingFee) || EXCHANGE_SHIPPING_FEE,
      partnerNote: request.partnerNote ?? "",
      items: Array.isArray(request.items) ? request.items : [],
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const write = (requests: ExchangeRequest[]): boolean =>
  replicaWrite(EXCHANGES_KEY, requests.slice(0, 400));

/** The exchange request on an order, if the customer has raised one. */
export const exchangeForOrder = (orderId: string): ExchangeRequest | null =>
  readExchangeRequests().find((request) => request.orderId === orderId) ?? null;

export const openExchangeRequests = (): ExchangeRequest[] =>
  readExchangeRequests().filter((request) => request.status === "Awaiting partner approval");

/**
 * Ask for a doorstep exchange while the delivery partner is still present.
 *
 * Rejected as soon as the order is delivered: "Exchange window closed — part
 * accepted." There is no post-delivery exchange and no refund.
 */
export function requestExchange(input: {
  orderId: string;
  reason: ExchangeReason;
  note?: string;
}): ExchangeResult {
  const order = readShopOrders().find((item) => item.id === input.orderId);
  if (!order) return { ok: false, error: "That order no longer exists." };
  if (order.status === "returned") {
    return { ok: false, error: "This part was already returned to the delivery partner." };
  }
  if (order.status !== "out_for_delivery") {
    return {
      ok: false,
      error: "Exchange window closed — the delivery partner has left, so the part is accepted.",
    };
  }
  if (!(EXCHANGE_REASONS as readonly string[]).includes(input.reason)) {
    return { ok: false, error: "Choose why you need an exchange." };
  }

  const existing = exchangeForOrder(order.id);
  if (existing && existing.status !== "Rejected") {
    return {
      ok: false,
      error: `An exchange is already ${existing.status.toLowerCase()} for this order.`,
    };
  }

  const now = new Date().toISOString();
  const request: ExchangeRequest = {
    id: `MW-EXC-${Date.now().toString(36).toUpperCase()}`,
    orderId: order.id,
    itemType: order.itemType,
    reason: input.reason,
    note: (input.note ?? "").trim().slice(0, 400),
    shippingFee: EXCHANGE_SHIPPING_FEE,
    shippingPaidBy: "Customer",
    items: order.items.map((item) => `${item.name} ×${item.quantity}`),
    status: "Awaiting partner approval",
    partnerNote: "",
    createdAt: now,
    updatedAt: now,
  };

  const others = readExchangeRequests().filter((item) => item.orderId !== order.id);
  if (!write([request, ...others])) {
    return { ok: false, error: "Storage is full or blocked, so the request was not saved." };
  }
  return { ok: true };
}

/** Partner desk decision on one exchange request. */
export function decideExchange(
  id: string,
  decision: "Approved" | "Rejected" | "Completed",
  partnerNote = "",
): ExchangeResult {
  const requests = readExchangeRequests();
  const request = requests.find((item) => item.id === id);
  if (!request) return { ok: false, error: "That exchange request no longer exists." };

  const now = new Date().toISOString();
  const next: ExchangeRequest = {
    ...request,
    status: decision,
    partnerNote: partnerNote.trim().slice(0, 300) || request.partnerNote,
    updatedAt: now,
  };

  if (!write(requests.map((item) => (item.id === id ? next : item)))) {
    return { ok: false, error: "Storage is full or blocked, so the decision was not saved." };
  }
  return { ok: true };
}

export const exchangeStatusLabel = (status: ExchangeStatus): string => status;

/** "Does not fit · exchange at the doorstep" for the order card. */
export const exchangeSummary = (request: ExchangeRequest): string =>
  `${request.reason} · doorstep exchange, no refund`;
