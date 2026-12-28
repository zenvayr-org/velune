/**
 * Next.js instrumentation (Phase 6.5): optional server error reporting.
 * No-op unless SENTRY_DSN is set server-side. Events are redacted in
 * lib/server/observability.ts; session replay is not used.
 */
import type { Instrumentation } from "next";

export async function register() {
  // Nothing to initialise: the envelope reporter is stateless and off
  // by default. Kept explicit so enabling Sentry is a config change.
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
) => {
  const { captureServerError } = await import("@/lib/server/observability");
  await captureServerError({
    error,
    method: request.method,
    path: request.path,
    requestId: request.headers["x-request-id"] as string | undefined,
  });
};
