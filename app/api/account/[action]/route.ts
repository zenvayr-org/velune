import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/auth-redirect";
import { FastApiError, clientIpFrom, serviceCall } from "@/lib/server/fastapi";

/**
 * Same-origin account actions (register / verify / recovery). Each action
 * maps to ONE fixed FastAPI internal path with its own service-auth scope;
 * only the listed fields are forwarded. This is not a general proxy, and
 * /api/auth/* remains reserved for Auth.js sign-in/session/CSRF.
 */
const ACTIONS: Record<string, { scope: string; fields: string[] }> = {
  register: { scope: "register", fields: ["display_name", "email", "password"] },
  "verify-email": { scope: "verify-email", fields: ["token"] },
  "resend-verification": { scope: "resend-verification", fields: ["email"] },
  "forgot-password": { scope: "forgot-password", fields: ["email"] },
  "reset-password": { scope: "reset-password", fields: ["token", "new_password"] },
};

function error(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message, details: {}, request_id: null } }, { status });
}

export async function POST(req: NextRequest,
                           ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  const rule = ACTIONS[action];
  if (!rule) return error(404, "not_found", "Route not allowed.");
  if (!isSameOriginRequest({
    origin: req.headers.get("origin"),
    host: req.headers.get("host"),
    secFetchSite: req.headers.get("sec-fetch-site"),
  })) {
    return error(403, "csrf_rejected", "Cross-site request rejected.");
  }
  const body = await req.json().catch(() => null) as
    Record<string, unknown> | null;
  if (!body) return error(422, "validation_error", "Request validation failed.");
  const payload: Record<string, unknown> = {};
  for (const field of rule.fields) {
    if (typeof body[field] === "string") payload[field] = body[field];
  }
  try {
    const result = await serviceCall(rule.scope, action, payload,
                                     clientIpFrom(req.headers));
    return NextResponse.json(result, { status: action === "register" ? 202 : 200 });
  } catch (err) {
    if (err instanceof FastApiError) return error(err.status, err.code, err.message);
    return error(502, "store_api_unreachable", "Store API could not be reached.");
  }
}
