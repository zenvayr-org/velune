import type { Product, ProductImage } from "../types.ts";

/**
 * Phase 7.1 runtime DTO validation. TypeScript types alone cannot detect
 * API drift, so every catalog/cart/account payload crossing the proxy is
 * validated before it reaches UI state. Invalid payloads raise
 * ContractError and surface as an accessible error — never mock data.
 * DTO field names mirror FastAPI's OpenAPI schemas (see
 * scripts/check-openapi-contract.mjs + lib/api/openapi-contract.json).
 */

export class ContractError extends Error {
  code = "contract_mismatch";
  constructor(message: string) {
    super(`Store API contract mismatch: ${message}`);
  }
}

export interface ApiVariant {
  id?: string; sku: string; product_slug?: string; size: string;
  color: string; color_hex: string | null; price_minor: number;
  currency?: string; stock_available: number; stock_on_hand?: number;
  stock_reserved?: number; is_active: boolean; updated_at?: string;
}
export interface ApiImage {
  id?: string; src: string; alt: string; position: number;
  presentation: (Partial<ProductImage> & Record<string, unknown>) | null;
}
export interface ApiProduct {
  id?: string; slug: string; name: string; description: string;
  category: { slug: string; name: string };
  collections: { slug: string; name: string }[];
  gender: Product["gender"]; fabric: string | null; occasion: string[];
  price_minor: number; compare_at_price_minor: number | null;
  currency: string; status?: string;
  is_new: boolean; is_trending: boolean; rating_avg: number;
  review_count: number; images: ApiImage[]; variants: ApiVariant[];
  created_at: string; updated_at?: string;
}
export interface ApiPage<T> {
  items: T[]; total: number; page: number; page_size: number;
}
export interface ApiCartItem {
  sku: string; product_slug: string; product_name?: string; size?: string;
  color?: string; quantity: number; unit_price_minor: number;
  line_total_minor: number; stock_available?: number; is_active?: boolean;
  product_status?: string; currency?: string;
}
export interface ApiCart {
  id: string; guest_token?: string; status: string; currency: string;
  owner?: string; expires_at?: string | null; items: ApiCartItem[];
  totals: {
    currency?: string; subtotal_minor: number; discount_minor: number;
    shipping_minor: number; tax_minor?: number; tax_rate_bps?: number;
    total_minor: number;
    coupon_code: string | null; free_shipping?: boolean;
    shipping_method?: string;
  };
  adjustments?: { sku: string; wanted: number; kept: number }[];
  already_merged?: boolean;
}
export interface ApiCollection {
  id?: string; slug: string; name: string; tagline: string | null;
  image_src: string | null; image_alt: string | null;
  product_count?: number;
}
export interface ApiReview {
  id: string; product_slug: string; author_name: string; rating: number;
  title: string; body: string; status?: string; created_at: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY = /^[A-Z]{3}$/;

function fail(path: string, want: string): never {
  throw new ContractError(`${path} must be ${want}`);
}
function obj(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail(path, "an object");
  return v as Record<string, unknown>;
}
function str(v: unknown, path: string, allowEmpty = false): string {
  if (typeof v !== "string" || (!allowEmpty && !v.trim())) fail(path, "a non-empty string");
  return v as string;
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") fail(path, "a boolean");
  return v as boolean;
}
function int(v: unknown, path: string, min = 0): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min) {
    fail(path, `an integer >= ${min}`);
  }
  return v as number;
}
function moneyMinor(v: unknown, path: string): number {
  return int(v, path, 0);
}
function nullable<T>(v: unknown, path: string, parse: (x: unknown, p: string) => T): T | null {
  return v === null || v === undefined ? null : parse(v, path);
}
function arr<T>(v: unknown, path: string, parse: (x: unknown, p: string) => T): T[] {
  if (!Array.isArray(v)) fail(path, "an array");
  return (v as unknown[]).map((x, i) => parse(x, `${path}[${i}]`));
}
function slug(v: unknown, path: string): string {
  const s = str(v, path);
  if (!SLUG.test(s)) fail(path, "a slug");
  return s;
}
function currency(v: unknown, path: string): string {
  const s = str(v, path);
  if (!CURRENCY.test(s)) fail(path, "an ISO 4217 currency code");
  return s;
}
function timestamp(v: unknown, path: string): string {
  const s = str(v, path);
  if (Number.isNaN(Date.parse(s))) fail(path, "an ISO timestamp");
  return s;
}
function imageSrc(v: unknown, path: string): string {
  const s = str(v, path);
  if (!/^(https?:\/\/|\/)/.test(s)) fail(path, "an http(s) or root-relative URL");
  return s;
}

export function parseApiVariant(raw: unknown, path = "variant"): ApiVariant {
  const v = obj(raw, path);
  return {
    id: v.id === undefined ? undefined : str(v.id, `${path}.id`),
    sku: str(v.sku, `${path}.sku`),
    product_slug: v.product_slug === undefined
      ? undefined : slug(v.product_slug, `${path}.product_slug`),
    size: str(v.size, `${path}.size`),
    color: str(v.color, `${path}.color`),
    color_hex: nullable(v.color_hex, `${path}.color_hex`,
      (x, p) => str(x, p)),
    price_minor: moneyMinor(v.price_minor, `${path}.price_minor`),
    currency: v.currency === undefined
      ? undefined : currency(v.currency, `${path}.currency`),
    stock_available: int(v.stock_available, `${path}.stock_available`, -100000),
    stock_on_hand: v.stock_on_hand === undefined ? undefined
      : int(v.stock_on_hand, `${path}.stock_on_hand`, -100000),
    stock_reserved: v.stock_reserved === undefined ? undefined
      : int(v.stock_reserved, `${path}.stock_reserved`, -100000),
    is_active: bool(v.is_active, `${path}.is_active`),
    updated_at: v.updated_at == null ? undefined
      : timestamp(v.updated_at, `${path}.updated_at`),
  };
}

export function parseApiProduct(raw: unknown, path = "product"): ApiProduct {
  const p = obj(raw, path);
  const category = obj(p.category, `${path}.category`);
  const gender = str(p.gender, `${path}.gender`);
  if (!["women", "men", "unisex"].includes(gender)) {
    fail(`${path}.gender`, "women|men|unisex");
  }
  const rating = p.rating_avg;
  if (typeof rating !== "number" || rating < 0 || rating > 5) {
    fail(`${path}.rating_avg`, "a number 0..5");
  }
  const price = moneyMinor(p.price_minor, `${path}.price_minor`);
  const compare = nullable(p.compare_at_price_minor,
    `${path}.compare_at_price_minor`, moneyMinor);
  const variants = arr(p.variants, `${path}.variants`, parseApiVariant);
  const skus = new Set(variants.map((v) => v.sku));
  if (skus.size !== variants.length) fail(`${path}.variants`, "unique SKUs");
  return {
    id: p.id === undefined ? undefined : str(p.id, `${path}.id`),
    slug: slug(p.slug, `${path}.slug`),
    name: str(p.name, `${path}.name`),
    description: str(p.description, `${path}.description`, true),
    category: {
      slug: slug(category.slug, `${path}.category.slug`),
      name: str(category.name, `${path}.category.name`),
    },
    collections: arr(p.collections, `${path}.collections`, (c, cp) => {
      const co = obj(c, cp);
      return { slug: slug(co.slug, `${cp}.slug`), name: str(co.name, `${cp}.name`) };
    }),
    gender: gender as Product["gender"],
    fabric: nullable(p.fabric, `${path}.fabric`, (x, fp) => str(x, fp, true)),
    occasion: arr(p.occasion ?? [], `${path}.occasion`,
      (x, op) => str(x, op)),
    price_minor: price,
    compare_at_price_minor: compare,
    currency: currency(p.currency, `${path}.currency`),
    status: p.status === undefined ? undefined : str(p.status, `${path}.status`),
    is_new: bool(p.is_new, `${path}.is_new`),
    is_trending: bool(p.is_trending, `${path}.is_trending`),
    rating_avg: rating as number,
    review_count: int(p.review_count, `${path}.review_count`),
    images: arr(p.images, `${path}.images`, (im, ip) => {
      const i = obj(im, ip);
      return {
        id: i.id === undefined ? undefined : str(i.id, `${ip}.id`),
        src: imageSrc(i.src, `${ip}.src`),
        alt: str(i.alt ?? "", `${ip}.alt`, true),
        position: int(i.position ?? 0, `${ip}.position`),
        presentation: (i.presentation ?? null) as ApiImage["presentation"],
      };
    }).sort((a, b) => a.position - b.position),
    variants,
    created_at: timestamp(p.created_at, `${path}.created_at`),
    updated_at: p.updated_at == null ? undefined
      : timestamp(p.updated_at, `${path}.updated_at`),
  };
}

export function parseApiPage<T>(
  raw: unknown, parseItem: (x: unknown, p: string) => T, path = "page",
): ApiPage<T> {
  const p = obj(raw, path);
  const page = int(p.page, `${path}.page`, 1);
  const pageSize = int(p.page_size, `${path}.page_size`, 1);
  const total = int(p.total, `${path}.total`);
  const items = arr(p.items, `${path}.items`, parseItem);
  if (items.length > pageSize) fail(`${path}.items`, "no more than page_size items");
  if (total < items.length && page === 1) fail(`${path}.total`, ">= items on page 1");
  return { items, total, page, page_size: pageSize };
}

export function parseApiCart(raw: unknown, path = "cart"): ApiCart {
  const c = obj(raw, path);
  const id = str(c.id, `${path}.id`);
  if (!UUID.test(id)) fail(`${path}.id`, "a UUID");
  const items = arr(c.items, `${path}.items`, (rawItem, ip) => {
    const i = obj(rawItem, ip);
    const quantity = int(i.quantity, `${ip}.quantity`, 1);
    const unit = moneyMinor(i.unit_price_minor, `${ip}.unit_price_minor`);
    const line = moneyMinor(i.line_total_minor, `${ip}.line_total_minor`);
    if (line !== unit * quantity) fail(`${ip}.line_total_minor`, "unit_price_minor * quantity");
    return {
      sku: str(i.sku, `${ip}.sku`),
      product_slug: slug(i.product_slug, `${ip}.product_slug`),
      product_name: i.product_name === undefined
        ? undefined : str(i.product_name, `${ip}.product_name`),
      size: i.size === undefined ? undefined : str(i.size, `${ip}.size`),
      color: i.color === undefined ? undefined : str(i.color, `${ip}.color`),
      quantity, unit_price_minor: unit, line_total_minor: line,
      stock_available: i.stock_available === undefined
        ? undefined : int(i.stock_available, `${ip}.stock_available`, -100000),
      is_active: i.is_active === undefined
        ? undefined : bool(i.is_active, `${ip}.is_active`),
      product_status: i.product_status === undefined
        ? undefined : str(i.product_status, `${ip}.product_status`),
      currency: i.currency === undefined
        ? undefined : currency(i.currency, `${ip}.currency`),
    };
  });
  const t = obj(c.totals, `${path}.totals`);
  const totals = {
    currency: t.currency === undefined
      ? undefined : currency(t.currency, `${path}.totals.currency`),
    subtotal_minor: moneyMinor(t.subtotal_minor, `${path}.totals.subtotal_minor`),
    discount_minor: moneyMinor(t.discount_minor, `${path}.totals.discount_minor`),
    shipping_minor: moneyMinor(t.shipping_minor, `${path}.totals.shipping_minor`),
    tax_minor: t.tax_minor === undefined ? 0
      : moneyMinor(t.tax_minor, `${path}.totals.tax_minor`),
    tax_rate_bps: t.tax_rate_bps === undefined ? 0
      : int(t.tax_rate_bps, `${path}.totals.tax_rate_bps`, 0),
    total_minor: moneyMinor(t.total_minor, `${path}.totals.total_minor`),
    coupon_code: nullable(t.coupon_code, `${path}.totals.coupon_code`,
      (x, p) => str(x, p)),
    free_shipping: t.free_shipping === undefined
      ? undefined : bool(t.free_shipping, `${path}.totals.free_shipping`),
    shipping_method: t.shipping_method === undefined
      ? undefined : str(t.shipping_method, `${path}.totals.shipping_method`),
  };
  const lineSum = items.reduce((s, i) => s + i.line_total_minor, 0);
  if (totals.subtotal_minor !== lineSum) {
    fail(`${path}.totals.subtotal_minor`, "the sum of line totals");
  }
  if (totals.total_minor
      !== totals.subtotal_minor - totals.discount_minor + totals.shipping_minor
        + (totals.tax_minor ?? 0)) {
    fail(`${path}.totals.total_minor`, "subtotal - discount + shipping + tax");
  }
  return {
    id,
    guest_token: c.guest_token == null
      ? undefined : str(c.guest_token, `${path}.guest_token`),
    status: str(c.status, `${path}.status`),
    currency: currency(c.currency, `${path}.currency`),
    owner: c.owner === undefined ? undefined : str(c.owner, `${path}.owner`),
    expires_at: nullable(c.expires_at, `${path}.expires_at`, timestamp),
    items, totals,
    adjustments: c.adjustments === undefined ? undefined
      : arr(c.adjustments, `${path}.adjustments`, (a, ap) => {
          const o = obj(a, ap);
          return {
            sku: str(o.sku, `${ap}.sku`),
            wanted: int(o.wanted, `${ap}.wanted`),
            kept: int(o.kept, `${ap}.kept`),
          };
        }),
    already_merged: c.already_merged === undefined
      ? undefined : bool(c.already_merged, `${path}.already_merged`),
  };
}

export function parseApiCollection(raw: unknown, path = "collection"): ApiCollection {
  const c = obj(raw, path);
  return {
    id: c.id === undefined ? undefined : str(c.id, `${path}.id`),
    slug: slug(c.slug, `${path}.slug`),
    name: str(c.name, `${path}.name`),
    tagline: nullable(c.tagline, `${path}.tagline`, (x, p) => str(x, p, true)),
    image_src: nullable(c.image_src, `${path}.image_src`, imageSrc),
    image_alt: nullable(c.image_alt, `${path}.image_alt`,
      (x, p) => str(x, p, true)),
    product_count: c.product_count === undefined
      ? undefined : int(c.product_count, `${path}.product_count`),
  };
}

export function parseApiReview(raw: unknown, path = "review"): ApiReview {
  const r = obj(raw, path);
  const rating = int(r.rating, `${path}.rating`, 1);
  if (rating > 5) fail(`${path}.rating`, "1..5");
  return {
    id: str(r.id, `${path}.id`),
    product_slug: slug(r.product_slug, `${path}.product_slug`),
    author_name: str(r.author_name, `${path}.author_name`),
    rating,
    title: str(r.title ?? "", `${path}.title`, true),
    body: str(r.body ?? "", `${path}.body`, true),
    status: r.status === undefined ? undefined : str(r.status, `${path}.status`),
    created_at: timestamp(r.created_at, `${path}.created_at`),
  };
}

/** Map a validated API product onto the UI Product shape (dollars, SKU ids).
 *  Disabled variants are excluded; missing images stay missing (the UI
 *  renders an honest placeholder, never a stock/mock photo). */
export function toProduct(p: ApiProduct): Product {
  return {
    id: p.slug, slug: p.slug, name: p.name, price: p.price_minor / 100,
    compareAtPrice: p.compare_at_price_minor
      ? p.compare_at_price_minor / 100 : undefined,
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
      colorHex: v.color_hex ?? "#000000",
      stock: Math.max(0, v.stock_available),
      price: v.price_minor / 100,
    })),
    rating: p.rating_avg, reviewCount: p.review_count,
    isNew: p.is_new, isTrending: p.is_trending, createdAt: p.created_at,
  };
}

export interface CatalogQuery {
  q?: string;
  category?: string[]; collection?: string[]; gender?: string[];
  fabric?: string[]; occasion?: string[]; color?: string[]; size?: string[];
  minPriceMinor?: number | null; maxPriceMinor?: number | null;
  inStock?: boolean; isNew?: boolean; isTrending?: boolean;
  sort?: string; page?: number; pageSize?: number;
}

const SORT_MAP: Record<string, string> = {
  featured: "featured", "price-asc": "price_asc", "price-desc": "price_desc",
  newest: "newest", name: "name", rating: "rating",
  price_asc: "price_asc", price_desc: "price_desc",
};

export function catalogQueryString(query: CatalogQuery): string {
  const params = new URLSearchParams();
  const multi = (key: string, values?: string[]) => {
    const clean = (values ?? []).map((v) => v.trim()).filter(Boolean);
    if (clean.length) params.set(key, clean.join(","));
  };
  if (query.q?.trim()) params.set("q", query.q.trim());
  multi("category", query.category);
  multi("collection", query.collection);
  multi("gender", query.gender);
  multi("fabric", query.fabric);
  multi("occasion", query.occasion);
  multi("color", query.color);
  multi("size", query.size);
  if (query.minPriceMinor != null) {
    params.set("min_price_minor", String(Math.max(0, Math.round(query.minPriceMinor))));
  }
  if (query.maxPriceMinor != null) {
    params.set("max_price_minor", String(Math.max(0, Math.round(query.maxPriceMinor))));
  }
  if (query.inStock) params.set("in_stock", "true");
  if (query.isNew) params.set("is_new", "true");
  if (query.isTrending) params.set("is_trending", "true");
  params.set("sort", SORT_MAP[query.sort ?? "featured"] ?? "featured");
  params.set("page", String(Math.max(1, Math.floor(query.page ?? 1))));
  params.set("page_size",
    String(Math.min(100, Math.max(1, Math.floor(query.pageSize ?? 24)))));
  return params.toString();
}

