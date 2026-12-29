"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { RouteShell } from "@/components/RoutePage";
import { StoreApiError, accountApi } from "@/lib/api/store-client";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setMessage("Use at least 10 characters with letters and numbers.");
      return;
    }
    if (password !== confirm) {
      setMessage("Passwords do not match.");
      return;
    }
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    if (!token) {
      setMessage("This reset link is missing its token.");
      return;
    }
    setBusy(true);
    try {
      await accountApi.resetPassword(token, password);
      setDone(true);
      setMessage("Password reset. Every previous session was signed out — sign in with your new password.");
    } catch (err) {
      setMessage(err instanceof StoreApiError ? err.message
        : "Reset failed. Request a new link from the account page.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <RouteShell eyebrow="Account" title="Reset your" italic="password."
      intro="Choose a new password for your VÉLUNE account."
      stepNote="Reset links expire in 1 hour and work once.">
      <form onSubmit={submit} noValidate
        className="surface-panel mt-12 max-w-xl rounded-[4px] p-8 sm:p-10">
        {message && <p role="status" className="mb-5 rounded-[4px] bg-[#fffdfa] px-4 py-3 text-sm text-ink-soft">{message}</p>}
        {!done && (
          <>
            <div className="grid gap-5">
              <div>
                <label htmlFor="reset-new" className="eyebrow text-ink-muted">New password</label>
                <input id="reset-new" type="password" autoComplete="new-password"
                  value={password} onChange={(e) => setPassword(e.target.value)}
                  className="surface-soft mt-2 h-12 w-full rounded-[4px] px-4 text-[15px] outline-none" />
              </div>
              <div>
                <label htmlFor="reset-confirm" className="eyebrow text-ink-muted">Confirm password</label>
                <input id="reset-confirm" type="password" autoComplete="new-password"
                  value={confirm} onChange={(e) => setConfirm(e.target.value)}
                  className="surface-soft mt-2 h-12 w-full rounded-[4px] px-4 text-[15px] outline-none" />
              </div>
            </div>
            <button type="submit" disabled={busy}
              className="mt-7 inline-flex h-11 cursor-pointer items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50">
              {busy ? "Please wait…" : "Reset password"}
            </button>
          </>
        )}
        {done && (
          <Link href="/account"
            className="inline-flex h-11 items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">
            Go to sign in
          </Link>
        )}
      </form>
    </RouteShell>
  );
}
