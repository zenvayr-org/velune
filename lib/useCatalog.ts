"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { applyCatalogOverrides } from "@/lib/admin";
import { STORE_API_ENABLED, storeApi } from "@/lib/api/store-client";
import { mockProducts } from "@/lib/mock-data";
import type { Product } from "@/lib/types";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Storefront catalog.
 * - Deployed demo (default): seed catalog + local admin overrides.
 * - Local dev with NEXT_PUBLIC_STORE_API_ENABLED=1: real FastAPI catalog
 *   via /api/store proxy. Loading/error are exposed via useCatalogStatus();
 *   on error the catalog is empty (no silent fake fallback).
 */
type CatalogStatus = "mock" | "loading" | "ready" | "error";
let remoteProducts: Product[] | null = null;
let remoteStatus: CatalogStatus = STORE_API_ENABLED ? "loading" : "mock";
let remoteError: string | null = null;
const listeners = new Set<() => void>();
function emit() { listeners.forEach((l) => l()); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let fetchStarted = false;
function ensureRemoteCatalog() {
  if (!STORE_API_ENABLED || fetchStarted) return;
  fetchStarted = true;
  storeApi.listProducts()
    .then((products) => { remoteProducts = products; remoteStatus = "ready"; emit(); })
    .catch((err: Error) => {
      remoteProducts = []; remoteStatus = "error"; remoteError = err.message; emit();
    });
}

export function useCatalogStatus(): { status: CatalogStatus; error: string | null } {
  useEffect(ensureRemoteCatalog, []);
  const status = useSyncExternalStore(subscribe, () => remoteStatus, () => remoteStatus);
  const error = useSyncExternalStore(subscribe, () => remoteError, () => remoteError);
  return { status, error };
}

export function useCatalog() {
  const overrides = useVeluneStore((s) => s.productOverrides);
  const custom = useVeluneStore((s) => s.customProducts);
  useEffect(ensureRemoteCatalog, []);
  const remote = useSyncExternalStore(
    subscribe, () => remoteProducts, () => remoteProducts);
  return useMemo(() => {
    if (STORE_API_ENABLED) return remote ?? [];
    return applyCatalogOverrides(mockProducts, overrides, custom);
  }, [remote, overrides, custom]);
}
