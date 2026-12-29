"use client";
import { useEffect } from "react";
import {
  reconcileBag, reconcileSavedOutfits, reconcileWishlist,
} from "@/lib/api/server-state";
import { STORE_API_ENABLED } from "@/lib/api/store-client";
import { useCatalogStatus } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Phase 7.1/7.2 (API mode only): catalog loading/error banner with retry,
 * and reconciliation of optimistic bag/wishlist/saved-outfit edits to
 * FastAPI (server is source of truth; failures roll back via refetch).
 * Renders nothing in the deployed demo.
 */
export default function StoreApiSync() {
  const bag = useVeluneStore((s) => s.bag);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const savedOutfits = useVeluneStore((s) => s.savedOutfits);
  const { status, error, retry } = useCatalogStatus();

  useEffect(() => {
    if (STORE_API_ENABLED) void reconcileBag(bag);
  }, [bag]);
  useEffect(() => {
    if (STORE_API_ENABLED) void reconcileWishlist(wishlist);
  }, [wishlist]);
  useEffect(() => {
    if (STORE_API_ENABLED) void reconcileSavedOutfits(savedOutfits);
  }, [savedOutfits]);

  if (!STORE_API_ENABLED) return null;
  if (status === "loading") {
    return (
      <div role="status"
        className="bg-[#1c1220] px-4 py-2 text-center text-xs text-white">
        Loading live catalog from the development store API…
      </div>
    );
  }
  if (status !== "error" || !error) return null;
  return (
    <div role="alert"
      className="flex flex-wrap items-center justify-center gap-3 bg-[#7a1020] px-4 py-2 text-center text-xs text-white">
      <span>
        Store API error: {error} The live catalog could not be loaded —
        no demo data is shown instead.
      </span>
      <button type="button" onClick={retry}
        className="cursor-pointer rounded-[3px] bg-white/15 px-4 py-1 font-medium transition hover:bg-white/30">
        Retry
      </button>
    </div>
  );
}
