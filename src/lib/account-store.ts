import { useSyncExternalStore } from "react";

import { replicaRead, replicaWrite } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";

/**
 * Customer accounts (Supabase-backed profiles, mock OTP).
 *
 * Profiles are persisted in Supabase `app_records` under the visitor's
 * anonymous session, so the account survives clearing the browser, while the
 * signed-in session itself stays on the device (`mw_customer_session`) — a
 * session is not something to replicate to other tabs' devices. Verification
 * is still a fixed demo OTP because no SMS provider is wired up; the UI says
 * so plainly instead of pretending a number was verified by SMS.
 *
 * There are no Buyer / Seller roles — every account is simply a customer.
 */
export type CustomerProfile = {
  /** 10-digit Indian mobile number — the login identifier. */
  mobile: string;
  name: string;
  email: string;
  city: string;
  createdAt: string;
  updatedAt: string;
};

const PROFILES_KEY = "mw_customer_profiles";
const SESSION_KEY = "mw_customer_session";
/** Shared customer rows the admin Customers tab reads (see supabase/schema.sql). */
const PROFILES_TABLE = "profiles";

/**
 * Verification codes.
 *
 * The code is generated, hashed and checked on the server (see
 * `src/lib/server/otp.ts`); this module only calls the API. No code is ever
 * held in the browser or shown on screen — if the SMS provider is not
 * configured the login says so instead of printing a stand-in code.
 */
export const OTP_LENGTH = 6;

const MOBILE_RE = /^[6-9]\d{9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

export type AuthSnapshot = {
  mobile: string | null;
  profile: CustomerProfile | null;
};

const SIGNED_OUT: AuthSnapshot = { mobile: null, profile: null };

type Profiles = Record<string, CustomerProfile>;

function readProfiles(): Profiles {
  const raw = replicaRead<unknown>(PROFILES_KEY, {});
  return raw && typeof raw === "object" ? (raw as Profiles) : {};
}

function writeProfiles(profiles: Profiles): boolean {
  return replicaWrite(PROFILES_KEY, profiles);
}

/**
 * Publish a profile to `public.profiles`, the copy staff read.
 *
 * `mw_customer_profiles` lives in `app_records`, which is owned per browser, so
 * a sign-in saved only there is invisible to the admin panel on every other
 * device — a Google customer could sign in and never appear under Customers.
 * This row is written on every mobile, Google and profile-edit sign-in, so the
 * Master Admin list always has the account.
 */
async function pushProfileToCloud(profile: CustomerProfile): Promise<void> {
  const client = supabaseClient();
  if (!client || typeof window === "undefined") return;
  try {
    // A visitor with no Supabase session yet cannot own a row; the cloud layer
    // signs one in anonymously, so wait for that before writing.
    const { startCloudSync } = await import("@/lib/cloud-store");
    await startCloudSync();
    const { data } = await client.auth.getSession();
    const owner = data.session?.user?.id;
    if (!owner) return;
    // A Google account starts without a mobile and gains one in My Profile:
    // drop the older row so the same person is not listed twice.
    await client.from(PROFILES_TABLE).delete().eq("owner_id", owner).neq("mobile", profile.mobile);
    await client.from(PROFILES_TABLE).upsert(
      {
        owner_id: owner,
        mobile: profile.mobile,
        name: profile.name,
        email: profile.email,
        city: profile.city,
        updated_at: profile.updatedAt,
      },
      { onConflict: "owner_id,mobile" },
    );
  } catch {
    /* the on-device copy is already saved — the next sign-in retries this */
  }
}

function readSessionMobile(): string | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SESSION_KEY) ?? "null");
    return raw && typeof raw === "object" && typeof raw.mobile === "string" ? raw.mobile : null;
  } catch {
    return null;
  }
}

function writeSession(mobile: string | null): boolean {
  try {
    if (mobile === null) window.localStorage.removeItem(SESSION_KEY);
    else
      window.localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ mobile, signedInAt: new Date().toISOString() }),
      );
    return true;
  } catch {
    return false;
  }
}

function computeSnapshot(): AuthSnapshot {
  const mobile = readSessionMobile();
  if (!mobile) return SIGNED_OUT;
  const profile = readProfiles()[mobile] ?? null;
  return profile ? { mobile, profile } : SIGNED_OUT;
}

const listeners = new Set<() => void>();
let snapshot: AuthSnapshot = SIGNED_OUT;

if (typeof window !== "undefined") snapshot = computeSnapshot();

function emit() {
  snapshot = computeSnapshot();
  listeners.forEach((listener) => listener());
}

const subscribeAuth = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === SESSION_KEY || event.key === PROFILES_KEY) emit();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

const getSnapshot = () => snapshot;

/** Server + hydration snapshot: always signed out, so SSR HTML never leaks. */
const getServerSnapshot = () => SIGNED_OUT;

const noopSubscribe = () => () => {};

/**
 * Signed-in customer for the current device. `ready` is false during SSR and
 * the hydration pass, which lets the dashboard show a skeleton instead of
 * redirecting before the stored session has been read.
 */
export function useCustomerSession() {
  const state = useSyncExternalStore(subscribeAuth, getSnapshot, getServerSnapshot);
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  return {
    ready,
    mobile: state.mobile,
    customer: state.profile,
    signedIn: Boolean(state.mobile && state.profile),
  };
}

export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export function validateMobile(
  raw: string,
): { ok: true; mobile: string } | { ok: false; error: string } {
  const mobile = normalizeMobile(raw);
  if (!mobile) return { ok: false, error: "Enter your 10-digit mobile number." };
  if (!MOBILE_RE.test(mobile)) {
    return { ok: false, error: "Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9." };
  }
  return { ok: true, mobile };
}

export const maskMobile = (mobile: string) =>
  mobile.length === 10 ? `+91 ${mobile.slice(0, 2)}••••${mobile.slice(-3)}` : `+91 ${mobile}`;

export function profileFor(mobile: string): CustomerProfile | null {
  return readProfiles()[mobile] ?? null;
}

/**
 * Synchronous signed-in profile read.
 *
 * Used by action gates ("sign in before you make an offer") and by forms that
 * prefill the name and mobile of a signed-in customer.
 */
export function currentCustomer(): CustomerProfile | null {
  return computeSnapshot().profile;
}

/**
 * Validates the number and asks the server to text a code. The result carries
 * the server's message, including "OTP service not configured" when the SMS
 * provider keys are absent.
 */
export async function sendOtp(
  raw: string,
  captchaToken?: string,
): Promise<{ ok: true; mobile: string; message: string } | { ok: false; error: string }> {
  const result = validateMobile(raw);
  if (!result.ok) return result;
  const { requestLoginOtp } = await import("@/lib/otp-client");
  const sent = await requestLoginOtp(result.mobile, captchaToken);
  if (!sent.ok) return { ok: false, error: sent.error };
  return { ok: true, mobile: result.mobile, message: sent.message };
}

/** Checks the code against the server-side hash (5 tries, 5-minute expiry). */
export async function verifyOtp(
  mobile: string,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const value = code.replace(/\D/g, "");
  if (value.length !== OTP_LENGTH) {
    return { ok: false, error: `Enter the ${OTP_LENGTH}-digit code.` };
  }
  const { confirmLoginOtp } = await import("@/lib/otp-client");
  return confirmLoginOtp(mobile, value);
}

export function signIn(mobile: string): { ok: boolean; error?: string } {
  const validated = validateMobile(mobile);
  if (!validated.ok) return { ok: false, error: validated.error };
  if (!writeSession(validated.mobile)) {
    return {
      ok: false,
      error:
        "This browser blocked local storage, so you could not be signed in. Please allow storage and retry.",
    };
  }
  emit();
  // Keep the shared row in step for accounts created before the sync existed.
  const profile = profileFor(validated.mobile);
  if (profile) void pushProfileToCloud(profile);
  return { ok: true };
}

/**
 * Bridge a Google (Supabase OAuth) identity into the customer profile.
 *
 * The dashboard is keyed by a local profile, so after the OAuth redirect we
 * upsert one from the verified email and start the local session. Google does
 * not supply a mobile number; the profile starts without one and the customer
 * can add it under My Profile.
 */
export function signInWithOAuthProfile(input: {
  email: string;
  name?: string | null | undefined;
}): {
  ok: boolean;
  error?: string;
  profile?: CustomerProfile;
} {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: "Google did not return a usable email address." };
  }

  const name =
    input.name?.trim().replace(/\s+/g, " ") ||
    email.split("@")[0]?.replace(/[._-]+/g, " ") ||
    "Customer";
  const profiles = readProfiles();
  const existing = Object.entries(profiles).find(
    ([, profile]) => profile.email.toLowerCase() === email,
  );
  const key = existing?.[0] ?? `oauth:${email}`;
  const now = new Date().toISOString();
  const profile: CustomerProfile = {
    mobile: existing?.[1].mobile ?? "",
    name,
    email,
    city: existing?.[1].city ?? "Indore",
    createdAt: existing?.[1].createdAt ?? now,
    updatedAt: now,
  };

  profiles[key] = profile;
  if (!writeProfiles(profiles) || !writeSession(key)) {
    return {
      ok: false,
      error:
        "This browser blocked local storage, so you could not be signed in. Please allow storage and retry.",
    };
  }
  emit();
  void pushProfileToCloud(profile);
  return { ok: true, profile };
}

export function signOut() {
  writeSession(null);
  // Drop the Google session too, otherwise the login page would immediately
  // sign the same person back in from the stored Supabase session.
  void supabaseClient()?.auth.signOut();
  emit();
}

/** Removes the current device profile and its shared row, then signs out. */
export function deleteAccount() {
  const mobile = readSessionMobile();
  if (mobile) {
    const profiles = readProfiles();
    const profile = profiles[mobile];
    delete profiles[mobile];
    writeProfiles(profiles);
    const client = supabaseClient();
    if (profile && client && typeof window !== "undefined") {
      void (async () => {
        try {
          const { startCloudSync } = await import("@/lib/cloud-store");
          await startCloudSync();
          const { data } = await client.auth.getSession();
          const owner = data.session?.user?.id;
          if (owner && profile.mobile) {
            await client
              .from(PROFILES_TABLE)
              .delete()
              .eq("owner_id", owner)
              .eq("mobile", profile.mobile);
          }
        } catch {
          /* local profile is already removed */
        }
      })();
    }
  }
  signOut();
}

export function createAccount(input: {
  mobile: string;
  name: string;
  email: string;
  city: string;
}): { ok: true; profile: CustomerProfile } | { ok: false; error: string } {
  const mobile = validateMobile(input.mobile);
  if (!mobile.ok) return { ok: false, error: mobile.error };

  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, error: "Please enter your full name." };

  const email = input.email.trim();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Enter a valid email address." };

  const city = input.city.trim();
  if (city.length < 2) return { ok: false, error: "Please enter your city." };

  const now = new Date().toISOString();
  const profiles = readProfiles();
  const existing = profiles[mobile.mobile];
  const profile: CustomerProfile = {
    mobile: mobile.mobile,
    name,
    email,
    city,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  profiles[mobile.mobile] = profile;
  if (!writeProfiles(profiles)) {
    return {
      ok: false,
      error:
        "This browser blocked local storage, so your profile could not be saved. Please allow storage and retry.",
    };
  }
  writeSession(mobile.mobile);
  emit();
  void pushProfileToCloud(profile);
  return { ok: true, profile };
}

/**
 * Re-publish the signed-in customer's profile once per page load.
 *
 * Covers accounts created before the shared `profiles` row existed — including
 * the Google customer whose profile never reached the admin panel: opening any
 * page is enough to write the row, with no need to sign in again.
 */
export async function syncCurrentProfile(): Promise<void> {
  const mobile = readSessionMobile();
  if (!mobile) return;
  const profile = readProfiles()[mobile];
  if (profile) await pushProfileToCloud(profile);
}

/**
 * Profile edit.
 *
 * Mobile OTP accounts are keyed by their mobile number; a Google account is
 * keyed by `oauth:<email>` until the customer adds a mobile. Resolve either key
 * (falling back to the email), then migrate the record to the mobile key once
 * one is supplied. A Supabase-authenticated Google user therefore never sees
 * "account not found" — the profile is created if it is somehow absent.
 */
export function updateProfile(input: {
  currentMobile: string;
  currentEmail?: string;
  name: string;
  email: string;
  city: string;
  mobile: string;
}): { ok: true; profile: CustomerProfile } | { ok: false; error: string } {
  const mobile = validateMobile(input.mobile);
  if (!mobile.ok) return { ok: false, error: mobile.error };

  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, error: "Please enter your full name." };

  const email = input.email.trim();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Enter a valid email address." };

  const city = input.city.trim();
  if (city.length < 2) return { ok: false, error: "Please enter your city." };

  const profiles = readProfiles();
  const lookupEmail = (input.currentEmail ?? email).trim().toLowerCase();
  const directKey = input.currentMobile;
  const currentEntry =
    (directKey ? Object.entries(profiles).find(([key]) => key === directKey) : undefined) ??
    Object.entries(profiles).find(
      ([key, profile]) =>
        key === `oauth:${lookupEmail}` || profile.email.toLowerCase() === lookupEmail,
    );
  const currentKey = currentEntry?.[0] ?? null;
  const current = currentEntry?.[1] ?? null;

  const occupant = profiles[mobile.mobile];
  if (occupant && currentKey !== mobile.mobile) {
    return {
      ok: false,
      error: "That mobile number is already linked to another account on this device.",
    };
  }

  const now = new Date().toISOString();
  const profile: CustomerProfile = {
    mobile: mobile.mobile,
    name,
    email,
    city,
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
  };

  if (currentKey && currentKey !== mobile.mobile) delete profiles[currentKey];
  profiles[mobile.mobile] = profile;

  if (!writeProfiles(profiles)) {
    return {
      ok: false,
      error: "This browser blocked local storage, so your changes could not be saved.",
    };
  }
  // Always point the device session at the mobile key so refreshes keep working.
  writeSession(mobile.mobile);
  emit();
  void pushProfileToCloud(profile);
  return { ok: true, profile };
}
