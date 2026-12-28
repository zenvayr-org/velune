"use client";
import { useMemo } from "react";
import { applyCatalogOverrides } from "@/lib/admin";
import { mockProducts } from "@/lib/mock-data";
import { useVeluneStore } from "@/store/useVeluneStore";
/** Storefront catalog = seed + admin overrides/custom products (Step 11). */
export function useCatalog() {
  const overrides = useVeluneStore((s) => s.productOverrides);
  const custom = useVeluneStore((s) => s.customProducts);
  return useMemo(() => applyCatalogOverrides(mockProducts, overrides, custom), [overrides, custom]);
}
