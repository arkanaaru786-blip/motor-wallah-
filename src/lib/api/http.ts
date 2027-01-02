/**
 * Small helpers shared by every `/api/*` server route.
 *
 * The routes return raw `Response` objects (TanStack Start server routes, not
 * server functions) because the mobile apps for dealers, workshops, parts and
 * decor call them over HTTP with a bearer token, exactly like any third-party
 * API would.
 */

export type ApiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "method_not_allowed"
  | "database_not_ready"
  | "server_error";

/** One error shape for every endpoint, so the apps need a single parser. */
export type ApiErrorBody = {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Field-level detail from validation, when there is any. */
    details?: Record<string, string[]>;
  };
};

const STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  method_not_allowed: 405,
  database_not_ready: 503,
  server_error: 500,
};

/**
 * Origins allowed to read `/api/*` from a browser.
 *
 * The caller always authenticates with `Authorization: Bearer <token>`, so a
 * wildcard origin did not leak credentials — but it did let any site read the
 * JSON a signed-in visitor's browser was authorised to fetch. The list is an
 * allow-list instead: the production domains, plus the preview hosts the
 * project is developed and reviewed on.
 *
 * Requests with no `Origin` header (native mobile apps, server-to-server) get
 * no CORS headers at all, which is exactly what they need — CORS is a browser
 * rule, not an authorisation check.
 */
const ALLOWED_ORIGINS = new Set([
  "https://motorwallahindia.com",
  "https://www.motorwallahindia.com",
]);

/** Preview hosts used while the site is reviewed before a production deploy. */
const PREVIEW_ORIGIN_SUFFIXES = [
  ".lovable.app",
  ".lovableproject.com",
  ".style.dev",
  ".agent37.app",
];

/** The request's origin when it may read the response, otherwise null. */
export function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  if (ALLOWED_ORIGINS.has(origin)) return origin;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]") {
      return origin;
    }
    if (
      url.protocol === "https:" &&
      PREVIEW_ORIGIN_SUFFIXES.some((s) => url.hostname.endsWith(s))
    ) {
      return origin;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Narrow the `access-control-allow-origin` header of an API response to the
 * request's origin when that origin is allowed, and remove it otherwise.
 * Responses without the header (pages, assets) are returned untouched.
 */
export function applyCorsPolicy(request: Request, response: Response): Response {
  if (!response.headers.has("access-control-allow-origin")) return response;
  response.headers.set("vary", "origin");
  const origin = allowedOrigin(request);
  if (origin) response.headers.set("access-control-allow-origin", origin);
  else response.headers.delete("access-control-allow-origin");
  return response;
}

/**
 * Base CORS headers. The origin is a placeholder here and is replaced with the
 * request's own origin (or removed) by `applyCorsPolicy` in src/server.ts, which
 * sees every response and therefore the request too.
 */
const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "https://motorwallahindia.com",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400",
  vary: "origin",
};

function withCors(headers: Headers): Headers {
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value);
  return headers;
}

/** JSON success response. `status` defaults to 200, use 201 for creates. */
export function json(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = withCors(
    new Headers({
      "content-type": "application/json; charset=utf-8",
      // Order and ticket responses are per-customer data: never cache them.
      "cache-control": "no-store",
    }),
  );
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export function apiError(
  code: ApiErrorCode,
  message: string,
  details?: Record<string, string[]>,
): Response {
  const body: ApiErrorBody = { error: details ? { code, message, details } : { code, message } };
  const headers = withCors(
    new Headers({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    }),
  );
  return new Response(JSON.stringify(body), { status: STATUS[code], headers });
}

/** CORS preflight. Every route exposes this so the apps can call it directly. */
export function preflight(): Response {
  return new Response(null, { status: 204, headers: withCors(new Headers()) });
}

/** Method listed but not implemented on this path. */
export function methodNotAllowed(allowed: string[]): Response {
  const response = apiError("method_not_allowed", `Use one of: ${allowed.join(", ")}.`);
  response.headers.set("allow", allowed.join(", "));
  return response;
}

/**
 * Parses a JSON body with a size guard. The apps only ever send a handful of
 * line items, so anything larger than 100 kB is a mistake or an attack.
 */
export async function readJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    return {
      ok: false,
      response: apiError("bad_request", "Send the body as application/json."),
    };
  }

  const text = await request.text().catch(() => "");
  if (text.length > 100_000) {
    return { ok: false, response: apiError("bad_request", "Request body is too large.") };
  }
  if (text.trim() === "") {
    return { ok: false, response: apiError("bad_request", "Request body is empty.") };
  }

  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: apiError("bad_request", "Request body is not valid JSON.") };
  }
}
