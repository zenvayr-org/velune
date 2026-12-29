"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { RouteShell } from "@/components/RoutePage";
import { StoreApiError, accountApi } from "@/lib/api/store-client";

export default function VerifyEmailPage() {
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const [message, setMessage] = useState("Verifying your email…");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    if (!token) {
      queueMicrotask(() => {
        setState("failed");
        setMessage("This verification link is missing its token.");
      });
      return;
    }
    accountApi.verifyEmail(token)
      .then(() => {
        setState("done");
        setMessage("Your email is verified. You can sign in now.");
      })
      .catch((err) => {
        setState("failed");
        setMessage(err instanceof StoreApiError ? err.message
          : "Verification failed. Request a new link from the account page.");
      });
  }, []);

  return (
    <RouteShell eyebrow="Account" title="Verify your" italic="email."
      intro="One step between registration and your first sign-in."
      stepNote="Verification links expire in 24 hours and work once.">
      <div className="surface-panel mt-12 max-w-xl rounded-[4px] p-8 sm:p-10" role="status">
        <p className="text-[15px] leading-relaxed text-ink-soft">{message}</p>
        {state !== "working" && (
          <Link href="/account"
            className="mt-6 inline-flex h-11 items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">
            Go to sign in
          </Link>
        )}
      </div>
    </RouteShell>
  );
}
