"use client";
import type { BagItem, SavedOutfit } from "@/lib/types";
import { useVeluneStore } from "@/store/useVeluneStore";
import {
  STORE_API_ENABLED, StoreApiError, customerApi, storeApi,
  type ApiCart, type ApiSavedLook,
} from "./store-client";

/**
 * Phase 7.2 server-state engine (API mode only).
 * FastAPI owns cart lines/quantities/prices, wishlist and saved outfits;
 * Zustand is a transient mirror for rendering. Local optimistic edits are
 * reconciled to the server through one serialized queue; on failure the
 * server state is refetched and re-applied (rollback), so the UI never
 * keeps quantities/prices the server rejected. Guest state is scoped to
 * the server-issued guest cart token; on login the guest cart merges
 * exactly once (backend merge is idempotent) and guest wishlist/outfits
 * are pushed to the account. Logout bumps a generation counter so
 * in-flight personal responses are discarded, and clears private state.
 */
const GUEST_CART_KEY = "velune-guest-cart";

let authUserId: string | null = null;
let initializedFor: string | null = null; // "guest" | user id
let generation = 0;
let cartId: string | null = null;
let guestToken: string | undefined;
let queue: Promise<void> = Promise.resolve();
let bagSignature = "[]";
let wishlistSignature = "[]";
let outfitsSignature = "[]";
let knownOutfitIds = new Set<string>();

const bagSig = (bag: BagItem[]) => JSON.stringify(
  [...bag].sort((a, b) => a.variantId.localeCompare(b.variantId)));
const listSig = (xs: string[]) => JSON.stringify([...xs].sort());
const outfitSig = (xs: SavedOutfit[]) => JSON.stringify(
  xs.map((o) => o.id).sort());

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(() => undefined, () => undefined);
  return run;
}

function notify(title: string, message?: string) {
  useVeluneStore.getState().notify(title, message);
}

export function applyServerCart(cart: ApiCart) {
  cartId = cart.id;
  const bag: BagItem[] = cart.items.map((i) => ({
    productId: i.product_slug, variantId: i.sku, quantity: i.quantity,
  }));
  bagSignature = bagSig(bag);
  const store = useVeluneStore.getState();
  store.setBag(bag);
  store.setServerCart({
    id: cart.id, currency: cart.currency, status: cart.status,
    subtotalMinor: cart.totals.subtotal_minor,
    discountMinor: cart.totals.discount_minor,
    shippingMinor: cart.totals.shipping_minor,
    taxMinor: cart.totals.tax_minor ?? 0,
    totalMinor: cart.totals.total_minor,
    couponCode: cart.totals.coupon_code,
  });
  store.setDiscountCode(cart.totals.coupon_code ?? "");
}

function applyWishlist(slugs: string[]) {
  wishlistSignature = listSig(slugs);
  useVeluneStore.getState().setWishlist(slugs);
}

function outfitFromApi(look: ApiSavedLook): SavedOutfit {
  return {
    id: look.id, title: look.title,
    productIds: look.items.map((i) => i.product_slug),
    variantIds: look.items.map((i) => i.sku),
    total: (look.total_minor_snapshot ?? 0) / 100,
    source: look.source === "atelier" ? "atelier" : "stylist",
    createdAt: look.created_at ?? new Date().toISOString(),
  };
}

function applyOutfits(looks: ApiSavedLook[]) {
  const outfits = looks.map(outfitFromApi);
  knownOutfitIds = new Set(outfits.map((o) => o.id));
  outfitsSignature = outfitSig(outfits);
  useVeluneStore.getState().setSavedOutfits(outfits);
}

function savedGuestCart(): { id: string; token: string } | null {
  try {
    return JSON.parse(localStorage.getItem(GUEST_CART_KEY) ?? "null");
  } catch {
    return null;
  }
}

async function ensureCart(): Promise<{ id: string; token?: string }> {
  if (authUserId) {
    if (!cartId) {
      const cart = await customerApi.createCart();
      cartId = cart.id;
    }
    return { id: cartId };
  }
  if (cartId && guestToken) return { id: cartId, token: guestToken };
  const saved = savedGuestCart();
  if (saved) {
    cartId = saved.id;
    guestToken = saved.token;
    return { id: saved.id, token: saved.token };
  }
  const cart = await storeApi.createGuestCart();
  if (!cart.guest_token) throw new Error("Guest cart token missing.");
  cartId = cart.id;
  guestToken = cart.guest_token;
  localStorage.setItem(GUEST_CART_KEY,
    JSON.stringify({ id: cart.id, token: cart.guest_token }));
  return { id: cart.id, token: cart.guest_token };
}

/** Stale cart: converted by checkout, merged on login, or gone. */
function isStaleCart(err: unknown): boolean {
  return err instanceof StoreApiError
    && (err.code === "cart_not_active" || [404, 409, 410].includes(err.status));
}

/** Drop the stale cart reference and create a fresh active cart. */
async function freshCart(): Promise<{ id: string; token?: string }> {
  cartId = null;
  guestToken = undefined;
  try { localStorage.removeItem(GUEST_CART_KEY); } catch { /* noop */ }
  if (authUserId) {
    const cart = await customerApi.createCart();
    cartId = cart.id;
    return { id: cart.id };
  }
  const cart = await storeApi.createGuestCart();
  if (!cart.guest_token) throw new Error("Guest cart token missing.");
  cartId = cart.id;
  guestToken = cart.guest_token;
  localStorage.setItem(GUEST_CART_KEY,
    JSON.stringify({ id: cart.id, token: cart.guest_token }));
  return { id: cart.id, token: cart.guest_token };
}

async function refetchCart() {
  const { id, token } = await ensureCart();
  applyServerCart(await storeApi.getCart(id, token));
}

/** Load server state for the current principal. Safe to call repeatedly:
 *  repeat login/refresh re-reads the same cart, never re-adds items. */
export function initServerState(userId: string | null): Promise<void> {
  if (!STORE_API_ENABLED) return Promise.resolve();
  const key = userId ?? "guest";
  if (initializedFor === key) return queue;
  initializedFor = key;
  authUserId = userId;
  const gen = generation;
  return enqueue(async () => {
    try {
      if (userId) {
        // Merge the guest cart once; backend merge is idempotent, and the
        // guest credential is dropped either way so refresh cannot re-merge.
        const guest = savedGuestCart();
        let merged: ApiCart | null = null;
        if (guest) {
          try {
            merged = await customerApi.mergeGuestCart(guest.id, guest.token);
          } catch (err) {
            if (!(err instanceof StoreApiError
                  && [404, 409].includes(err.status))) throw err;
          }
          localStorage.removeItem(GUEST_CART_KEY);
          guestToken = undefined;
          cartId = null;
        }
        if (gen !== generation) return;
        if (merged) {
          applyServerCart(merged);
          const adjustments = merged.adjustments ?? [];
          if (adjustments.length) {
            notify("Bag adjusted to available stock",
              adjustments.map((x) =>
                `${x.sku}: kept ${x.kept} of ${x.wanted}`).join(" · "));
          } else if (merged.items.length && !merged.already_merged) {
            notify("Guest bag merged",
              "Your pieces are saved to your account cart.");
          }
        } else {
          cartId = null;
          applyServerCart(await customerApi.createCart());
        }
        // Push guest wishlist/outfits gathered before sign-in, then load
        // the account's authoritative lists.
        const local = useVeluneStore.getState();
        for (const slug of local.wishlist) {
          await customerApi.addWishlist(slug).catch(() => undefined);
        }
        for (const outfit of local.savedOutfits) {
          if (!knownOutfitIds.has(outfit.id)) {
            await createOutfitOnServer(outfit).catch(() => undefined);
          }
        }
        if (gen !== generation) return;
        const [wishlist, looks] = await Promise.all([
          customerApi.wishlist(), customerApi.savedLooks(),
        ]);
        if (gen !== generation) return;
        applyWishlist(wishlist.map((p) => p.slug));
        applyOutfits(looks);
      } else {
        const guest = savedGuestCart();
        if (guest) {
          cartId = guest.id;
          guestToken = guest.token;
          try {
            const existing = await storeApi.getCart(guest.id, guest.token);
            if (existing.status !== "active") {
              throw new StoreApiError(409, "cart_not_active",
                `Cart is ${existing.status}.`);
            }
            applyServerCart(existing);
          } catch (err) {
            if (err instanceof StoreApiError
                && [404, 409, 410].includes(err.status)) {
              localStorage.removeItem(GUEST_CART_KEY);
              cartId = null;
              guestToken = undefined;
              applyServerCart({
                id: guest.id, status: "active", currency: "USD", items: [],
                totals: { subtotal_minor: 0, discount_minor: 0,
                  shipping_minor: 0, total_minor: 0, coupon_code: null },
              });
              cartId = null;
              useVeluneStore.getState().setServerCart(null);
            } else throw err;
          }
        }
      }
    } catch (err) {
      if (gen !== generation) return;
      notify("Store API unavailable",
        err instanceof Error ? err.message
          : "Your bag could not be loaded from the server.");
    }
  });
}

/** Logout / account switch: cancel personal work and clear private state
 *  so customer B can never see customer A's data (incl. via Back). */
export function clearServerState() {
  generation += 1;
  initializedFor = null;
  authUserId = null;
  cartId = null;
  guestToken = undefined;
  bagSignature = "[]";
  wishlistSignature = "[]";
  outfitsSignature = "[]";
  knownOutfitIds = new Set();
  try { localStorage.removeItem(GUEST_CART_KEY); } catch { /* noop */ }
  useVeluneStore.getState().clearPrivateData();
}

export function reconcileBag(bag: BagItem[]): Promise<void> {
  if (!STORE_API_ENABLED || bagSig(bag) === bagSignature) {
    return Promise.resolve();
  }
  const wanted = bag.map((i) => ({ ...i }));
  return enqueue(async () => {
    if (bagSig(wanted) === bagSignature) return;
    const gen = generation;
    const syncTo = async (id: string, token?: string) => {
      const server = await storeApi.getCart(id, token);
      if (server.status !== "active") {
        throw new StoreApiError(409, "cart_not_active",
          `Cart is ${server.status}.`);
      }
      const serverQty = new Map(server.items.map((i) => [i.sku, i.quantity]));
      let cart = server;
      for (const item of wanted) {
        if (serverQty.get(item.variantId) !== item.quantity) {
          cart = serverQty.has(item.variantId)
            ? await storeApi.setCartItem(id, token, item.variantId, item.quantity)
            : await storeApi.addCartItem(id, token, item.variantId, item.quantity);
        }
        serverQty.delete(item.variantId);
      }
      for (const sku of serverQty.keys()) {
        cart = await storeApi.removeCartItem(id, token, sku);
      }
      return cart;
    };
    try {
      const { id, token } = await ensureCart();
      let cart: ApiCart;
      try {
        cart = await syncTo(id, token);
      } catch (err) {
        if (!isStaleCart(err)) throw err;
        // Converted/merged cart reused after checkout or login merge:
        // start a fresh cart and replay the wanted bag once.
        const fresh = await freshCart();
        cart = await syncTo(fresh.id, fresh.token);
      }
      if (gen !== generation) return;
      applyServerCart(cart);
    } catch (err) {
      if (gen !== generation) return;
      notify("Bag not updated",
        err instanceof Error ? err.message : "The server rejected that change.");
      await refetchCart().catch(() => undefined);
    }
  });
}

export function reconcileWishlist(wishlist: string[]): Promise<void> {
  if (!STORE_API_ENABLED || !authUserId
      || listSig(wishlist) === wishlistSignature) {
    return Promise.resolve();
  }
  const wanted = [...wishlist];
  return enqueue(async () => {
    if (listSig(wanted) === wishlistSignature) return;
    const gen = generation;
    try {
      const current = (await customerApi.wishlist()).map((p) => p.slug);
      for (const slug of wanted) {
        if (!current.includes(slug)) await customerApi.addWishlist(slug);
      }
      for (const slug of current) {
        if (!wanted.includes(slug)) await customerApi.removeWishlist(slug);
      }
      if (gen !== generation) return;
      applyWishlist(wanted);
    } catch (err) {
      if (gen !== generation) return;
      notify("Wishlist not updated",
        err instanceof Error ? err.message : "The server rejected that change.");
      const fresh = await customerApi.wishlist().catch(() => null);
      if (fresh && gen === generation) {
        applyWishlist(fresh.map((p) => p.slug));
      }
    }
  });
}

async function variantIdsFor(outfit: SavedOutfit): Promise<string[]> {
  if (outfit.variantIds?.length) return outfit.variantIds;
  const skus: string[] = [];
  for (const slug of outfit.productIds) {
    const product = await storeApi.getProduct(slug);
    const variant = product.variants.find((v) => v.stock > 0)
      ?? product.variants[0];
    if (variant) skus.push(variant.id);
  }
  return skus;
}

async function createOutfitOnServer(outfit: SavedOutfit) {
  const skus = await variantIdsFor(outfit);
  if (!skus.length) throw new Error("Saved outfit has no orderable variants.");
  return customerApi.createSavedLook(
    outfit.title, outfit.source,
    skus.map((sku) => ({ sku, quantity: 1 })));
}

export function reconcileSavedOutfits(
  outfits: SavedOutfit[],
): Promise<void> {
  if (!STORE_API_ENABLED || !authUserId
      || outfitSig(outfits) === outfitsSignature) {
    return Promise.resolve();
  }
  const wanted = outfits.map((o) => ({ ...o }));
  return enqueue(async () => {
    if (outfitSig(wanted) === outfitsSignature) return;
    const gen = generation;
    try {
      for (const outfit of wanted) {
        if (!knownOutfitIds.has(outfit.id)) {
          await createOutfitOnServer(outfit);
        }
      }
      const wantedIds = new Set(wanted.map((o) => o.id));
      for (const id of knownOutfitIds) {
        if (!wantedIds.has(id)) await customerApi.deleteSavedLook(id);
      }
      if (gen !== generation) return;
      applyOutfits(await customerApi.savedLooks());
    } catch (err) {
      if (gen !== generation) return;
      notify("Saved outfits not updated",
        err instanceof Error ? err.message : "The server rejected that change.");
      const fresh = await customerApi.savedLooks().catch(() => null);
      if (fresh && gen === generation) applyOutfits(fresh);
    }
  });
}

/** Apply a cart returned by another server operation (coupon, checkout,
 *  saved-look add) as the new authoritative mirror. */
export function syncCartFromServer(cart: ApiCart) {
  if (STORE_API_ENABLED) applyServerCart(cart);
}

export function currentCartRef(): { id: string; token?: string } | null {
  if (cartId) return { id: cartId, token: guestToken };
  const saved = savedGuestCart();
  return saved ? { id: saved.id, token: saved.token } : null;
}

/** Phase 7.3 atomic look add (API mode): one bulk request — the server
 *  adds every line or none, so a sold-out piece never half-fills the bag.
 *  Throws StoreApiError with per-SKU problems in details on rejection. */
export function addLookAtomic(
  items: { sku: string; quantity: number }[],
): Promise<ApiCart> {
  return enqueue(async () => {
    const { id, token } = await ensureCart();
    let cart: ApiCart;
    try {
      cart = await storeApi.bulkAddCartItems(id, token, items);
    } catch (err) {
      if (!isStaleCart(err)) throw err;
      const fresh = await freshCart();
      cart = await storeApi.bulkAddCartItems(fresh.id, fresh.token, items);
    }
    applyServerCart(cart);
    return cart;
  });
}
