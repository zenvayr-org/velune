"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { applyCatalogOverrides } from "@/lib/admin";
import {
  STORE_API_ENABLED, storeApi, type ApiCollection,
} from "@/lib/api/store-client";
import { mockProducts } from "@/lib/mock-data";
import type { Product } from "@/lib/types";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Storefront catalog (Phase 7.1).
 * - Deployed demo (default): seed catalog + local admin overrides.
 * - API mode: real FastAPI catalog via the /api/store proxy. The full
 *   catalog (all pages) backs facets/home/quick-view; catalog pages use
 *   server-filtered pages via storeApi.listProductsPage. Refresh is
 *   explicit (after admin edits, on retry, on window focus when stale);
 *   obsolete in-flight responses are aborted/ignored. On error the
 *   catalog is empty with a retryable status — never silent mock data.
 */
type CatalogStatus = "mock" | "loading" | "ready" | "error";
let remoteProducts: Product[] | null = null;
let remoteCollections: ApiCollection[] | null = null;
let remoteStatus: CatalogStatus = STORE_API_ENABLED ? "loading" : "mock";
let remoteError: string | null = null;
let lastLoadedAt = 0;
let generation = 0;
let inFlight: AbortController | null = null;
const listeners = new Set<() => void>();
function emit() { listeners.forEach((l) => l()); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function refreshCatalog(force = false): Promise<void> {
  if (!STORE_API_ENABLED) return;
  if (!force && remoteStatus === "ready"
      && Date.now() - lastLoadedAt < 30_000) return;
  const gen = ++generation;
  inFlight?.abort();
  const controller = new AbortController();
  inFlight = controller;
  if (remoteProducts === null) {
    remoteStatus = "loading";
    emit();
  }
  try {
    const [products, collections] = await Promise.all([
      storeApi.listProducts(controller.signal),
      storeApi.collections(controller.signal).catch(() => []),
    ]);
    if (gen !== generation) return;
    remoteProducts = products;
    remoteCollections = collections;
    remoteStatus = "ready";
    remoteError = null;
    lastLoadedAt = Date.now();
    emit();
  } catch (err) {
    if (gen !== generation || (err as Error)?.name === "AbortError") return;
    remoteStatus = "error";
    remoteError = err instanceof Error ? err.message : "Catalog failed to load.";
    if (remoteProducts === null) remoteProducts = [];
    emit();
  }
}

let started = false;
function ensureRemoteCatalog() {
  if (!STORE_API_ENABLED || started) return;
  started = true;
  void refreshCatalog(true);
  window.addEventListener("focus", () => void refreshCatalog());
}

export function useCatalogStatus(): {
  status: CatalogStatus; error: string | null; retry: () => void;
} {
  useEffect(ensureRemoteCatalog, []);
  const status = useSyncExternalStore(
    subscribe, () => remoteStatus, () => remoteStatus);
  const error = useSyncExternalStore(
    subscribe, () => remoteError, () => remoteError);
  return { status, error, retry: () => void refreshCatalog(true) };
}

export function useRemoteCollections(): ApiCollection[] | null {
  useEffect(ensureRemoteCatalog, []);
  return useSyncExternalStore(
    subscribe, () => remoteCollections, () => remoteCollections);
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
