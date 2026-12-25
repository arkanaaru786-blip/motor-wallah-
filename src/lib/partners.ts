/**
 * Partner registry — Workshop, Auto Parts and Decor portal accounts.
 *
 * These accounts are siblings of the dealer registry (`@/lib/dealers`), not a
 * replacement for it: a dealer keeps the email login the existing portal uses,
 * while a workshop / parts / decor partner signs in with the ID + password
 * issued here (e.g. MW-WRK-2001). Passwords use the same salted PBKDF2-SHA256
 * hashes as every other credential in the product (`@/lib/admin-crypto`), so
 * no plaintext is ever stored.
 *
 * The type is part of the account, exactly like a dealer's category: an ID is
 * only valid on its own portal, and every portal read filters on `partnerId`.
 * A workshop ID cannot open the parts portal even if it is typed there.
 */
import {
  createPasswordCredential,
  cryptoAvailable,
  validatePasswordStrength,
  verifyPasswordCredential,
  type PasswordCredential,
} from "@/lib/admin-crypto";
import { replicaCache, replicaRead, replicaWrite } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient, supabaseConfigured } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import {
  generateTemporaryPassword,
  normalizeLoginId,
  partnerKindFromId,
  partnerLoginId,
} from "@/lib/partner-ids";

export type PartnerType = "workshop" | "parts" | "decor";
export type PartnerStatus = "Active" | "Pending" | "Disabled";

type PartnerPortalPath = "/workshop" | "/parts" | "/decor-partner";
type PartnerLoginPath = "/workshop-login" | "/parts-login" | "/decor-login";

export type PartnerTypeDef = {
  id: PartnerType;
  /** Singular label, e.g. "Workshop". */
  label: string;
  /** Plural label used in admin headings. */
  plural: string;
  /** ID prefix the admin panel auto-generates. */
  prefix: string;
  /** First number issued for this type. */
  startAt: number;
  portalPath: PartnerPortalPath;
  loginPath: PartnerLoginPath;
  idPlaceholder: string;
  blurb: string;
};

export const PARTNER_TYPES: PartnerTypeDef[] = [
  {
    id: "workshop",
    label: "Workshop",
    plural: "Workshops",
    prefix: "MW-WRK",
    startAt: 2001,
    portalPath: "/workshop",
    loginPath: "/workshop-login",
    idPlaceholder: "MW-WRK-2001",
    blurb: "Job cards, mechanic notes, parts used and delivery status.",
  },
  {
    id: "parts",
    label: "Auto Parts",
    plural: "Auto Parts shops",
    prefix: "MW-PRT",
    startAt: 3001,
    portalPath: "/parts",
    loginPath: "/parts-login",
    idPlaceholder: "MW-PRT-3001",
    blurb: "Order fulfilment, invoices and stock for auto parts.",
  },
  {
    id: "decor",
    label: "Decor",
    plural: "Decor studios",
    prefix: "MW-DCR",
    startAt: 4001,
    portalPath: "/decor-partner",
    loginPath: "/decor-login",
    idPlaceholder: "MW-DCR-4001",
    blurb: "Order fulfilment and stock for vehicle decor items.",
  },
];

export const isPartnerType = (value: unknown): value is PartnerType =>
  value === "workshop" || value === "parts" || value === "decor";

export const getPartnerType = (id: PartnerType): PartnerTypeDef => {
  const def = PARTNER_TYPES.find((type) => type.id === id);
  if (!def) throw new Error(`Unknown partner type: ${id}`);
  return def;
};

export type Partner = {
  /** Human-facing id, e.g. MW-WRK-2001. */
  id: string;
  type: PartnerType;
  /** Contact person. */
  name: string;
  /** Business name shown in the portal header. */
  business: string;
  email: string;
  mobile: string;
  city: string;
  status: PartnerStatus;
  createdAt: string;
  lastLoginAt: string | null;
  credential: PasswordCredential | null;
  /** True while the password is the one the admin issued and shared. */
  temporaryPassword?: boolean;
};

import { DEMO_CONTENT_ENABLED } from "@/lib/production";

const KEY = "mw_partners_v1";
const SEED_FLAG_KEY = "mw_partners_seeded_v1";

/** Password used by the seeded demo partners; shown on each login page. */
export const DEMO_PARTNER_PASSWORD = "Partner@2026";

const listeners = new Set<() => void>();

export function subscribeToPartners(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of [...listeners]) listener();
}

function readAll(): Partner[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  // Rows without a known type are dropped rather than falling through to any
  // portal: an account must always belong to exactly one partner type.
  return (raw as Partner[]).filter(
    (partner) =>
      partner &&
      typeof partner.id === "string" &&
      isPartnerType(partner.type) &&
      partner.id.startsWith(`${getPartnerType(partner.type).prefix}-`) &&
      // Seeded demo logins from earlier builds are hidden/removed on read.
      !partner.email.toLowerCase().endsWith("@partner.motorwallah.in"),
  );
}

function writeAll(partners: Partner[]): boolean {
  const ok = replicaWrite(KEY, partners);
  void pushAllPartners(partners);
  return ok;
}

type PartnerRow = {
  id?: unknown;
  type?: unknown;
  name?: unknown;
  business?: unknown;
  email?: unknown;
  mobile?: unknown;
  city?: unknown;
  status?: unknown;
  credential?: unknown;
  temporary_password?: unknown;
  created_at?: unknown;
  last_login_at?: unknown;
};

const rowToPartner = (row: PartnerRow): Partner | null => {
  if (typeof row.id !== "string" || !isPartnerType(row.type)) return null;
  const status: PartnerStatus =
    row.status === "Active" || row.status === "Disabled" ? row.status : "Pending";
  return {
    id: row.id,
    type: row.type,
    name: typeof row.name === "string" ? row.name : "",
    business: typeof row.business === "string" ? row.business : "",
    email: typeof row.email === "string" ? row.email : "",
    mobile: typeof row.mobile === "string" ? row.mobile : "",
    city: typeof row.city === "string" ? row.city : "",
    status,
    createdAt: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
    lastLoginAt: typeof row.last_login_at === "string" ? row.last_login_at : null,
    credential: (row.credential as PasswordCredential | null) ?? null,
    temporaryPassword: Boolean(row.temporary_password),
  };
};

const toRow = (partner: Partner) => ({
  id: partner.id,
  type: partner.type,
  name: partner.name,
  business: partner.business,
  email: partner.email,
  mobile: partner.mobile,
  city: partner.city,
  status: partner.status,
  credential: partner.credential,
  temporary_password: Boolean(partner.temporaryPassword),
  created_at: partner.createdAt,
  last_login_at: partner.lastLoginAt,
  updated_at: new Date().toISOString(),
});

async function canWriteAsStaff(): Promise<boolean> {
  const staff = staffClient();
  if (!staff) return false;
  try {
    const { data } = await staff.auth.getSession();
    return Boolean(data.session);
  } catch {
    return false;
  }
}

/** Mirror a workshop partner into public.shops so workshop-side queries see it. */
async function mirrorWorkshopShop(client: NonNullable<ReturnType<typeof supabaseClient>>, partner: Partner) {
  if (partner.type !== "workshop") return;
  try {
    const { data: existing } = await client
      .from("shops")
      .select("id")
      .eq("partner_ref", partner.id)
      .maybeSingle();
    const row = {
      partner_ref: partner.id,
      name: partner.business || partner.name,
      kind: "workshop",
      city: partner.city,
      phone: partner.mobile,
      is_active: partner.status === "Active",
      pincode: "",
    };
    if (existing) {
      const { error } = await client.from("shops").update(row).eq("partner_ref", partner.id);
      if (error) console.warn("[partners] shops mirror update failed:", describeSupabaseError(error));
    } else {
      const { error } = await client.from("shops").insert(row);
      if (error) console.warn("[partners] shops mirror insert failed:", describeSupabaseError(error));
    }
  } catch (error) {
    console.warn("[partners] shops mirror threw:", error);
  }
}

async function pushAllPartners(partners: Partner[]): Promise<void> {
  if (!supabaseConfigured || typeof window === "undefined") return;
  const staff = staffClient();
  const staffReady = await canWriteAsStaff();
  const client = staffReady ? staff : supabaseClient();
  if (!client) return;
  const rows = partners.map(toRow);
  if (rows.length === 0) return;
  try {
    const { error } = await client.from("partners").upsert(rows, { onConflict: "id" });
    if (error) console.warn("[partners] sync to public.partners failed:", describeSupabaseError(error));
  } catch (error) {
    console.warn("[partners] sync to public.partners threw:", error);
  }
  if (staffReady) {
    for (const partner of partners) await mirrorWorkshopShop(client, partner);
  }
}

/**
 * Load every partner account from the shared `partners` table into the local
 * cache, then notify subscribers. Credentials are not sent by the public read
 * (RLS + column grants); sign-in fetches one through `partner_credential()`.
 */
export async function loadPartners(): Promise<Partner[]> {
  if (!supabaseConfigured || typeof window === "undefined") return listPartners();
  const client = supabaseClient();
  if (client) {
    const { data, error } = await client
      .from("partners")
      .select("id,type,name,business,email,mobile,city,status,temporary_password,created_at,last_login_at")
      .order("id", { ascending: true })
      .limit(2000);
    if (error) {
      console.warn("[partners] load from public.partners failed:", describeSupabaseError(error));
    } else if (Array.isArray(data)) {
      const cached = readAll();
      const byId = new Map<string, Partner>(cached.map((partner) => [partner.id, partner]));
      for (const raw of data as PartnerRow[]) {
        const partner = rowToPartner(raw);
        if (!partner) continue;
        const previous = byId.get(partner.id);
        byId.set(partner.id, {
          ...partner,
          credential: previous?.credential ?? null,
          temporaryPassword: Boolean(partner.temporaryPassword ?? previous?.temporaryPassword),
        });
      }
      replicaCache(KEY, [...byId.values()]);
      notify();
    }
  }
  return listPartners();
}

/** Fetch one account's credential hash for sign-in verification. */
async function fetchCredential(
  id: string,
): Promise<{ credential: PasswordCredential | null; status: PartnerStatus; type: PartnerType } | null> {
  if (!supabaseConfigured || typeof window === "undefined") return null;
  const client = supabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("partner_credential", { p_id: id });
    if (error) {
      console.warn("[partners] partner_credential failed:", describeSupabaseError(error));
      return null;
    }
    const row = Array.isArray(data) ? (data[0] as {
      type?: unknown;
      status?: unknown;
      credential?: unknown;
    } | undefined) : undefined;
    if (!row || !isPartnerType(row.type)) return null;
    return {
      credential: (row.credential as PasswordCredential | null) ?? null,
      status: row.status === "Active" || row.status === "Disabled" ? row.status : "Pending",
      type: row.type,
    };
  } catch {
    return null;
  }
}

export const listPartners = (): Partner[] =>
  [...readAll()].sort((a, b) => a.id.localeCompare(b.id));

export const listPartnersOfType = (type: PartnerType): Partner[] =>
  listPartners().filter((partner) => partner.type === type);

export const findPartner = (id: string): Partner | null =>
  readAll().find(
    (partner) => normalizeLoginId(partner.id) === normalizeLoginId(normalizePartnerId(id)),
  ) ?? null;

export const normalizePartnerId = (value: string): string => normalizeLoginId(value);

/** Next auto-generated id for a type: MW-WRK-2001, MW-WRK-2002, … */
export function nextPartnerId(type: PartnerType, partners: Partner[]): string {
  const def = getPartnerType(type);
  const prefix = `${def.prefix}-`;
  const highest = partners.reduce((acc, partner) => {
    if (partner.type !== type) return acc;
    const normalized = partnerLoginId(type, partner);
    if (!normalized.startsWith(prefix)) return acc;
    const numeric = Number(normalized.slice(prefix.length));
    return Number.isFinite(numeric) ? Math.max(acc, numeric) : acc;
  }, def.startAt - 1);
  return partnerLoginId(type, String(highest + 1));
}

/* --------------------------------------------------------------- seeding */

const SEED_PARTNERS: Record<
  PartnerType,
  { name: string; business: string; email: string; mobile: string; city: string }
> = {
  workshop: {
    name: "Rakesh Gaikwad",
    business: "Motor Wallah Service Hub",
    email: "workshop@partner.motorwallah.in",
    mobile: "9820012001",
    city: "Pune",
  },
  parts: {
    name: "Nitin Shah",
    business: "Genuine Auto Spares",
    email: "parts@partner.motorwallah.in",
    mobile: "9820013001",
    city: "Mumbai",
  },
  decor: {
    name: "Priya Nair",
    business: "StyleMyRide Decor Studio",
    email: "decor@partner.motorwallah.in",
    mobile: "9820014001",
    city: "Bengaluru",
  },
};

function readSeedFlags(): Record<string, boolean> {
  const raw = replicaRead<unknown>(SEED_FLAG_KEY, {});
  if (!raw || typeof raw !== "object") return {};
  return raw as Record<string, boolean>;
}

let seeding: Promise<void> | null = null;

/**
 * Create one working demo login per partner type, once per browser. Accounts
 * created by the admin panel are never touched; a type that already has any
 * account is left alone.
 */
export function ensurePartners(): Promise<void> {
  // Launch: no seeded partner logins. The admin creates partner accounts.
  if (!DEMO_CONTENT_ENABLED) return Promise.resolve();
  if (typeof window === "undefined" || !cryptoAvailable()) return Promise.resolve();
  if (seeding) return seeding;

  seeding = (async () => {
    const partners = readAll();
    const flags = readSeedFlags();
    const created: Partner[] = [];

    for (const def of PARTNER_TYPES) {
      if (flags[def.id]) continue;
      if (partners.some((partner) => partner.type === def.id)) {
        flags[def.id] = true;
        continue;
      }
      const seed = SEED_PARTNERS[def.id];
      const credential = await createPasswordCredential(DEMO_PARTNER_PASSWORD);
      created.push({
        id: partnerLoginId(def.id, String(def.startAt)),
        type: def.id,
        name: seed.name,
        business: seed.business,
        email: seed.email,
        mobile: seed.mobile,
        city: seed.city,
        status: "Active",
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
        credential,
      });
      flags[def.id] = true;
    }

    if (created.length > 0) {
      writeAll([...partners, ...created]);
      notify();
    }
    replicaWrite(SEED_FLAG_KEY, flags);
  })().finally(() => {
    seeding = null;
  });

  return seeding;
}

/* --------------------------------------------------------------- writing */

export type PartnerInput = {
  type: PartnerType;
  name: string;
  business: string;
  email: string;
  mobile: string;
  city: string;
  status: PartnerStatus;
};

export type PartnerResult =
  | {
      ok: true;
      partner: Partner;
      /** Set only when this call generated a temporary password to share. */
      password?: string;
    }
  | { ok: false; error: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

const normalizeMobile = (value: string) => {
  const digits = value.replace(/\D+/g, "");
  return digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
};

function validate(input: PartnerInput, partners: Partner[], editingId?: string): string | null {
  if (!isPartnerType(input.type)) return "Choose the partner type.";
  if (input.name.trim().length < 2) return "Enter the partner contact name.";
  if (input.business.trim().length < 2) return "Enter the business name.";
  if (!/^[6-9]\d{9}$/.test(normalizeMobile(input.mobile))) {
    return "Enter a 10-digit Indian mobile number.";
  }
  if (!input.city.trim()) return "Enter the partner's city.";
  const email = input.email.trim().toLowerCase();
  if (email && !EMAIL_PATTERN.test(email)) return "Enter a valid email address, or leave it blank.";
  if (
    email &&
    partners.some((partner) => partner.email.toLowerCase() === email && partner.id !== editingId)
  ) {
    return "Another partner already uses that email.";
  }
  return null;
}

export async function createPartner(
  input: PartnerInput & { password?: string },
): Promise<PartnerResult> {
  if (!cryptoAvailable()) {
    return {
      ok: false,
      error: "This browser cannot hash passwords, so the partner was not saved.",
    };
  }
  const partners = readAll();
  const invalid = validate(input, partners);
  if (invalid) return { ok: false, error: invalid };

  // An empty field means "issue a temporary password": the admin never has to
  // invent one, and the generated value is returned once so it can be shared.
  const issued = input.password?.trim() ? undefined : generateTemporaryPassword();
  const password = input.password?.trim() ? input.password : issued!;
  const weak = validatePasswordStrength(password);
  if (weak) return { ok: false, error: weak };

  const credential = await createPasswordCredential(password);
  const partner: Partner = {
    id: nextPartnerId(input.type, partners),
    type: input.type,
    name: input.name.trim().replace(/\s+/g, " "),
    business: input.business.trim().replace(/\s+/g, " "),
    email: input.email.trim().toLowerCase(),
    mobile: normalizeMobile(input.mobile),
    city: input.city.trim(),
    status: input.status,
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
    credential,
    temporaryPassword: Boolean(issued),
  };
  if (!writeAll([...partners, partner])) {
    return { ok: false, error: "Storage is full or blocked, so the partner was not saved." };
  }
  notify();
  return issued ? { ok: true, partner, password: issued } : { ok: true, partner };
}

export function setPartnerStatus(id: string, status: PartnerStatus): PartnerResult {
  const partners = readAll();
  const partner = partners.find((item) => item.id === id);
  if (!partner) return { ok: false, error: "That partner no longer exists." };
  const next: Partner = { ...partner, status };
  writeAll(partners.map((item) => (item.id === id ? next : item)));
  notify();
  return { ok: true, partner: next };
}

/**
 * Admin-issued temporary password (new value every call). The plaintext is
 * returned once so the admin can share it; only the hash is stored.
 */
export async function rotatePartnerPassword(id: string): Promise<PartnerResult> {
  if (!cryptoAvailable()) {
    return { ok: false, error: "This browser cannot hash passwords, so nothing changed." };
  }
  const partners = readAll();
  const partner = partners.find((item) => normalizeLoginId(item.id) === normalizeLoginId(id));
  if (!partner) return { ok: false, error: "That partner account no longer exists." };
  const password = generateTemporaryPassword();
  const credential = await createPasswordCredential(password);
  const next: Partner = { ...partner, credential, temporaryPassword: true };
  writeAll(partners.map((item) => (item.id === partner.id ? next : item)));
  notify();
  return { ok: true, partner: next, password };
}

/* --------------------------------------------------------------- sign in */

export type PartnerSignInResult = { ok: true; partner: Partner } | { ok: false; error: string };

export async function verifyPartnerSignIn(
  type: PartnerType,
  idInput: string,
  password: string,
): Promise<PartnerSignInResult> {
  await ensurePartners();
  await loadPartners();
  const def = getPartnerType(type);
  const typedKind = partnerKindFromId(idInput);
  const generic = `That ID and password do not match a ${def.label.toLowerCase()} partner account.`;
  // Reject an ID from a different portal outright, even if the numeric tail
  // happens to exist in this one.
  if (typedKind && typedKind !== type) return { ok: false, error: generic };
  const id = partnerLoginId(type, idInput);
  const partners = readAll();
  let partner = partners.find(
    (item) => item.type === type && normalizeLoginId(item.id) === normalizeLoginId(id),
  );

  // The public read hides the credential hash. Fetch it through the SECURITY
  // DEFINER function so a partner account created on another device can sign in.
  if (!partner?.credential) {
    const cred = await fetchCredential(id);
    if (!cred || cred.type !== type || !cred.credential) return { ok: false, error: generic };
    const base: Partner = partner ?? {
      id,
      type,
      name: "",
      business: "",
      email: "",
      mobile: "",
      city: "",
      status: cred.status,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      credential: null,
    };
    partner = { ...base, status: cred.status, credential: cred.credential };
  }
  if (!partner.credential) return { ok: false, error: generic };

  const valid = await verifyPasswordCredential(password, partner.credential);
  if (!valid) return { ok: false, error: generic };

  if (partner.status === "Disabled") {
    return {
      ok: false,
      error: `${def.label} access for this account is disabled. Ask Motor Wallah staff to re-enable it.`,
    };
  }
  if (partner.status === "Pending") {
    return {
      ok: false,
      error: "This partner account is still awaiting approval. Ask an admin to approve it.",
    };
  }

  const next: Partner = { ...partner, lastLoginAt: new Date().toISOString() };
  const merged = partners.some((item) => item.id === partner.id)
    ? partners.map((item) => (item.id === partner.id ? next : item))
    : [...partners, next];
  writeAll(merged);
  notify();
  // Best-effort server timestamp (RPC is granted to anon/authenticated).
  try {
    const client = supabaseClient();
    if (client) void client.rpc("partner_touch_login", { p_id: next.id });
  } catch {
    /* the local timestamp still updated */
  }
  return { ok: true, partner: next };
}
