/**
 * Client-side push triggers for customer and partner events.
 *
 * Each helper posts one small payload to /api/push/send. The server delivers
 * the system notification and handles the email/SMS fallback when the device
 * has no push permission or subscription. Calls are fire-and-forget: a push
 * failure never blocks or undoes the booking, payment or payout change.
 */
export type PushTriggerInput = {
  audience: "customer" | "partner";
  ownerId: string;
  title: string;
  body: string;
  url?: string | undefined;
  tag?: string | undefined;
  email?: string | undefined;
  mobile?: string | undefined;
};

export async function sendPushTrigger(input: PushTriggerInput): Promise<boolean> {
  if (typeof window === "undefined" || !input.ownerId) return false;
  try {
    const response = await fetch("/api/push/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      keepalive: true,
    });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => null)) as {
      data?: { sent?: number };
    } | null;
    return (body?.data?.sent ?? 0) > 0;
  } catch {
    return false;
  }
}

function origin(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}

function trackLink(trackingId: string): { url: string; absolute: string } {
  return {
    url: `/track?id=${encodeURIComponent(trackingId)}`,
    absolute: `${origin()}/track?id=${encodeURIComponent(trackingId)}`,
  };
}

export function pushCustomerBookingAccepted(input: {
  mobile: string;
  trackingId: string;
  enquiryId: string;
  email?: string | undefined;
}): Promise<boolean> {
  const link = trackLink(input.trackingId);
  return sendPushTrigger({
    audience: "customer",
    ownerId: input.mobile,
    title: "Booking accepted",
    body: `Workshop accepted your booking! Track: ${link.absolute}`,
    url: link.url,
    tag: `mw-booking-${input.enquiryId}-accepted`,
    email: input.email,
    mobile: input.mobile,
  });
}

export function pushCustomerVehicleReady(input: {
  mobile: string;
  trackingId: string;
  email?: string | undefined;
}): Promise<boolean> {
  const link = trackLink(input.trackingId);
  return sendPushTrigger({
    audience: "customer",
    ownerId: input.mobile,
    title: "Vehicle ready",
    body: "Your vehicle is ready! Pick up within 48 hours.",
    url: link.url,
    tag: `mw-vehicle-ready-${input.trackingId}`,
    email: input.email,
    mobile: input.mobile,
  });
}

export function pushCustomerPaymentConfirmed(input: {
  mobile: string;
  trackingId: string;
  email?: string | undefined;
}): Promise<boolean> {
  const link = trackLink(input.trackingId);
  return sendPushTrigger({
    audience: "customer",
    ownerId: input.mobile,
    title: "Payment confirmed",
    body: "Payment confirmed. Thank you!",
    url: link.url,
    tag: `mw-payment-confirmed-${input.trackingId}`,
    email: input.email,
    mobile: input.mobile,
  });
}

export function pushPartnerNewEnquiry(input: {
  partnerId: string;
  customerName: string;
  service: string;
  enquiryId: string;
  email?: string | undefined;
  mobile?: string | undefined;
}): Promise<boolean> {
  return sendPushTrigger({
    audience: "partner",
    ownerId: input.partnerId,
    title: "New enquiry!",
    body: `${input.customerName} - ${input.service}. Accept now.`,
    url: "/workshop",
    tag: `mw-enquiry-new-${input.enquiryId}`,
    email: input.email,
    mobile: input.mobile,
  });
}

export function pushPartnerPayout(input: {
  partnerId: string;
  amount: number;
  reference?: string | undefined;
  email?: string | undefined;
  mobile?: string | undefined;
}): Promise<boolean> {
  const amount = Math.round(input.amount).toLocaleString("en-IN");
  return sendPushTrigger({
    audience: "partner",
    ownerId: input.partnerId,
    title: "Payment transferred",
    body: `₹${amount} transferred to your account.`,
    url: "/workshop",
    tag: `mw-payout-${input.reference ?? input.partnerId}-${Math.round(input.amount)}`,
    email: input.email,
    mobile: input.mobile,
  });
}
