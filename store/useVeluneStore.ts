import { create } from "zustand";
import type { BagItem } from "@/lib/types";

export interface Toast {
  id: number;
  title: string;
  message?: string;
}

interface VeluneState {
  bag: BagItem[];
  wishlist: string[];
  savedLooks: string[];
  toasts: Toast[];
  bagOpen: boolean;
  setBagOpen: (open: boolean) => void;
  quickViewId: string | null;
  setQuickViewId: (productId: string | null) => void;
  addToBag: (productId: string, variantId: string, quantity?: number) => void;
  removeFromBag: (productId: string, variantId: string) => void;
  setQuantity: (productId: string, variantId: string, quantity: number) => void;
  toggleWishlist: (productId: string) => void;
  toggleSavedLook: (lookId: string) => void;
  notify: (title: string, message?: string) => void;
  dismissToast: (id: number) => void;
}

let toastId = 0;

/**
 * Global store foundation (Zustand). Bag, wishlist and saved looks live in
 * memory for Step 1; localStorage persistence arrives with Step 8.
 */
export const useVeluneStore = create<VeluneState>((set) => ({
  bag: [],
  wishlist: [],
  savedLooks: [],
  toasts: [],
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

  notify: (title, message) =>
    set((state) => ({
      toasts: [...state.toasts.slice(-2), { id: ++toastId, title, message }],
    })),

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

export const bagCount = (bag: BagItem[]): number =>
  bag.reduce((sum, item) => sum + item.quantity, 0);
