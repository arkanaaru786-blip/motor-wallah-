/**
 * POST /api/finance-lead — automated bank forwarding for a finance application.
 *
 * Called by the finance form right after the lead is saved. It reads the bank
 * contact from `site_settings` (Admin Settings → Bank lead forwarding) and:
 *
 *   1. emails the bank through Resend (same email service as /api/send-email);
 *   2. sends a WhatsApp message through the WhatsApp Cloud API when the server
 *      has WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID configured;
 *   3. POSTs the lead to the saved Bank API URL (with the Bank API Key as a
 *      Bearer token) when one is set, and saves the approved/rejected/pending
 *      reply against the lead.
 *
 * Every attempt is logged with a timestamp, bank and status — both in the JSON
 * answer (the browser shows it and keeps a local copy) and in the shared
 * `finance_forward_logs` table (supabase/finance-leads.sql) for the admin tab.
 * This route never fails the customer's form: a missing setting or a bank
 * outage simply becomes a "not_configured" or "failed" log row.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { sendEmail, serverEnv } from "@/lib/email";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase";
import { consumeRateLimit } from "@/lib/server/store";

const schema = z.object({
  trackingId: z.string().trim().min(4).max(40),
  name: z.string().trim().max(120).optional(),
  mobile: z.string().trim().max(20).optional(),
  vehicleName: z.string().trim().max(160).optional(),
  categoryLabel: z.string().trim().max(60).optional(),
  expectedPrice: z.number().finite().min(0).max(1_000_000_000).optional(),
  downPayment: z.number().finite().min(0).max(1_000_000_000).optional(),
  loanAmount: z.number().finite().min(0).max(1_000_000_000).optional(),
  cibil: z.string().trim().max(40).optional(),
  cibilScore: z.number().finite().min(0).max(900).optional(),
  monthlyIncome: z.number().finite().min(0).max(1_000_000_000).optional(),
});

type LeadInput = z.infer<typeof schema>;

type BankConfig = {
  bankName: string;
  email: string;
  whatsapp: string;
  apiUrl: string;
  apiKey: string;
};

type ForwardChannel = "email" | "whatsapp" | "api";

type ForwardLog = {
  trackingId: string;
  at: string;
  bank: string;
  channel: ForwardChannel;
  status: "sent" | "failed" | "not_configured" | "skipped";
  detail: string;
};

type BankResponse = {
  status: "approved" | "rejected" | "pending";
  httpStatus?: number;
  detail: string;
  at: string;
};

const BANK_KEYS = [
  "finance_bank_name",
  "finance_bank_email",
  "finance_bank_whatsapp",
  "finance_bank_api_url",
  "finance_bank_api_key",
] as const;

const valueText = (value: unknown): string => {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object" && "value" in (value as object)) {
    const inner = (value as { value?: unknown }).value;
    if (typeof inner === "string") return inner.trim();
  }
  return "";
};

/** Read the bank contact saved in Admin Settings (site_settings rows). */
async function readBankConfig(): Promise<BankConfig> {
  const cfg: BankConfig = {
    bankName: "",
    email: "",
    whatsapp: "",
    apiUrl: "",
    apiKey: "",
  };
  try {
    // site_settings is staff-only in RLS, so the server reads it with the
    // service key. Without that key the read returns no rows and every channel
    // reports "not_configured" instead of leaking the bank API key.
    const key = serverEnv("SUPABASE_SERVICE_ROLE_KEY") || SUPABASE_PUBLISHABLE_KEY;
    const url = new URL(`${SUPABASE_URL}/rest/v1/site_settings`);
    url.searchParams.set("key", `in.(${BANK_KEYS.join(",")})`);
    url.searchParams.set("select", "key,value");
    const response = await fetch(url, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });
    if (!response.ok) return cfg;
    const rows = (await response.json()) as { key?: string; value?: unknown }[];
    const read = (key: string) => valueText(rows.find((row) => row.key === key)?.value);
    cfg.bankName = read("finance_bank_name");
    cfg.email = read("finance_bank_email");
    cfg.whatsapp = read("finance_bank_whatsapp");
    cfg.apiUrl = read("finance_bank_api_url");
    cfg.apiKey = read("finance_bank_api_key");
  } catch {
    /* database unreachable — every channel reports not_configured below */
  }
  return cfg;
}

const bankLabel = (cfg: BankConfig) => cfg.bankName || cfg.email || cfg.whatsapp || "Bank";

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const inr = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

function leadRows(input: LeadInput): [string, string][] {
  return [
    ["Tracking ID", input.trackingId],
    ["Customer", input.name ?? ""],
    ["Mobile", input.mobile ?? ""],
    ["Vehicle", input.vehicleName ?? ""],
    ["Category", input.categoryLabel ?? ""],
    ["Loan amount", input.loanAmount != null ? inr(input.loanAmount) : ""],
    ["Expected price", input.expectedPrice != null ? inr(input.expectedPrice) : ""],
    ["Down payment", input.downPayment != null ? inr(input.downPayment) : ""],
    ["CIBIL", input.cibil ?? (input.cibilScore != null ? String(input.cibilScore) : "")],
    ["Monthly income", input.monthlyIncome != null ? inr(input.monthlyIncome) : ""],
    ["Source", "Motor Wallah finance form"],
  ];
}

const leadSummary = (input: LeadInput) =>
  leadRows(input)
    .filter(([, value]) => value !== "")
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");

/* ------------------------------- Email ------------------------------- */

async function forwardEmail(
  cfg: BankConfig,
  input: LeadInput,
  at: string,
): Promise<ForwardLog> {
  if (!cfg.email) {
    return {
      trackingId: input.trackingId,
      at,
      bank: bankLabel(cfg),
      channel: "email",
      status: "not_configured",
      detail: "No bank email is saved in Admin Settings, so no email was sent.",
    };
  }
  const rows = leadRows(input)
    .filter(([, value]) => value !== "")
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:38%">${escapeHtml(label)}</td><td style="padding:6px 0;color:#111827;font-size:14px;font-weight:600">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html><body style="margin:0;background:#f5f6f8;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid #e9eaee"><tr><td style="padding:22px 26px 6px"><div style="font-size:12px;letter-spacing:2px;color:#d81f26;font-weight:700">MOTOR WALLAH</div><h1 style="margin:10px 0 6px;font-size:21px;color:#111827">New finance lead · ${escapeHtml(input.trackingId)}</h1><p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4b5563">A customer submitted a vehicle finance application. Please review it and reply with your decision.</p></td></tr><tr><td style="padding:0 26px 18px"><table role="presentation" width="100%" style="border-collapse:collapse">${rows}</table></td></tr><tr><td style="padding:0 26px 22px"><p style="margin:0;font-size:12px;color:#9ca3af">Motor Wallah · automated lead forward</p></td></tr></table></body></html>`;

  const result = await sendEmail({
    to: cfg.email,
    subject: `New finance lead · ${input.trackingId} · ${input.vehicleName || "Vehicle"}`,
    html,
    text: `New finance lead · ${input.trackingId}\n\n${leadSummary(input)}`,
  });
  return {
    trackingId: input.trackingId,
    at,
    bank: bankLabel(cfg),
    channel: "email",
    status: result.ok ? "sent" : "failed",
    detail: result.ok ? `Email sent to ${cfg.email}.` : result.message,
  };
}

/* ------------------------------ WhatsApp ------------------------------ */

async function forwardWhatsApp(
  cfg: BankConfig,
  input: LeadInput,
  at: string,
): Promise<ForwardLog> {
  if (!cfg.whatsapp) {
    return {
      trackingId: input.trackingId,
      at,
      bank: bankLabel(cfg),
      channel: "whatsapp",
      status: "not_configured",
      detail: "No bank WhatsApp number is saved in Admin Settings, so no WhatsApp message was sent.",
    };
  }
  const token = serverEnv("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = serverEnv("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) {
    return {
      trackingId: input.trackingId,
      at,
      bank: bankLabel(cfg),
      channel: "whatsapp",
      status: "not_configured",
      detail:
        "WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not set on the server, so no WhatsApp message was sent.",
    };
  }
  const digits = cfg.whatsapp.replace(/\D/g, "");
  if (!digits) {
    return {
      trackingId: input.trackingId,
      at,
      bank: bankLabel(cfg),
      channel: "whatsapp",
      status: "failed",
      detail: "The saved bank WhatsApp number has no digits.",
    };
  }
  const recipient = digits.length === 10 ? `91${digits}` : digits;
  const template = serverEnv("WHATSAPP_TEMPLATE_NAME");
  const language = serverEnv("WHATSAPP_TEMPLATE_LANGUAGE") || "en";
  const summary = leadSummary(input);
  const body = template
    ? {
        messaging_product: "whatsapp",
        to: recipient,
        type: "template",
        template: {
          name: template,
          language: { code: language },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: input.trackingId },
                { type: "text", text: input.name || "Customer" },
                { type: "text", text: input.vehicleName || "Vehicle" },
                { type: "text", text: input.loanAmount != null ? inr(input.loanAmount) : "—" },
              ],
            },
          ],
        },
      }
    : {
        messaging_product: "whatsapp",
        to: recipient,
        type: "text",
        text: { body: `New Motor Wallah finance lead:\n${summary}` },
      };

  try {
    const response = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        trackingId: input.trackingId,
        at,
        bank: bankLabel(cfg),
        channel: "whatsapp",
        status: "failed",
        detail: `WhatsApp rejected the message (HTTP ${response.status})${detail ? `: ${detail.slice(0, 200)}` : ""}.`,
      };
    }
    return {
      trackingId: input.trackingId,
      at,
      bank: bankLabel(cfg),
      channel: "whatsapp",
      status: "sent",
      detail: "WhatsApp message sent.",
    };
  } catch {
    return {
      trackingId: input.trackingId,
      at,
      bank: bankLabel(cfg),
      channel: "whatsapp",
      status: "failed",
      detail: "Could not reach the WhatsApp API.",
    };
  }
}

/* ------------------------------ Bank API ------------------------------ */

function decisionOf(httpStatus: number, body: unknown): "approved" | "rejected" | "pending" {
  const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (obj) {
    if (typeof obj["approved"] === "boolean") return obj["approved"] ? "approved" : "rejected";
    const raw = String(
      obj["decision"] ?? obj["status"] ?? obj["result"] ?? obj["approval_status"] ?? "",
    ).toLowerCase();
    if (/approv|accept|sanction/.test(raw)) return "approved";
    if (/reject|declin|denied|fail/.test(raw)) return "rejected";
    if (/pending|review|process/.test(raw)) return "pending";
  }
  return httpStatus >= 200 && httpStatus < 300 ? "pending" : "pending";
}

async function forwardBankApi(
  cfg: BankConfig,
  input: LeadInput,
  at: string,
): Promise<{ log: ForwardLog; bankResponse: BankResponse | null }> {
  if (!cfg.apiUrl) {
    return {
      log: {
        trackingId: input.trackingId,
        at,
        bank: bankLabel(cfg),
        channel: "api",
        status: "skipped",
        detail: "No Bank API URL is saved in Admin Settings, so no API call was made.",
      },
      bankResponse: null,
    };
  }

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(cfg.apiUrl);
  } catch {
    parsedUrl = null;
  }
  if (!parsedUrl || !/^https?:$/.test(parsedUrl.protocol)) {
    return {
      log: {
        trackingId: input.trackingId,
        at,
        bank: bankLabel(cfg),
        channel: "api",
        status: "failed",
        detail: "The Bank API URL is not a valid http(s) address.",
      },
      bankResponse: null,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(parsedUrl.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({
        trackingId: input.trackingId,
        source: "Motor Wallah",
        submittedAt: at,
        customer: { name: input.name ?? "", mobile: input.mobile ?? "" },
        vehicle: {
          name: input.vehicleName ?? "",
          category: input.categoryLabel ?? "",
          expectedPrice: input.expectedPrice ?? 0,
          downPayment: input.downPayment ?? 0,
        },
        loan: {
          amount: input.loanAmount ?? 0,
          cibil: input.cibil ?? "",
          cibilScore: input.cibilScore ?? null,
          monthlyIncome: input.monthlyIncome ?? null,
        },
      }),
      signal: controller.signal,
    });
    const text = await response.text().catch(() => "");
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    const decision = decisionOf(response.status, parsed);
    const snippet = text.trim().slice(0, 300);
    const bankResponse: BankResponse = {
      status: decision,
      httpStatus: response.status,
      detail: snippet || `Bank API replied with status ${decision}.`,
      at,
    };
    return {
      log: {
        trackingId: input.trackingId,
        at,
        bank: bankLabel(cfg),
        channel: "api",
        status: response.ok ? "sent" : "failed",
        detail: response.ok
          ? `Bank API replied: ${decision} (HTTP ${response.status}).`
          : `Bank API error (HTTP ${response.status}).`,
      },
      bankResponse,
    };
  } catch {
    return {
      log: {
        trackingId: input.trackingId,
        at,
        bank: bankLabel(cfg),
        channel: "api",
        status: "failed",
        detail: "Could not reach the Bank API endpoint.",
      },
      bankResponse: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Best-effort write to the shared forwarding log table (staff reads it). */
async function saveSharedLogs(logs: ForwardLog[]): Promise<void> {
  if (logs.length === 0) return;
  // Direct anon inserts are denied by RLS; the server writes with the service
  // role key. Without that key the browser still keeps a local copy.
  const key = serverEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) {
    console.warn("[finance-lead] shared log skipped: SUPABASE_SERVICE_ROLE_KEY missing");
    return;
  }
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/finance_forward_logs`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "content-type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(
        logs.map((log) => ({
          tracking_id: log.trackingId,
          bank: log.bank,
          channel: log.channel,
          status: log.status,
          detail: log.detail,
          created_at: log.at,
        })),
      ),
    });
    if (!response.ok) {
      console.error(`[finance-lead] shared log write failed (HTTP ${response.status})`);
    }
  } catch (error) {
    /* the browser also keeps a local copy of every log row */
    console.error("[finance-lead] shared log write threw:", error);
  }
}

const WINDOW_SECONDS = 10 * 60;
const MAX_PER_WINDOW = 12;

async function throttled(key: string): Promise<boolean> {
  const result = await consumeRateLimit(`finance-lead:${key}`, MAX_PER_WINDOW, WINDOW_SECONDS);
  return !result.allowed;
}

export const Route = createFileRoute("/api/finance-lead")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),

      POST: async ({ request }) => {
        const ip =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "unknown";
        if (await throttled(ip)) {
          return apiError(
            "conflict",
            "Too many finance forwards from this device. Wait a few minutes and try again.",
          );
        }

        const body = await readJson(request);
        if (!body.ok) return body.response;

        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "The finance lead payload is not valid.", {
            type: parsed.error.issues.map((issue) => issue.message),
          });
        }
        const input = parsed.data;
        const at = new Date().toISOString();
        const cfg = await readBankConfig();

        const [emailLog, whatsappLog, apiResult] = await Promise.all([
          forwardEmail(cfg, input, at),
          forwardWhatsApp(cfg, input, at),
          forwardBankApi(cfg, input, at),
        ]);

        const forwards: ForwardLog[] = [emailLog, whatsappLog, apiResult.log];
        await saveSharedLogs(forwards);

        return json({
          data: {
            trackingId: input.trackingId,
            bank: bankLabel(cfg),
            configured: {
              email: Boolean(cfg.email),
              whatsapp: Boolean(cfg.whatsapp),
              api: Boolean(cfg.apiUrl),
            },
            forwards,
            bankResponse: apiResult.bankResponse,
          },
        });
      },

      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
