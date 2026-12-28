"use client";
import { useEffect, useRef, useState } from "react";
import { STORE_API_ENABLED, storeApi } from "@/lib/api/store-client";
import { useCatalogStatus } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";

const CART_KEY = "velune-guest-cart";

/**
 * Phase 3 dev integration (only when NEXT_PUBLIC_STORE_API_ENABLED=1):
 * mirrors the local bag into a real guest cart on FastAPI (variantId = SKU)
 * and surfaces catalog loading/error states. Renders nothing in the
 * deployed demo. Account/admin pages remain labelled previews until
 * Phase 4 authentication.
 */
export default function StoreApiSync() {
  const bag = useVeluneStore((s) => s.bag);
  const { status, error } = useCatalogStatus();
  const [syncError, setSyncError] = useState<string | null>(null);
  const synced = useRef<string>("");

  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    const signature = JSON.stringify(bag);
    if (signature === synced.current) return;
    synced.current = signature;
    (async () => {
      try {
        let saved = JSON.parse(localStorage.getItem(CART_KEY) ?? "null") as
          { id: string; token: string } | null;
        if (!saved) {
          const cart = await storeApi.createGuestCart();
          if (!cart.guest_token) throw new Error("Guest cart token missing.");
          saved = { id: cart.id, token: cart.guest_token };
          localStorage.setItem(CART_KEY, JSON.stringify(saved));
        }
        const server = await storeApi.getCart(saved.id, saved.token);
        const serverQty = new Map(server.items.map((i) => [i.sku, i.quantity]));
        for (const item of bag) {
          if (serverQty.get(item.variantId) !== item.quantity) {
            if (serverQty.has(item.variantId)) {
              await storeApi.setCartItem(saved.id, saved.token, item.variantId, item.quantity);
            } else {
              await storeApi.addCartItem(saved.id, saved.token, item.variantId, item.quantity);
            }
          }
          serverQty.delete(item.variantId);
        }
        for (const sku of serverQty.keys()) {
          await storeApi.removeCartItem(saved.id, saved.token, sku);
        }
        setSyncError(null);
      } catch (err) {
        synced.current = "";
        setSyncError(err instanceof Error ? err.message : "Cart sync failed.");
      }
    })();
  }, [bag]);

  if (!STORE_API_ENABLED) return null;
  if (status === "loading") {
    return <div role="status" className="bg-[#1c1220] px-4 py-2 text-center text-xs text-white">
      Loading live catalog from the development store API…
    </div>;
  }
  const message = status === "error" ? error : syncError;
  if (!message) return null;
  return (
    <div role="alert" className="bg-[#7a1020] px-4 py-2 text-center text-xs text-white">
      Store API error: {message} (development backend — check FastAPI is running)
    </div>
  );
}
