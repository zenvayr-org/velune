/**
 * Server-only FastAPI client (Phase 4). Never import from client components:
 * it reads ASSERTION_PRIVATE_KEY / SERVICE_AUTH_SECRET from server env.
 *
 * - serviceCall: pre-session sign-in operations with scoped service auth
 *   against FIXED upstream paths (no general proxy).
 * - mintAssertion: 60-second EdDSA server-to-server assertion carrying the
 *   canonical user id (sub) + revocable server session id (sid). Roles are
 *   read from the database by FastAPI, never asserted here.
 */
import { SignJWT, importPKCS8 } from "jose";

export interface FastApiUser {
  id: string;
  email: string;
  display_name: string;
  status: string;
  email_verified: boolean;
  roles: string[];
}
export interface SessionExchange {
  user: FastApiUser;
  session_id: string;
  session_expires_at: string;
}

export class FastApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function upstream(): string {
  const url = process.env.FASTAPI_INTERNAL_URL;
  if (!url) {
    throw new FastApiError(503, "store_api_not_configured",
      "Store API is not configured on this deployment.");
  }
  return url.replace(/\/$/, "");
}

async function parse(res: Response): Promise<unknown> {
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } })?.error;
    throw new FastApiError(res.status, err?.code ?? "store_api_error",
      err?.message ?? `Store API request failed (${res.status}).`);
  }
  return body;
}

/** Fixed-path internal auth call with scoped service authentication. */
export async function serviceCall<T>(
  scope: string,
  path: string,
  payload: Record<string, unknown>,
  clientIp: string,
): Promise<T> {
  const secret = process.env.SERVICE_AUTH_SECRET;
  if (!secret) {
    throw new FastApiError(503, "auth_not_configured",
      "Authentication is not configured on this deployment.");
  }
  let res: Response;
  try {
    res = await fetch(`${upstream()}/api/v1/internal/auth/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-velune-service-auth": secret,
        "x-velune-service-scope": scope,
        "x-velune-client-ip": clientIp,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25_000), // Neon cold wake can exceed 10s
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof FastApiError) throw err;
    throw new FastApiError(502, "store_api_unreachable",
      "Store API could not be reached.");
  }
  return (await parse(res)) as T;
}

let cachedKey: Awaited<ReturnType<typeof importPKCS8>> | null = null;

export async function mintAssertion(userId: string,
                                    sessionId: string): Promise<string> {
  const pem = process.env.ASSERTION_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!pem) {
    throw new FastApiError(503, "auth_not_configured",
      "Authentication is not configured on this deployment.");
  }
  cachedKey ??= await importPKCS8(pem, "EdDSA");
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
    .setIssuer(process.env.ASSERTION_ISSUER ?? "velune-next")
    .setAudience(process.env.ASSERTION_AUDIENCE ?? "velune-api")
    .setSubject(userId)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(cachedKey);
}

export function clientIpFrom(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  return (forwarded?.split(",")[0]?.trim()
    || headers.get("x-real-ip") || "unknown").slice(0, 64);
}
