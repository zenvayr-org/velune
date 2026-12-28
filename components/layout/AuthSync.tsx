"use client";
import { SessionProvider, useSession } from "next-auth/react";
import { useEffect, useRef, type ReactNode } from "react";
import { clearServerState, initServerState } from "@/lib/api/server-state";
import { STORE_API_ENABLED } from "@/lib/api/store-client";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Phase 7.2 session sync (API mode only): mirrors the Auth.js session into
 * the UI store for header display and drives the server-state engine —
 * guest cart load/merge-once on login, account cart/wishlist/outfits
 * load, and full private-state clearing on logout or account switch so
 * the next customer (or the Back button) cannot reveal prior data.
 * Identity here is display-only; FastAPI enforces everything.
 */
function Sync() {
  const { data: session, status } = useSession();
  const setUser = useVeluneStore((s) => s.setUser);
  const previousUser = useRef<string | null>(null);

  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    if (status === "authenticated" && session?.user) {
      if (previousUser.current && previousUser.current !== session.user.id) {
        clearServerState();
      }
      previousUser.current = session.user.id;
      setUser({
        id: session.user.id,
        name: session.user.name ?? "VÉLUNE customer",
        email: session.user.email ?? "",
        provider: session.user.provider === "google" ? "google" : "credentials",
      });
      void initServerState(session.user.id);
    } else if (status === "unauthenticated") {
      if (previousUser.current) {
        previousUser.current = null;
        clearServerState();
      }
      void initServerState(null);
    }
  }, [status, session, setUser]);

  return null;
}

export default function AuthSync({ children }: { children: ReactNode }) {
  if (!STORE_API_ENABLED) return <>{children}</>;
  return (
    <SessionProvider>
      <Sync />
      {children}
    </SessionProvider>
  );
}
