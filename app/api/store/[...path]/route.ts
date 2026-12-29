import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { isSameOriginRequest } from "@/lib/auth-redirect";
import { FastApiError, mintAssertion } from "@/lib/server/fastapi";

/**
 * Allowlisted server-side proxy: /api/store/* -> FastAPI /api/v1/*.
 * Only the routes/methods/query params/headers below are forwarded; the
 * upstream host comes from server env (FASTAPI_INTERNAL_URL) and is never
 * taken from the request. This is NOT a general URL proxy, and internal
 * auth routes are never proxied. /api/auth/* is reserved for Auth.js.
 *
 * Phase 4: when an Auth.js session cookie is present, the server mints a
 * fresh 60s EdDSA assertion (canonical user id + revocable session id)
 * and attaches it as Authorization. Browser-supplied Authorization /
 * identity / role headers are stripped, never forwarded. Cookie-based
 * mutations must pass the same-origin (CSRF) check.
 * Without FASTAPI_INTERNAL_URL (e.g. the deployed demo) it returns 503 —
 * the frontend only calls it when NEXT_PUBLIC_STORE_API_ENABLED=1.
 */
const UUID = "[0-9a-f-]{36}";
const ALLOWED: { pattern: RegExp; methods: string[] }[] = [
  { pattern: /^health$/, methods: ["GET"] },
  { pattern: /^ready$/, methods: ["GET"] },
  { pattern: /^products$/, methods: ["GET"] },
  { pattern: /^products\/[a-z0-9-]+$/, methods: ["GET"] },
  { pattern: /^products\/[a-z0-9-]+\/reviews$/, methods: ["GET"] },
  { pattern: /^categories$/, methods: ["GET"] },
  { pattern: /^collections(\/[a-z0-9-]+)?$/, methods: ["GET"] },
  { pattern: /^variants$/, methods: ["GET"] },
  { pattern: /^variants\/[^/]+\/stock$/, methods: ["GET"] },
  { pattern: /^search$/, methods: ["GET"] },
  { pattern: /^carts$/, methods: ["POST"] },
  { pattern: new RegExp(`^carts/${UUID}$`), methods: ["GET"] },
  { pattern: new RegExp(`^carts/${UUID}/items$`), methods: ["POST"] },
  { pattern: new RegExp(`^carts/${UUID}/items/bulk$`), methods: ["POST"] }, // 7.3 atomic look add
  { pattern: new RegExp(`^carts/${UUID}/items/[^/]+$`), methods: ["PATCH", "DELETE"] },
  { pattern: new RegExp(`^carts/${UUID}/coupon$`), methods: ["POST", "DELETE"] },
  { pattern: /^carts\/merge$/, methods: ["POST"] },
  { pattern: /^checkout$/, methods: ["POST"] },
  { pattern: /^checkout\/quote$/, methods: ["POST"] }, // 7.4 review totals
  { pattern: new RegExp(`^orders/${UUID}$`), methods: ["GET"] },
  { pattern: new RegExp(`^orders/${UUID}/payments/simulate$`), methods: ["POST"] },
  { pattern: new RegExp(`^orders/${UUID}/cancel$`), methods: ["POST"] },
  // Customer (assertion required by FastAPI; 401 anonymous)
  { pattern: /^me$/, methods: ["GET", "PATCH"] },
  { pattern: /^me\/logout$/, methods: ["POST"] },
  { pattern: /^me\/password$/, methods: ["POST"] },
  { pattern: /^me\/addresses$/, methods: ["GET", "POST"] },
  { pattern: new RegExp(`^me/addresses/${UUID}$`), methods: ["PATCH", "DELETE"] },
  { pattern: /^me\/preferences$/, methods: ["GET", "PUT"] },
  { pattern: /^me\/wishlist$/, methods: ["GET", "POST"] },
  { pattern: /^me\/wishlist\/[a-z0-9-]+$/, methods: ["DELETE"] },
  { pattern: /^me\/saved-looks$/, methods: ["GET", "POST"] },
  { pattern: new RegExp(`^me/saved-looks/${UUID}$`), methods: ["DELETE"] },
  { pattern: new RegExp(`^me/saved-looks/${UUID}/(revalidate|add-to-cart)$`), methods: ["POST"] },
  { pattern: /^me\/reviews$/, methods: ["GET", "POST"] },
  { pattern: /^me\/orders$/, methods: ["GET"] },
  { pattern: new RegExp(`^me/orders/${UUID}(/tracking)?$`), methods: ["GET"] },
  // Admin (assertion + admin role enforced by FastAPI from the database)
  { pattern: /^admin\/products$/, methods: ["GET", "POST"] },
  { pattern: /^admin\/products\/[a-z0-9-]+$/, methods: ["PATCH", "DELETE"] },
  { pattern: /^admin\/products\/[a-z0-9-]+\/variants$/, methods: ["POST"] },
  { pattern: /^admin\/products\/[a-z0-9-]+\/embeddings$/, methods: ["GET"] },
  { pattern: /^admin\/products\/[a-z0-9-]+\/embeddings\/reindex$/, methods: ["POST"] },
  { pattern: /^admin\/variants\/[^/]+$/, methods: ["PATCH"] },
  { pattern: /^admin\/products\/[a-z0-9-]+\/images$/, methods: ["POST"] },
  // Phase 6.2 product media: intent/finalize/order/patch via proxy; the
  // file itself uploads browser->Cloudinary (signed) or, in local dev,
  // browser->local adapter endpoint (multipart, size-capped below).
  { pattern: /^admin\/products\/[a-z0-9-]+\/media$/, methods: ["GET"] },
  { pattern: /^admin\/products\/[a-z0-9-]+\/media\/intents$/, methods: ["POST"] },
  { pattern: new RegExp(`^admin/products/[a-z0-9-]+/media/intents/${UUID}/finalize$`), methods: ["POST"] },
  { pattern: /^admin\/products\/[a-z0-9-]+\/media\/order$/, methods: ["PUT"] },
  { pattern: new RegExp(`^admin/products/[a-z0-9-]+/media/${UUID}$`), methods: ["PATCH"] },
  { pattern: new RegExp(`^admin/media/local-upload/${UUID}$`), methods: ["POST"] },
  { pattern: /^admin\/media\/local-assets\/.+$/, methods: ["GET"] },
  { pattern: new RegExp(`^admin/products/[a-z0-9-]+/images/${UUID}$`), methods: ["DELETE"] },
  { pattern: /^admin\/categories$/, methods: ["GET", "POST"] },
  { pattern: /^admin\/categories\/[a-z0-9-]+$/, methods: ["PATCH", "DELETE"] },
  { pattern: /^admin\/collections$/, methods: ["GET", "POST"] },
  { pattern: /^admin\/collections\/[a-z0-9-]+$/, methods: ["PATCH", "DELETE"] },
  { pattern: /^admin\/collections\/[a-z0-9-]+\/products\/[a-z0-9-]+$/, methods: ["PUT", "DELETE"] },
  { pattern: /^admin\/coupons$/, methods: ["GET", "POST"] },
  { pattern: /^admin\/coupons\/[^/]+$/, methods: ["PATCH", "DELETE"] },
  { pattern: /^admin\/orders$/, methods: ["GET"] },
  { pattern: new RegExp(`^admin/orders/${UUID}$`), methods: ["GET"] },
  { pattern: new RegExp(`^admin/orders/${UUID}/transition$`), methods: ["POST"] },
  { pattern: /^admin\/customers$/, methods: ["GET"] },
  { pattern: new RegExp(`^admin/customers/${UUID}/status$`), methods: ["PATCH"] },
  { pattern: /^admin\/reviews$/, methods: ["GET"] },
  { pattern: new RegExp(`^admin/reviews/${UUID}$`), methods: ["PATCH"] },
  { pattern: /^admin\/analytics\/summary$/, methods: ["GET"] },
  { pattern: /^admin\/audit-events$/, methods: ["GET"] },
  // AI search (Phase 5.3): public, real pgvector results; visual upload is
  // multipart, byte-limited below, processed in memory by FastAPI.
  { pattern: /^ai\/visual-search$/, methods: ["POST"] },
  { pattern: /^ai\/semantic-search$/, methods: ["POST"] },
  { pattern: /^ai\/similar\/[a-z0-9-]+$/, methods: ["GET"] },
  // AI colours / outfits / personalized ranking (Phase 5.4). Personal
  // feed uses the assertion principal only — no user id is forwarded.
  { pattern: /^ai\/complete-the-look\/[a-z0-9-]+$/, methods: ["GET"] },
  { pattern: /^ai\/recommendations$/, methods: ["GET"] },
  { pattern: /^ai\/events$/, methods: ["POST"] },
  { pattern: /^ai\/products\/[a-z0-9-]+\/colors$/, methods: ["GET"] },
  { pattern: /^ai\/admin\/products\/[a-z0-9-]+\/colors$/, methods: ["PUT", "DELETE"] },
  { pattern: /^ai\/admin\/products\/[a-z0-9-]+\/colors\/extract$/, methods: ["POST"] },
  // AI stylist (Phase 5.5): catalog planner; Gemini flag/key stay server-side.
  { pattern: /^ai\/stylist$/, methods: ["POST"] },
  // AI admin product assistant (Phase 5.6): admin role enforced by FastAPI.
  { pattern: /^ai\/admin\/products\/[a-z0-9-]+\/assistant\/drafts$/, methods: ["GET", "POST"] },
  { pattern: new RegExp(`^ai/admin/assistant/drafts/${UUID}$`), methods: ["GET"] },
  { pattern: new RegExp(`^ai/admin/assistant/drafts/${UUID}/suggestions/[a-z]+$`), methods: ["PATCH"] },
  { pattern: new RegExp(`^ai/admin/assistant/drafts/${UUID}/(retry|approve|reject|reindex)$`), methods: ["POST"] },
];

const MAX_VISUAL_BYTES = 11 * 1024 * 1024; // visual 5MiB / media 10MiB caps enforced in FastAPI // browser resizes first; FastAPI caps at 5 MiB decoded file

const ALLOWED_QUERY = new Set([
  "q", "category", "collection", "gender", "fabric", "occasion",
  "min_price_minor", "max_price_minor", "size", "color", "in_stock",
  "is_new", "is_trending", "sort", "page", "page_size", "product_slug",
  "shipping_method", "status", "position", "limit", "currency",
]);
// Browser Authorization / identity / role headers are deliberately absent.
const FORWARDED_HEADERS = ["content-type", "idempotency-key", "x-guest-cart-token", "x-guest-session"];

function error(status: number, code: string, message: string) {
  const requestId = crypto.randomUUID();
  return NextResponse.json(
    { error: { code, message, details: {}, request_id: requestId } },
    { status, headers: { "cache-control": "private, no-store",
                         "x-request-id": requestId } });
}

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const upstream = process.env.FASTAPI_INTERNAL_URL;
  if (!upstream) {
    return error(503, "store_api_not_configured",
      "Store API is not configured on this deployment.");
  }
  const segments = (await ctx.params).path;
  // Reject traversal/empty/backslash segments before allowlist matching:
  // an encoded ".." or "/" must never reshape the upstream path.
  if (segments.some((seg) => !seg || seg === "." || seg === ".."
      || seg.includes("/") || seg.includes("\\") || seg.includes("\0"))) {
    return error(404, "not_found", "Route not allowed.");
  }
  const path = segments.map(encodeURIComponent).join("/");
  const rawPath = segments.join("/");
  const rule = ALLOWED.find((r) => r.pattern.test(rawPath));
  if (!rule || !rule.methods.includes(req.method)) {
    return error(404, "not_found", "Route not allowed.");
  }
  if (req.method !== "GET" && !isSameOriginRequest({
    origin: req.headers.get("origin"),
    host: req.headers.get("host"),
    secFetchSite: req.headers.get("sec-fetch-site"),
  })) {
    return error(403, "csrf_rejected", "Cross-site request rejected.");
  }
  const query = new URLSearchParams();
  req.nextUrl.searchParams.forEach((value, key) => {
    if (ALLOWED_QUERY.has(key)) query.set(key, value);
  });
  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Attach a fresh server-to-server assertion when signed in. The backend
  // session id comes from the encrypted Auth.js JWT, never from the client.
  try {
    const token = process.env.AUTH_SECRET
      ? await getToken({ req, secret: process.env.AUTH_SECRET,
                         secureCookie: req.nextUrl.protocol === "https:" })
      : null;
    if (token?.sub && token.sessionId) {
      headers.set("authorization",
        `Bearer ${await mintAssertion(String(token.sub), String(token.sessionId))}`);
    }
  } catch (err) {
    if (err instanceof FastApiError) return error(err.status, err.code, err.message);
    // Unreadable cookie: continue as guest; FastAPI returns 401 where needed.
  }
  const hasBody = !["GET", "DELETE"].includes(req.method);
  let body: BodyInit | undefined;
  if (hasBody && (path === "ai/visual-search" || path.startsWith("admin/media/local-upload/"))) {
    if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      return error(422, "invalid_image", "Upload the photo as multipart form data.");
    }
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_VISUAL_BYTES) {
      return error(413, "image_too_large",
        "That photo is too large. Resize it below 5 MiB and try again.");
    }
    const buf = await req.arrayBuffer();
    if (buf.byteLength > MAX_VISUAL_BYTES) {
      return error(413, "image_too_large",
        "That photo is too large. Resize it below 5 MiB and try again.");
    }
    body = buf;
  } else if (hasBody) {
    body = await req.text();
  }
  try {
    const res = await fetch(
      `${upstream.replace(/\/$/, "")}/api/v1/${path}${query.size ? `?${query}` : ""}`,
      {
        method: req.method, headers, body,
        // Mumbai->Neon us-east latency + Neon cold wake: catalog reads
        // and cart/checkout/account mutations can take >10s cold
        // (guest-cart create measured 31s cold). Give store traffic 30s;
        // warm catalog reads are backend-cached (120s).
        signal: AbortSignal.timeout(
          /^(health|ready)$/.test(path) ? 15_000 : 30_000),
        cache: "no-store",
      });
    // Phase 7.1 cache policy: anything personal, cart, admin or AI-
    // personalized is private/no-store; public catalog reads must
    // revalidate so admin edits appear on refresh.
    const isPublicCatalog = req.method === "GET" && /^(products|categories|collections|variants|search|health|ready)(\/|$)/.test(rawPath);
    const cacheControl = isPublicCatalog
      ? "public, max-age=0, must-revalidate"
      : "private, no-store";
    const passthrough = new Headers({
      "content-type": res.headers.get("content-type") ?? "application/json",
      "cache-control": cacheControl,
    });
    for (const name of ["x-request-id", "retry-after"]) {
      const value = res.headers.get(name);
      if (value) passthrough.set(name, value);
    }
    if (rawPath.startsWith("admin/media/local-assets/")) {
      passthrough.set("cache-control", "private, no-store");
      return new NextResponse(await res.arrayBuffer(), {
        status: res.status, headers: passthrough,
      });
    }
    const text = await res.text();
    return new NextResponse(text || null, {
      status: res.status, headers: passthrough,
    });
  } catch {
    return error(502, "store_api_unreachable", "Store API could not be reached.");
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
