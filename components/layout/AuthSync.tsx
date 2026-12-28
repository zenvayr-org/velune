"use client";
import { SessionProvider, useSession } from "next-auth/react";
import { useEffect, useRef, type ReactNode } from "react";
import { STORE_API_ENABLED, customerApi } from "@/lib/api/store-client";
import { useVeluneStore } from "@/store/useVeluneStore";

const GUEST_CART_KEY = "velune-guest-cart";

/**
 * Phase 4 session sync (API mode only): mirrors the Auth.js session into
 * the UI store for header/account display, merges the guest cart into the
 * customer cart exactly once per sign-in (reporting stock adjustments),
 * and clears private slices when the session ends. Identity/roles here
 * are display-only; FastAPI enforces everything from the database.
 */
function Sync() {
  const { data: session, status } = useSession();
  const setUser = useVeluneStore((s) => s.setUser);
  const clearPrivateData = useVeluneStore((s) => s.clearPrivateData);
  const notify = useVeluneStore((s) => s.notify);
  const mergedFor = useRef<string>("");

  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    if (status === "authenticated" && session?.user) {
      setUser({
        id: session.user.id,
        name: session.user.name ?? "VÉLUNE customer",
        email: session.user.email ?? "",
        provider: session.user.provider === "google" ? "google" : "credentials",
      });
      const mergeKey = session.user.id;
      if (mergedFor.current !== mergeKey) {
        mergedFor.current = mergeKey;
        (async () => {
          try {
            const saved = JSON.parse(
              localStorage.getItem(GUEST_CART_KEY) ?? "null") as
              { id: string; token: string } | null;
            if (!saved) return;
            const merged = await customerApi.mergeGuestCart(saved.id, saved.token);
            localStorage.removeItem(GUEST_CART_KEY);
            if (merged.adjustments.length) {
              notify("Bag adjusted to available stock",
                merged.adjustments.map((x) => `${x.sku}: kept ${x.kept} of ${x.wanted}`).join(" · "));
            } else if (merged.items.length) {
              notify("Guest bag merged", "Your pieces are saved to your account cart.");
            }
          } catch {
            // Guest cart may already be merged/expired; local bag is kept.
            localStorage.removeItem(GUEST_CART_KEY);
          }
        })();
      }
    } else if (status === "unauthenticated") {
      mergedFor.current = "";
      const current = useVeluneStore.getState().user;
      if (current && (current.provider === "credentials"
          || current.provider === "google")) {
        clearPrivateData();
      }
    }
  }, [status, session, setUser, clearPrivateData, notify]);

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
