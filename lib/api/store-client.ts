import type { Product, ProductImage } from "../types";

/**
 * Typed client for the Phase 3 FastAPI store API, via the same-origin
 * allowlisted Next.js proxy (/api/store/* -> FastAPI /api/v1/*).
 * Enabled only when NEXT_PUBLIC_STORE_API_ENABLED=1 (local development);
 * the deployed demo keeps the mock catalog and never calls a backend.
 * When enabled, failures surface as errors — never silent fake fallback.
 */
export const STORE_API_ENABLED =
  process.env.NEXT_PUBLIC_STORE_API_ENABLED === "1";

export class StoreApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

interface ApiVariant {
  sku: string; size: string; color: string; color_hex: string | null;
  price_minor: number; stock_available: number; is_active: boolean;
}
interface ApiImage {
  src: string; alt: string; position: number;
  presentation: (Partial<ProductImage> & Record<string, unknown>) | null;
}
export interface ApiProduct {
  slug: string; name: string; description: string;
  category: { slug: string; name: string };
  collections: { slug: string; name: string }[];
  gender: Product["gender"]; fabric: string | null; occasion: string[];
  price_minor: number; compare_at_price_minor: number | null; currency: string;
  is_new: boolean; is_trending: boolean; rating_avg: number; review_count: number;
  images: ApiImage[]; variants: ApiVariant[]; created_at: string;
}
export interface ApiPage<T> { items: T[]; total: number; page: number; page_size: number }
export interface ApiCart {
  id: string; guest_token?: string; status: string; currency: string;
  items: { sku: string; quantity: number; unit_price_minor: number;
           line_total_minor: number }[];
  totals: { subtotal_minor: number; discount_minor: number;
            shipping_minor: number; total_minor: number; coupon_code: string | null };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api/store/${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new StoreApiError(res.status, err?.code ?? "store_api_error",
      err?.message ?? `Store API request failed (${res.status}).`);
  }
  return body as T;
}

/** Map the API product onto the frontend Product shape (dollars, SKU ids). */
export function toProduct(p: ApiProduct): Product {
  return {
    id: p.slug, slug: p.slug, name: p.name, price: p.price_minor / 100,
    compareAtPrice: p.compare_at_price_minor ? p.compare_at_price_minor / 100 : undefined,
    category: p.category.name, gender: p.gender,
    collection: p.collections[0]?.name ?? "", description: p.description,
    fabric: p.fabric ?? "", occasion: p.occasion,
    images: p.images.map((i) => ({
      src: i.src, alt: i.alt,
      crop: i.presentation?.crop as ProductImage["crop"],
      filter: i.presentation?.filter as string | undefined,
      exactColour: i.presentation?.exactColour as boolean | undefined,
      position: i.presentation?.position as string | undefined,
    })),
    variants: p.variants.filter((v) => v.is_active).map((v) => ({
      id: v.sku, size: v.size, color: v.color,
      colorHex: v.color_hex ?? "#000000", stock: v.stock_available,
    })),
    rating: p.rating_avg, reviewCount: p.review_count,
    isNew: p.is_new, isTrending: p.is_trending, createdAt: p.created_at,
  };
}

export const storeApi = {
  async listProducts(pageSize = 100): Promise<Product[]> {
    const page = await request<ApiPage<ApiProduct>>(
      `products?page=1&page_size=${pageSize}&sort=featured`);
    return page.items.map(toProduct);
  },
  async createGuestCart(): Promise<ApiCart> {
    return request<ApiCart>("carts", { method: "POST", body: "{}" });
  },
  async getCart(cartId: string, guestToken: string): Promise<ApiCart> {
    return request<ApiCart>(`carts/${cartId}`,
      { headers: { "x-guest-cart-token": guestToken } });
  },
  async addCartItem(cartId: string, guestToken: string, sku: string,
                    quantity: number): Promise<ApiCart> {
    return request<ApiCart>(`carts/${cartId}/items`, {
      method: "POST", body: JSON.stringify({ sku, quantity }),
      headers: { "x-guest-cart-token": guestToken } });
  },
  async setCartItem(cartId: string, guestToken: string, sku: string,
                    quantity: number): Promise<ApiCart> {
    return request<ApiCart>(`carts/${cartId}/items/${encodeURIComponent(sku)}`, {
      method: "PATCH", body: JSON.stringify({ quantity }),
      headers: { "x-guest-cart-token": guestToken } });
  },
  async removeCartItem(cartId: string, guestToken: string, sku: string): Promise<ApiCart> {
    return request<ApiCart>(`carts/${cartId}/items/${encodeURIComponent(sku)}`, {
      method: "DELETE", headers: { "x-guest-cart-token": guestToken } });
  },
};
