#!/usr/bin/env node
/**
 * Phase 7.1 contract drift check.
 * Compares the committed OpenAPI snapshot (lib/api/openapi-contract.json,
 * generated from FastAPI's actual schema) against the routes/methods and
 * DTO fields the typed client depends on. Regenerate the snapshot with:
 *   backend/.venv/bin/python scripts/export_openapi.py
 * then review the diff — a removed/renamed field fails this check.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(
  readFileSync(join(root, "lib/api/openapi-contract.json"), "utf8"));

const REQUIRED_ROUTES = [
  ["get", "/api/v1/products"],
  ["get", "/api/v1/products/{slug}"],
  ["get", "/api/v1/products/{slug}/reviews"],
  ["get", "/api/v1/categories"],
  ["get", "/api/v1/collections"],
  ["get", "/api/v1/search"],
  ["get", "/api/v1/variants/{sku}/stock"],
  ["post", "/api/v1/carts"],
  ["get", "/api/v1/carts/{cart_id}"],
  ["post", "/api/v1/carts/{cart_id}/items"],
  ["patch", "/api/v1/carts/{cart_id}/items/{sku}"],
  ["delete", "/api/v1/carts/{cart_id}/items/{sku}"],
  ["post", "/api/v1/carts/{cart_id}/coupon"],
  ["delete", "/api/v1/carts/{cart_id}/coupon"],
  ["post", "/api/v1/carts/merge"],
  ["get", "/api/v1/me"],
  ["patch", "/api/v1/me"],
  ["get", "/api/v1/me/addresses"],
  ["post", "/api/v1/me/addresses"],
  ["get", "/api/v1/me/preferences"],
  ["put", "/api/v1/me/preferences"],
  ["get", "/api/v1/me/wishlist"],
  ["post", "/api/v1/me/wishlist"],
  ["delete", "/api/v1/me/wishlist/{product_slug}"],
  ["get", "/api/v1/me/saved-looks"],
  ["post", "/api/v1/me/saved-looks"],
  ["delete", "/api/v1/me/saved-looks/{outfit_id}"],
  ["post", "/api/v1/me/saved-looks/{outfit_id}/revalidate"],
  ["post", "/api/v1/me/saved-looks/{outfit_id}/add-to-cart"],
  ["get", "/api/v1/me/orders"],
  ["post", "/api/v1/carts/{cart_id}/items/bulk"],
  ["post", "/api/v1/checkout/quote"],
  ["post", "/api/v1/checkout"],
  ["get", "/api/v1/orders/{order_id}"],
  ["post", "/api/v1/orders/{order_id}/cancel"],
  ["post", "/api/v1/orders/{order_id}/payments/simulate"],
];

const REQUIRED_SCHEMA_FIELDS = {
  ProductOut: ["id", "slug", "name", "description", "category",
    "collections", "gender", "fabric", "occasion", "price_minor",
    "compare_at_price_minor", "currency", "status", "is_new",
    "is_trending", "rating_avg", "review_count", "images", "variants",
    "created_at"],
  VariantOut: ["id", "sku", "product_slug", "size", "color", "color_hex",
    "price_minor", "currency", "is_active", "stock_available"],
  ImageOut: ["id", "src", "alt", "position", "presentation"],
  CollectionOut: ["id", "slug", "name", "tagline", "image_src",
    "image_alt", "product_count"],
  ReviewOut: ["id", "product_slug", "author_name", "rating", "title",
    "body", "created_at"],
  ProfileOut: ["id", "email", "display_name", "status",
    "email_verified", "roles"],
  CartOut: ["id", "status", "currency", "items", "totals"],
  CartLineOut: ["sku", "product_slug", "quantity", "unit_price_minor",
    "line_total_minor", "stock_available"],
  CartTotalsOut: ["subtotal_minor", "discount_minor", "shipping_minor",
    "tax_minor", "tax_rate_bps", "total_minor", "coupon_code"],
  SavedLookOut: ["id", "title", "source", "items",
    "total_minor_snapshot"],
};

const failures = [];
for (const [method, path] of REQUIRED_ROUTES) {
  if (!spec.paths?.[path]?.[method]) {
    failures.push(`missing route ${method.toUpperCase()} ${path}`);
  }
}
for (const [schema, fields] of Object.entries(REQUIRED_SCHEMA_FIELDS)) {
  const props = spec.components?.schemas?.[schema]?.properties;
  if (!props) {
    failures.push(`missing schema ${schema}`);
    continue;
  }
  for (const field of fields) {
    if (!(field in props)) failures.push(`${schema}.${field} missing`);
  }
}
// Catalog query parameters the client sends must exist server-side.
const productParams = new Set(
  (spec.paths?.["/api/v1/products"]?.get?.parameters ?? [])
    .map((p) => p.name));
for (const param of ["q", "category", "collection", "gender", "fabric",
  "occasion", "min_price_minor", "max_price_minor", "size", "color",
  "in_stock", "is_new", "is_trending", "sort", "page", "page_size"]) {
  if (!productParams.has(param)) {
    failures.push(`GET /products parameter ${param} missing`);
  }
}

if (failures.length) {
  console.error("OpenAPI contract drift detected:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  `OpenAPI contract OK: ${REQUIRED_ROUTES.length} routes, `
  + `${Object.keys(REQUIRED_SCHEMA_FIELDS).length} schemas verified.`);
