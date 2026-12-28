/**
 * Phase 7.4 checkout idempotency attempt (pure logic, unit-tested).
 * One idempotency key per intended order: the attempt (key + payload
 * fingerprint) is kept in sessionStorage so a retry after a lost
 * response replays the SAME request and the server returns the existing
 * order instead of creating a second one. If the payload changes while
 * an attempt is unresolved, checkout must reconcile (retry the original)
 * before a new key may be minted — never silently double-order.
 */
export interface CheckoutAttempt {
  key: string;
  fingerprint: string;
  state: "pending" | "uncertain";
  orderId?: string;
}

export function fingerprintPayload(payload: unknown): string {
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, val]) => [k, stable(val)]));
    }
    return v;
  };
  return JSON.stringify(stable(payload));
}

export type AttemptDecision =
  | { action: "reuse"; attempt: CheckoutAttempt }
  | { action: "create"; attempt: CheckoutAttempt }
  | { action: "reconcile_first"; attempt: CheckoutAttempt };

export function decideAttempt(
  existing: CheckoutAttempt | null,
  payload: unknown,
  mintKey: () => string,
): AttemptDecision {
  const fingerprint = fingerprintPayload(payload);
  if (!existing) {
    return { action: "create",
      attempt: { key: mintKey(), fingerprint, state: "pending" } };
  }
  if (existing.fingerprint === fingerprint) {
    return { action: "reuse", attempt: existing };
  }
  if (existing.state === "uncertain") {
    // A previous submit may have created an order we never saw.
    return { action: "reconcile_first", attempt: existing };
  }
  return { action: "create",
    attempt: { key: mintKey(), fingerprint, state: "pending" } };
}

const STORAGE_KEY = "velune-checkout-attempt";

export function loadAttempt(): CheckoutAttempt | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CheckoutAttempt) : null;
  } catch { return null; }
}
export function saveAttempt(attempt: CheckoutAttempt | null) {
  try {
    if (attempt) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attempt));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* session storage unavailable: key lives in memory only */ }
}
