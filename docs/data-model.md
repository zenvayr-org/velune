# VÉLUNE data model (Phase 2 — Neon PostgreSQL)

Database layer only. UI unchanged, no business endpoints yet (Phase 3).
FastAPI will be the only service reading/writing Neon; Next.js runs Auth.js
and proxies `/api/store/*` → FastAPI `/api/v1/*` (allowlist, later phase).

## Currency decision

Catalog prices are **USD**. Evidence: `lib/format.ts` renders `"$" + amount`
with `en-US` formatting, Shop the Look is $240 + $160 + $120 = $520, and no
PKR/Rs. amounts exist anywhere in the UI. Easypaisa/JazzCash/COD are payment
*methods* in the simulated checkout, not a currency. Stored as integer minor
units (`price_minor`, cents) + `currency='USD'`; one currency per cart/order
is enforced by the single `currency` column on each.

## Frontend → database field map

| Frontend (source) | Database |
|---|---|
| `Product.id` = `slug` (lib/types.ts, mock-data.ts) | `products.slug` unique (stable key) |
| `Product.price` / `compareAtPrice` (dollars) | `products.price_minor` / `compare_at_price_minor` (cents) |
| `Product.category` (string) | `categories` row + `products.category_id` |
| `Product.collection` (display name) | `collections` + `collection_products` link |
| `Product.gender/fabric/description/isNew/isTrending/createdAt` | same-named `products` columns (`source_created_at`) |
| `Product.occasion[]` | `tags(kind='occasion')` + `product_tags` |
| `Product.rating/reviewCount` | `products.rating_avg/review_count` (denormalized aggregate) |
| `ProductImage{src,alt,crop,filter,exactColour,position}` | `product_images` ordered by `position`; crop/filter/etc. in `presentation` JSONB |
| `ProductVariant{id,size,color,colorHex,stock}` | `product_variants.sku = id`, size/color/color_hex; stock → `inventory.stock_on_hand` |
| `Collection{id/slug,name,tagline,image}` | `collections` (+ image presentation JSONB) |
| `BagItem{productId,variantId,quantity}` | `carts` + `cart_items` (variant-level, unique per cart) |
| `wishlist: string[]` (product IDs) | `wishlist_items` (product-level, unique per user) |
| `SavedOutfit{title,productIds,total,source}` | `saved_outfits` + `saved_outfit_items` (variant-level) |
| `DemoOrder{...}` / `OrderStatus` / `PaymentMethod` | `orders`, `order_items` (snapshots), `order_status_history`, `payments` (simulated), `shipments`, `order_address_snapshots` |
| `DISCOUNT_CODES` VELUNE10/ATELIER15, admin `Coupon` | `coupons` + `coupon_redemptions` |
| `DemoUser`, `Address`, `Preferences` (lib/account.ts) | `users`, `addresses`, `user_preferences`; roles in `roles`/`user_roles`; Google in `provider_identities` |
| Admin `StoreSettings`, review moderation, audit need | `store_settings`, `reviews.status`, `admin_audit_events` |
| Interactions / recommendations (lib/personalization.ts) | `interactions`, `saved_recommendations` |
| Future SigLIP 2 / MiniLM search | `product_embeddings` (kind `image`/`text`, separate spaces) |

## Mismatches & decisions

- **Variant IDs are already stable** (`blazer-scarlet-m`, `sculpted-blazer-…`),
  so they become SKUs verbatim. Product `id === slug` for all 36 products.
- **Frontend stock is per variant** and derived by formula in mock-data; it is
  seeded once into `inventory` and never overwritten by re-seeding.
- **Wishlist is product-level, bag/outfits are variant-level** in the store;
  the schema mirrors that instead of forcing one shape.
- **Saved outfits store product IDs only** in the frontend; DB items reference
  variants (a default variant is chosen at save time in Phase 3).
- **Reviews are deterministic demo data** (`mockReviews`); `reviews.is_demo`
  marks such rows and they are not seeded. `rating_avg/review_count` are
  seeded aggregates until real reviews exist.
- **Admin product overrides/custom products** (localStorage) are not migrated;
  the DB catalog is seeded from the base frontend catalog only.
- **Chat history is not modelled**: stylist history is local-only today and
  persistent chat storage is not required yet. Customer photos are never
  persisted by default (Atelier upload stays local).
- **Embeddings**: SigLIP 2 / MiniLM checkpoint dimensions are unconfirmed, so
  `product_embeddings.embedding` is an undimensioned `vector`, NULL while
  `status='pending'` (enforced by check constraint). When checkpoints are
  chosen, a migration locks `vector(N)` per kind; an ANN index is added only
  if dimensions/workload justify it. No random/zero vectors are ever seeded.
- **Order history survives catalog changes**: order lines snapshot slug, name,
  SKU, size, color, unit price; `variant_id` is `ON DELETE SET NULL`, payments
  and shipments `RESTRICT`.
- **Checkout idempotency**: `checkout_idempotency_keys(owner_scope,
  idempotency_key)` unique, with request hash (same key + different payload =
  conflict in Phase 3).

## Relationship diagram

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  users ||--o{ provider_identities : links
  users ||--o{ auth_tokens : receives
  users ||--o{ user_sessions : owns
  users ||--o{ addresses : has
  users ||--|| user_preferences : has
  categories ||--o{ products : contains
  collections ||--o{ collection_products : links
  products ||--o{ collection_products : in
  products ||--o{ product_images : has
  products ||--o{ product_variants : has
  product_variants ||--|| inventory : stocked
  products ||--o{ product_tags : tagged
  tags ||--o{ product_tags : labels
  users ||--o{ carts : owns
  carts ||--o{ cart_items : contains
  product_variants ||--o{ cart_items : in
  users ||--o{ wishlist_items : saves
  products ||--o{ wishlist_items : in
  users ||--o{ saved_outfits : saves
  saved_outfits ||--o{ saved_outfit_items : contains
  product_variants ||--o{ saved_outfit_items : in
  coupons ||--o{ carts : applied
  users ||--o{ orders : places
  orders ||--o{ order_items : contains
  orders ||--|| order_address_snapshots : ships_to
  orders ||--o{ order_status_history : tracks
  orders ||--o{ payments : paid_by
  orders ||--o{ shipments : shipped_by
  coupons ||--o{ coupon_redemptions : redeemed
  orders ||--o{ coupon_redemptions : uses
  orders ||--o{ checkout_idempotency_keys : created_by
  products ||--o{ reviews : reviewed
  users ||--o{ reviews : writes
  users ||--o{ notifications : receives
  users ||--o{ admin_audit_events : performs
  products ||--o{ product_embeddings : embedded
  users ||--o{ interactions : generates
  products ||--o{ interactions : about
  users ||--o{ saved_recommendations : receives
  products ||--o{ saved_recommendations : recommended
```

## Integrity highlights

Normalized unique email (`email = lower(email)` + unique), unique
provider+subject, unique SKU, unique cart row per variant, nonnegative
stock with `reserved <= on_hand`, positive quantities, order total math check,
hashed single-use tokens, guest cart token stored only as hash.
