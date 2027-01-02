import { useEffect, useState } from "react";
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import { staffAccessToken, staffClient } from "@/lib/staff-auth";
import { getPartCategory } from "@/lib/parts-store";

/**
 * Shop-listed auto parts — the products the control room publishes for the
 * auto parts and second-hand auto parts shops.
 *
 * One row per part in the `parts` table (see supabase/parts.sql): photo, name,
 * brand, price, category and condition. The public parts store reads the rows,
 * the Customers-style control-room screen writes them.
 *
 * Reads use the visitor session because the table is world-readable; writes and
 * photo uploads go through the staff session, because the database enforces
 * `is_staff()` on every insert, update and delete. When the table has not been
 * created yet the storefront simply falls back to its bundled catalogue and the
 * admin screen says which SQL file to run.
 */

export type PartCondition = "New" | "Used";

export type ShopPart = {
  id: string;
  name: string;
  brand: string;
  /** A PART_CATEGORY_LIST id, e.g. "brakes". */
  category: string;
  condition: PartCondition;
  price: number;
  /** Struck-through list price, when the shop quoted one. */
  mrp: number | null;
  photoUrl: string;
  shopName: string;
  /** Optional fitment note, e.g. "Hyundai i20 (2015-2019)". */
  fits: string;
  isActive: boolean;
  createdAt: string;
};

export const PART_PHOTO_BUCKET = "parts";
export const MAX_PART_PHOTO_BYTES = 3 * 1024 * 1024;
export const PART_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const PARTS_SETUP_HINT =
  "The parts table is not in this database yet. Run supabase/parts.sql in the Supabase SQL editor, then reload this page. The public store keeps showing its built-in catalogue until then.";

export type PartsStatus = "idle" | "loading" | "ready" | "missing" | "error";

type Snapshot = { parts: ShopPart[]; status: PartsStatus; error: string | null };

let snapshot: Snapshot = { parts: [], status: "idle", error: null };
let inflight: Promise<Snapshot> | null = null;
const listeners = new Set<(next: Snapshot) => void>();

function emit(next: Snapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener(next));
}

export const partsSnapshot = (): Snapshot => snapshot;

export function subscribeToParts(listener: (next: Snapshot) => void) {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

/** PostgREST reports a table that was never created this way. */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /does not exist|could not find the table|schema cache/i.test(error.message ?? "");
}

type Row = {
  id: string;
  name: string | null;
  brand: string | null;
  category: string | null;
  condition: string | null;
  price: number | null;
  mrp: number | null;
  photo_url: string | null;
  shop_name: string | null;
  fits: string | null;
  is_active: boolean | null;
  created_at: string | null;
};

const COLUMNS =
  "id, name, brand, category, condition, price, mrp, photo_url, shop_name, fits, is_active, created_at";

const rowToPart = (row: Row): ShopPart => ({
  id: row.id,
  name: row.name ?? "",
  brand: row.brand ?? "",
  category: row.category ?? "",
  condition: row.condition === "Used" ? "Used" : "New",
  price: Number(row.price ?? 0),
  mrp: row.mrp === null || row.mrp === undefined ? null : Number(row.mrp),
  photoUrl: row.photo_url ?? "",
  shopName: row.shop_name ?? "",
  fits: row.fits ?? "",
  isActive: row.is_active !== false,
  createdAt: row.created_at ?? "",
});

/** Read every listed part. Safe to call often: concurrent calls share one request. */
export function loadShopParts(): Promise<Snapshot> {
  if (inflight) return inflight;

  inflight = (async (): Promise<Snapshot> => {
    const client = supabaseClient();
    if (!client) {
      const next: Snapshot = { parts: [], status: "idle", error: null };
      emit(next);
      return next;
    }

    emit({ ...snapshot, status: snapshot.parts.length ? snapshot.status : "loading" });

    let rows: Row[] = [];
    let error: { code?: string; message?: string } | null = null;
    try {
      const result = await client
        .from("parts")
        .select(COLUMNS)
        .order("created_at", { ascending: false });
      rows = (result.data ?? []) as unknown as Row[];
      error = result.error;
    } catch (thrown) {
      error = { message: thrown instanceof Error ? thrown.message : String(thrown) };
    }

    if (error) {
      const next: Snapshot = isMissingTable(error)
        ? { parts: [], status: "missing", error: PARTS_SETUP_HINT }
        : { parts: snapshot.parts, status: "error", error: describeSupabaseError(error) };
      emit(next);
      return next;
    }

    const next: Snapshot = { parts: rows.map(rowToPart), status: "ready", error: null };
    emit(next);
    return next;
  })();

  void inflight.finally(() => {
    inflight = null;
  });
  return inflight;
}

export function useShopParts(): Snapshot {
  const [state, setState] = useState<Snapshot>(partsSnapshot);
  useEffect(() => {
    const unsubscribe = subscribeToParts(setState);
    void loadShopParts();
    return unsubscribe;
  }, []);
  return state;
}

/** Human reason a photo cannot be uploaded, or null when it can. */
export function partPhotoProblem(file: File): string | null {
  if (!PART_PHOTO_TYPES.includes(file.type)) {
    return "Use a JPG, PNG or WebP photo.";
  }
  if (file.size > MAX_PART_PHOTO_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `That photo is ${mb} MB. The limit is 3 MB — compress it and try again.`;
  }
  return null;
}

const extensionOf = (file: File) => {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
};

/** Upload one product photo to the public `parts` bucket. Staff only. */
export async function uploadPartPhoto(
  file: File,
): Promise<{ ok: boolean; url?: string; error?: string }> {
  const problem = partPhotoProblem(file);
  if (problem) return { ok: false, error: problem };
  const { uploadBytesProblem } = await import("@/lib/upload-check");
  const unsafe = await uploadBytesProblem(file);
  if (unsafe) return { ok: false, error: unsafe };

  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  const token = await staffAccessToken();
  if (!token) {
    return {
      ok: false,
      error: "No staff session is stored in this browser. Sign in again, then upload.",
    };
  }

  const path = `part-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionOf(file)}`;
  const { error } = await client.storage.from(PART_PHOTO_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type,
    headers: { Authorization: `Bearer ${token}` },
  });

  if (error) {
    const message = /bucket/i.test(error.message)
      ? "The parts storage bucket does not exist yet. Run supabase/parts.sql, then try again."
      : /row-level security|unauthorized|jwt|permission/i.test(error.message)
        ? `${error.message} — the request reached Supabase but was refused. Check that your user id (not just the email) is in public.staff, then sign out and sign in again.`
        : `${error.message} — sign in with a staff account, then upload again.`;
    return { ok: false, error: message };
  }

  const { data } = client.storage.from(PART_PHOTO_BUCKET).getPublicUrl(path);
  return { ok: true, url: data.publicUrl };
}

export type NewPartInput = {
  name: string;
  brand: string;
  category: string;
  condition: PartCondition;
  price: number;
  mrp?: number | null;
  photoUrl?: string;
  shopName?: string;
  fits?: string;
};

/** Publish one part. Staff session required — the database enforces it. */
export async function addShopPart(
  input: NewPartInput,
): Promise<{ ok: boolean; error?: string; part?: ShopPart }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  const row = {
    name: input.name.trim().slice(0, 120),
    brand: (input.brand ?? "").trim().slice(0, 80),
    category: input.category,
    condition: input.condition,
    price: Math.round(input.price),
    mrp: input.mrp && input.mrp > 0 ? Math.round(input.mrp) : null,
    photo_url: (input.photoUrl ?? "").trim(),
    shop_name: (input.shopName ?? "").trim().slice(0, 120),
    fits: (input.fits ?? "").trim().slice(0, 160),
    is_active: true,
  };

  const { data, error } = await client.from("parts").insert(row).select(COLUMNS).maybeSingle();

  if (error) {
    return {
      ok: false,
      error: isMissingTable(error)
        ? PARTS_SETUP_HINT
        : `${describeSupabaseError(error)} — sign in with a staff account, then add the part again.`,
    };
  }

  const part = data ? rowToPart(data as Row) : undefined;
  if (part) {
    emit({
      parts: [part, ...snapshot.parts.filter((entry) => entry.id !== part.id)],
      status: "ready",
      error: null,
    });
  } else {
    void loadShopParts();
  }
  return part ? { ok: true, part } : { ok: true };
}

/** Show or hide one part on the storefront. */
export async function setShopPartActive(
  id: string,
  isActive: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  const { error } = await client.from("parts").update({ is_active: isActive }).eq("id", id);
  if (error) {
    return {
      ok: false,
      error: `${describeSupabaseError(error)} — sign in with a staff account, then try again.`,
    };
  }

  emit({
    ...snapshot,
    parts: snapshot.parts.map((part) => (part.id === id ? { ...part, isActive } : part)),
  });
  return { ok: true };
}

/** Remove one part from the storefront for good. */
export async function deleteShopPart(id: string): Promise<{ ok: boolean; error?: string }> {
  const client = staffClient();
  if (!client) return { ok: false, error: "The database is not configured for this build." };

  const { error } = await client.from("parts").delete().eq("id", id);
  if (error) {
    return {
      ok: false,
      error: `${describeSupabaseError(error)} — sign in with a staff account, then try again.`,
    };
  }

  emit({ ...snapshot, parts: snapshot.parts.filter((part) => part.id !== id) });
  return { ok: true };
}

/** Display name for a part's category, falling back to the raw id. */
export const partCategoryLabel = (id: string): string => getPartCategory(id)?.label ?? id;

/** Parts a shopper should see for one category + condition filter. */
export function visibleShopParts(
  parts: ShopPart[],
  categoryId: string | undefined,
  condition: "all" | PartCondition,
): ShopPart[] {
  if (!categoryId) return [];
  return parts
    .filter((part) => part.isActive && part.category === categoryId)
    .filter((part) => condition === "all" || part.condition === condition)
    .sort((a, b) => a.price - b.price);
}
