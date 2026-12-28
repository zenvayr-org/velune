import { NextRequest, NextResponse } from "next/server";

/**
 * Allowlisted server-side proxy: /api/store/* -> FastAPI /api/v1/*.
 * Only the routes/methods/query params/headers below are forwarded; the
 * upstream host comes from server env (FASTAPI_INTERNAL_URL) and is never
 * taken from the request. This is NOT a general URL proxy. /api/auth/* is
 * reserved for Auth.js (Phase 4) and is not handled here.
 * Without FASTAPI_INTERNAL_URL (e.g. the deployed demo) it returns 503 —
 * the frontend only calls it when NEXT_PUBLIC_STORE_API_ENABLED=1.
 */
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
  { pattern: /^carts\/[0-9a-f-]{36}$/, methods: ["GET"] },
  { pattern: /^carts\/[0-9a-f-]{36}\/items$/, methods: ["POST"] },
  { pattern: /^carts\/[0-9a-f-]{36}\/items\/[^/]+$/, methods: ["PATCH", "DELETE"] },
  { pattern: /^carts\/[0-9a-f-]{36}\/coupon$/, methods: ["POST", "DELETE"] },
  { pattern: /^checkout$/, methods: ["POST"] },
  { pattern: /^orders\/[0-9a-f-]{36}$/, methods: ["GET"] },
  { pattern: /^orders\/[0-9a-f-]{36}\/payments\/simulate$/, methods: ["POST"] },
  { pattern: /^orders\/[0-9a-f-]{36}\/cancel$/, methods: ["POST"] },
  // Protected customer/admin routes are intentionally NOT proxied until
  // Phase 4 adds Auth.js sessions + server-to-server assertions.
];

const ALLOWED_QUERY = new Set([
  "q", "category", "collection", "gender", "fabric", "occasion",
  "min_price_minor", "max_price_minor", "size", "color", "in_stock",
  "is_new", "is_trending", "sort", "page", "page_size", "product_slug",
  "shipping_method",
]);
const FORWARDED_HEADERS = ["content-type", "idempotency-key", "x-guest-cart-token"];

function error(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message, details: {}, request_id: null } }, { status });
}

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const upstream = process.env.FASTAPI_INTERNAL_URL;
  if (!upstream) {
    return error(503, "store_api_not_configured",
      "Store API is not configured on this deployment.");
  }
  const path = (await ctx.params).path.join("/");
  const rule = ALLOWED.find((r) => r.pattern.test(path));
  if (!rule || !rule.methods.includes(req.method)) {
    return error(404, "not_found", "Route not allowed.");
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
  const hasBody = !["GET", "DELETE"].includes(req.method);
  try {
    const res = await fetch(
      `${upstream.replace(/\/$/, "")}/api/v1/${path}${query.size ? `?${query}` : ""}`,
      {
        method: req.method, headers,
        body: hasBody ? await req.text() : undefined,
        signal: AbortSignal.timeout(10_000), cache: "no-store",
      });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return error(502, "store_api_unreachable", "Store API could not be reached.");
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
