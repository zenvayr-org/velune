import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { BagItem, DemoOrder, OrderStatus, Product, SavedOutfit } from "@/lib/types";
import { DEFAULT_PREFERENCES, type Address, type DemoUser, type Preferences } from "../lib/account.ts";
import { DEFAULT_COUPONS, DEFAULT_SETTINGS, type Coupon, type ProductOverride, type StoreSettings } from "../lib/admin.ts";

export interface Toast {
  id: number;
  title: string;
  message?: string;
}

interface VeluneState {
  bag: BagItem[];
  wishlist: string[];
  savedLooks: string[];
  savedOutfits: SavedOutfit[];
  recentlyViewed: string[];
  searchHistory: string[];
  demoOrders: DemoOrder[];
  discountCode: string;
  shippingMethod: "standard" | "express";
  user: DemoUser | null;
  addresses: Address[];
  preferences: Preferences;
  productOverrides: Record<string, ProductOverride>;
  customProducts: Product[];
  coupons: Coupon[];
  orderStatuses: Record<string, OrderStatus>;
  reviewStates: Record<string, string>;
  storeSettings: StoreSettings;
  extraCategories: string[];
  setExtraCategories: (c: string[]) => void;
  setUser: (user: DemoUser | null) => void;
  clearPrivateData: () => void;
  updateProfile: (name: string, email: string) => void;
  saveAddress: (address: Address) => void;
  removeAddress: (id: string) => void;
  setPreferences: (p: Preferences) => void;
  setProductOverride: (id: string, o: ProductOverride) => void;
  addCustomProduct: (p: Product) => void;
  resetCatalog: () => void;
  setCoupons: (c: Coupon[]) => void;
  setOrderStatus: (id: string, status: OrderStatus) => void;
  setReviewState: (id: string, status: string) => void;
  setStoreSettings: (s: StoreSettings) => void;
  toasts: Toast[];
  /** Phase 7.2: server cart snapshot (totals/prices) in API mode.
   *  Transient only — never persisted; FastAPI is the source of truth. */
  serverCart: {
    id: string; currency: string; status: string;
    subtotalMinor: number; discountMinor: number;
    shippingMinor: number; taxMinor: number; totalMinor: number;
    couponCode: string | null;
  } | null;
  setServerCart: (cart: VeluneState["serverCart"]) => void;
  setBag: (bag: BagItem[]) => void;
  setWishlist: (wishlist: string[]) => void;
  setSavedOutfits: (outfits: SavedOutfit[]) => void;
  bagOpen: boolean;
  setBagOpen: (open: boolean) => void;
  quickViewId: string | null;
  setQuickViewId: (productId: string | null) => void;
  addToBag: (productId: string, variantId: string, quantity?: number) => void;
  removeFromBag: (productId: string, variantId: string) => void;
  setQuantity: (productId: string, variantId: string, quantity: number) => void;
  toggleWishlist: (productId: string) => void;
  toggleSavedLook: (lookId: string) => void;
  saveOutfit: (outfit: Omit<SavedOutfit, "id" | "createdAt">) => void;
  removeSavedOutfit: (id: string) => void;
  recordView: (productId: string) => void;
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;
  addDemoOrder: (order: DemoOrder) => void;
  clearBag: () => void;
  setDiscountCode: (code: string) => void;
  setShippingMethod: (method: "standard" | "express") => void;
  notify: (title: string, message?: string) => void;
  dismissToast: (id: number) => void;
}

let toastId = 0;

/** Slice of state persisted to localStorage (Step 3 polish). */
export interface PersistedVeluneState {
  bag: BagItem[];
  wishlist: string[];
  savedLooks: string[];
  savedOutfits: SavedOutfit[];
  recentlyViewed: string[];
  searchHistory: string[];
  demoOrders: DemoOrder[];
  discountCode: string;
  shippingMethod: "standard" | "express";
  user: DemoUser | null;
  addresses: Address[];
  preferences: Preferences;
  productOverrides: Record<string, ProductOverride>;
  customProducts: Product[];
  coupons: Coupon[];
  orderStatuses: Record<string, OrderStatus>;
  reviewStates: Record<string, string>;
  storeSettings: StoreSettings;
  extraCategories: string[];
}

const API_MODE = process.env.NEXT_PUBLIC_STORE_API_ENABLED === "1";

export const persistedSlice = (state: VeluneState): PersistedVeluneState => ({
  // Phase 7.2: in integrated mode cart/wishlist/saved outfits live on the
  // server; Zustand holds them transiently and localStorage must not
  // resurrect a previous customer's (or the demo's) private state.
  bag: API_MODE ? [] : state.bag,
  wishlist: API_MODE ? [] : state.wishlist,
  savedLooks: API_MODE ? [] : state.savedLooks,
  savedOutfits: API_MODE ? [] : state.savedOutfits,
  recentlyViewed: state.recentlyViewed,
  searchHistory: state.searchHistory,
  demoOrders: API_MODE ? [] : state.demoOrders,
  discountCode: API_MODE ? "" : state.discountCode,
  shippingMethod: state.shippingMethod,
  user: API_MODE ? null : state.user,
  addresses: API_MODE ? [] : state.addresses,
  preferences: API_MODE ? DEFAULT_PREFERENCES : state.preferences,
  productOverrides: state.productOverrides, customProducts: state.customProducts,
  coupons: state.coupons, orderStatuses: state.orderStatuses,
  reviewStates: state.reviewStates, storeSettings: state.storeSettings, extraCategories: state.extraCategories,
});

/** Validate a rehydrated payload so stale/corrupt storage cannot break the UI. */
export function mergePersisted(
  persisted: unknown,
  current: VeluneState,
): VeluneState {
  const data = (persisted ?? {}) as Partial<PersistedVeluneState>;
  const bag = Array.isArray(data.bag)
    ? data.bag.filter(
        (item): item is BagItem =>
          Boolean(item) &&
          typeof item.productId === "string" &&
          typeof item.variantId === "string" &&
          Number.isFinite(item.quantity) &&
          item.quantity > 0,
      )
    : [];
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  const savedOutfits = Array.isArray(data.savedOutfits)
    ? data.savedOutfits.filter(
        (o): o is SavedOutfit =>
          Boolean(o) &&
          typeof o.id === "string" &&
          typeof o.title === "string" &&
          Array.isArray(o.productIds) &&
          o.productIds.every((id) => typeof id === "string") &&
          (o.variantIds === undefined ||
            (Array.isArray(o.variantIds) &&
             o.variantIds.every((id) => typeof id === "string"))) &&
          Number.isFinite(o.total),
      )
    : [];
  const demoOrders = Array.isArray(data.demoOrders)
    ? data.demoOrders.filter(
        (o): o is DemoOrder =>
          Boolean(o) && typeof o.id === "string" && Array.isArray(o.items) &&
          Number.isFinite(o.total),
      )
    : [];
  return {
    ...current,
    bag: API_MODE ? [] : bag,
    wishlist: API_MODE ? [] : [...new Set(strings(data.wishlist))],
    savedLooks: API_MODE ? [] : strings(data.savedLooks),
    savedOutfits: API_MODE ? [] : savedOutfits,
    recentlyViewed: strings(data.recentlyViewed).slice(0, 12),
    searchHistory: strings(data.searchHistory).slice(0, 10),
    demoOrders: API_MODE ? [] : demoOrders,
    discountCode: !API_MODE && typeof data.discountCode === "string" ? data.discountCode : "",
    shippingMethod: data.shippingMethod === "express" ? "express" : "standard",
    user: !API_MODE && data.user && typeof data.user.email === "string" ? data.user : null,
    addresses: !API_MODE && Array.isArray(data.addresses) ? data.addresses.filter((a) => a && typeof a.id === "string") : [],
    preferences: !API_MODE && data.preferences && Array.isArray(data.preferences.sizes) ? data.preferences : DEFAULT_PREFERENCES,
    productOverrides: data.productOverrides && typeof data.productOverrides === "object" ? data.productOverrides : {},
    customProducts: Array.isArray(data.customProducts) ? data.customProducts.filter((p) => p && typeof p.id === "string" && Array.isArray(p.variants)) : [],
    coupons: Array.isArray(data.coupons) && data.coupons.length ? data.coupons : DEFAULT_COUPONS,
    orderStatuses: data.orderStatuses && typeof data.orderStatuses === "object" ? data.orderStatuses : {},
    reviewStates: data.reviewStates && typeof data.reviewStates === "object" ? data.reviewStates : {},
    extraCategories: strings(data.extraCategories),
    storeSettings: data.storeSettings && typeof data.storeSettings.storeName === "string" ? { ...DEFAULT_SETTINGS, ...data.storeSettings } : DEFAULT_SETTINGS,
  };
}

/** localStorage in the browser; an in-memory shim elsewhere (tests/SSR). */
const memoryStorage = (() => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
})();

/**
 * Global store (Zustand). Bag, wishlist and saved looks persist to
 * localStorage so they survive navigation and reloads (Step 3 polish;
 * Step 8 builds recommendations on top). skipHydration keeps the first
 * client render identical to the server HTML; StoreHydration rehydrates
 * after mount, so there are no hydration mismatches.
 */
export const useVeluneStore = create<VeluneState>()(
  persist(
    (set) => ({
  bag: [],
  wishlist: [],
  savedLooks: [],
  savedOutfits: [],
  recentlyViewed: [],
  searchHistory: [],
  demoOrders: [],
  discountCode: "",
  shippingMethod: "standard",
  user: null, addresses: [], preferences: DEFAULT_PREFERENCES,
  productOverrides: {}, customProducts: [], coupons: DEFAULT_COUPONS,
  orderStatuses: {}, reviewStates: {}, storeSettings: DEFAULT_SETTINGS, extraCategories: [],
  setExtraCategories: (extraCategories) => set({ extraCategories }),
  setUser: (user) => set({ user }),
  // Logout (real auth): drop every private slice so the next customer on
  // this browser never sees the previous customer's data.
  clearPrivateData: () => set({
    user: null, addresses: [], demoOrders: [], orderStatuses: {},
    wishlist: [], savedOutfits: [], savedLooks: [],
    preferences: DEFAULT_PREFERENCES, bag: [], discountCode: "",
    serverCart: null, recentlyViewed: [], searchHistory: [],
  }),
  updateProfile: (name, email) => set((st) => ({ user: st.user ? { ...st.user, name, email } : st.user })),
  saveAddress: (address) => set((st) => ({ addresses: st.addresses.some((a) => a.id === address.id) ? st.addresses.map((a) => a.id === address.id ? address : a) : [...st.addresses, address] })),
  removeAddress: (id) => set((st) => ({ addresses: st.addresses.filter((a) => a.id !== id) })),
  setPreferences: (preferences) => set({ preferences }),
  setProductOverride: (id, o) => set((st) => ({ productOverrides: { ...st.productOverrides, [id]: { ...st.productOverrides[id], ...o } } })),
  addCustomProduct: (p) => set((st) => ({ customProducts: [p, ...st.customProducts] })),
  resetCatalog: () => set({ productOverrides: {}, customProducts: [] }),
  setCoupons: (coupons) => set({ coupons }),
  setOrderStatus: (id, status) => set((st) => ({ orderStatuses: { ...st.orderStatuses, [id]: status } })),
  setReviewState: (id, status) => set((st) => ({ reviewStates: { ...st.reviewStates, [id]: status } })),
  setStoreSettings: (storeSettings) => set({ storeSettings }),
  toasts: [],
  serverCart: null,
  setServerCart: (serverCart) => set({ serverCart }),
  setBag: (bag) => set({ bag }),
  setWishlist: (wishlist) => set({ wishlist: [...new Set(wishlist)] }),
  setSavedOutfits: (savedOutfits) => set({ savedOutfits }),
  bagOpen: false,
  setBagOpen: (open) => set({ bagOpen: open }),
  quickViewId: null,
  setQuickViewId: (productId) => set({ quickViewId: productId }),

  addToBag: (productId, variantId, quantity = 1) =>
    set((state) => {
      const existing = state.bag.find(
        (item) => item.productId === productId && item.variantId === variantId,
      );
      if (existing) {
        return {
          bag: state.bag.map((item) =>
            item === existing ? { ...item, quantity: item.quantity + quantity } : item,
          ),
        };
      }
      return { bag: [...state.bag, { productId, variantId, quantity }] };
    }),

  removeFromBag: (productId, variantId) =>
    set((state) => ({
      bag: state.bag.filter(
        (item) => !(item.productId === productId && item.variantId === variantId),
      ),
    })),

  setQuantity: (productId, variantId, quantity) =>
    set((state) => ({
      bag:
        quantity <= 0
          ? state.bag.filter(
              (item) =>
                !(item.productId === productId && item.variantId === variantId),
            )
          : state.bag.map((item) =>
              item.productId === productId && item.variantId === variantId
                ? { ...item, quantity }
                : item,
            ),
    })),

  toggleWishlist: (productId) =>
    set((state) => ({
      wishlist: state.wishlist.includes(productId)
        ? state.wishlist.filter((id) => id !== productId)
        : [...state.wishlist, productId],
    })),

  toggleSavedLook: (lookId) =>
    set((state) => ({
      savedLooks: state.savedLooks.includes(lookId)
        ? state.savedLooks.filter((id) => id !== lookId)
        : [...state.savedLooks, lookId],
    })),

  saveOutfit: (outfit) =>
    set((state) => {
      const key = [...outfit.productIds].sort().join(",");
      if (
        state.savedOutfits.some(
          (o) => [...o.productIds].sort().join(",") === key,
        )
      ) {
        return state;
      }
      return {
        savedOutfits: [
          {
            ...outfit,
            id: `outfit-${Date.now()}`,
            createdAt: new Date().toISOString(),
          },
          ...state.savedOutfits,
        ].slice(0, 24),
      };
    }),

  removeSavedOutfit: (id) =>
    set((state) => ({
      savedOutfits: state.savedOutfits.filter((o) => o.id !== id),
    })),

  recordView: (productId) =>
    set((state) => ({
      recentlyViewed: [productId, ...state.recentlyViewed.filter((id) => id !== productId)].slice(0, 12),
    })),

  addSearchHistory: (query) =>
    set((state) => {
      const q = query.trim();
      if (!q) return state;
      return { searchHistory: [q, ...state.searchHistory.filter((h) => h.toLowerCase() !== q.toLowerCase())].slice(0, 10) };
    }),

  clearSearchHistory: () => set({ searchHistory: [] }),

  addDemoOrder: (order) =>
    set((state) => ({ demoOrders: [order, ...state.demoOrders].slice(0, 20) })),

  clearBag: () => set({ bag: [], discountCode: "" }),

  setDiscountCode: (code) => set({ discountCode: code }),

  setShippingMethod: (method) => set({ shippingMethod: method }),

  notify: (title, message) =>
    set((state) => ({
      toasts: [...state.toasts.slice(-2), { id: ++toastId, title, message }],
    })),

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: "velune-store",
      version: 3,
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? memoryStorage : window.localStorage,
      ),
      partialize: persistedSlice,
      merge: mergePersisted,
      skipHydration: true,
    },
  ),
);

export const bagCount = (bag: BagItem[]): number =>
  bag.reduce((sum, item) => sum + item.quantity, 0);
