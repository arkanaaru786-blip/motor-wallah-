/**
 * Dealer registry — backed by the `public.dealers` table.
 *
 * A dealer is a portal account bound to ONE vehicle category. The account is a
 * single row in `public.dealers` (see supabase/dealers-table.sql):
 *
 *   id, dealer_code   the partner login ID, e.g. MW-DLR-1001
 *   name, showroom    who the dealer is / their business
 *   mobile, email     sign-in identity and contact
 *   city, category    the one category this dealer may trade in
 *   status            Active / Pending / Disabled
 *   password_hash     salted PBKDF2-SHA256 (`pbkdf2-sha256$iter$salt$hash`)
 *
 * Everything the UI calls is answered from a small on-device replica of those
 * rows (`mw_dealers_v1` in localStorage), because the admin table and the portal
 * render synchronously. `ensureDealers()` refreshes that replica from the table,
 * so a dealer created in Master Admin on one device signs in on any other.
 *
 * Writes carry the staff Supabase session (`staff-auth.ts`) because the database
 * enforces `is_staff()` on every insert/update/delete. Reads are public, which is
 * what lets the login page list accounts.
 *
 * The password is stored exactly like an employee password: salted PBKDF2-SHA256
 * (150k iterations) from `@/lib/admin-crypto`. The plaintext is never written.
 * The stored hash is never sent to a browser: `dealer_signin()` returns only the
 * salt and iteration count, the browser derives a candidate from the typed
 * password, and `dealer_check_password()` compares it inside the database (and
 * throttles failures there, so a lockout cannot be escaped by clearing storage).
 *
 * Older databases without those two functions keep working: the legacy function
 * returns the hash, and it is verified on the device as before.
 *
 * The category is part of the account, not a preference: `signIn` refuses a
 * dealer whose category is missing, and every read in `dealer-data.ts` filters
 * on it.
 */
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";
import {
  createPasswordCredential,
  cryptoAvailable,
  decodePasswordHash,
  encodePasswordHash,
  fromBase64,
  pbkdf2,
  validatePasswordStrength,
  verifyPasswordCredential,
  type PasswordCredential,
} from "@/lib/admin-crypto";
import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import {
  DEALER_CATEGORIES,
  isDealerCategory,
  type DealerCategoryId,
} from "@/lib/dealer-categories";
import { dealerLoginId, generateTemporaryPassword, normalizeLoginId } from "@/lib/partner-ids";

export type DealerStatus = "Active" | "Pending" | "Disabled";

export type Dealer = {
  /** Human-facing id, e.g. DLR-1001. */
  id: string;
  name: string;
  /** Showroom / business name shown in the portal header. */
  showroom: string;
  email: string;
  mobile: string;
  city: string;
  /** The one category this dealer may trade in. */
  category: DealerCategoryId;
  status: DealerStatus;
  createdAt: string;
  lastLoginAt: string | null;
  /** Only filled by a sign-in lookup — never stored on the device. */
  credential: PasswordCredential | null;
  /** True while the password is the one the admin issued and shared. */
  temporaryPassword?: boolean;
};

/** On-device replica, refreshed from public.dealers. Never holds a hash. */
const KEY = "mw_dealers_v1";

export const DEALERS_TABLE = "dealers";

export const DEALERS_SETUP_HINT =
  "The dealers table is not in this database yet. Run supabase/dealers-table.sql in the Supabase SQL editor, then reload this page.";

const listeners = new Set<() => void>();

export function subscribeToDealers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of [...listeners]) listener();
}

function readAll(): Dealer[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  // Drop rows with an unknown category: an account without a valid category
  // must not fall through to "sees everything". Nothing else is filtered —
  // every row in public.dealers is a real account an admin must be able to see.
  return (raw as Dealer[]).filter(
    (dealer) => dealer && typeof dealer.id === "string" && isDealerCategory(dealer.category),
  );
}

function writeAll(dealers: Dealer[]): boolean {
  // Cache only: Supabase `dealers` is the durable copy. The credential is
  // stripped so no password hash ever lands in localStorage.
  return replicaWrite(
    KEY,
    dealers.map((dealer) => ({ ...dealer, credential: null })),
  );
}

export const listDealers = (): Dealer[] => [...readAll()].sort((a, b) => a.id.localeCompare(b.id));

export const findDealer = (id: string): Dealer | null =>
  readAll().find((dealer) => dealer.id === id) ?? null;

export function nextDealerId(dealers: Dealer[]): string {
  const highest = dealers.reduce((acc, dealer) => {
    const numeric = Number(
      normalizeLoginId(dealer.id)
        .replace(/^MW-/, "")
        .replace(/^DLR-?/, ""),
    );
    return Number.isFinite(numeric) ? Math.max(acc, numeric) : acc;
  }, 1000);
  return dealerLoginId(String(highest + 1));
}

/* ------------------------------------------------------------ table rows */

const PROFILE_COLUMNS =
  "id, dealer_code, name, showroom, email, mobile, city, category, status, temporary_password, created_at, last_login_at";

/**
 * SECURITY DEFINER list function (supabase/dealers-list-rpc.sql).
 *
 * A table select made with the publishable key is filtered by row level
 * security without an error, so a wrong policy or a lost column grant shows up
 * as an empty dealer list rather than as a failure. Reading through this
 * function is not affected by either, and `ensureDealers()` falls back to the
 * table select when the function has not been created yet.
 */
const LIST_RPC = "dealers_list";

const SIGN_IN_COLUMNS = `${PROFILE_COLUMNS}, password_hash`;

type DealerRow = {
  id: string | null;
  dealer_code: string | null;
  name: string | null;
  showroom: string | null;
  email: string | null;
  mobile: string | null;
  city: string | null;
  category: string | null;
  status: string | null;
  password_hash?: string | null;
  /** Salt + iteration count from `dealer_signin()` — the hash never leaves the DB. */
  salt?: string | null;
  iterations?: number | null;
  locked_seconds?: number | null;
  temporary_password?: boolean | null;
  created_at: string | null;
  last_login_at: string | null;
};

function rowToDealer(row: DealerRow): Dealer | null {
  const id = row.id ?? row.dealer_code;
  if (!id || !isDealerCategory(row.category)) return null;
  const status: DealerStatus =
    row.status === "Active" || row.status === "Disabled" ? row.status : "Pending";
  const dealer: Dealer = {
    id,
    name: row.name ?? "",
    showroom: row.showroom ?? "",
    email: row.email ?? "",
    mobile: row.mobile ?? "",
    city: row.city ?? "",
    category: row.category,
    status,
    createdAt: row.created_at ?? "",
    lastLoginAt: row.last_login_at ?? null,
    credential: decodePasswordHash(row.password_hash),
  };
  if (row.temporary_password !== null && row.temporary_password !== undefined) {
    dealer.temporaryPassword = row.temporary_password;
  }
  return dealer;
}

/** PostgREST reports a table that was never created (or not reloaded) this way. */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202") return true;
  return /does not exist|could not find the table|schema cache/i.test(error.message ?? "");
}

const isRlsDenied = (error: { code?: string; message?: string } | null): boolean =>
  Boolean(
    error &&
    (error.code === "42501" ||
      /row-level security|permission denied|not authorized/i.test(error.message ?? "")),
  );

/** Why a staff write failed, in words an admin can act on. */
function writeError(error: { code?: string; message?: string }): string {
  if (isMissingTable(error)) return DEALERS_SETUP_HINT;
  if (error.code === "23505") {
    return "Another dealer already uses that mobile number, email or login ID.";
  }
  if (isRlsDenied(error)) {
    return `The database refused the change (${describeSupabaseError(
      error,
    )}). Sign in to the control room again with a Supabase staff account, then retry.`;
  }
  return describeSupabaseError(error);
}

/* ------------------------------------------------------------- hydrating */

let inflight: Promise<void> | null = null;
let lastError: string | null = null;

export const dealersLoadError = (): string | null => lastError;

/**
 * Refresh the on-device replica from public.dealers.
 *
 * Kept under the historic name `ensureDealers` because the admin panel, the
 * portal and live chat all call it on mount. It no longer seeds demo accounts:
 * dealers are created by a super admin, and every account is a table row.
 */
export function ensureDealers(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (inflight) return inflight;

  inflight = (async () => {
    const client = supabaseClient();
    if (!client) return;

    let rows: DealerRow[] = [];
    let error: { code?: string; message?: string } | null = null;
    let usedFallback = false;
    try {
      // Primary path: the security-definer list function.
      const viaRpc = await client.rpc(LIST_RPC);
      if (!viaRpc.error) {
        rows = (viaRpc.data ?? []) as unknown as DealerRow[];
      } else {
        // Function not deployed yet (or not executable): read the table. This is
        // the path that silently returns [] when RLS hides the rows.
        usedFallback = true;
        const result = await client
          .from(DEALERS_TABLE)
          .select(PROFILE_COLUMNS)
          .order("id", { ascending: true });
        rows = (result.data ?? []) as unknown as DealerRow[];
        error = result.error;
      }
    } catch (thrown) {
      error = { message: thrown instanceof Error ? thrown.message : String(thrown) };
    }

    if (error) {
      lastError = isMissingTable(error) ? DEALERS_SETUP_HINT : describeSupabaseError(error);
      // Keep whatever replica is already on the device rather than blanking the
      // dealer list over a transient network error.
      return;
    }

    const dealers = rows.map(rowToDealer).filter((dealer): dealer is Dealer => dealer !== null);

    // Rows that came back but could not be read as a dealer would otherwise
    // show up as an unexplained empty list with no error.
    if (rows.length > 0 && dealers.length === 0) {
      lastError = `public.dealers returned ${rows.length} row(s), but none could be read as a dealer account (missing id or an unknown category). Check the rows in Supabase.`;
      notify();
      return;
    }

    // An empty table read is indistinguishable from rows hidden by row level
    // security, which is how a real account (MW-DLR-1001) disappeared from the
    // list. Say so instead of showing a confident "0 dealers".
    if (usedFallback && rows.length === 0) {
      lastError =
        "public.dealers returned no rows to this browser. If the table is not empty in Supabase, run supabase/dealers-list-rpc.sql in the Supabase SQL editor (the table's read policy or column grants are hiding the rows), then press Refresh.";
    } else {
      lastError = null;
    }

    writeAll(dealers);
    notify();
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}

/* --------------------------------------------------------------- writing */

export type DealerInput = {
  name: string;
  showroom: string;
  email: string;
  mobile: string;
  city: string;
  category: DealerCategoryId;
  status: DealerStatus;
};

export type DealerResult =
  | {
      ok: true;
      dealer: Dealer;
      /** Set only when this call generated a temporary password to share. */
      password?: string;
    }
  | { ok: false; error: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

const normalizeMobile = (value: string) => {
  const digits = value.replace(/\D+/g, "");
  return digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
};

function validate(input: DealerInput, dealers: Dealer[], editingId?: string): string | null {
  if (input.name.trim().length < 2) return "Enter the dealer's full name.";
  if (input.showroom.trim().length < 2) return "Enter the showroom or business name.";
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return "Enter a valid dealer email address.";
  if (dealers.some((dealer) => dealer.email.toLowerCase() === email && dealer.id !== editingId)) {
    return "Another dealer already uses that email.";
  }
  const mobile = normalizeMobile(input.mobile);
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return "Enter a 10-digit Indian mobile number.";
  }
  if (dealers.some((dealer) => dealer.mobile === mobile && dealer.id !== editingId)) {
    return "Another dealer already uses that mobile number.";
  }
  if (!input.city.trim()) return "Enter the dealer's city.";
  if (!isDealerCategory(input.category)) return "Choose the category this dealer may sell.";
  return null;
}

/**
 * Create one dealer account: a row in public.dealers.
 *
 * An empty password field means "issue a temporary password": the admin never
 * has to invent one, and the generated value is returned once so it can be
 * shared. Only the PBKDF2 hash is written to the table.
 */
export async function createDealer(
  input: DealerInput & { password?: string },
): Promise<DealerResult> {
  if (!cryptoAvailable()) {
    return { ok: false, error: "This browser cannot hash passwords, so the dealer was not saved." };
  }
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  // Start from the freshest rows so the generated partner ID and the duplicate
  // checks are not decided by a stale on-device replica.
  await ensureDealers();

  const dealers = readAll();
  const invalid = validate(input, dealers);
  if (invalid) return { ok: false, error: invalid };

  const issued = input.password?.trim() ? undefined : generateTemporaryPassword();
  const password = input.password?.trim() ? input.password : issued!;
  const weak = validatePasswordStrength(password);
  if (weak) return { ok: false, error: weak };

  const credential = await createPasswordCredential(password);
  const id = nextDealerId(dealers);
  const dealer: Dealer = {
    id,
    name: input.name.trim().replace(/\s+/g, " "),
    showroom: input.showroom.trim().replace(/\s+/g, " "),
    email: input.email.trim().toLowerCase(),
    mobile: normalizeMobile(input.mobile),
    city: input.city.trim(),
    category: input.category,
    status: input.status,
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
    credential: null,
    temporaryPassword: Boolean(issued),
  };

  const { error } = await client.from(DEALERS_TABLE).insert({
    id: dealer.id,
    dealer_code: dealer.id,
    name: dealer.name,
    showroom: dealer.showroom,
    email: dealer.email,
    mobile: dealer.mobile,
    city: dealer.city,
    category: dealer.category,
    status: dealer.status,
    password_hash: encodePasswordHash(credential),
    temporary_password: Boolean(issued),
  });

  if (error) return { ok: false, error: writeError(error) };

  writeAll([...dealers, dealer]);
  notify();
  return issued ? { ok: true, dealer, password: issued } : { ok: true, dealer };
}

/** Fill in a change that was just written to the table. */
function patchLocal(id: string, patch: Partial<Dealer>) {
  const dealers = readAll();
  writeAll(dealers.map((dealer) => (dealer.id === id ? { ...dealer, ...patch } : dealer)));
  notify();
}

/**
 * Put one table row into the on-device replica (insert or update).
 *
 * Signing in reads the row straight from `public.dealers`, so the dealer may not
 * exist in this browser's replica yet (created on another device, or the list
 * never hydrated). Caching it here is what lets the session survive the registry
 * check in `dealer-session.ts` right after sign-in.
 */
export function rememberDealer(dealer: Dealer) {
  const dealers = readAll();
  const exists = dealers.some((row) => row.id === dealer.id);
  writeAll(
    exists
      ? dealers.map((row) => (row.id === dealer.id ? { ...row, ...dealer } : row))
      : [...dealers, dealer],
  );
  notify();
}

async function updateRow(
  id: string,
  patch: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };
  const { error } = await client.from(DEALERS_TABLE).update(patch).eq("id", id);
  if (error) return { ok: false, error: writeError(error) };
  return { ok: true };
}

export async function setDealerStatus(id: string, status: DealerStatus): Promise<DealerResult> {
  const dealer = findDealer(id);
  if (!dealer) return { ok: false, error: "That dealer no longer exists." };
  const result = await updateRow(id, { status });
  if (!result.ok) return result;
  const next: Dealer = { ...dealer, status };
  patchLocal(id, { status });
  return { ok: true, dealer: next };
}

/** Change the category a dealer is bound to. Moves nothing; it only rebinds access. */
export async function setDealerCategory(
  id: string,
  category: DealerCategoryId,
): Promise<DealerResult> {
  if (!isDealerCategory(category)) return { ok: false, error: "Choose a valid category." };
  const dealer = findDealer(id);
  if (!dealer) return { ok: false, error: "That dealer no longer exists." };
  const result = await updateRow(id, { category });
  if (!result.ok) return result;
  const next: Dealer = { ...dealer, category };
  patchLocal(id, { category });
  return { ok: true, dealer: next };
}

export function dealerCategoriesInUse(dealers: Dealer[]): DealerCategoryId[] {
  return DEALER_CATEGORIES.map((category) => category.id).filter((id) =>
    dealers.some((dealer) => dealer.category === id),
  );
}

/* --------------------------------------------------------------- sign in */

export type DealerSignInResult = { ok: true; dealer: Dealer } | { ok: false; error: string };

/**
 * What a sign-in lookup found: the profile, plus what is needed to verify the
 * password (salt + iterations, or - on a database without the new functions -
 * the credential with its hash), plus any active lockout.
 */
type SignInLookup = {
  dealer: Dealer;
  salt: string | null;
  iterations: number | null;
  lockedSeconds: number;
};

/**
 * Ask the database which dealer a typed identity belongs to.
 * Accepts `MW-DLR-1001`, `DLR-1001`, `mwdlr1001`, the registered email or the
 * registered mobile number — `public.dealer_signin()` owns the matching rules.
 */
async function lookupDealerForSignIn(identity: string): Promise<SignInLookup | null> {
  const client = supabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .rpc("dealer_signin", { p_identity: identity.trim() })
    .maybeSingle();
  if (error) {
    // Older project without the function: fall back to a direct profile read so
    // a password change still works, but no hash is available to verify.
    const { data: row } = await client
      .from(DEALERS_TABLE)
      .select(PROFILE_COLUMNS)
      .eq("dealer_code", identity.trim().toUpperCase())
      .maybeSingle();
    const dealer = row ? rowToDealer(row as unknown as DealerRow) : null;
    return dealer ? { dealer, salt: null, iterations: null, lockedSeconds: 0 } : null;
  }
  if (!data) return null;
  const row = data as unknown as DealerRow;
  const dealer = rowToDealer(row);
  if (!dealer) return null;
  const salt = typeof row.salt === "string" && row.salt ? row.salt : null;
  const iterations = Number(row.iterations);
  return {
    dealer,
    salt,
    iterations: Number.isInteger(iterations) && iterations >= 1_000 ? iterations : null,
    lockedSeconds: Math.max(0, Number(row.locked_seconds) || 0),
  };
}

/**
 * Verify a typed password against the stored hash.
 *
 * Preferred path: derive the PBKDF2 candidate here and let
 * `dealer_check_password()` compare it in the database (the hash never arrives
 * in the browser, and failures are counted server-side). Legacy path, used only
 * while an older database is still deployed: the function returns the hash, so
 * it is compared on the device as before.
 */
async function checkDealerPassword(
  found: SignInLookup,
  identity: string,
  password: string,
): Promise<{ valid: boolean; remaining: number; lockedSeconds: number }> {
  const { dealer, salt, iterations } = found;

  if (!salt || !iterations) {
    if (!dealer.credential) return { valid: false, remaining: 0, lockedSeconds: 0 };
    const valid = await verifyPasswordCredential(password, dealer.credential);
    return { valid, remaining: 0, lockedSeconds: 0 };
  }

  const client = supabaseClient();
  if (!client) return { valid: false, remaining: 0, lockedSeconds: 0 };

  const candidate = await pbkdf2(password, fromBase64(salt), iterations);
  const { data, error } = await client
    .rpc("dealer_check_password", {
      p_identity: identity.trim(),
      p_candidate: candidate,
    })
    .maybeSingle();
  if (error || !data) return { valid: false, remaining: 0, lockedSeconds: 0 };

  const row = data as { matched?: boolean; remaining?: number; locked_seconds?: number };
  return {
    valid: row.matched === true,
    remaining: Math.max(0, Number(row.remaining) || 0),
    lockedSeconds: Math.max(0, Number(row.locked_seconds) || 0),
  };
}

/** Resolve a typed partner ID (or the registered email / mobile). */
export async function findDealerByIdentity(identity: string): Promise<Dealer | null> {
  const value = identity.trim();
  if (!value) return null;
  const key = normalizeLoginId(value);
  const local =
    readAll().find((dealer) => normalizeLoginId(dealerLoginId(dealer)) === key) ??
    readAll().find((dealer) => normalizeLoginId(dealer.id) === key) ??
    readAll().find(
      (dealer) => value.includes("@") && dealer.email.toLowerCase() === value.toLowerCase(),
    );
  if (local) return local;
  const found = await lookupDealerForSignIn(value);
  return found?.dealer ?? null;
}

/** The partner account registered against a mobile number, for password resets. */
export async function findDealerByMobile(mobile: string): Promise<Dealer | null> {
  const digits = normalizeMobile(mobile);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;

  const client = supabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from(DEALERS_TABLE)
    .select(PROFILE_COLUMNS)
    .eq("mobile", digits)
    .maybeSingle();
  if (error || !data) return null;
  return rowToDealer(data as unknown as DealerRow);
}

export async function verifyDealerSignIn(
  identityInput: string,
  password: string,
): Promise<DealerSignInResult> {
  const identity = identityInput.trim() || identityInput;
  const generic = "That partner ID and password do not match a dealer account." as const;

  // The table is authoritative: a dealer created in Master Admin on another
  // device must be able to sign in here even though this browser never saw them.
  const found = await lookupDealerForSignIn(identity);
  if (!found) return { ok: false, error: generic };
  if (found.lockedSeconds > 0) {
    return {
      ok: false,
      error: `Too many failed attempts. Try again in ${found.lockedSeconds}s.`,
    };
  }

  const dealer = found.dealer;
  const check = await checkDealerPassword(found, identity, password);
  if (check.lockedSeconds > 0) {
    return {
      ok: false,
      error: `Too many failed attempts. Locked for ${Math.ceil(check.lockedSeconds / 60)} minute(s).`,
    };
  }
  if (!check.valid) {
    const suffix =
      check.remaining > 0
        ? ` ${check.remaining} attempt${check.remaining === 1 ? "" : "s"} left.`
        : "";
    return { ok: false, error: `${generic}${suffix}` };
  }

  if (dealer.status === "Disabled") {
    return {
      ok: false,
      error: "This dealer account is disabled. Ask Motor Wallah staff to re-enable it.",
    };
  }
  if (dealer.status === "Pending") {
    return {
      ok: false,
      error: "This dealer account is still awaiting approval. Ask a super admin to approve it.",
    };
  }
  if (!isDealerCategory(dealer.category)) {
    return {
      ok: false,
      error:
        "This dealer has no vehicle category assigned, so the portal cannot open. Ask an admin to set one.",
    };
  }

  const lastLoginAt = new Date().toISOString();
  const client = supabaseClient();
  if (client) {
    const { error } = await client.rpc("dealer_touch_login", { p_id: dealer.id });
    if (error) {
      const { error: updateError } = await client
        .from(DEALERS_TABLE)
        .update({ last_login_at: lastLoginAt })
        .eq("id", dealer.id);
      void updateError;
    }
  }

  const signedIn: Dealer = { ...dealer, lastLoginAt };
  // Upsert, not patch: the browser may never have listed this dealer before.
  rememberDealer({ ...signedIn, credential: null });
  return { ok: true, dealer: signedIn };
}

/* --------------------------------------------------------- password resets */

/**
 * Self-service reset used by "Forgot password?" on the partner login page.
 *
 * The dealer is looked up by mobile number in `public.dealers`. The write still
 * needs a staff session: recovery is gated behind an OTP that SMS delivery does
 * not send yet, so until that exists the reset is completed by an administrator
 * from the control room.
 */
export async function resetDealerPasswordByMobile(
  mobile: string,
  password: string,
): Promise<DealerResult> {
  if (!cryptoAvailable()) {
    return {
      ok: false,
      error: "This browser cannot hash passwords, so the password was not changed.",
    };
  }
  const dealer = await findDealerByMobile(mobile);
  if (!dealer) {
    return { ok: false, error: "No partner account is registered against that mobile number." };
  }
  if (dealer.status === "Disabled") {
    return { ok: false, error: "This partner account is disabled. Ask Motor Wallah staff first." };
  }
  const weak = validatePasswordStrength(password);
  if (weak) return { ok: false, error: weak };

  const credential = await createPasswordCredential(password);
  const result = await updateRow(dealer.id, {
    password_hash: encodePasswordHash(credential),
    temporary_password: false,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: `${result.error} Ask an administrator to reset the password from the control room.`,
    };
  }
  const next: Dealer = { ...dealer, credential, temporaryPassword: false };
  patchLocal(dealer.id, { temporaryPassword: false });
  return { ok: true, dealer: next };
}

/**
 * Admin-issued temporary password (new value every call). The plaintext is
 * returned once so the admin can copy or share it; only the hash is stored.
 */
export async function rotateDealerPassword(id: string): Promise<DealerResult> {
  if (!cryptoAvailable()) {
    return { ok: false, error: "This browser cannot hash passwords, so nothing changed." };
  }
  const dealer = findDealer(id);
  if (!dealer) return { ok: false, error: "That partner account no longer exists." };

  const password = generateTemporaryPassword();
  const credential = await createPasswordCredential(password);
  const result = await updateRow(id, {
    password_hash: encodePasswordHash(credential),
    temporary_password: true,
  });
  if (!result.ok) return result;

  const next: Dealer = { ...dealer, temporaryPassword: true };
  patchLocal(id, { temporaryPassword: true });
  return { ok: true, dealer: next, password };
}

/** Change a partner password from the portal, after verifying the current one. */
export async function changeDealerPassword(
  id: string,
  currentPassword: string,
  password: string,
): Promise<DealerResult> {
  if (!cryptoAvailable()) {
    return {
      ok: false,
      error: "This browser cannot hash passwords, so the password was not changed.",
    };
  }
  const found = await lookupDealerForSignIn(id);
  if (!found) {
    return { ok: false, error: "That partner account no longer exists." };
  }
  const { dealer } = found;
  const check = await checkDealerPassword(found, id, currentPassword);
  if (!check.valid) return { ok: false, error: "Your current password is not correct." };

  const weak = validatePasswordStrength(password);
  if (weak) return { ok: false, error: weak };

  const credential = await createPasswordCredential(password);
  const result = await updateRow(dealer.id, {
    password_hash: encodePasswordHash(credential),
    temporary_password: false,
  });
  if (!result.ok) return result;

  const next: Dealer = { ...dealer, credential, temporaryPassword: false };
  patchLocal(dealer.id, { temporaryPassword: false });
  return { ok: true, dealer: next };
}

/** Re-exported so the portal can render the login ID without an extra import. */
export { dealerLoginId };
