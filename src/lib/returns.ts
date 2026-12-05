import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { isReturnClosed, readShopOrders } from "@/lib/shop-orders";

/**
 * Exchange requests — Rule 3 of the parts return policy.
 *
 * After the delivery is accepted there are no returns. The only remedy is an
 * exchange: the customer says whether the part does not fit or is defective,
 * pays the return shipping, and the partner approves or rejects the request.
 * Approvals and rejections are written back here and shown on the customer's
 * order card.
 */

const EXCHANGES_KEY = "mw_exchange_requests_v1";

/** Flat return-shipping charge the customer pays for an exchange. */
export const EXCHANGE_SHIPPING_FEE = 199;

export const EXCHANGE_REASONS = ["Does not fit", "Defective part"] as const;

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
  /** Every exchange is shipped at the customer's cost. */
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
 * Rule 3 — ask for an exchange after accepting the delivery.
 *
 * Rejected when the order is still in the return window (hand it back instead),
 * when it was already returned, or when an exchange is already in progress.
 */
export function requestExchange(input: {
  orderId: string;
  reason: ExchangeReason;
  note?: string;
}): ExchangeResult {
  const order = readShopOrders().find((item) => item.id === input.orderId);
  if (!order) return { ok: false, error: "That order no longer exists." };
  if (order.status === "returned") {
    return {
      ok: false,
      error: "This order was returned on delivery — a refund is already running.",
    };
  }
  if (!isReturnClosed(order)) {
    return {
      ok: false,
      error:
        "Return is still open on this order. If the part is wrong, hand it back to the delivery partner.",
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

/** "Does not fit · customer pays ₹199 return shipping" for the order card. */
export const exchangeSummary = (request: ExchangeRequest): string =>
  `${request.reason} · customer pays ₹${request.shippingFee} return shipping`;
