"use client";

import { useEffect } from "react";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Rehydrates the persisted bag/wishlist/saved looks after mount
 * (Step 3 polish). skipHydration in the store keeps server and first
 * client render identical; this restores localStorage state right after.
 */
export default function StoreHydration() {
  useEffect(() => {
    void useVeluneStore.persist.rehydrate();
  }, []);
  return null;
}
