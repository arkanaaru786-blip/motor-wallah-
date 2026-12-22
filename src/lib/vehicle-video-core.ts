/**
 * Vehicle walkaround videos — shared, dependency-free helpers.
 *
 * Used by the browser (upload, display) and by the server route
 * /api/video-summary (Gemini analysis). No Supabase or DOM-only imports here.
 *
 * Rules:
 *   - one short video per listing: max 60 seconds, max 50 MB
 *   - or a YouTube / Instagram video link (or a direct .mp4/.webm/.mov URL)
 */

export const VEHICLE_VIDEO_BUCKET = "vehicle-videos";
export const MAX_VEHICLE_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_VEHICLE_VIDEO_SECONDS = 60;
export const VEHICLE_VIDEO_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "video/3gpp",
];

export const VEHICLE_VIDEO_SETUP_HINT =
  "The vehicle video bucket is not ready yet — run supabase/vehicle-videos.sql in the Supabase SQL editor.";

export type VideoProvider = "youtube" | "instagram" | "direct";
export type VideoAiStatus = "" | "pending" | "done" | "failed";

export type VehicleVideoDraft = {
  /** A new clip chosen from the device (uploaded on save). */
  file?: File | null | undefined;
  /** A pasted YouTube / Instagram / direct video link. */
  link?: string | undefined;
  /** An already-saved video URL (kept when nothing new is chosen). */
  url?: string | undefined;
};

export type VehicleVideoFacts = {
  title?: string | undefined;
  brand?: string | undefined;
  model?: string | undefined;
  year?: number | undefined;
  fuel?: string | undefined;
  km?: number | undefined;
  city?: string | undefined;
  description?: string | undefined;
};

export type VideoLinkResult =
  | { ok: true; url: string; provider: VideoProvider }
  | { ok: false; error: string };

/** Parse a YouTube / Instagram / direct video link into a canonical URL. */
export function normalizeVideoLink(raw: string): VideoLinkResult {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Paste a YouTube or Instagram video link." };
  if (text.length > 500) return { ok: false, error: "That link is too long." };

  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, error: "That is not a valid link. Paste the full YouTube or Instagram URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Use an https:// link to a YouTube or Instagram video." };
  }
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();

  if (host === "youtu.be" || host === "youtube.com" || host === "m.youtube.com") {
    const id =
      host === "youtu.be"
        ? parsed.pathname.replace(/^\/+/, "").split("/")[0]
        : parsed.searchParams.get("v") ||
          parsed.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,20})/)?.[1] ||
          "";
    if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
      return { ok: false, error: "That YouTube link has no video id. Copy the video URL again." };
    }
    return { ok: true, url: `https://www.youtube.com/watch?v=${id}`, provider: "youtube" };
  }

  if (host === "instagram.com" || host === "m.instagram.com") {
    const match = parsed.pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,30})/);
    if (!match) {
      return { ok: false, error: "That Instagram link is not a reel or video post." };
    }
    const kind = match[1] === "reels" ? "reel" : match[1];
    return { ok: true, url: `https://www.instagram.com/${kind}/${match[2]}/`, provider: "instagram" };
  }

  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(parsed.pathname + parsed.search)) {
    return { ok: true, url: parsed.toString(), provider: "direct" };
  }

  return {
    ok: false,
    error: "Only YouTube links, Instagram reels/posts or a direct .mp4/.webm/.mov file link work.",
  };
}

export function videoProvider(url: string): VideoProvider {
  const parsed = normalizeVideoLink(url);
  return parsed.ok ? parsed.provider : "direct";
}

/** YouTube / Instagram embed URL, or null for a direct video file. */
export function videoEmbedUrl(url: string): string | null {
  const parsed = normalizeVideoLink(url);
  if (!parsed.ok) return null;
  if (parsed.provider === "youtube") {
    const id = new URL(parsed.url).searchParams.get("v") ?? "";
    return id ? `https://www.youtube.com/embed/${id}?rel=0` : null;
  }
  if (parsed.provider === "instagram") {
    return `${parsed.url.replace(/\/+$/, "")}/embed`;
  }
  return null;
}

/** Thumbnail image for a YouTube link (Instagram has no public thumbnail). */
export function videoThumbnailUrl(url: string): string | null {
  const parsed = normalizeVideoLink(url);
  if (!parsed.ok || parsed.provider !== "youtube") return null;
  const id = new URL(parsed.url).searchParams.get("v") ?? "";
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

/** Short text for where the video lives: "YouTube link", "Video file", etc. */
export function videoSourceLabel(url: string): string {
  const provider = videoProvider(url);
  if (provider === "youtube") return "YouTube link";
  if (provider === "instagram") return "Instagram link";
  return "Uploaded video";
}

/** Human reason a video file cannot be used, or null when it is fine. */
export function checkVehicleVideoFile(file: File): string | null {
  const type = (file.type || "").toLowerCase();
  const name = file.name.toLowerCase();
  const looksLikeVideo =
    type.startsWith("video/") || /\.(mp4|webm|mov|m4v|mkv|3gp)$/.test(name);
  if (!looksLikeVideo) {
    return `${file.name} is not a video. Choose an MP4, WebM or MOV clip.`;
  }
  if (file.size > MAX_VEHICLE_VIDEO_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `${file.name} is ${mb} MB. The video must be 50 MB or smaller.`;
  }
  return null;
}

/**
 * Built-in analyser. Used when GEMINI_API_KEY is not configured on the server
 * (or Gemini is unreachable): it writes a plain summary from the listing
 * details and the phrases in the seller's description, and never invents a
 * feature that is not in the listing record.
 */
export function fallbackVideoAnalysis(facts: VehicleVideoFacts): {
  summary: string;
  highlights: string[];
} {
  const name =
    facts.title?.trim() ||
    [facts.year, facts.brand, facts.model].filter(Boolean).join(" ").trim() ||
    "This vehicle";

  const highlights: string[] = [];
  if (facts.year) highlights.push(`${facts.year} model year`);
  if (facts.fuel) highlights.push(facts.fuel === "Electric" ? "Electric (EV)" : `${facts.fuel} fuel`);
  if (typeof facts.km === "number" && Number.isFinite(facts.km)) {
    highlights.push(`${Math.round(facts.km).toLocaleString("en-IN")} km driven`);
  }
  if (facts.city) highlights.push(`Located in ${facts.city}`);

  const phrases = (facts.description ?? "")
    .split(/[\n,.;•|]+/)
    .map((part) => part.trim().replace(/\s+/g, " "))
    .filter((part) => part.length >= 3 && part.length <= 50);
  for (const phrase of phrases) {
    if (highlights.length >= 6) break;
    const capital = phrase.charAt(0).toUpperCase() + phrase.slice(1);
    if (!highlights.includes(capital)) highlights.push(capital);
  }
  if (highlights.length < 6) highlights.push("Walkaround video added by the seller");

  const listed = [
    facts.year ? `a ${facts.year} model` : "",
    facts.fuel ? `running on ${facts.fuel}` : "",
    typeof facts.km === "number" ? `with ${Math.round(facts.km).toLocaleString("en-IN")} km on the odometer` : "",
    facts.city ? `listed in ${facts.city}` : "",
  ]
    .filter(Boolean)
    .join(", ");

  const summary = `${name} is shown in the video walkaround added with this listing${
    listed ? ` — ${listed}` : ""
  }. Check the video for the visible condition of the body, tyres and cabin, and confirm the papers with the seller before you pay.`;

  return { summary, highlights: highlights.slice(0, 6) };
}
