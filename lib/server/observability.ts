/**
 * Optional Sentry error reporting for the Next.js server (Phase 6.5).
 *
 * OFF unless SENTRY_DSN is set in the server environment (never
 * NEXT_PUBLIC_*; the browser never reports and session replay does not
 * exist in this integration). A minimal first-party envelope client is
 * used instead of the full SDK to keep the deployment small.
 *
 * Redaction policy mirrors backend/app/observability.py: no bodies, no
 * auth/cookie headers, no form inputs, no query strings, no addresses,
 * no image bytes, no chat content, no emails. Only exception type, a
 * scrubbed message, route path, environment and request ID are sent.
 */
const SENSITIVE_KEY =
  /(password|passwd|secret|token|cookie|authorization|auth|api[_-]?key|session|otp|pin|cvv|pan|card|address|email|phone|chat|message|body|image|photo|portrait|query|input|form)/i;
const TOKEN_LIKE =
  /([A-Za-z0-9_\-]{24,}|[\w.+-]+@[\w-]+\.[\w.]+|\b\d{13,19}\b|Bearer\s+\S+|token=\S+)/gi;

export function scrubText(value: string): string {
  return String(value).replace(TOKEN_LIKE, "[redacted]").slice(0, 300);
}

export function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY.test(key)) return "[redacted]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redactValue(key, v));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        redactValue(k, v),
      ]),
    );
  }
  if (typeof value === "string") return scrubText(value);
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return value;
  }
  return scrubText(String(value));
}

export interface SentryEventInput {
  error: unknown;
  requestId?: string;
  method?: string;
  path?: string;
  statusCode?: number;
}

export function buildSentryEvent(input: SentryEventInput): Record<string, unknown> {
  const err = input.error instanceof Error ? input.error : new Error(String(input.error));
  // Path only: strip any query string before it can leave the process.
  const path = scrubText((input.path ?? "").split("?")[0]);
  return {
    event_id: crypto.randomUUID().replaceAll("-", ""),
    timestamp: new Date().toISOString(),
    platform: "node",
    level: "error",
    environment: process.env.SENTRY_ENVIRONMENT ?? "development",
    logger: "velune.next",
    exception: {
      values: [{ type: scrubText(err.name).slice(0, 100), value: scrubText(err.message) }],
    },
    request: { method: scrubText(input.method ?? "").slice(0, 10), url: path },
    tags: {
      request_id: scrubText(input.requestId ?? ""),
      route: path,
      status_code: input.statusCode ?? 500,
      service: "velune-next",
    },
    // Deliberately absent: breadcrumbs, user, contexts, extra, replay,
    // attachments, headers, cookies, body.
  };
}

function envelopeTarget(dsn: string): { url: string; publicKey: string } | null {
  try {
    const parsed = new URL(dsn);
    const project = parsed.pathname.replaceAll("/", "");
    if (!parsed.hostname || !parsed.username || !/^\d+$/.test(project)) return null;
    return {
      url: `${parsed.protocol}//${parsed.host}/api/${project}/envelope/`,
      publicKey: parsed.username,
    };
  } catch {
    return null;
  }
}

/** Report one redacted event; no-op when SENTRY_DSN is unset. */
export async function captureServerError(
  input: SentryEventInput,
  transport?: (url: string, headers: Record<string, string>, body: string) => Promise<void>,
): Promise<boolean> {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return false;
  const target = envelopeTarget(dsn);
  if (!target) return false;
  const event = buildSentryEvent(input);
  const body = [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  const headers = {
    "Content-Type": "application/x-sentry-envelope",
    "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=velune/6.5, sentry_key=${target.publicKey}`,
  };
  try {
    if (transport) {
      await transport(target.url, headers, body);
    } else {
      await fetch(target.url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(5000),
      });
    }
  } catch {
    return false; // monitoring must never break the store
  }
  return true;
}
