/**
 * Auto service reminder (Part 6).
 *
 * Every completed job writes the vehicle's last service date here (keyed by
 * customer mobile + vehicle number). When the reminder period passes — 6
 * months by default, set by admin in Settings → Workshop pickup policy — the
 * reminder is queued with the message:
 *
 *   "Aapki gaadi ki service due hai. Book now: [link]"
 *
 * No SMS / WhatsApp gateway is configured in this build, so a queued reminder
 * is sent from the admin Payouts → Service Reminders tab with one click: the
 * WhatsApp button opens the prefilled message for the customer's number and
 * the SMS button opens the phone's SMS app with the same text. Once sent, the
 * entry is marked so it is never sent twice for the same service.
 */
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { getWorkshopSettings } from "@/lib/workshop-settings";

const KEY = "mw_service_reminders_v1";
export const BOOK_NOW_LINK = "https://motorwallahindia.com/services";

export type ServiceHistoryEntry = {
  id: string;
  mobile: string;
  customerName: string;
  vehicleNumber: string;
  vehicle: string;
  serviceType: string;
  partnerId: string | null;
  workshopName: string | null;
  /** ISO time of the last completed service. */
  lastServiceAt: string;
  /** ISO time the reminder becomes due (last service + reminder months). */
  dueAt: string;
  /** ISO time the reminder was queued; null while still scheduled. */
  reminderQueuedAt: string | null;
  /** ISO time the reminder was sent on WhatsApp / SMS. */
  reminderSentAt: string | null;
  reminderChannel: "WhatsApp" | "SMS" | null;
};

export type ServiceHistoryInput = {
  mobile: string;
  customerName: string;
  vehicleNumber: string;
  vehicle: string;
  serviceType: string;
  partnerId: string | null;
  workshopName: string | null;
};

export const reminderMessage = (): string =>
  `Aapki gaadi ki service due hai. Book now: ${BOOK_NOW_LINK}`;

/** Same day `months` calendar months later. */
export function addMonths(iso: string, months: number): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const next = new Date(date.getTime());
  next.setMonth(next.getMonth() + Math.max(0, Math.round(months)));
  return next.toISOString();
}

function normalize(raw: unknown): ServiceHistoryEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<ServiceHistoryEntry>;
  if (typeof row.id !== "string" || typeof row.mobile !== "string") return null;
  if (typeof row.lastServiceAt !== "string" || typeof row.dueAt !== "string") return null;
  return {
    id: row.id,
    mobile: row.mobile,
    customerName: typeof row.customerName === "string" ? row.customerName : "Customer",
    vehicleNumber: typeof row.vehicleNumber === "string" ? row.vehicleNumber : "",
    vehicle: typeof row.vehicle === "string" ? row.vehicle : "",
    serviceType: typeof row.serviceType === "string" ? row.serviceType : "Service",
    partnerId: typeof row.partnerId === "string" ? row.partnerId : null,
    workshopName: typeof row.workshopName === "string" ? row.workshopName : null,
    lastServiceAt: row.lastServiceAt,
    dueAt: row.dueAt,
    reminderQueuedAt: typeof row.reminderQueuedAt === "string" ? row.reminderQueuedAt : null,
    reminderSentAt: typeof row.reminderSentAt === "string" ? row.reminderSentAt : null,
    reminderChannel:
      row.reminderChannel === "WhatsApp" || row.reminderChannel === "SMS"
        ? row.reminderChannel
        : null,
  };
}

function readAll(): ServiceHistoryEntry[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .map(normalize)
    .filter((row): row is ServiceHistoryEntry => row !== null);
}

function writeAll(rows: ServiceHistoryEntry[]): boolean {
  return replicaWrite(KEY, rows);
}

/** All stored last-service records, newest first. */
export function listServiceHistory(): ServiceHistoryEntry[] {
  return readAll().sort((a, b) => b.lastServiceAt.localeCompare(a.lastServiceAt));
}

/**
 * Save the last service date for a customer's vehicle. Called when a workshop
 * marks work completed / delivers the vehicle. A repeat service on the same
 * vehicle updates the same record and schedules the next reminder.
 */
export function recordServiceDone(
  input: ServiceHistoryInput,
  at = new Date().toISOString(),
): ServiceHistoryEntry | null {
  const mobile = input.mobile.replace(/\s+/g, "");
  const vehicleNumber = input.vehicleNumber.trim().toUpperCase();
  if (!mobile || !vehicleNumber) return null;
  const months = getWorkshopSettings().reminderMonths;
  const rows = readAll();
  const existing = rows.find(
    (row) =>
      row.mobile.replace(/\s+/g, "") === mobile &&
      row.vehicleNumber.toUpperCase() === vehicleNumber,
  );
  const entry: ServiceHistoryEntry = {
    id: existing?.id ?? `SR-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
    mobile,
    customerName: input.customerName,
    vehicleNumber,
    vehicle: input.vehicle,
    serviceType: input.serviceType,
    partnerId: input.partnerId,
    workshopName: input.workshopName,
    lastServiceAt: at,
    dueAt: addMonths(at, months),
    reminderQueuedAt: null,
    reminderSentAt: null,
    reminderChannel: null,
  };
  const next = existing
    ? rows.map((row) => (row.id === existing.id ? entry : row))
    : [entry, ...rows];
  writeAll(next);
  return entry;
}

export type ReminderState = "scheduled" | "due" | "sent";

export function reminderState(entry: ServiceHistoryEntry, now = Date.now()): ReminderState {
  if (entry.reminderSentAt) return "sent";
  if (Date.parse(entry.dueAt) <= now) return "due";
  return "scheduled";
}

/**
 * Queue every reminder that has reached its due date. Safe to call often:
 * once queued, the timestamp stays and the entry is not queued again.
 */
export function queueDueReminders(now = Date.now()): ServiceHistoryEntry[] {
  const rows = readAll();
  const at = new Date(now).toISOString();
  let changed = false;
  const queued: ServiceHistoryEntry[] = [];
  const next = rows.map((row) => {
    if (row.reminderSentAt || row.reminderQueuedAt) return row;
    if (Date.parse(row.dueAt) > now) return row;
    changed = true;
    const updated = { ...row, reminderQueuedAt: at };
    queued.push(updated);
    return updated;
  });
  if (changed) writeAll(next);
  return queued;
}

/** Mark a queued reminder as sent on WhatsApp or SMS. */
export function markReminderSent(
  id: string,
  channel: "WhatsApp" | "SMS",
): { ok: true } | { ok: false; error: string } {
  const rows = readAll();
  const row = rows.find((entry) => entry.id === id);
  if (!row) return { ok: false, error: "That reminder could not be found." };
  const at = new Date().toISOString();
  const next = rows.map((entry) =>
    entry.id === id
      ? { ...entry, reminderQueuedAt: entry.reminderQueuedAt ?? at, reminderSentAt: at, reminderChannel: channel }
      : entry,
  );
  return writeAll(next)
    ? { ok: true }
    : { ok: false, error: "Storage is blocked, so the reminder was not updated." };
}

/** WhatsApp deep link with the reminder text. */
export function reminderWhatsAppUrl(mobile: string): string {
  const digits = mobile.replace(/\D/g, "").slice(-10);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(reminderMessage())}`;
}

/** SMS deep link with the same reminder text. */
export function reminderSmsUrl(mobile: string): string {
  return `sms:${mobile.replace(/\s+/g, "")}?body=${encodeURIComponent(reminderMessage())}`;
}

/** Start a fresh "next due" cycle for testing / after a new service is booked. */
export function resetReminder(id: string): { ok: true } | { ok: false; error: string } {
  const rows = readAll();
  if (!rows.some((row) => row.id === id)) {
    return { ok: false, error: "That reminder could not be found." };
  }
  const months = getWorkshopSettings().reminderMonths;
  const next = rows.map((row) =>
    row.id === id
      ? {
          ...row,
          dueAt: addMonths(row.lastServiceAt, months),
          reminderQueuedAt: null,
          reminderSentAt: null,
          reminderChannel: null,
        }
      : row,
  );
  return writeAll(next)
    ? { ok: true }
    : { ok: false, error: "Storage is blocked, so the reminder was not updated." };
}
