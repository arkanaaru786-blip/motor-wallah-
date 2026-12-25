/**
 * Motor Wallah Stories — customer photos and videos of their vehicles and parts.
 *
 * Every upload starts as `pending`. Only `approved` stories are shown on the
 * public /stories page; the Master Control Room has a moderation tab
 * (/master-admin/stories) that approves or rejects them.
 *
 * Storage: the Supabase-backed `app_records` collection `mw_stories_v1`, plus a
 * best-effort row in public.stories (supabase/stories.sql). A photo is kept as a
 * data URL only when it is small enough (1.5 MB); a larger file is recorded by
 * name, type and size so the record still exists without bloating the store.
 */
import { replicaCache, replicaRead, replicaWrite, startCloudSync } from "@/lib/cloud-store";
import { describeSupabaseError, supabaseClient } from "@/lib/supabase";
import { staffClient } from "@/lib/staff-auth";

export const STORIES_MEDIA_BUCKET = "stories-media";

const KEY = "mw_stories_v1";
const TABLE = "stories";

export const STORIES_KEY = KEY;

export type StoryStatus = "pending" | "approved" | "rejected";
export type StoryMediaKind = "photo" | "video";

export type StoryMedia = {
  kind: StoryMediaKind;
  name: string;
  type: string;
  size: number;
  /** Data URL for a small photo; empty for a video or a large file. */
  url: string;
};

export type Story = {
  id: string;
  name: string;
  mobile: string;
  caption: string;
  media: StoryMedia;
  status: StoryStatus;
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string;
};

/** Limits shown to the customer before they pick a file. */
export const STORY_RULES = {
  photoMaxBytes: 10 * 1024 * 1024,
  videoMaxBytes: 25 * 1024 * 1024,
  /** Above this a photo is recorded but not shown as a thumbnail. */
  keepUrlBelowBytes: 1.5 * 1024 * 1024,
  photoTypes: ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"],
  videoTypes: ["video/mp4", "video/webm", "video/quicktime"],
} as const;

const PHOTO_EXT = ["jpg", "jpeg", "png", "webp", "avif", "gif"];
const VIDEO_EXT = ["mp4", "webm", "mov"];

const extension = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** Words a file name must not contain. Checked before the file leaves the device. */
const BANNED_WORDS = [
  "porn",
  "porno",
  "xxx",
  "xxnx",
  "nude",
  "nudity",
  "naked",
  "sex",
  "sexy",
  "erotic",
  "hentai",
  "milf",
  "nsfw",
  "boobs",
  "lingerie",
  "fetish",
];

/** Shown in a red popup when a file fails the check. */
export const STORY_BLOCK_MESSAGE =
  "⚠️ Upload Blocked: Inappropriate content or file type is not allowed.";

/**
 * Quick check of one file before upload: allowed type, size limit and a banned
 * word in the name. Nothing is saved when the check fails.
 */
export function checkStoryFile(file: File): { ok: true; kind: StoryMediaKind } | { ok: false } {
  const type = (file.type || "").toLowerCase();
  const ext = extension(file.name);
  const isPhoto = STORY_RULES.photoTypes.includes(type as never) || PHOTO_EXT.includes(ext);
  const isVideo = STORY_RULES.videoTypes.includes(type as never) || VIDEO_EXT.includes(ext);
  if (!isPhoto && !isVideo) return { ok: false };

  const words = file.name.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (BANNED_WORDS.some((word) => words.includes(word))) return { ok: false };

  if (isPhoto && file.size > STORY_RULES.photoMaxBytes) return { ok: false };
  if (isVideo && file.size > STORY_RULES.videoMaxBytes) return { ok: false };

  return { ok: true, kind: isPhoto ? "photo" : "video" };
}

/**
 * Optional AI moderation hook.
 *
 * Set VITE_STORY_MODERATION_URL to an endpoint that accepts the file as
 * multipart/form-data and answers { ok: true } or { safe: true } for clean media.
 * Nothing is sent while the variable is empty, so the app works without it.
 */
async function aiStoryCheck(file: File): Promise<{ ok: boolean } | null> {
  const endpoint = (import.meta.env["VITE_STORY_MODERATION_URL"] as string | undefined)?.trim();
  if (!endpoint) return null;
  try {
    const body = new FormData();
    body.append("media", file, file.name);
    const response = await fetch(endpoint, { method: "POST", body });
    if (!response.ok) return null;
    const data = (await response.json()) as { ok?: unknown; safe?: unknown };
    if (typeof data.ok === "boolean") return { ok: data.ok };
    if (typeof data.safe === "boolean") return { ok: data.safe };
    return null;
  } catch {
    /* an unreachable check must not block a valid upload */
    return null;
  }
}

export type StoryValidation = { ok: true; media: StoryMedia } | { ok: false; error: string };

/** Check one chosen file and turn it into a story media record. */
export async function toStoryMedia(file: File, url = ""): Promise<StoryValidation> {
  const type = (file.type || "").toLowerCase();
  const ext = extension(file.name);
  const isPhoto = STORY_RULES.photoTypes.includes(type as never) || PHOTO_EXT.includes(ext);
  const isVideo = STORY_RULES.videoTypes.includes(type as never) || VIDEO_EXT.includes(ext);

  if (!isPhoto && !isVideo) {
    return { ok: false, error: "Choose a photo (JPG, PNG, WebP) or a video (MP4, WebM)." };
  }
  if (isPhoto && file.size > STORY_RULES.photoMaxBytes) {
    return { ok: false, error: "This photo is larger than 10 MB. Please choose a smaller file." };
  }
  if (isVideo && file.size > STORY_RULES.videoMaxBytes) {
    return { ok: false, error: "This video is larger than 25 MB. Please choose a shorter clip." };
  }

  return {
    ok: true,
    media: {
      kind: isPhoto ? "photo" : "video",
      name: file.name,
      type: file.type || (isPhoto ? "image/jpeg" : "video/mp4"),
      size: file.size,
      url,
    },
  };
}

/** Upload a story file to Supabase Storage and return its public URL. */
export async function uploadStoryMedia(
  file: File,
): Promise<{ url?: string; error?: string }> {
  const client = supabaseClient();
  if (!client) return { error: "The database is not configured for this build." };

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const safeExt = /^[a-z0-9]{2,5}$/.test(ext) ? ext : file.type.startsWith("video/") ? "mp4" : "jpg";
  const path = `story-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
  const contentType =
    file.type || (["mp4", "webm", "mov"].includes(safeExt) ? "video/mp4" : "image/jpeg");
  const { error } = await client.storage.from(STORIES_MEDIA_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType,
  });
  if (error) {
    return {
      error: /bucket/i.test(error.message)
        ? "The stories media bucket does not exist yet — run supabase/stories.sql."
        : error.message,
    };
  }
  const { data } = client.storage.from(STORIES_MEDIA_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl };
}

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });

type StoryRow = {
  id?: unknown;
  name?: unknown;
  mobile?: unknown;
  caption?: unknown;
  media_kind?: unknown;
  media_name?: unknown;
  media_type?: unknown;
  media_size?: unknown;
  media_url?: unknown;
  status?: unknown;
  review_note?: unknown;
  created_at?: unknown;
  reviewed_at?: unknown;
};

const rowToStory = (row: StoryRow): Story | null => {
  if (typeof row.id !== "string") return null;
  const status: StoryStatus =
    row.status === "approved" || row.status === "rejected" ? row.status : "pending";
  return {
    id: row.id,
    name: typeof row.name === "string" ? row.name : "",
    mobile: typeof row.mobile === "string" ? row.mobile : "",
    caption: typeof row.caption === "string" ? row.caption : "",
    media: {
      kind: row.media_kind === "video" ? "video" : "photo",
      name: typeof row.media_name === "string" ? row.media_name : "",
      type: typeof row.media_type === "string" ? row.media_type : "image/jpeg",
      size: typeof row.media_size === "number" ? row.media_size : Number(row.media_size ?? 0),
      url: typeof row.media_url === "string" ? row.media_url : "",
    },
    status,
    createdAt: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
    reviewedAt: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    reviewNote: typeof row.review_note === "string" ? row.review_note : "",
  };
};

/**
 * Pull stories from the shared `stories` table into the local cache.
 *
 * A staff session sees every story (the moderation queue). Everyone else sees
 * approved stories, plus this browser's own pending rows still in the cache.
 * Returns the merged list, newest first.
 */
export async function loadStories(): Promise<Story[]> {
  const cached = listStories();
  let rows: StoryRow[] = [];
  let staffRead = false;

  const staff = staffClient();
  if (staff) {
    try {
      const { data: sessionData } = await staff.auth.getSession();
      if (sessionData.session) {
        const { data, error } = await staff
          .from(TABLE)
          .select("id,name,mobile,caption,media_kind,media_name,media_type,media_size,media_url,status,review_note,created_at,reviewed_at")
          .order("created_at", { ascending: false })
          .limit(500);
        if (!error && Array.isArray(data)) {
          rows = data as StoryRow[];
          staffRead = true;
        } else if (error) {
          console.warn("[stories] staff read failed:", describeSupabaseError(error));
        }
      }
    } catch {
      /* fall through to the public read below */
    }
  }

  if (!staffRead) {
    const client = supabaseClient();
    if (client) {
      const { data, error } = await client
        .from(TABLE)
        .select("id,name,mobile,caption,media_kind,media_name,media_type,media_size,media_url,status,review_note,created_at,reviewed_at")
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.warn("[stories] public read failed:", describeSupabaseError(error));
      } else if (Array.isArray(data)) {
        rows = data as StoryRow[];
      }
    }
  }

  const byId = new Map<string, Story>();
  for (const story of cached) byId.set(story.id, story);
  for (const row of rows) {
    const story = rowToStory(row);
    if (story) byId.set(story.id, story);
  }
  const merged = [...byId.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 500);
  replicaCache(KEY, merged);
  return merged;
}

export function listStories(): Story[] {
  const raw = replicaRead<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return (raw as Story[])
    .filter((story) => story && typeof story.id === "string")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const approvedStories = (): Story[] =>
  listStories().filter((story) => story.status === "approved");

export const pendingStories = (): Story[] =>
  listStories().filter((story) => story.status === "pending");

const writeStories = (stories: Story[]): boolean =>
  replicaCache(KEY, stories.slice(0, 200));

/** Insert the story row into the shared `stories` table. Errors are logged. */
async function insertStoryRow(story: Story): Promise<void> {
  const client = supabaseClient();
  if (!client || typeof window === "undefined") return;
  try {
    // The insert policy needs a real Supabase session (auth.uid() is not null).
    await startCloudSync();
    const { error } = await client.from(TABLE).insert({
      id: story.id,
      name: story.name || null,
      mobile: story.mobile || null,
      caption: story.caption || null,
      media_kind: story.media.kind,
      media_name: story.media.name,
      media_type: story.media.type,
      media_size: story.media.size,
      media_url: story.media.url || null,
      status: story.status,
      review_note: story.reviewNote || null,
      created_at: story.createdAt,
      reviewed_at: story.reviewedAt,
    });
    if (error) {
      console.error("[stories] insert into public.stories failed:", describeSupabaseError(error));
    }
  } catch (error) {
    console.error("[stories] insert into public.stories threw:", error);
  }
}

export type StoryResult = { ok: true; story: Story } | { ok: false; error: string };

const makeId = (): string =>
  `MW-STORY-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, "0")}`;

export function saveStory(input: {
  name: string;
  mobile: string;
  caption: string;
  media: StoryMedia;
}): StoryResult {
  const name = input.name.trim().slice(0, 60);
  const mobile = input.mobile.replace(/\D/g, "").slice(-10);
  if (name.length < 2) return { ok: false, error: "Add your name so the team can contact you." };
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return { ok: false, error: "Enter a valid 10-digit Indian mobile number." };
  }
  if (!input.media) return { ok: false, error: "Choose a photo or a video." };

  const story: Story = {
    id: makeId(),
    name,
    mobile,
    caption: input.caption.trim().slice(0, 160),
    media: input.media,
    status: "pending",
    createdAt: new Date().toISOString(),
    reviewedAt: null,
    reviewNote: "",
  };

  if (!writeStories([story, ...listStories()])) {
    return { ok: false, error: "This browser blocked storage, so the story was not saved." };
  }
  void insertStoryRow(story);
  return { ok: true, story };
}

/**
 * Publish a story at once. One-click uploads go live after the file check, so
 * the story appears in the rail straight away. Name and mobile are optional:
 * a visitor who is not signed in shows as "Motor Wallah fan".
 */
export function publishStory(input: {
  media: StoryMedia;
  name?: string;
  mobile?: string;
  caption?: string;
}): StoryResult {
  const name = (input.name ?? "").trim().slice(0, 60) || "Motor Wallah fan";
  const mobile = (input.mobile ?? "").replace(/\D/g, "").slice(-10);
  const story: Story = {
    id: makeId(),
    name,
    mobile,
    caption: (input.caption ?? "").trim().slice(0, 160),
    media: input.media,
    status: "approved",
    createdAt: new Date().toISOString(),
    reviewedAt: new Date().toISOString(),
    reviewNote: "Published after the upload check.",
  };
  if (!writeStories([story, ...listStories()])) {
    return { ok: false, error: "This browser blocked storage, so the story was not saved." };
  }
  void insertStoryRow(story);
  return { ok: true, story };
}

export type InstantStoryResult =
  | { ok: true; story: Story }
  | { ok: false; blocked: boolean; error: string };

/**
 * One file in, one live story out. The check runs first; a blocked file is
 * never uploaded and never saved.
 */
export async function instantStoryUpload(
  file: File,
  who: { name?: string; mobile?: string } = {},
): Promise<InstantStoryResult> {
  if (!checkStoryFile(file).ok) {
    return { ok: false, blocked: true, error: STORY_BLOCK_MESSAGE };
  }
  const flagged = await aiStoryCheck(file);
  if (flagged && !flagged.ok) {
    return { ok: false, blocked: true, error: STORY_BLOCK_MESSAGE };
  }

  const checked = await toStoryMedia(file);
  if (!checked.ok) return { ok: false, blocked: true, error: STORY_BLOCK_MESSAGE };

  let url = "";
  const uploaded = await uploadStoryMedia(file);
  if (uploaded.url) {
    url = uploaded.url;
  } else if (checked.media.kind === "photo" && file.size <= STORY_RULES.keepUrlBelowBytes) {
    // The media bucket is not set up yet: keep the small photo on the device so
    // the story still shows in the rail.
    try {
      url = await readFileAsDataUrl(file);
    } catch {
      url = "";
    }
  }
  if (!url) {
    return {
      ok: false,
      blocked: false,
      error: uploaded.error ?? "The file could not be uploaded. Please try another one.",
    };
  }

  const saved = publishStory({
    name: who.name ?? "",
    mobile: who.mobile ?? "",
    media: { ...checked.media, url },
  });
  return saved.ok
    ? { ok: true, story: saved.story }
    : { ok: false, blocked: false, error: saved.error };
}

/** Delete the row from the shared table (staff session is required by RLS). */
async function deleteStoryRow(id: string): Promise<void> {
  const client = staffClient() ?? supabaseClient();
  if (!client || typeof window === "undefined") return;
  try {
    const { error } = await client.from(TABLE).delete().eq("id", id);
    if (error) console.error("[stories] delete failed:", describeSupabaseError(error));
  } catch (error) {
    console.error("[stories] delete threw:", error);
  }
}

/** Update moderation status in the shared table (staff session required by RLS). */
async function updateStoryRow(
  id: string,
  status: Exclude<StoryStatus, "pending">,
  note: string,
): Promise<void> {
  const client = staffClient() ?? supabaseClient();
  if (!client || typeof window === "undefined") return;
  try {
    const { error } = await client
      .from(TABLE)
      .update({
        status,
        review_note: note.trim().slice(0, 120),
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) console.error("[stories] review update failed:", describeSupabaseError(error));
  } catch (error) {
    console.error("[stories] review update threw:", error);
  }
}

/**
 * Admin action: remove a story from the platform at once. It leaves the rail
 * and the moderation list on the next render, and the row is deleted too.
 */
export function deleteStory(id: string): { ok: boolean; error?: string } {
  const stories = listStories();
  if (!stories.some((story) => story.id === id)) {
    return { ok: false, error: "Story not found on this device." };
  }
  if (!writeStories(stories.filter((story) => story.id !== id))) {
    return { ok: false, error: "This browser blocked storage." };
  }
  void deleteStoryRow(id);
  return { ok: true };
}

/** Admin action: approve or reject one story. */
export function reviewStory(
  id: string,
  status: Exclude<StoryStatus, "pending">,
  note = "",
): { ok: boolean; error?: string } {
  const stories = listStories();
  const found = stories.find((story) => story.id === id);
  if (!found) return { ok: false, error: "Story not found on this device." };
  const next = stories.map((story) =>
    story.id === id
      ? {
          ...story,
          status,
          reviewNote: note.trim().slice(0, 120),
          reviewedAt: new Date().toISOString(),
        }
      : story,
  );
  if (!writeStories(next)) return { ok: false, error: "This browser blocked storage." };
  void updateStoryRow(id, status, note);
  return { ok: true };
}

/** Test helpers and the admin counters. */
export const storyCounts = () => {
  const all = listStories();
  return {
    total: all.length,
    pending: all.filter((story) => story.status === "pending").length,
    approved: all.filter((story) => story.status === "approved").length,
    rejected: all.filter((story) => story.status === "rejected").length,
  };
};
