/**
 * Pure auth helpers (unit-tested): trusted redirect validation and
 * same-origin (CSRF) checks for cookie-based mutations.
 */

/** Only same-site absolute paths are trusted post-login redirects. */
export function safeCallbackUrl(url: string | null | undefined,
                                fallback = "/account"): string {
  if (!url) return fallback;
  const trimmed = url.trim();
  // Reject absolute/protocol-relative/backslash/control-char tricks.
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")
      || trimmed.startsWith("/\\") || /[\u0000-\u001f\\]/.test(trimmed)) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "http://velune.local");
    if (parsed.origin !== "http://velune.local") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * CSRF guard for cookie-authenticated mutations: when an Origin header is
 * present it must match the request host; Sec-Fetch-Site, when present,
 * must be same-origin/same-site/none. Auth.js additionally applies its own
 * CSRF token checks on /api/auth/*.
 */
export function isSameOriginRequest(headers: {
  origin: string | null;
  host: string | null;
  secFetchSite: string | null;
}): boolean {
  if (headers.secFetchSite
      && !["same-origin", "same-site", "none"].includes(headers.secFetchSite)) {
    return false;
  }
  if (!headers.origin) return true; // non-browser client; Auth.js CSRF still applies
  try {
    return new URL(headers.origin).host === headers.host;
  } catch {
    return false;
  }
}
