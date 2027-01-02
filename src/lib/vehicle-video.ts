/**
 * Vehicle walkaround videos — browser side.
 *
 * Uploads one clip to the public `vehicle-videos` bucket (or accepts a
 * YouTube / Instagram link), then asks /api/video-summary for the AI summary
 * and Key Highlights. The server keeps the Gemini key; the browser only sends
 * the video URL and the listing facts.
 */
import { startCloudSync } from "@/lib/cloud-store";
import { supabaseClient } from "@/lib/supabase";
import {
  checkVehicleVideoFile,
  fallbackVideoAnalysis,
  MAX_VEHICLE_VIDEO_SECONDS,
  normalizeVideoLink,
  VEHICLE_VIDEO_BUCKET,
  VEHICLE_VIDEO_SETUP_HINT,
  type VehicleVideoDraft,
  type VehicleVideoFacts,
  type VideoAiStatus,
} from "@/lib/vehicle-video-core";

export * from "@/lib/vehicle-video-core";

/** Read the clip length in the browser. Null when the browser cannot tell. */
export function probeVideoDuration(file: File): Promise<number | null> {
  if (typeof document === "undefined" || typeof URL === "undefined") return Promise.resolve(null);
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const finish = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    video.onloadedmetadata = () => {
      const duration = video.duration;
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

/** Human reason a clip is too long, or null when it is within 60 seconds. */
export async function checkVehicleVideoDuration(file: File): Promise<string | null> {
  const seconds = await probeVideoDuration(file);
  if (seconds === null) return null;
  if (seconds > MAX_VEHICLE_VIDEO_SECONDS + 0.5) {
    return `The video is ${formatSeconds(seconds)} long. Keep the walkaround ${
      MAX_VEHICLE_VIDEO_SECONDS
    } seconds or shorter.`;
  }
  return null;
}

export const formatSeconds = (seconds: number) => {
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

const extensionOf = (file: File) => {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "video/webm") return "webm";
  if (file.type === "video/quicktime") return "mov";
  return "mp4";
};

/** Upload one clip to the public `vehicle-videos` bucket. */
export async function uploadVehicleVideo(
  file: File,
): Promise<{ url?: string; error?: string }> {
  const problem = checkVehicleVideoFile(file);
  if (problem) return { error: problem };
  const { uploadBytesProblem } = await import("@/lib/upload-check");
  const unsafe = await uploadBytesProblem(file);
  if (unsafe) return { error: unsafe };
  const durationProblem = await checkVehicleVideoDuration(file);
  if (durationProblem) return { error: durationProblem };

  const client = supabaseClient();
  if (!client) return { error: "The database is not configured for this build." };

  await startCloudSync();

  const path = `walkaround-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionOf(file)}`;
  const contentType = file.type || "video/mp4";
  const { error } = await client.storage.from(VEHICLE_VIDEO_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType,
  });

  if (error) {
    return {
      error: /bucket/i.test(error.message) ? VEHICLE_VIDEO_SETUP_HINT : error.message,
    };
  }

  const { data } = client.storage.from(VEHICLE_VIDEO_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl };
}

export type VehicleVideoAnalysis = {
  summary: string;
  highlights: string[];
  aiStatus: VideoAiStatus;
  source: "gemini" | "fallback";
};

/**
 * Ask the server to analyse the video (Gemini when configured). If the route
 * is unreachable, the built-in analyser runs on the device instead, so the
 * listing always gets a summary.
 */
export async function analyzeVehicleVideo(input: {
  videoUrl: string;
  listing?: VehicleVideoFacts;
}): Promise<VehicleVideoAnalysis> {
  const facts = input.listing ?? {};
  try {
    if (typeof fetch === "function") {
      const response = await fetch("/api/video-summary", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ videoUrl: input.videoUrl, listing: facts }),
      });
      if (response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          data?: { summary?: unknown; highlights?: unknown; source?: unknown };
        } | null;
        const data = payload?.data;
        if (data && typeof data.summary === "string" && data.summary.trim()) {
          const highlights = Array.isArray(data.highlights)
            ? data.highlights
                .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
                .map((item) => item.trim().slice(0, 80))
                .slice(0, 6)
            : [];
          return {
            summary: data.summary.trim().slice(0, 600),
            highlights,
            aiStatus: "done",
            source: data.source === "gemini" ? "gemini" : "fallback",
          };
        }
      }
    }
  } catch {
    /* offline or development without the route: use the built-in analyser */
  }
  const fallback = fallbackVideoAnalysis(facts);
  return {
    summary: fallback.summary,
    highlights: fallback.highlights,
    aiStatus: "done",
    source: "fallback",
  };
}

export type ResolveVideoResult =
  | {
      ok: true;
      /** Empty when neither a new video nor a saved one exists. */
      url: string;
      /** True when the video is new (uploaded or a newly pasted link). */
      changed: boolean;
      summary?: string;
      highlights?: string[];
      aiStatus?: VideoAiStatus;
    }
  | { ok: false; error: string };

/**
 * Turn the form draft into a stored video URL plus its AI summary.
 *   file  -> uploaded clip, then analysed
 *   link  -> validated YouTube/Instagram/direct link, then analysed
 *   url   -> already saved video, kept as is (not analysed again)
 */
export async function resolveVehicleVideoDraft(
  draft: VehicleVideoDraft | undefined,
  facts: VehicleVideoFacts,
): Promise<ResolveVideoResult> {
  if (!draft) return { ok: true, url: "", changed: false };

  const file = draft.file ?? null;
  if (file) {
    const uploaded = await uploadVehicleVideo(file);
    if (!uploaded.url) {
      return { ok: false, error: uploaded.error ?? "The video could not be uploaded." };
    }
    const analysis = await analyzeVehicleVideo({ videoUrl: uploaded.url, listing: facts });
    return {
      ok: true,
      url: uploaded.url,
      changed: true,
      summary: analysis.summary,
      highlights: analysis.highlights,
      aiStatus: analysis.aiStatus,
    };
  }

  const link = (draft.link ?? "").trim();
  if (link) {
    const parsed = normalizeVideoLink(link);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const analysis = await analyzeVehicleVideo({ videoUrl: parsed.url, listing: facts });
    return {
      ok: true,
      url: parsed.url,
      changed: true,
      summary: analysis.summary,
      highlights: analysis.highlights,
      aiStatus: analysis.aiStatus,
    };
  }

  const saved = (draft.url ?? "").trim();
  if (saved) return { ok: true, url: saved, changed: false };
  return { ok: true, url: "", changed: false };
}
