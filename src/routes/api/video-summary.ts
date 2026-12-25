/**
 * POST /api/video-summary — AI summary + Key Highlights for a listing video.
 *
 * Body: { "videoUrl": "https://…", "listing": { title, brand, model, year, fuel, km, city, description } }
 * Reply: { "data": { "ok": true, "summary": "…", "highlights": ["…"], "source": "gemini" | "fallback" } }
 *
 * When GEMINI_API_KEY is set on the server, the video (YouTube URL or a small
 * uploaded file) is sent to Gemini and the reply is parsed as JSON. Without a
 * key — or if Gemini is unreachable — a deterministic summary is built from
 * the listing facts, so a listing never fails just because AI is not set up.
 *
 * The key stays on the server: it is read with serverEnv and never sent to
 * the browser.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { serverEnv } from "@/lib/email";
import { consumeRateLimit } from "@/lib/server/store";
import {
  fallbackVideoAnalysis,
  normalizeVideoLink,
  videoProvider,
  type VehicleVideoFacts,
} from "@/lib/vehicle-video-core";

const listingSchema = z
  .object({
    title: z.string().max(200).optional(),
    brand: z.string().max(80).optional(),
    model: z.string().max(80).optional(),
    year: z.number().finite().optional(),
    fuel: z.string().max(40).optional(),
    km: z.number().finite().optional(),
    city: z.string().max(80).optional(),
    description: z.string().max(1200).optional(),
  })
  .partial();

const schema = z.object({
  videoUrl: z.string().trim().min(1).max(600),
  listing: listingSchema.optional(),
});

/** 10 AI summaries per IP per 10 minutes, on the shared KV store. */
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_SECONDS = 10 * 60;

/** 14 MB of video fits safely inside one Gemini inline request. */
const MAX_INLINE_VIDEO_BYTES = 14 * 1024 * 1024;
const GEMINI_MODEL = "gemini-3.5-flash-lite";

type GeminiPart =
  | { text: string }
  | { fileData: { fileUri: string; mimeType?: string } }
  | { inlineData: { mimeType: string; data: string } };

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function buildPrompt(facts: VehicleVideoFacts): string {
  const details = {
    title: facts.title ?? "",
    brand: facts.brand ?? "",
    model: facts.model ?? "",
    year: facts.year ?? "",
    fuel: facts.fuel ?? "",
    km: facts.km ?? "",
    city: facts.city ?? "",
    description: facts.description ?? "",
  };
  return [
    "You analyse a short vehicle walkaround video for a used-vehicle listing on Motor Wallah (India).",
    "Reply with JSON only, in this shape: {\"summary\": string, \"highlights\": string[]}.",
    "summary: 2-3 short sentences in simple English describing what the video shows about the vehicle's condition. State only what the video visibly shows or the listing details confirm. Do not invent features. If the video cannot be viewed, say the summary is based on the listing details.",
    "highlights: 3 to 6 short phrases, each under 50 characters, for example \"Engine smooth\", \"AC working\", \"2 new tyres\", \"No scratches\".",
    `Listing details: ${JSON.stringify(details)}`,
  ].join("\n");
}

function parseGeminiJson(text: string): { summary: string; highlights: string[] } | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as { summary?: unknown; highlights?: unknown };
  const summary = typeof record.summary === "string" ? record.summary.trim().slice(0, 600) : "";
  if (!summary) return null;
  const highlights = Array.isArray(record.highlights)
    ? record.highlights
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 80))
        .slice(0, 6)
    : [];
  return { summary, highlights };
}

async function geminiVideoPart(
  url: string,
  provider: string,
): Promise<GeminiPart | null> {
  if (provider === "youtube") return { fileData: { fileUri: url } };
  if (provider === "direct") {
    try {
      const head = await fetchWithTimeout(url, { method: "HEAD" }, 8000);
      const length = Number(head.headers.get("content-length") ?? "0");
      if (Number.isFinite(length) && length > MAX_INLINE_VIDEO_BYTES) return null;
      const response = await fetchWithTimeout(url, { method: "GET" }, 20000);
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_INLINE_VIDEO_BYTES) return null;
      const mimeType = (response.headers.get("content-type") ?? "video/mp4").split(";")[0]!.trim();
      return { inlineData: { mimeType: mimeType || "video/mp4", data: toBase64(new Uint8Array(buffer)) } };
    } catch {
      return null;
    }
  }
  // Instagram links are not accepted as video input by Gemini.
  return null;
}

async function analyzeWithGemini(
  apiKey: string,
  videoUrl: string,
  facts: VehicleVideoFacts,
): Promise<{ summary: string; highlights: string[] } | null> {
  const provider = videoProvider(videoUrl);
  const videoPart = await geminiVideoPart(videoUrl, provider);
  if (!videoPart) return null;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [{ role: "user", parts: [{ text: buildPrompt(facts) }, videoPart] }],
    generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
  };

  try {
    const response = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      45000,
    );
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("")
        .trim() ?? "";
    return text ? parseGeminiJson(text) : null;
  } catch {
    return null;
  }
}

export const Route = createFileRoute("/api/video-summary")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const ip =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "unknown";
        const limit = await consumeRateLimit(
          `video-summary:${ip}`,
          RATE_LIMIT_MAX,
          RATE_LIMIT_WINDOW_SECONDS,
        );
        if (!limit.allowed) {
          const response = json(
            {
              error: {
                code: "conflict",
                message: "Too many video summaries from this device. Wait a few minutes and try again.",
              },
            },
            429,
          );
          response.headers.set("retry-after", String(limit.retryAfterSeconds));
          return response;
        }

        const body = await readJson(request);
        if (!body.ok) return body.response;
        const parsed = schema.safeParse(body.value);
        if (!parsed.success) {
          return apiError("bad_request", "Send a videoUrl and optional listing details.");
        }
        const facts: VehicleVideoFacts = parsed.data.listing ?? {};
        const link = normalizeVideoLink(parsed.data.videoUrl);
        const videoUrl = link.ok ? link.url : parsed.data.videoUrl;

        const apiKey = serverEnv("GEMINI_API_KEY");
        if (apiKey && link.ok) {
          const analysed = await analyzeWithGemini(apiKey, videoUrl, facts);
          if (analysed) {
            return json({
              data: {
                ok: true,
                summary: analysed.summary,
                highlights: analysed.highlights,
                source: "gemini",
              },
            });
          }
        }

        const fallback = fallbackVideoAnalysis(facts);
        return json({
          data: {
            ok: true,
            summary: fallback.summary,
            highlights: fallback.highlights,
            source: "fallback",
          },
        });
      },
      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
