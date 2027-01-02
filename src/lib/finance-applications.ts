/**
 * Finance applications — tracking, bank forwarding logs and status.
 *
 * Each submitted finance form gets an `MW-FIN-#####` Tracking ID. The record is
 * kept in the local replica (synced to this browser's `app_records` copy) and,
 * when the shared table exists, in `public.finance_applications`
 * (supabase/finance-leads.sql), so the customer's `/finance/track` page and the
 * admin Finance Commission tab can both read it.
 *
 * Forwarding: every lead is sent to the server route `/api/finance-lead`, which
 * emails the bank, sends a WhatsApp message when configured and posts to the
 * bank API URL when set. Each result (timestamp, bank, status) is logged here
 * and in `public.finance_forward_logs`.
 */
import {
  cloudOwnerId,
  replicaCache,
  replicaRead,
  replicaWrite,
  startCloudSync,
} from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import { allOwnerValues, isMissingTable } from "@/lib/shared-live";
import type { EligibilityResult } from "@/lib/finance-eligibility";

export const FINANCE_APPS_KEY = "mw_finance_apps_v1";
export const FINANCE_FORWARD_LOGS_KEY = "mw_finance_forward_logs_v1";

export const FINANCE_STATUSES = ["Submitted", "Under Review", "Bank Approved", "Disbursed"] as const;
export type FinanceStatus = (typeof FINANCE_STATUSES)[number];

export const FINANCE_STATUS_STEPS: { status: FinanceStatus; text: string }[] = [
  { status: "Submitted", text: "Application received with your KYC, vehicle and document details." },
  { status: "Under Review", text: "The finance team and bank are checking your documents and eligibility." },
  { status: "Bank Approved", text: "The bank has approved your loan. Disbursal is the next step." },
  { status: "Disbursed", text: "The loan amount has been sent to the vehicle seller." },
];

export const isFinanceStatus = (value: unknown): value is FinanceStatus =>
  typeof value === "string" && (FINANCE_STATUSES as readonly string[]).includes(value);

/** MW-FIN-12345 */
export const FINANCE_TRACKING_RE = /^MW-FIN-\d{5}$/;
export const isFinanceTrackingId = (value: string) =>
  FINANCE_TRACKING_RE.test(value.trim().toUpperCase());

export const newFinanceTrackingId = (taken: Iterable<string> = []): string => {
  const used = new Set(taken);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = `MW-FIN-${Math.floor(10000 + Math.random() * 90000)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `MW-FIN-${String(Date.now()).slice(-5)}`;
};

export type FinanceDocuments = {
  panDocument?: string;
  aadhaarDocument?: string;
  salarySlip?: string;
  bankStatement?: string;
};

export type FinanceBankResponse = {
  status: "approved" | "rejected" | "pending";
  httpStatus?: number;
  detail: string;
  at: string;
};

export type FinanceForwardChannel = "email" | "whatsapp" | "api" | "forward";

export type FinanceForwardLog = {
  trackingId: string;
  at: string;
  bank: string;
  channel: FinanceForwardChannel;
  status: string;
  detail: string;
};

export type FinanceApplication = {
  trackingId: string;
  createdAt: string;
  updatedAt: string;
  status: FinanceStatus;
  name: string;
  mobile: string;
  categoryLabel: string;
  vehicleName: string;
  expectedPrice: number;
  downPayment: number;
  loanAmount: number;
  cibil: string;
  cibilScore?: number | undefined;
  monthlyIncome?: number | undefined;
  occupation?: string | undefined;
  residency?: string | undefined;
  documents: FinanceDocuments;
  eligibility?: EligibilityResult | null | undefined;
  bankResponse?: FinanceBankResponse | null | undefined;
  forwards?: FinanceForwardLog[] | undefined;
};

type ApplicationRow = {
  tracking_id?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  status?: unknown;
  name?: unknown;
  mobile?: unknown;
  category_label?: unknown;
  vehicle_name?: unknown;
  expected_price?: unknown;
  down_payment?: unknown;
  loan_amount?: unknown;
  cibil?: unknown;
  cibil_score?: unknown;
  monthly_income?: unknown;
  occupation?: unknown;
  residency?: unknown;
  documents?: unknown;
  eligibility?: unknown;
  bank_response?: unknown;
  forwards?: unknown;
};

const readApps = (): FinanceApplication[] => {
  const raw = replicaRead<unknown>(FINANCE_APPS_KEY, []);
  return Array.isArray(raw) ? (raw as FinanceApplication[]) : [];
};

const readLogs = (): FinanceForwardLog[] => {
  const raw = replicaRead<unknown>(FINANCE_FORWARD_LOGS_KEY, []);
  return Array.isArray(raw) ? (raw as FinanceForwardLog[]) : [];
};

const toNumber = (value: unknown, fallback = 0): number => {
  const n = typeof value === "number" ? value : Number(value ?? NaN);
  return Number.isFinite(n) ? n : fallback;
};

const fromRow = (row: ApplicationRow): FinanceApplication | null => {
  if (typeof row.tracking_id !== "string" || !row.tracking_id) return null;
  const documents =
    row.documents && typeof row.documents === "object"
      ? (row.documents as FinanceDocuments)
      : {};
  return {
    trackingId: row.tracking_id,
    createdAt: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
    status: isFinanceStatus(row.status) ? row.status : "Submitted",
    name: typeof row.name === "string" ? row.name : "",
    mobile: typeof row.mobile === "string" ? row.mobile : "",
    categoryLabel: typeof row.category_label === "string" ? row.category_label : "",
    vehicleName: typeof row.vehicle_name === "string" ? row.vehicle_name : "",
    expectedPrice: toNumber(row.expected_price),
    downPayment: toNumber(row.down_payment),
    loanAmount: toNumber(row.loan_amount),
    cibil: typeof row.cibil === "string" ? row.cibil : "",
    cibilScore: row.cibil_score == null ? undefined : toNumber(row.cibil_score),
    monthlyIncome: row.monthly_income == null ? undefined : toNumber(row.monthly_income),
    occupation: typeof row.occupation === "string" ? row.occupation : undefined,
    residency: typeof row.residency === "string" ? row.residency : undefined,
    documents,
    eligibility:
      row.eligibility && typeof row.eligibility === "object"
        ? (row.eligibility as EligibilityResult)
        : null,
    bankResponse:
      row.bank_response && typeof row.bank_response === "object"
        ? (row.bank_response as FinanceBankResponse)
        : null,
    forwards: Array.isArray(row.forwards) ? (row.forwards as FinanceForwardLog[]) : [],
  };
};

const toRow = (app: FinanceApplication) => ({
  tracking_id: app.trackingId,
  created_at: app.createdAt,
  updated_at: app.updatedAt,
  status: app.status,
  name: app.name,
  mobile: app.mobile,
  category_label: app.categoryLabel,
  vehicle_name: app.vehicleName,
  expected_price: app.expectedPrice,
  down_payment: app.downPayment,
  loan_amount: app.loanAmount,
  cibil: app.cibil,
  cibil_score: app.cibilScore ?? null,
  monthly_income: app.monthlyIncome ?? null,
  occupation: app.occupation ?? "",
  residency: app.residency ?? "",
  documents: app.documents ?? {},
  eligibility: app.eligibility ?? null,
  bank_response: app.bankResponse ?? null,
  forwards: app.forwards ?? [],
});

const upsertLocal = (app: FinanceApplication): FinanceApplication[] => {
  const apps = readApps();
  const index = apps.findIndex((item) => item.trackingId === app.trackingId);
  if (index >= 0) apps[index] = app;
  else apps.push(app);
  const sorted = [...apps].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  replicaWrite(FINANCE_APPS_KEY, sorted);
  return sorted;
};

export const readLocalFinanceApplications = (): FinanceApplication[] =>
  [...readApps()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const readLocalFinanceForwardLogs = (): FinanceForwardLog[] =>
  [...readLogs()].sort((a, b) => b.at.localeCompare(a.at));

/** Save a new application locally and, best effort, to the shared table. */
export async function saveFinanceApplication(
  app: FinanceApplication,
): Promise<{ ok: boolean; error?: string }> {
  upsertLocal(app);
  const client = supabaseClient();
  if (client && supabaseConfigured) {
    try {
      // Wait for the anonymous Supabase session: the row owner is auth.uid().
      await startCloudSync();
      const owner = cloudOwnerId();
      if (owner) {
        await client.from("finance_applications").insert({ ...toRow(app), owner_id: owner });
      }
    } catch {
      /* the local replica already keeps the application */
    }
  }
  return { ok: true };
}

/** Every application, merged from the shared table (staff) and local copies. */
export async function loadFinanceApplications(): Promise<FinanceApplication[]> {
  const byId = new Map<string, FinanceApplication>();
  const staff = staffClient();
  if (staff && supabaseConfigured) {
    try {
      const { data, error } = await staff
        .from("finance_applications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (!error && Array.isArray(data)) {
        for (const row of data as ApplicationRow[]) {
          const app = fromRow(row);
          if (app) byId.set(app.trackingId, app);
        }
      }
    } catch {
      /* keep falling back to the local copies */
    }
  }
  const archived = await allOwnerValues(FINANCE_APPS_KEY);
  for (const value of archived.values) {
    if (!Array.isArray(value)) continue;
    for (const item of value as FinanceApplication[]) {
      if (!item?.trackingId) continue;
      const existing = byId.get(item.trackingId);
      if (!existing || item.updatedAt > existing.updatedAt) byId.set(item.trackingId, item);
    }
  }
  for (const item of readApps()) {
    const existing = byId.get(item.trackingId);
    if (!existing || item.updatedAt > existing.updatedAt) byId.set(item.trackingId, item);
  }
  const merged = [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  replicaCache(FINANCE_APPS_KEY, merged);
  return merged;
}

/** Find one application by Tracking ID — local first, then the shared table. */
export async function findFinanceApplication(
  trackingId: string,
): Promise<FinanceApplication | null> {
  const id = trackingId.trim().toUpperCase();
  if (!id) return null;
  const local = readApps().find((item) => item.trackingId === id);
  if (local) return local;
  const client = supabaseClient();
  if (client && supabaseConfigured) {
    try {
      const { data, error } = await client
        .from("finance_applications")
        .select("*")
        .eq("tracking_id", id)
        .limit(1);
      if (!error && Array.isArray(data) && data[0]) {
        const app = fromRow(data[0] as ApplicationRow);
        if (app) {
          const merged = new Map(readApps().map((item) => [item.trackingId, item]));
          merged.set(app.trackingId, app);
          replicaCache(
            FINANCE_APPS_KEY,
            [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          );
          return app;
        }
      }
    } catch {
      /* not found remotely either */
    }
  }
  return null;
}

/** Admin update: move an application to a new status. */
export async function updateFinanceApplicationStatus(
  trackingId: string,
  status: FinanceStatus,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isFinanceStatus(status)) return { ok: false, error: "That is not a valid status." };
  const app = readApps().find((item) => item.trackingId === trackingId);
  const updatedAt = new Date().toISOString();
  if (app) {
    upsertLocal({ ...app, status, updatedAt });
  }
  const staff = staffClient();
  if (staff && supabaseConfigured) {
    try {
      const { error } = await staff
        .from("finance_applications")
        .update({ status, updated_at: updatedAt })
        .eq("tracking_id", trackingId);
      if (error) {
        const message = describeSupabaseError(error);
        if (!isMissingTable(message)) return { ok: false, error: message };
      }
    } catch {
      /* fall back to the local update already applied */
    }
  }
  return { ok: true };
}

const appendLogsLocal = (logs: FinanceForwardLog[]): void => {
  if (logs.length === 0) return;
  const existing = readLogs();
  const seen = new Set(existing.map((log) => `${log.trackingId}|${log.at}|${log.channel}`));
  const additions = logs.filter((log) => !seen.has(`${log.trackingId}|${log.at}|${log.channel}`));
  if (additions.length === 0) return;
  replicaWrite(FINANCE_FORWARD_LOGS_KEY, [...additions, ...existing].slice(0, 2000));
};

/** Attach forwarding logs and the bank API response to an application. */
export async function attachFinanceForwardResult(
  trackingId: string,
  logs: FinanceForwardLog[],
  bankResponse: FinanceBankResponse | null,
): Promise<void> {
  appendLogsLocal(logs);
  const app = readApps().find((item) => item.trackingId === trackingId);
  if (!app) return;
  const mergedLogs = [...(app.forwards ?? []), ...logs];
  const next: FinanceApplication = {
    ...app,
    forwards: mergedLogs.slice(-50),
    bankResponse: bankResponse ?? app.bankResponse ?? null,
    updatedAt: new Date().toISOString(),
  };
  upsertLocal(next);
  const staff = staffClient();
  if (staff && supabaseConfigured) {
    try {
      await staff
        .from("finance_applications")
        .update({
          forwards: next.forwards,
          bank_response: next.bankResponse ?? null,
          updated_at: next.updatedAt,
        })
        .eq("tracking_id", trackingId);
    } catch {
      /* the local replica already holds the result */
    }
  }
}

/** Forwarding logs for the admin tab: local copies plus the shared table (staff). */
export async function loadFinanceForwardLogs(): Promise<FinanceForwardLog[]> {
  const byKey = new Map<string, FinanceForwardLog>();
  const add = (log: FinanceForwardLog) => {
    if (!log?.trackingId) return;
    byKey.set(`${log.trackingId}|${log.at}|${log.channel}`, log);
  };
  const staff = staffClient();
  if (staff && supabaseConfigured) {
    try {
      const { data, error } = await staff
        .from("finance_forward_logs")
        .select("tracking_id, bank, channel, status, detail, created_at")
        .order("created_at", { ascending: false })
        .limit(500);
      if (!error && Array.isArray(data)) {
        for (const row of data as Record<string, unknown>[]) {
          add({
            trackingId: typeof row["tracking_id"] === "string" ? row["tracking_id"] : "",
            bank: typeof row["bank"] === "string" ? row["bank"] : "",
            channel:
              row["channel"] === "email" || row["channel"] === "whatsapp" || row["channel"] === "api"
                ? row["channel"]
                : "forward",
            status: typeof row["status"] === "string" ? row["status"] : "",
            detail: typeof row["detail"] === "string" ? row["detail"] : "",
            at: typeof row["created_at"] === "string" ? row["created_at"] : new Date().toISOString(),
          });
        }
      }
    } catch {
      /* fall back to local logs */
    }
  }
  for (const log of readLogs()) add(log);
  return [...byKey.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Send the lead to the server route that forwards it to the bank (email,
 * WhatsApp, bank API). Never throws: every failure becomes a log row so the
 * lead is still traceable.
 */
export async function forwardFinanceLead(
  app: FinanceApplication,
): Promise<{ logs: FinanceForwardLog[]; bankResponse: FinanceBankResponse | null }> {
  try {
    const response = await fetch("/api/finance-lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trackingId: app.trackingId,
        name: app.name,
        mobile: app.mobile,
        vehicleName: app.vehicleName,
        categoryLabel: app.categoryLabel,
        expectedPrice: app.expectedPrice,
        downPayment: app.downPayment,
        loanAmount: app.loanAmount,
        cibil: app.cibil,
        ...(app.cibilScore != null ? { cibilScore: app.cibilScore } : {}),
        ...(app.monthlyIncome != null ? { monthlyIncome: app.monthlyIncome } : {}),
      }),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      data?: { forwards?: FinanceForwardLog[]; bankResponse?: FinanceBankResponse | null };
    };
    const logs = Array.isArray(payload.data?.forwards) ? payload.data.forwards : [];
    const bankResponse = payload.data?.bankResponse ?? null;
    await attachFinanceForwardResult(app.trackingId, logs, bankResponse);
    return { logs, bankResponse };
  } catch {
    const log: FinanceForwardLog = {
      trackingId: app.trackingId,
      at: new Date().toISOString(),
      bank: "Bank",
      channel: "forward",
      status: "failed",
      detail: "Could not reach the forwarding service. The lead is saved and the team will forward it.",
    };
    await attachFinanceForwardResult(app.trackingId, [log], null);
    return { logs: [log], bankResponse: null };
  }
}
