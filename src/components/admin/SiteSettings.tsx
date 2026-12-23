import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Landmark,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  Save,
  ShieldCheck,
} from "lucide-react";
import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";
import { loadSiteSettings, saveSiteSettings } from "@/lib/site-settings";
import { PHONE_DISPLAY, PHONE_HREF, SUPPORT_EMAIL, WHATSAPP_BASE } from "@/lib/site";
import { currentStaff, staffSignIn, staffSignOut, type StaffState } from "@/lib/staff-auth";
import {
  EMPTY_FINANCE_BANK_SETTINGS,
  loadFinanceBankSettings,
  saveFinanceBankSettings,
  type FinanceBankSettings,
} from "@/lib/finance-settings";
import { loadWorkshopSettings, saveWorkshopSettings } from "@/lib/workshop-settings";

/**
 * Site Settings.
 *
 * The support phone number, WhatsApp line and inbox used to be constants in
 * src/lib/site.ts, so changing a number meant a redeploy. They live in the
 * `site_settings` table now and this screen edits them.
 *
 * Two things are worth knowing before reading the code:
 *
 *  - Saving is a database write, not a local one, so it needs a staff session.
 *    The panel's own login is a local credential check, which the database knows
 *    nothing about, so this screen offers a separate Supabase sign-in and says
 *    plainly when nobody is signed in.
 *  - The values are read at start-up by `loadSiteSettings()`, so a change shows
 *    up on the next page load in every tab — not instantly, and never silently.
 */
type Draft = {
  phoneDisplay: string;
  phoneHref: string;
  whatsappBase: string;
  supportEmail: string;
};

const liveValues = (): Draft => ({
  phoneDisplay: PHONE_DISPLAY,
  phoneHref: PHONE_HREF,
  whatsappBase: WHATSAPP_BASE,
  supportEmail: SUPPORT_EMAIL,
});

/** Digits and a leading + only — the number people actually dial. */
const dialable = (value: string) => value.replace(/[^\d+]/g, "");

function problemsWith(draft: Draft): string[] {
  const problems: string[] = [];

  if (draft.phoneDisplay.trim().length < 6) {
    problems.push("Enter the support number as people should read it, for example 1800 123 4567.");
  }
  if (!/^tel:\+?\d[\d\s-]{4,}$/.test(draft.phoneHref.trim())) {
    problems.push(
      'The dial link must start with "tel:" and contain only digits, for example tel:+911800123456.',
    );
  }
  if (!/^https:\/\/(wa\.me|api\.whatsapp\.com)\/\d{8,15}$/.test(draft.whatsappBase.trim())) {
    problems.push(
      "The WhatsApp link must look like https://wa.me/919999999999 — country code first, no plus sign.",
    );
  }
  if (
    draft.supportEmail.trim() &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(draft.supportEmail.trim())
  ) {
    problems.push("The support email does not look like an email address.");
  }
  return problems;
}

export function SiteSettingsPanel({ session }: { session: AdminSession }) {
  const actor = actorFromSession(session);
  const allowed = isSuperAdmin(actor);

  const [draft, setDraft] = useState<Draft>(() => liveValues());
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Bank lead forwarding (Finance → Payouts automation).
  const [bankDraft, setBankDraft] = useState<FinanceBankSettings>({
    ...EMPTY_FINANCE_BANK_SETTINGS,
  });
  const [bankLoaded, setBankLoaded] = useState(false);
  const [bankSaving, setBankSaving] = useState(false);
  const [bankFlash, setBankFlash] = useState<string | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);

  // Workshop pickup policy (deadline, grace period, late pickup penalty).
  const [pickupDraft, setPickupDraft] = useState({
    pickupHours: "48",
    graceHours: "24",
    penaltyPerDay: "200",
    reminderMonths: "6",
  });
  const [pickupLoaded, setPickupLoaded] = useState(false);
  const [pickupSaving, setPickupSaving] = useState(false);
  const [pickupFlash, setPickupFlash] = useState<string | null>(null);
  const [pickupError, setPickupError] = useState<string | null>(null);

  const [staff, setStaff] = useState<StaffState | null>(null);
  const [staffChecked, setStaffChecked] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const remote = await loadSiteSettings();
      if (!alive) return;
      if (remote) setDraft({ ...liveValues(), ...remote });
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const saved = await loadFinanceBankSettings();
      if (!alive) return;
      setBankDraft(saved);
      setBankLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const saved = await loadWorkshopSettings();
      if (!alive) return;
      setPickupDraft({
        pickupHours: String(saved.pickupHours),
        graceHours: String(saved.graceHours),
        penaltyPerDay: String(saved.penaltyPerDay),
        reminderMonths: String(saved.reminderMonths ?? 6),
      });
      setPickupLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const state = await currentStaff();
      if (!alive) return;
      setStaff(state);
      setStaffChecked(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const problems = useMemo(() => problemsWith(draft), [draft]);
  const dirty = useMemo(() => {
    const now = liveValues();
    return (Object.keys(now) as (keyof Draft)[]).some((field) => now[field] !== draft[field]);
  }, [draft]);

  const update = (field: keyof Draft, value: string) =>
    setDraft((current) => ({ ...current, [field]: value }));

  async function handleSave() {
    setFlash(null);
    setError(null);
    if (problems.length > 0) {
      setError(problems[0]!);
      return;
    }

    setSaving(true);
    const result = await saveSiteSettings({
      phoneDisplay: draft.phoneDisplay.trim(),
      phoneHref: draft.phoneHref.trim(),
      whatsappBase: draft.whatsappBase.trim(),
      supportEmail: draft.supportEmail.trim(),
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.error ?? "Could not save the settings.");
      return;
    }
    setDraft(liveValues());
    setFlash("Saved to Supabase. Every page uses the new values the next time it loads.");
  }

  const updateBank = (field: keyof FinanceBankSettings, value: string) =>
    setBankDraft((current) => ({ ...current, [field]: value }));

  async function handleBankSave() {
    setBankFlash(null);
    setBankError(null);
    const email = bankDraft.bankEmail.trim();
    const whatsapp = bankDraft.bankWhatsapp.trim();
    const apiUrl = bankDraft.apiUrl.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setBankError("The bank email does not look like an email address.");
      return;
    }
    if (whatsapp && !/^\+?\d[\d\s-]{7,15}$/.test(whatsapp)) {
      setBankError("The bank WhatsApp number must contain digits with country code, e.g. 919876543210.");
      return;
    }
    if (apiUrl && !/^https?:\/\/[^\s]+$/i.test(apiUrl)) {
      setBankError("The Bank API URL must start with http:// or https://.");
      return;
    }
    setBankSaving(true);
    const result = await saveFinanceBankSettings(bankDraft);
    setBankSaving(false);
    if (!result.ok) {
      setBankError(result.error ?? "Could not save the bank settings.");
      return;
    }
    setBankFlash(
      "Saved. Finance leads will now forward to this bank by email, WhatsApp or the bank API.",
    );
  }

  async function handlePickupSave() {
    setPickupFlash(null);
    setPickupError(null);
    const pickupHours = Number(pickupDraft.pickupHours);
    const graceHours = Number(pickupDraft.graceHours);
    const penaltyPerDay = Number(pickupDraft.penaltyPerDay);
    if (!Number.isFinite(pickupHours) || pickupHours < 1 || pickupHours > 720) {
      setPickupError("Pickup deadline must be a whole number of hours between 1 and 720.");
      return;
    }
    if (!Number.isFinite(graceHours) || graceHours < 0 || graceHours > 720) {
      setPickupError("Grace period must be between 0 and 720 hours.");
      return;
    }
    if (!Number.isFinite(penaltyPerDay) || penaltyPerDay < 0) {
      setPickupError("Penalty per day must be zero or more rupees.");
      return;
    }
    const reminderMonths = Number(pickupDraft.reminderMonths);
    if (!Number.isFinite(reminderMonths) || reminderMonths < 1 || reminderMonths > 24) {
      setPickupError("Service reminder must be a whole number of months between 1 and 24.");
      return;
    }
    setPickupSaving(true);
    const result = await saveWorkshopSettings({
      pickupHours,
      graceHours,
      penaltyPerDay,
      reminderMonths,
    });
    setPickupSaving(false);
    if (!result.ok) {
      setPickupError(result.error ?? "Could not save the workshop pickup policy.");
      return;
    }
    setPickupFlash(
      `Saved. Pickup deadline ${Math.round(pickupHours)} hours, grace ${Math.round(
        graceHours,
      )} hours, penalty ₹${Math.round(penaltyPerDay)} per day, service reminder after ${Math.round(
        reminderMonths,
      )} months.`,
    );
  }

  async function handleSignIn() {
    setAuthError(null);
    setSigningIn(true);
    const result = await staffSignIn(email, password);
    setSigningIn(false);

    if (!result.ok) {
      setAuthError(result.error ?? "Could not sign in.");
      return;
    }
    setPassword("");
    const state = await currentStaff();
    setStaff(state);
    if (!result.isStaff) {
      setAuthError(
        "That account signed in, but it is not on the staff allow-list, so the database will still refuse writes. Add it to the public.staff table (see supabase/README.md), then sign in again.",
      );
    }
  }

  async function handleStaffSignOut() {
    await staffSignOut();
    setStaff(null);
    setAuthError(null);
    setFlash(null);
  }

  if (!allowed) {
    return (
      <section className="mw-admin-panel" data-testid="settings-locked">
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Site settings</p>
            <h2>Super admin only</h2>
          </div>
        </header>
        <p className="mw-admin-hint">
          The support number and inbox appear on every page of the public site, so only a super
          admin can change them. Ask a super admin to make the change for you.
        </p>
      </section>
    );
  }

  const signedIn = Boolean(staff?.email);

  return (
    <div className="mw-admin-settings" data-testid="settings-page">
      {flash ? (
        <p className="mw-admin-flash" data-testid="settings-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-admin-error" data-testid="settings-error">
          {error}
        </p>
      ) : null}

      <div className="mw-admin-bento">
        <section className="mw-admin-panel mw-admin-span-7" aria-labelledby="settings-form-title">
          <header className="mw-admin-panel-head">
            <div>
              <p className="mw-admin-eyebrow">Support details</p>
              <h2 id="settings-form-title">What customers see</h2>
            </div>
            <span className="mw-admin-chip" data-testid="settings-dirty">
              {dirty ? "Unsaved changes" : "In sync"}
            </span>
          </header>

          {!loaded ? (
            <p className="mw-admin-hint">
              <Loader2 size={14} /> Reading the saved values…
            </p>
          ) : null}

          <div className="mw-admin-form">
            <div className="mw-admin-formgrid">
              <label className="mw-admin-field">
                <span>Support phone (as shown)</span>
                <input
                  className="mw-admin-input"
                  value={draft.phoneDisplay}
                  onChange={(event) => update("phoneDisplay", event.target.value)}
                  placeholder="1800 123 4567"
                  inputMode="tel"
                  data-testid="settings-phone-display"
                />
                <small className="mw-admin-hint">
                  Appears in the call buttons and the footer on every page.
                </small>
              </label>

              <label className="mw-admin-field">
                <span>Phone dial link</span>
                <input
                  className="mw-admin-input"
                  value={draft.phoneHref}
                  onChange={(event) => update("phoneHref", event.target.value)}
                  placeholder="tel:+911800123456"
                  data-testid="settings-phone-href"
                />
                <small className="mw-admin-hint">
                  What a tap on mobile number dials. Digits only after “tel:”, country code
                  included.
                </small>
              </label>

              <label className="mw-admin-field">
                <span>WhatsApp link</span>
                <input
                  className="mw-admin-input"
                  value={draft.whatsappBase}
                  onChange={(event) => update("whatsappBase", event.target.value)}
                  placeholder="https://wa.me/919999999999"
                  data-testid="settings-whatsapp"
                />
                <small className="mw-admin-hint">
                  Country code and number, no plus sign. Every “Chat on WhatsApp” button appends its
                  own message to this link.
                </small>
              </label>

              <label className="mw-admin-field">
                <span>Support email</span>
                <input
                  className="mw-admin-input"
                  value={draft.supportEmail}
                  onChange={(event) => update("supportEmail", event.target.value)}
                  placeholder="care@motorwallah.in"
                  inputMode="email"
                  data-testid="settings-email"
                />
                <small className="mw-admin-hint">
                  Shown in the footer and used by every “email us” link. Leave empty to keep the
                  default care@motorwallah.in.
                </small>
              </label>
            </div>

            <div className="mw-admin-inline">
              <button
                type="button"
                className="mw-admin-primary"
                onClick={() => void handleSave()}
                disabled={saving || !signedIn}
                data-testid="settings-save"
              >
                {saving ? <Loader2 size={15} /> : <Save size={15} />}
                {saving ? "Saving…" : "Save settings"}
              </button>
              <button
                type="button"
                className="mw-admin-ghost"
                onClick={() => {
                  setDraft(liveValues());
                  setError(null);
                  setFlash(null);
                }}
                disabled={!dirty || saving}
                data-testid="settings-reset"
              >
                Reset
              </button>
            </div>

            {!signedIn ? (
              <p className="mw-admin-hint" data-testid="settings-save-hint">
                Saving is disabled until a staff account is signed in below — the database only
                accepts this write from a staff member.
              </p>
            ) : null}
          </div>
        </section>

        <section
          className="mw-admin-panel mw-admin-span-5"
          aria-labelledby="settings-preview-title"
        >
          <header className="mw-admin-panel-head">
            <div>
              <p className="mw-admin-eyebrow">Preview</p>
              <h2 id="settings-preview-title">Where these go</h2>
            </div>
          </header>

          <ul className="mw-admin-actionlist" data-testid="settings-preview">
            <li className="mw-admin-actionmain">
              <span className="mw-admin-actiontype">
                <Phone size={14} /> Call buttons &amp; footer
              </span>
              <a className="mw-admin-activity-link" href={draft.phoneHref || "#"}>
                {draft.phoneDisplay || "—"}
              </a>
            </li>
            <li className="mw-admin-actionmain">
              <span className="mw-admin-actiontype">
                <MessageCircle size={14} /> WhatsApp buttons
              </span>
              <span className="mw-admin-audittext">{draft.whatsappBase || "—"}</span>
            </li>
            <li className="mw-admin-actionmain">
              <span className="mw-admin-actiontype">
                <Mail size={14} /> Footer &amp; email links
              </span>
              <a
                className="mw-admin-activity-link"
                href={`mailto:${draft.supportEmail || "care@motorwallah.in"}`}
              >
                {draft.supportEmail || "care@motorwallah.in (default)"}
              </a>
            </li>
          </ul>

          <p className="mw-admin-hint">
            The site reads these values once per page load, so open a page in a new tab after saving
            to see the change. Numbers already open in another tab keep the old value until
            refreshed.
          </p>
        </section>
      </div>

      <section
        className="mw-admin-panel"
        aria-labelledby="settings-bank-title"
        data-testid="settings-bank"
      >
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Finance automation</p>
            <h2 id="settings-bank-title">
              <Landmark size={16} /> Bank lead forwarding
            </h2>
          </div>
          <span className="mw-admin-chip">{bankLoaded ? "Loaded" : "Loading…"}</span>
        </header>

        {bankFlash ? (
          <p className="mw-admin-flash" role="status" data-testid="settings-bank-flash">
            <CheckCircle2 size={15} /> {bankFlash}
          </p>
        ) : null}
        {bankError ? (
          <p className="mw-admin-error" role="alert" data-testid="settings-bank-error">
            {bankError}
          </p>
        ) : null}

        <p className="mw-admin-hint">
          Every finance application is forwarded to this bank automatically when the form is
          submitted. Email and WhatsApp are optional; the Bank API URL is optional too. Every
          forward is logged with a timestamp, bank and status.
        </p>

        <div className="mw-admin-form">
          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Bank name</span>
              <input
                className="mw-admin-input"
                value={bankDraft.bankName}
                onChange={(event) => updateBank("bankName", event.target.value)}
                placeholder="e.g. HDFC Bank"
                data-testid="settings-bank-name"
              />
              <small className="mw-admin-hint">Shown in the forwarding log.</small>
            </label>

            <label className="mw-admin-field">
              <span>Bank email</span>
              <input
                className="mw-admin-input"
                inputMode="email"
                value={bankDraft.bankEmail}
                onChange={(event) => updateBank("bankEmail", event.target.value)}
                placeholder="finance@bank.example"
                data-testid="settings-bank-email"
              />
              <small className="mw-admin-hint">Each lead is emailed here (via Resend).</small>
            </label>

            <label className="mw-admin-field">
              <span>Bank WhatsApp number</span>
              <input
                className="mw-admin-input"
                inputMode="tel"
                value={bankDraft.bankWhatsapp}
                onChange={(event) => updateBank("bankWhatsapp", event.target.value)}
                placeholder="919876543210"
                data-testid="settings-bank-whatsapp"
              />
              <small className="mw-admin-hint">
                Country code first. Needs WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the
                server.
              </small>
            </label>

            <label className="mw-admin-field">
              <span>Bank API URL</span>
              <input
                className="mw-admin-input"
                value={bankDraft.apiUrl}
                onChange={(event) => updateBank("apiUrl", event.target.value)}
                placeholder="https://bank.example/api/leads"
                data-testid="settings-bank-api-url"
              />
              <small className="mw-admin-hint">
                When set, each submitted lead is POSTed here and the reply is saved.
              </small>
            </label>

            <label className="mw-admin-field">
              <span>
                <KeyRound size={13} /> Bank API Key
              </span>
              <input
                className="mw-admin-input"
                type="password"
                autoComplete="off"
                value={bankDraft.apiKey}
                onChange={(event) => updateBank("apiKey", event.target.value)}
                placeholder="Optional Bearer token"
                data-testid="settings-bank-api-key"
              />
              <small className="mw-admin-hint">
                Sent as Authorization: Bearer &lt;key&gt; to the Bank API URL. Never shown to
                customers.
              </small>
            </label>
          </div>

          <div className="mw-admin-inline">
            <button
              type="button"
              className="mw-admin-primary"
              onClick={() => void handleBankSave()}
              disabled={bankSaving || !signedIn || !bankLoaded}
              data-testid="settings-bank-save"
            >
              {bankSaving ? <Loader2 size={15} /> : <Save size={15} />}
              {bankSaving ? "Saving…" : "Save bank settings"}
            </button>
            {!signedIn ? (
              <span className="mw-admin-hint">
                Sign in with a staff account below to save these settings.
              </span>
            ) : null}
          </div>
        </div>
      </section>

      <section
        className="mw-admin-panel"
        aria-labelledby="settings-workshop-title"
        data-testid="settings-workshop-policy"
      >
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Workshop pickup policy</p>
            <h2 id="settings-workshop-title">
              <ShieldCheck size={16} /> Pickup deadline, grace period &amp; late penalty
            </h2>
          </div>
          <span className="mw-admin-chip">{pickupLoaded ? "Loaded" : "Loading…"}</span>
        </header>

        {pickupFlash ? (
          <p className="mw-admin-flash" role="status" data-testid="settings-workshop-flash">
            <CheckCircle2 size={15} /> {pickupFlash}
          </p>
        ) : null}
        {pickupError ? (
          <p className="mw-admin-error" role="alert" data-testid="settings-workshop-error">
            {pickupError}
          </p>
        ) : null}

        <p className="mw-admin-hint">
          When a workshop marks Work Completed, the customer gets the pickup deadline below. A
          grace period of 1 extra day has no penalty. After the grace period, the daily penalty is
          added to the final bill at pickup. Admin can waive any penalty in Payouts → Pickup
          Penalties.
        </p>

        <div className="mw-admin-form">
          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Pickup deadline (hours)</span>
              <input
                className="mw-admin-input"
                inputMode="numeric"
                value={pickupDraft.pickupHours}
                onChange={(event) =>
                  setPickupDraft((current) => ({ ...current, pickupHours: event.target.value }))
                }
                placeholder="48"
                data-testid="settings-workshop-pickup-hours"
              />
              <small className="mw-admin-hint">Default 48 hours after Work Completed.</small>
            </label>

            <label className="mw-admin-field">
              <span>Grace period (hours)</span>
              <input
                className="mw-admin-input"
                inputMode="numeric"
                value={pickupDraft.graceHours}
                onChange={(event) =>
                  setPickupDraft((current) => ({ ...current, graceHours: event.target.value }))
                }
                placeholder="24"
                data-testid="settings-workshop-grace-hours"
              />
              <small className="mw-admin-hint">
                Extra penalty-free time. Default 24 hours (1 day), so penalty starts after 72
                hours total.
              </small>
            </label>

            <label className="mw-admin-field">
              <span>Penalty per day (₹)</span>
              <input
                className="mw-admin-input"
                inputMode="numeric"
                value={pickupDraft.penaltyPerDay}
                onChange={(event) =>
                  setPickupDraft((current) => ({ ...current, penaltyPerDay: event.target.value }))
                }
                placeholder="200"
                data-testid="settings-workshop-penalty-per-day"
              />
              <small className="mw-admin-hint">
                Added to the final bill for each day the vehicle stays after the grace period.
              </small>
            </label>

            <label className="mw-admin-field">
              <span>Service reminder (months)</span>
              <input
                className="mw-admin-input"
                inputMode="numeric"
                value={pickupDraft.reminderMonths}
                onChange={(event) =>
                  setPickupDraft((current) => ({
                    ...current,
                    reminderMonths: event.target.value,
                  }))
                }
                placeholder="6"
                data-testid="settings-reminder-months"
              />
              <small className="mw-admin-hint">
                Auto WhatsApp / SMS reminder after the last service. Default 6 months. Queued
                reminders are sent from Payouts → Service Reminders.
              </small>
            </label>
          </div>

          <div className="mw-admin-inline">
            <button
              type="button"
              className="mw-admin-primary"
              onClick={() => void handlePickupSave()}
              disabled={pickupSaving || !signedIn || !pickupLoaded}
              data-testid="settings-workshop-save"
            >
              {pickupSaving ? <Loader2 size={15} /> : <Save size={15} />}
              {pickupSaving ? "Saving…" : "Save pickup policy"}
            </button>
            {!signedIn ? (
              <span className="mw-admin-hint">
                Sign in with a staff account below to save these settings.
              </span>
            ) : null}
          </div>
        </div>
      </section>

      <section className="mw-admin-panel" aria-labelledby="settings-auth-title">
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Database access</p>
            <h2 id="settings-auth-title">
              <ShieldCheck size={16} />{" "}
              {signedIn ? "Staff session active" : "Staff sign-in required"}
            </h2>
          </div>
          {signedIn ? (
            <button
              type="button"
              className="mw-admin-ghost"
              onClick={() => void handleStaffSignOut()}
              data-testid="settings-staff-signout"
            >
              <LogOut size={14} /> Sign out
            </button>
          ) : null}
        </header>

        {!staffChecked ? (
          <p className="mw-admin-hint">Checking for a staff session…</p>
        ) : signedIn ? (
          <div data-testid="settings-staff-state">
            <p className="mw-admin-hint">
              Signed in as <strong data-testid="settings-staff-email">{staff?.email}</strong>.{" "}
              {staff?.isStaff
                ? "This account is on the staff allow-list, so saving is allowed."
                : "This account is not on the staff allow-list, so the database will refuse the save."}
            </p>
            <p className="mw-admin-hint">
              This staff session is kept separately from the visitor session that owns the carts and
              chats, so signing in here never moves a customer's data.
            </p>
          </div>
        ) : (
          <div className="mw-admin-form" data-testid="settings-signin">
            <p className="mw-admin-hint">
              Sign in with the email and password of a Supabase user you listed in{" "}
              <code>public.staff</code>. Visitors never see this form — it only appears inside the
              control room.
            </p>
            <div className="mw-admin-formgrid">
              <label className="mw-admin-field">
                <span>Staff email</span>
                <input
                  className="mw-admin-input"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  data-testid="settings-staff-email-input"
                />
              </label>
              <label className="mw-admin-field">
                <span>Password</span>
                <input
                  className="mw-admin-input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleSignIn();
                  }}
                  data-testid="settings-staff-password"
                />
              </label>
            </div>
            {authError ? (
              <p className="mw-admin-error" data-testid="settings-auth-error">
                {authError}
              </p>
            ) : null}
            <div className="mw-admin-inline">
              <button
                type="button"
                className="mw-admin-primary"
                onClick={() => void handleSignIn()}
                disabled={signingIn || !email.trim() || !password}
                data-testid="settings-staff-submit"
              >
                {signingIn ? <Loader2 size={15} /> : <ShieldCheck size={15} />}
                {signingIn ? "Signing in…" : "Sign in to save"}
              </button>
            </div>
          </div>
        )}

        {signedIn ? null : (
          <p className="mw-admin-setup-hint" data-testid="settings-setup-hint">
            No staff user yet? Supabase dashboard → Authentication → Users → Add user, then add that
            user's id to <code>public.staff</code>. supabase/README.md has the exact statement.
          </p>
        )}
      </section>
    </div>
  );
}
