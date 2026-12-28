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

/** Phase 4: authenticated customer/admin calls (assertion attached by the
 *  Next.js proxy from the Auth.js cookie; browser sends no identity). */
export interface ApiProfile {
  id: string; email: string; display_name: string; status: string;
  email_verified: boolean; roles: string[];
}
export interface ApiAddress {
  id: string; label: string; recipient_name: string; line1: string;
  line2: string | null; city: string; postal_code: string; country: string;
  phone: string | null; is_default: boolean;
}
export interface ApiOrder {
  id: string; order_number: string; status: string; email: string;
  currency: string; subtotal_minor: number; discount_minor: number;
  shipping_minor: number; total_minor: number; shipping_method: string;
  placed_at: string;
  items: { product_slug: string; product_name: string; sku: string;
           size: string; color: string; unit_price_minor: number;
           quantity: number; line_total_minor: number }[];
  payment: { method: string; status: string; is_simulated: boolean } | null;
  address: { recipient_name: string; city: string; country: string } | null;
  idempotent_replay?: boolean;
}
export interface ApiSavedLook {
  id: string; title: string; source: string; total_minor_snapshot: number | null;
  items: { sku: string; product_slug: string; quantity: number }[];
}

async function accountAction<T>(action: string,
                                payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/account/${action}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new StoreApiError(res.status, err?.code ?? "account_error",
      err?.message ?? `Account request failed (${res.status}).`);
  }
  return body as T;
}

export const accountApi = {
  register: (display_name: string, email: string, password: string) =>
    accountAction<{ status: string; message: string }>(
      "register", { display_name, email, password }),
  verifyEmail: (token: string) =>
    accountAction<{ status: string; email: string }>("verify-email", { token }),
  resendVerification: (email: string) =>
    accountAction<{ status: string; message: string }>(
      "resend-verification", { email }),
  forgotPassword: (email: string) =>
    accountAction<{ status: string; message: string }>(
      "forgot-password", { email }),
  resetPassword: (token: string, new_password: string) =>
    accountAction<{ status: string }>("reset-password", { token, new_password }),
};

export const customerApi = {
  profile: () => request<ApiProfile>("me"),
  updateProfile: (display_name: string) =>
    request<ApiProfile>("me", { method: "PATCH", body: JSON.stringify({ display_name }) }),
  logout: () => request<{ status: string }>("me/logout", { method: "POST", body: "{}" }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ status: string; sign_in_again: boolean }>("me/password", {
      method: "POST", body: JSON.stringify({ current_password, new_password }) }),
  addresses: () => request<ApiAddress[]>("me/addresses"),
  createAddress: (a: Omit<ApiAddress, "id">) =>
    request<ApiAddress>("me/addresses", { method: "POST", body: JSON.stringify(a) }),
  updateAddress: (id: string, a: Omit<ApiAddress, "id">) =>
    request<ApiAddress>(`me/addresses/${id}`,
      { method: "PATCH", body: JSON.stringify(a) }),
  deleteAddress: (id: string) =>
    request<null>(`me/addresses/${id}`, { method: "DELETE" }),
  preferences: () => request<{ sizes: string[]; colours: string[];
    occasions: string[]; newsletter: boolean; order_updates: boolean }>("me/preferences"),
  putPreferences: (p: { sizes: string[]; colours: string[]; occasions: string[];
                        newsletter: boolean; order_updates: boolean }) =>
    request<typeof p>("me/preferences", { method: "PUT", body: JSON.stringify(p) }),
  wishlist: () => request<ApiProduct[]>("me/wishlist"),
  addWishlist: (product_slug: string) =>
    request<unknown>("me/wishlist",
      { method: "POST", body: JSON.stringify({ product_slug }) }),
  removeWishlist: (product_slug: string) =>
    request<null>(`me/wishlist/${product_slug}`, { method: "DELETE" }),
  savedLooks: () => request<ApiSavedLook[]>("me/saved-looks"),
  createSavedLook: (title: string, source: string,
                    items: { sku: string; quantity: number }[]) =>
    request<ApiSavedLook>("me/saved-looks",
      { method: "POST", body: JSON.stringify({ title, source, items }) }),
  deleteSavedLook: (id: string) =>
    request<null>(`me/saved-looks/${id}`, { method: "DELETE" }),
  orders: () => request<ApiPage<ApiOrder>>("me/orders?page=1&page_size=50"),
  mergeGuestCart: (guest_cart_id: string, guest_token: string) =>
    request<ApiCart & { adjustments: { sku: string; wanted: number; kept: number }[] }>(
      "carts/merge", { method: "POST",
        body: JSON.stringify({ guest_cart_id, guest_token }) }),
  createCart: () => request<ApiCart>("carts", { method: "POST", body: "{}" }),
  addItem: (cartId: string, sku: string, quantity: number, guestToken?: string) =>
    request<ApiCart>(`carts/${cartId}/items`, { method: "POST",
      body: JSON.stringify({ sku, quantity }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} }),
  applyCoupon: (cartId: string, code: string, guestToken?: string) =>
    request<ApiCart>(`carts/${cartId}/coupon`, { method: "POST",
      body: JSON.stringify({ code }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} }),
  checkout: (payload: Record<string, unknown>, idempotencyKey: string,
             guestToken?: string) =>
    request<ApiOrder>("checkout", { method: "POST",
      body: JSON.stringify(payload),
      headers: { "idempotency-key": idempotencyKey,
                 ...(guestToken ? { "x-guest-cart-token": guestToken } : {}) } }),
  simulatePayment: (orderId: string, outcome: string, guestToken?: string) =>
    request<ApiOrder>(`orders/${orderId}/payments/simulate`, { method: "POST",
      body: JSON.stringify({ outcome }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} }),
};

export const adminApi = {
  analytics: () => request<Record<string, unknown>>("admin/analytics/summary"),
  products: () => request<ApiPage<ApiProduct>>("admin/products?page=1&page_size=100"),
  patchProduct: (slug: string, patch: Record<string, unknown>) =>
    request<ApiProduct>(`admin/products/${slug}`,
      { method: "PATCH", body: JSON.stringify(patch) }),
  patchVariant: (sku: string, patch: Record<string, unknown>) =>
    request<unknown>(`admin/variants/${encodeURIComponent(sku)}`,
      { method: "PATCH", body: JSON.stringify(patch) }),
  orders: () => request<ApiPage<ApiOrder>>("admin/orders?page=1&page_size=50"),
  transitionOrder: (id: string, status: string) =>
    request<ApiOrder>(`admin/orders/${id}/transition`,
      { method: "POST", body: JSON.stringify({ status }) }),
  customers: () => request<ApiPage<Record<string, unknown>>>(
    "admin/customers?page=1&page_size=50"),
  setCustomerStatus: (id: string, status: "active" | "disabled") =>
    request<Record<string, unknown>>(`admin/customers/${id}/status`,
      { method: "PATCH", body: JSON.stringify({ status }) }),
  coupons: () => request<Record<string, unknown>[]>("admin/coupons"),
  createCoupon: (code: string, percent_off: number) =>
    request<Record<string, unknown>>("admin/coupons",
      { method: "POST", body: JSON.stringify({ code, percent_off }) }),
  // Phase 5.6 admin product assistant: reviewable drafts only. Nothing
  // reaches the catalog until an admin approves individual suggestions.
  assistantDrafts: (slug: string) =>
    request<AssistantDraft[]>(`ai/admin/products/${slug}/assistant/drafts`),
  createAssistantDraft: (slug: string, force = false) =>
    request<AssistantDraft>(`ai/admin/products/${slug}/assistant/drafts`,
      { method: "POST", body: JSON.stringify({ force }) }),
  updateAssistantSuggestion: (draftId: string, key: string,
    action: "approve" | "reject" | "edit", value?: unknown) =>
    request<AssistantDraft>(
      `ai/admin/assistant/drafts/${draftId}/suggestions/${key}`,
      { method: "PATCH", body: JSON.stringify({ action, value }) }),
  assistantDraftAction: (draftId: string,
    action: "retry" | "approve" | "reject" | "reindex") =>
    request<AssistantDraft>(`ai/admin/assistant/drafts/${draftId}/${action}`,
      { method: "POST" }),
};

export interface AssistantSuggestion {
  id: string; key: string; value: unknown; current_value: unknown;
  source: "model" | "catalog" | "rules" | "manual";
  source_detail: string;
  status: "pending" | "approved" | "rejected" | "edited";
  edited_value: unknown;
}
export interface AssistantDraft {
  id: string; product_slug: string; status: string;
  suggestions: AssistantSuggestion[];
  progress: { stage?: string; percent?: number; message?: string;
    retryable?: boolean; image_error?: string | null };
  reindex_status: string; reindex_error: string | null;
  applied: Record<string, unknown>; duplicate?: boolean;
}

/** Phase 5.3 real AI search (API mode only). Results are real catalog
 *  products ranked by exact pgvector cosine; no similarity score is shown. */
export interface AiSearchFilters {
  currency?: string; min_price_minor?: number; max_price_minor?: number;
  size?: string; color?: string; in_stock?: boolean;
}
export interface ProductColor {
  hex: string; name: string | null; proportion: number;
  source: "swatch" | "extracted" | "admin_override";
  extraction_version: string;
}
export interface AiSearchItem {
  rank: number; product: ApiProduct; link: string;
  matching_variant_sku: string;
  thumbnail: { src: string; alt: string } | null;
  reason?: string | null; role?: string | null;
  colors?: ProductColor[];
}
export interface RecommendationResponse {
  status: "ok";
  mode: "personalized" | "curated" | "complete_the_look";
  personalized: boolean; tracking_enabled: boolean;
  source_slug?: string | null; total: number; results: AiSearchItem[];
}
export interface AiSearchResponse {
  status: "ok"; mode: "visual" | "semantic" | "similar";
  total: number; results: AiSearchItem[];
}

async function aiRequest(path: string, init: RequestInit): Promise<AiSearchResponse> {
  const res = await fetch(`/api/store/${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new StoreApiError(res.status, err?.code ?? "ai_error",
      err?.message ?? `AI search failed (${res.status}).`);
  }
  return body as AiSearchResponse;
}

/** Resize in the browser before proxying (max 1024px, JPEG) so large
 *  photos stay under the proxy/backend byte limits. */
export async function resizeImageForSearch(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.88));
}

export const aiSearchApi = {
  semantic(query: string, filters: AiSearchFilters = {},
           signal?: AbortSignal): Promise<AiSearchResponse> {
    return aiRequest("ai/semantic-search", {
      method: "POST", signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, limit: 12, filters }),
    });
  },
  async visual(file: File, filters: AiSearchFilters = {},
               signal?: AbortSignal): Promise<AiSearchResponse> {
    const resized = await resizeImageForSearch(file);
    const form = new FormData();
    form.set("file", resized, "search.jpg");
    form.set("limit", "12");
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined) form.set(k, String(v));
    }
    return aiRequest("ai/visual-search", { method: "POST", body: form, signal });
  },
  similar(productIdOrSlug: string, signal?: AbortSignal): Promise<AiSearchResponse> {
    return aiRequest(`ai/similar/${encodeURIComponent(productIdOrSlug)}?limit=8`,
      { method: "GET", signal });
  },
  /** Clearly-labelled keyword fallback when semantic search is unavailable. */
  async keyword(query: string, signal?: AbortSignal): Promise<Product[]> {
    const page = await request<ApiPage<ApiProduct>>(
      `search?q=${encodeURIComponent(query)}&page=1&page_size=12`, { signal });
    return page.items.map(toProduct);
  },
};

/** Phase 5.4 colours / outfits / personalized ranking (API mode only).
 *  Personal data is scoped server-side to the signed-in principal; the
 *  client never sends a user id. Guests use an isolated guest-session id
 *  kept in sessionStorage (not a credential, cleared with the tab). */
function guestSessionId(): string {
  const key = "velune-guest-session";
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem(key, id);
  }
  return id;
}

async function recommendRequest(
  path: string, signal?: AbortSignal,
): Promise<RecommendationResponse> {
  const res = await fetch(`/api/store/${path}`, {
    signal, headers: { "x-guest-session": guestSessionId() },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new StoreApiError(res.status, err?.code ?? "ai_error",
      err?.message ?? `Recommendations failed (${res.status}).`);
  }
  return body as RecommendationResponse;
}

export const aiRecommendApi = {
  personalized(limit = 12, signal?: AbortSignal) {
    return recommendRequest(`ai/recommendations?limit=${limit}`, signal);
  },
  completeTheLook(slug: string, limit = 6, signal?: AbortSignal) {
    return recommendRequest(
      `ai/complete-the-look/${encodeURIComponent(slug)}?limit=${limit}`, signal);
  },
  async colors(slug: string, signal?: AbortSignal): Promise<ProductColor[]> {
    const body = await request<{ product_slug: string; colors: ProductColor[] }>(
      `ai/products/${encodeURIComponent(slug)}/colors`, { signal });
    return body.colors;
  },
  /** Behavioural event; duplicate client_event_id is recorded once. */
  async recordEvent(
    eventType: "view" | "wishlist" | "bag" | "saved_outfit" | "search_click",
    productSlug: string,
  ): Promise<void> {
    await request("ai/events", {
      method: "POST",
      headers: { "x-guest-session": guestSessionId() },
      body: JSON.stringify({
        event_type: eventType, product_slug: productSlug,
        client_event_id: crypto.randomUUID(),
      }),
    });
  },
  /** Revalidate size/price/stock against the live catalog before a
   *  recommended variant enters the cart. Throws when stale. */
  async validateVariantForCart(
    sku: string, expectedPriceMinor?: number,
  ): Promise<{ size: string; color: string; priceMinor: number }> {
    const body = await request<{
      sku: string; in_stock: boolean; stock_available: number;
      price_minor: number; size: string; color: string;
    }>(`variants/${encodeURIComponent(sku)}/stock`);
    if (!body.in_stock) {
      throw new StoreApiError(409, "out_of_stock",
        "That size just sold out. Pick another size.");
    }
    if (expectedPriceMinor !== undefined
        && body.price_minor !== expectedPriceMinor) {
      throw new StoreApiError(409, "price_changed",
        "The price changed since this was recommended. Review it first.");
    }
    return { size: body.size, color: body.color, priceMinor: body.price_minor };
  },
};

/** Phase 5.5 catalog-grounded stylist (API mode only). The local planner
 *  is the default; Gemini is a server-only FastAPI flag (default off) and
 *  its key never reaches the browser. Every price/total is DB-read. */
export interface StylistOutfitItem {
  rank: number; product: ApiProduct; link: string; variant_id: string;
  matching_variant_sku: string; size: string; color: string;
  price_minor: number; currency: string; stock_available: number;
  thumbnail: { src: string; alt: string } | null;
  reason: string | null; role: string | null;
}
export interface StylistOutfit {
  id: string; items: StylistOutfitItem[]; total_minor: number;
  currency: string; explanation: string;
}
export interface StylistResponse {
  status: "ok" | "clarification" | "no_fit";
  mode: "local" | "gemini" | "local_fallback";
  message: string; clarification_question: string | null;
  extracted: {
    occasion: string | null; gender: string | null; colors: string[];
    sizes: string[]; categories: string[]; currency: string | null;
    budget_minor: number | null; budget_strict: boolean;
  };
  provider: { enabled: boolean; used: boolean;
              fallback_reason: string | null };
  outfits: StylistOutfit[]; alternatives: string[]; suggestions: string[];
}
export interface StylistRequestPreferences {
  occasion?: string; gender?: "women" | "men" | "unisex";
  colors?: string[]; sizes?: string[]; currency?: string;
  budget_minor?: number; budget_strict?: boolean;
}

export const aiStylistApi = {
  async reply(message: string, preferences: StylistRequestPreferences = {},
              signal?: AbortSignal): Promise<StylistResponse> {
    const res = await fetch("/api/store/ai/stylist", {
      method: "POST", signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, preferences }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const err = body?.error;
      throw new StoreApiError(res.status, err?.code ?? "ai_error",
        err?.message ?? `Stylist failed (${res.status}).`);
    }
    return body as StylistResponse;
  },
};
