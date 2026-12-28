/** Phase 7.3 typed AI failure states (pure; re-exported by store-client). */
export type AiFailureKind =
  | "rate_limited" | "unavailable" | "canceled" | "invalid" | "error";
export function classifyAiFailure(err: unknown): {
  kind: AiFailureKind; message: string; retryAfterSeconds: number | null;
} {
  if ((err as Error)?.name === "AbortError") {
    return { kind: "canceled", retryAfterSeconds: null,
      message: "Search cancelled — nothing was sent further." };
  }
  if (typeof (err as { status?: unknown })?.status === "number") {
    if ((err as { status: number }).status === 429) return { kind: "rate_limited",
      retryAfterSeconds: (err as { retryAfterSeconds?: number | null }).retryAfterSeconds ?? null,
      message: "Too many requests just now — wait a moment and retry. "
        + "Browsing, cart and checkout still work." };
    if ((err as { status: number }).status === 503 || (err as { status: number }).status === 0) return { kind: "unavailable",
      retryAfterSeconds: (err as { retryAfterSeconds?: number | null }).retryAfterSeconds ?? null,
      message: "That AI feature is unavailable right now. No matches were "
        + "invented — browsing, cart and checkout still work." };
    if ((err as { status: number }).status === 413 || (err as { status: number }).status === 422) return { kind: "invalid",
      retryAfterSeconds: null, message: (err as Error).message };
    return { kind: "error", retryAfterSeconds: (err as { retryAfterSeconds?: number | null }).retryAfterSeconds ?? null,
             message: (err as Error).message };
  }
  return { kind: "error", retryAfterSeconds: null,
    message: "Something went wrong. Please retry." };
}

