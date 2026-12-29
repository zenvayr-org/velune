import type { Product } from "../types";
import {
  ContractError, catalogQueryString, parseApiCart, parseApiCollection,
  parseApiPage, parseApiProduct, parseApiReview, toProduct,
  type CatalogQuery,
  type ApiCart, type ApiCollection, type ApiPage, type ApiProduct,
  type ApiReview,
} from "./contracts";

export { catalogQueryString, toProduct };
export type { CatalogQuery };
export type { ApiCart, ApiCollection, ApiPage, ApiProduct, ApiReview };

/**
 * Typed client for the FastAPI store API, via the same-origin allowlisted
 * Next.js proxy (/api/store/* -> FastAPI /api/v1/*). Enabled only when
 * NEXT_PUBLIC_STORE_API_ENABLED=1 (local development); the deployed demo
 * keeps the labelled mock catalog and never calls a backend. When enabled,
 * failures surface as errors — never silent fake fallback (Phase 7.1).
 * Catalog/cart payloads are runtime-validated in ./contracts.
 */
export const STORE_API_ENABLED =
  process.env.NEXT_PUBLIC_STORE_API_ENABLED === "1";

export class StoreApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId: string | null = null,
    public retryAfterSeconds: number | null = null,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function errorFrom(res: Response, body: unknown): StoreApiError {
  const err = (body as { error?: Record<string, unknown> } | null)?.error;
  const retry = res.headers.get("retry-after");
  return new StoreApiError(
    res.status,
    typeof err?.code === "string" ? err.code : "store_api_error",
    typeof err?.message === "string"
      ? err.message : `Store API request failed (${res.status}).`,
    typeof err?.request_id === "string" ? err.request_id
      : res.headers.get("x-request-id"),
    retry && Number.isFinite(Number(retry)) ? Number(retry) : null,
    (err?.details as Record<string, unknown>) ?? {},
  );
}

const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });

/**
 * One bounded retry for safe reads only (GET) on transient 429/502/503 or
 * network failure, honouring Retry-After (capped). Mutations never retry:
 * a repeated POST could double-add to a cart.
 */
async function request<T>(
  path: string,
  init: RequestInit = {},
  parse?: (body: unknown) => T,
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  // Safe to retry: reads, and mutations carrying an idempotency key
  // (checkout replay returns the same order, never a duplicate).
  const headers = (init.headers ?? {}) as Record<string, string>;
  const safeRead = method === "GET"
    || Boolean(headers["idempotency-key"] ?? headers["Idempotency-Key"]);
  let lastError: unknown = null;
  for (let attempt = 0; attempt < (safeRead ? 2 : 1); attempt++) {
    try {
      const res = await fetch(`/api/store/${path}`, {
        ...init,
        cache: "no-store",
        headers: { "content-type": "application/json", ...(init.headers ?? {}) },
      });
      const body = res.status === 204
        ? null : await res.json().catch(() => null);
      if (!res.ok) {
        const err = errorFrom(res, body);
        if (safeRead && attempt === 0
            && [429, 502, 503, 504].includes(res.status)) {
          lastError = err;
          await sleep(Math.min(2000,
            Math.max(250, (err.retryAfterSeconds ?? 0.5) * 1000)), init.signal);
          continue;
        }
        throw err;
      }
      try {
        return parse ? parse(body) : (body as T);
      } catch (e) {
        if (e instanceof ContractError) {
          throw new StoreApiError(502, e.code, e.message,
            res.headers.get("x-request-id"));
        }
        throw e;
      }
    } catch (e) {
      if (e instanceof StoreApiError) throw e;
      if ((e as Error)?.name === "AbortError") throw e;
      lastError = e;
      if (safeRead && attempt === 0) {
        await sleep(400, init.signal);
        continue;
      }
      throw new StoreApiError(0, "network_error",
        "Could not reach the store API. Check the development backend is running, then retry.");
    }
  }
  throw lastError instanceof Error ? lastError
    : new StoreApiError(0, "network_error", "Store API request failed.");
}

const parseProductPage = (body: unknown) =>
  parseApiPage(body, parseApiProduct, "products");

export const storeApi = {
  /** One server-filtered/sorted page of the real catalog (7.1). */
  async listProductsPage(
    query: CatalogQuery = {}, signal?: AbortSignal,
  ): Promise<ApiPage<Product>> {
    const page = await request(
      `products?${catalogQueryString(query)}`, { signal }, parseProductPage);
    return { ...page, items: page.items.map(toProduct) };
  },
  /** Full catalog for facets/home/quick-view: walks every page so a
   *  catalog larger than one page is never silently truncated. */
  async listProducts(signal?: AbortSignal): Promise<Product[]> {
    const first = await storeApi.listProductsPage(
      { page: 1, pageSize: 100 }, signal);
    const items = [...first.items];
    const pages = Math.ceil(first.total / first.page_size);
    for (let page = 2; page <= pages; page++) {
      const next = await storeApi.listProductsPage(
        { page, pageSize: 100 }, signal);
      items.push(...next.items);
    }
    return items;
  },
  async getProduct(slug: string, signal?: AbortSignal): Promise<Product> {
    const product = await request(
      `products/${encodeURIComponent(slug)}`, { signal },
      (body) => parseApiProduct(body));
    return toProduct(product);
  },
  async searchProducts(
    q: string, page = 1, pageSize = 24, signal?: AbortSignal,
  ): Promise<ApiPage<Product>> {
    const params = new URLSearchParams({
      q, page: String(Math.max(1, page)),
      page_size: String(Math.min(100, Math.max(1, pageSize))),
    });
    const result = await request(
      `search?${params}`, { signal }, parseProductPage);
    return { ...result, items: result.items.map(toProduct) };
  },
  async collections(signal?: AbortSignal): Promise<ApiCollection[]> {
    return request("collections", { signal }, (body) => {
      if (!Array.isArray(body)) throw new ContractError("collections must be an array");
      return body.map((c, i) => parseApiCollection(c, `collections[${i}]`));
    });
  },
  async reviews(
    slug: string, signal?: AbortSignal,
  ): Promise<ApiPage<ApiReview>> {
    return request(
      `products/${encodeURIComponent(slug)}/reviews?page=1&page_size=24`,
      { signal },
      (body) => parseApiPage(body, parseApiReview, "reviews"));
  },
  async createGuestCart(): Promise<ApiCart> {
    return request("carts", { method: "POST", body: "{}" }, parseApiCart);
  },
  async getCart(cartId: string, guestToken?: string): Promise<ApiCart> {
    return request(`carts/${cartId}`,
      { headers: guestToken ? { "x-guest-cart-token": guestToken } : {} },
      parseApiCart);
  },
  async addCartItem(cartId: string, guestToken: string | undefined,
                    sku: string, quantity: number): Promise<ApiCart> {
    return request(`carts/${cartId}/items`, {
      method: "POST", body: JSON.stringify({ sku, quantity }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {},
    }, parseApiCart);
  },
  /** Phase 7.3 atomic bulk add: all lines or none (409 + problems). */
  async bulkAddCartItems(cartId: string, guestToken: string | undefined,
                    items: { sku: string; quantity: number }[]): Promise<ApiCart> {
    return request(`carts/${cartId}/items/bulk`, {
      method: "POST", body: JSON.stringify({ items }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {},
    }, parseApiCart);
  },
  async setCartItem(cartId: string, guestToken: string | undefined,
                    sku: string, quantity: number): Promise<ApiCart> {
    return request(`carts/${cartId}/items/${encodeURIComponent(sku)}`, {
      method: "PATCH", body: JSON.stringify({ quantity }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {},
    }, parseApiCart);
  },
  async removeCartItem(cartId: string, guestToken: string | undefined,
                       sku: string): Promise<ApiCart> {
    return request(`carts/${cartId}/items/${encodeURIComponent(sku)}`, {
      method: "DELETE",
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {},
    }, parseApiCart);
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
  shipping_minor: number; tax_minor?: number; total_minor: number;
  shipping_method: string;
  tracking?: { from_status: string | null; to_status: string;
               note: string | null; at: string }[];
  shipment?: { status: string; carrier: string | null;
               tracking_number: string | null } | null;
  placed_at: string;
  items: { product_slug: string; product_name: string; sku: string;
           size: string; color: string; unit_price_minor: number;
           quantity: number; line_total_minor: number }[];
  payment: { method: string; status: string; is_simulated: boolean } | null;
  address: { recipient_name: string; city: string; country: string } | null;
  idempotent_replay?: boolean;
}
export interface ApiSavedLook {
  id: string; title: string; source: string; currency?: string;
  total_minor_snapshot: number | null; created_at?: string;
  items: { sku: string; product_slug: string; size?: string; color?: string;
           quantity: number }[];
}
export interface SavedLookRevalidationItem {
  sku: string; product_slug: string; size: string; color: string;
  quantity: number; unit_price_minor: number; currency: string;
  stock_available: number; available: boolean; reason: string | null;
}
export interface SavedLookRevalidation {
  saved_look_id: string; currency: string; partial: boolean;
  total_minor: number; total_minor_snapshot: number | null;
  items: SavedLookRevalidationItem[];
}
export interface SavedLookAddResult {
  cart: ApiCart; added: string[]; skipped: string[];
  adjustments: { sku: string; wanted: number; kept: number }[];
  revalidation: SavedLookRevalidation;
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
  wishlist: () => request("me/wishlist", {}, (body) => {
    if (!Array.isArray(body)) throw new ContractError("wishlist must be an array");
    return body.map((x, i) => parseApiProduct(x, `wishlist[${i}]`));
  }),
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
    request("carts/merge", { method: "POST",
      body: JSON.stringify({ guest_cart_id, guest_token }) }, parseApiCart),
  createCart: () => request("carts",
    { method: "POST", body: "{}" }, parseApiCart),
  addItem: (cartId: string, sku: string, quantity: number, guestToken?: string) =>
    storeApi.addCartItem(cartId, guestToken, sku, quantity),
  setItem: (cartId: string, sku: string, quantity: number, guestToken?: string) =>
    storeApi.setCartItem(cartId, guestToken, sku, quantity),
  removeItem: (cartId: string, sku: string, guestToken?: string) =>
    storeApi.removeCartItem(cartId, guestToken, sku),
  applyCoupon: (cartId: string, code: string, guestToken?: string) =>
    request(`carts/${cartId}/coupon`, { method: "POST",
      body: JSON.stringify({ code }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} },
      parseApiCart),
  removeCoupon: (cartId: string, guestToken?: string) =>
    request(`carts/${cartId}/coupon`, { method: "DELETE",
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} },
      parseApiCart),
  /** Phase 7.2 saved-outfit revalidation + confirmed partial add. */
  revalidateSavedLook: (id: string) =>
    request<SavedLookRevalidation>(`me/saved-looks/${id}/revalidate`,
      { method: "POST", body: "{}" }),
  addSavedLookToCart: (id: string, confirmPartial: boolean) =>
    request<SavedLookAddResult>(`me/saved-looks/${id}/add-to-cart`,
      { method: "POST", body: JSON.stringify({ confirm_partial: confirmPartial }) },
      (body) => {
        const b = body as SavedLookAddResult;
        return { ...b, cart: parseApiCart(b?.cart, "saved_look_add.cart") };
      }),
  checkout: (payload: Record<string, unknown>, idempotencyKey: string,
             guestToken?: string) =>
    request<ApiOrder>("checkout", { method: "POST",
      body: JSON.stringify(payload),
      headers: { "idempotency-key": idempotencyKey,
                 ...(guestToken ? { "x-guest-cart-token": guestToken } : {}) } }),
  /** Phase 7.4 server quote for the review step (reserves nothing). */
  checkoutQuote: (payload: Record<string, unknown>, guestToken?: string) =>
    request<{ cart_id: string; currency: string;
      totals: ApiCart["totals"] }>("checkout/quote", { method: "POST",
      body: JSON.stringify(payload),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} },
      (body) => {
        const b = body as { totals?: unknown };
        // Reuse cart contract arithmetic on the quoted totals.
        const probe = parseApiCart({ id: (body as { cart_id: string }).cart_id,
          status: "active", currency: (body as { currency: string }).currency,
          items: (body as { items: unknown[] }).items, totals: b.totals },
          "checkout_quote");
        return { cart_id: probe.id, currency: probe.currency,
                 totals: probe.totals };
      }),
  getOrder: (orderId: string, guestToken?: string) =>
    request<ApiOrder>(`orders/${orderId}`,
      { headers: guestToken ? { "x-guest-cart-token": guestToken } : {} }),
  cancelOrder: (orderId: string, guestToken?: string) =>
    request<ApiOrder>(`orders/${orderId}/cancel`, { method: "POST",
      body: "{}",
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} }),
  simulatePayment: (orderId: string, outcome: string, guestToken?: string) =>
    request<ApiOrder>(`orders/${orderId}/payments/simulate`, { method: "POST",
      body: JSON.stringify({ outcome }),
      headers: guestToken ? { "x-guest-cart-token": guestToken } : {} }),
};

export interface AdminCategory {
  id: string; slug: string; name: string; sort_order: number;
  product_count?: number; updated_at?: string;
}
export interface AdminCollection {
  id: string; slug: string; name: string; tagline: string | null;
  image_src: string | null; image_alt: string | null; sort_order: number;
  product_slugs: string[]; updated_at?: string;
}
export interface AdminCoupon {
  id: string; code: string; percent_off: number; is_active: boolean;
  min_subtotal_minor: number; max_redemptions: number | null;
  starts_at: string | null; ends_at: string | null; updated_at?: string;
}
export interface AdminCustomer {
  id: string; email_masked: string; display_name: string; status: string;
  email_verified: boolean; roles: string[]; order_count: number;
  spent_minor: number; created_at: string;
}
export interface AdminReview {
  id: string; product_slug: string; author_name: string; rating: number;
  title: string | null; body: string | null; status: string;
  created_at: string;
}
export interface EmbeddingStatus {
  slug: string;
  counts: Record<string, Record<string, number>>;
  items: { id: string; kind: string; status: string; is_active: boolean;
    error: string | null; indexed_at: string | null }[];
}
const pageQs = (page: number, pageSize: number, extra = "") =>
  `?page=${page}&page_size=${pageSize}${extra}`;

export const adminApi = {
  analytics: (dateFrom?: string, dateTo?: string, currency = "USD") => {
    const qs = new URLSearchParams({ currency });
    if (dateFrom) qs.set("date_from", dateFrom);
    if (dateTo) qs.set("date_to", dateTo);
    return request<Record<string, unknown>>(`admin/analytics/summary?${qs}`);
  },
  products: (page = 1, pageSize = 24, q = "", status = "") =>
    request<ApiPage<ApiProduct>>(
      `admin/products${pageQs(page, pageSize)}` +
      (q ? `&q=${encodeURIComponent(q)}` : "") +
      (status ? `&status=${encodeURIComponent(status)}` : "")),
  createProduct: (body: Record<string, unknown>) =>
    request<ApiProduct>("admin/products",
      { method: "POST", body: JSON.stringify(body) }),
  patchProduct: (slug: string, patch: Record<string, unknown>) =>
    request<ApiProduct>(`admin/products/${slug}`,
      { method: "PATCH", body: JSON.stringify(patch) }),
  archiveProduct: (slug: string) =>
    request<{ slug: string; status: string }>(`admin/products/${slug}`,
      { method: "DELETE" }),
  createVariant: (slug: string, body: Record<string, unknown>) =>
    request<unknown>(`admin/products/${slug}/variants`,
      { method: "POST", body: JSON.stringify(body) }),
  patchVariant: (sku: string, patch: Record<string, unknown>) =>
    request<unknown>(`admin/variants/${encodeURIComponent(sku)}`,
      { method: "PATCH", body: JSON.stringify(patch) }),
  embeddings: (slug: string) =>
    request<EmbeddingStatus>(`admin/products/${slug}/embeddings`),
  reindexEmbeddings: (slug: string) =>
    request<EmbeddingStatus>(`admin/products/${slug}/embeddings/reindex`,
      { method: "POST", body: "{}" }),
  categories: (page = 1, pageSize = 50) =>
    request<ApiPage<AdminCategory>>(`admin/categories${pageQs(page, pageSize)}`),
  createCategory: (body: Record<string, unknown>) =>
    request<AdminCategory>("admin/categories",
      { method: "POST", body: JSON.stringify(body) }),
  patchCategory: (slug: string, body: Record<string, unknown>) =>
    request<AdminCategory>(`admin/categories/${slug}`,
      { method: "PATCH", body: JSON.stringify(body) }),
  deleteCategory: (slug: string) =>
    request<unknown>(`admin/categories/${slug}`, { method: "DELETE" }),
  collections: (page = 1, pageSize = 50) =>
    request<ApiPage<AdminCollection>>(`admin/collections${pageQs(page, pageSize)}`),
  createCollection: (body: Record<string, unknown>) =>
    request<AdminCollection>("admin/collections",
      { method: "POST", body: JSON.stringify(body) }),
  patchCollection: (slug: string, body: Record<string, unknown>) =>
    request<AdminCollection>(`admin/collections/${slug}`,
      { method: "PATCH", body: JSON.stringify(body) }),
  deleteCollection: (slug: string) =>
    request<unknown>(`admin/collections/${slug}`, { method: "DELETE" }),
  addCollectionProduct: (slug: string, productSlug: string, position = 0) =>
    request<unknown>(
      `admin/collections/${slug}/products/${productSlug}?position=${position}`,
      { method: "PUT", body: "{}" }),
  removeCollectionProduct: (slug: string, productSlug: string) =>
    request<unknown>(`admin/collections/${slug}/products/${productSlug}`,
      { method: "DELETE" }),
  orders: (page = 1, pageSize = 24, status = "") =>
    request<ApiPage<ApiOrder>>(`admin/orders${pageQs(page, pageSize)}` +
      (status ? `&status=${encodeURIComponent(status)}` : "")),
  order: (id: string) => request<ApiOrder>(`admin/orders/${id}`),
  transitionOrder: (id: string, status: string) =>
    request<ApiOrder>(`admin/orders/${id}/transition`,
      { method: "POST", body: JSON.stringify({ status }) }),
  customers: (page = 1, pageSize = 24) =>
    request<ApiPage<AdminCustomer>>(`admin/customers${pageQs(page, pageSize)}`),
  setCustomerStatus: (id: string, status: "active" | "disabled") =>
    request<Record<string, unknown>>(`admin/customers/${id}/status`,
      { method: "PATCH", body: JSON.stringify({ status }) }),
  coupons: (page = 1, pageSize = 50) =>
    request<ApiPage<AdminCoupon>>(`admin/coupons${pageQs(page, pageSize)}`),
  createCoupon: (code: string, percent_off: number) =>
    request<AdminCoupon>("admin/coupons",
      { method: "POST", body: JSON.stringify({ code, percent_off }) }),
  patchCoupon: (code: string, patch: Record<string, unknown>) =>
    request<AdminCoupon>(`admin/coupons/${encodeURIComponent(code)}`,
      { method: "PATCH", body: JSON.stringify(patch) }),
  deleteCoupon: (code: string) =>
    request<Record<string, unknown>>(
      `admin/coupons/${encodeURIComponent(code)}`, { method: "DELETE" }),
  reviews: (page = 1, pageSize = 24, status = "") =>
    request<ApiPage<AdminReview>>(`admin/reviews${pageQs(page, pageSize)}` +
      (status ? `&status=${encodeURIComponent(status)}` : "")),
  moderateReview: (id: string, status: string) =>
    request<AdminReview>(`admin/reviews/${id}`,
      { method: "PATCH", body: JSON.stringify({ status }) }),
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
  if (!res.ok) throw errorFrom(res, body);
  return validateAiResults(body) as AiSearchResponse;
}

/** Validate embedded catalog products in AI responses (7.1 DTO rules). */
function validateAiResults(body: unknown): unknown {
  const b = body as { results?: { product?: unknown }[] } | null;
  if (b && Array.isArray(b.results)) {
    b.results.forEach((item, i) => {
      if (item?.product) {
        item.product = parseApiProduct(item.product, `results[${i}].product`);
      }
    });
  }
  return body;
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

export { classifyAiFailure, type AiFailureKind } from "./ai-failure";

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
    const page = await storeApi.searchProducts(query, 1, 12, signal);
    return page.items;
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
  if (!res.ok) throw errorFrom(res, body);
  return validateAiResults(body) as RecommendationResponse;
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
    if (!res.ok) throw errorFrom(res, body);
    return body as StylistResponse;
  },
};
