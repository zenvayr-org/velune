# VÉLUNE Store API (Phase 4 — FastAPI + Auth)

Development only. No public deployment, no real payments, no AI calls
(Phase 5). FastAPI is the only service that reads or writes Neon; Next.js
proxies `/api/store/*` → FastAPI `/api/v1/*` through an explicit allowlist
(`app/api/store/[...path]/route.ts`) and attaches a 60s EdDSA assertion
when an Auth.js session exists. Auth architecture, env vars, Google/email
setup and rotation: [`docs/auth.md`](auth.md).

## Run locally

```bash
# Terminal 1 — backend (from repo root)
cd backend
python3 -m venv .venv && source .venv/bin/activate   # PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
cp .env.example .env        # fill DATABASE_URL (pooled) + MIGRATION_DATABASE_URL (direct)
alembic upgrade head
python -m app.seed_cli      # idempotent catalog seed
uvicorn app.main:app --reload --port 8000
```

```bash
# Terminal 2 — frontend against the real API (from repo root)
FASTAPI_INTERNAL_URL=http://127.0.0.1:8000 NEXT_PUBLIC_STORE_API_ENABLED=1 npm run dev
```

OpenAPI (development): `http://127.0.0.1:8000/docs`, schema at `/openapi.json`.
Health: `GET /health`, readiness (DB check): `GET /ready` (also under `/api/v1`).

Release expired stock reservations (repeatable, exactly-once):
`cd backend && python -m app.release_expired`

## Conventions

- Base path `/api/v1`. Money is integer minor units + `currency` (USD);
  frontend dollars = `price_minor / 100`, variant `id` = `sku`,
  `stock` = `stock_available`.
- Errors: `{"error": {"code", "message", "details", "request_id"}}` with
  stable codes (`not_found`, `validation_error`, `insufficient_stock`,
  `idempotency_key_reused`, `total_mismatch`, `coupon_*`, `ai_unavailable`, …).
- Pagination: `?page=&page_size=` (max 100) → `{items,total,page,page_size}`.
  Product sort allowlist: `featured|price_asc|price_desc|rating|newest|name`.
- Guest cart/order access: `X-Guest-Cart-Token` header (unguessable token
  returned once at cart creation; only its SHA-256 hash is stored).
- Checkout requires an `Idempotency-Key` header, scoped to the owner:
  same key + same payload returns the same order; different payload → 409.
- Stock policy: reserve on order creation (30 min), consume on simulated
  payment success / COD confirmation, release exactly once on expiry,
  failed payment or eligible cancellation; paid cancellation restocks once
  and marks the simulated payment `refunded`.
- Totals/shipping/coupons are always recomputed server-side
  (standard $18, express $42, free ≥ $400 after discount — mirrors
  `lib/cart.ts`). A client-echoed `expected_total_minor` that disagrees → 422.
- Authorization: protected routes require the Next.js server-to-server
  EdDSA assertion (verified alg/signature/issuer/audience/expiry/subject/
  session) plus a live, unrevoked server session; roles come from the
  database per request. **401** anonymous/invalid/revoked, **403**
  insufficient role, other customers' records **404**. Browser identity
  headers are rejected; there is no demo login or bypass. Internal
  sign-in operations (`/internal/auth/*`) require scoped service auth and
  are never proxied to the browser.

## Routes and permissions

| Method & path | Permission |
|---|---|
| GET `/products` (filters: q, category, collection, gender, fabric, occasion, min/max_price_minor, size, color, in_stock, is_new, is_trending, sort) | public |
| GET `/products/{slug}`, `/products/{slug}/reviews` (approved only) | public |
| GET `/search?q=` (text search) | public |
| GET `/categories`, `/collections`, `/collections/{slug}` | public |
| GET `/variants`, `/variants/{sku}/stock` | public |
| POST `/carts` (guest token or own cart), GET `/carts/{id}` | guest token / owner |
| POST/PATCH/DELETE `/carts/{id}/items[/{sku}]`, POST/DELETE `/carts/{id}/coupon` | guest token / owner |
| POST `/carts/merge` (guest→user, stock-capped, adjustments reported) | customer |
| POST `/checkout` (Idempotency-Key required) | guest token / customer |
| GET `/orders/{id}`, POST `/orders/{id}/payments/simulate`, POST `/orders/{id}/cancel` | guest token / owner / admin |
| GET/PATCH `/me`; CRUD `/me/addresses`; GET/PUT `/me/preferences` | customer (own) |
| GET/POST/DELETE `/me/wishlist[/{slug}]`; GET/POST/DELETE `/me/saved-looks[/{id}]` | customer (own) |
| POST/GET `/me/reviews` (new reviews start `pending`) | customer (own) |
| GET `/me/orders`, `/me/orders/{id}`, `/me/orders/{id}/tracking` | customer (own) |
| GET/POST/PATCH/DELETE `/admin/products[/{slug}]` (DELETE archives) | admin |
| POST `/admin/products/{slug}/variants`, PATCH `/admin/variants/{sku}` (incl. stock) | admin |
| POST/DELETE `/admin/products/{slug}/images[/{id}]` | admin |
| CRUD `/admin/categories[/{slug}]`, `/admin/collections[/{slug}]` + product membership | admin |
| CRUD `/admin/coupons[/{code}]` | admin |
| GET `/admin/orders[/{id}]`, POST `/admin/orders/{id}/transition` | admin |
| GET `/admin/customers`, PATCH `/admin/customers/{id}/status` (disable revokes sessions) | admin |
| GET `/admin/analytics/summary`, `/admin/audit-events` | admin |
| POST `/me/logout`, POST `/me/password` (revokes all sessions) | customer (own) |
| POST `/internal/auth/register|verify-email|resend-verification|verify-credentials|google|google/link|forgot-password|reset-password|logout|session` | Next.js server only (scoped service auth) |
| GET/PATCH `/admin/reviews[/{id}]` (moderation) | admin |
| POST `/ai/visual-search`, `/ai/semantic-search`, GET `/ai/similar/{slug}` | public, real pgvector search (5.3); 503 when model/index unavailable |
| GET `/ai/complete-the-look/{slug}`, GET `/ai/products/{slug}/colors` | public (5.4 complementary outfit / effective colour palette) |
| GET `/ai/recommendations`, POST `/ai/events` | principal-only personal feed / deduplicated events; guest via hashed `x-guest-session`; `user_id` param rejected (5.4) |
| PUT/DELETE `/ai/admin/products/{slug}/colors`, POST `.../colors/extract` | admin colour override / K-Means extraction, audited (5.4) |
| POST `/ai/stylist` | public catalog-grounded stylist (5.5): local planner default; optional Gemini selection behind server-only `GEMINI_STYLIST_ENABLED` (default off, key FastAPI-only); budget/currency/stock enforced in backend |
| POST/GET `/ai/admin/products/{slug}/assistant/drafts` | admin (5.6): create/list reviewable assistant drafts; duplicate request returns open draft |
| GET `/ai/admin/assistant/drafts/{id}` | admin: resumable draft + progress/reindex state |
| PATCH `/ai/admin/assistant/drafts/{id}/suggestions/{key}` | admin: edit/approve/reject one suggestion (source shown per field) |
| POST `/ai/admin/assistant/drafts/{id}/retry\|approve\|reject\|reindex` | admin: regenerate preserving manual review; commit approved fields + audit + embeddings pending + background reindex; reject leaves catalog untouched; stale approval 409 |

Every admin mutation writes an `admin_audit_events` row with the actor.
Other customers' records return 404 (privacy-preserving).

## Examples

```bash
curl 'http://127.0.0.1:8000/api/v1/products?color=Scarlet&size=M&sort=price_asc'
curl -X POST http://127.0.0.1:8000/api/v1/carts          # -> {id, guest_token, ...}
curl -X POST http://127.0.0.1:8000/api/v1/carts/<id>/items \
  -H 'X-Guest-Cart-Token: <token>' -H 'content-type: application/json' \
  -d '{"sku":"blazer-scarlet-m","quantity":1}'
curl -X POST http://127.0.0.1:8000/api/v1/checkout \
  -H 'X-Guest-Cart-Token: <token>' -H 'Idempotency-Key: my-key-1' \
  -H 'content-type: application/json' \
  -d '{"cart_id":"<id>","email":"buyer@example.com","payment_method":"cod",
       "address":{"recipient_name":"Buyer","line1":"1 Street","city":"Mardan",
                  "postal_code":"23200","country":"Pakistan"}}'
curl -X POST http://127.0.0.1:8000/api/v1/orders/<order-id>/payments/simulate \
  -H 'X-Guest-Cart-Token: <token>' -d '{"outcome":"cod"}' \
  -H 'content-type: application/json'
```

## Frontend integration status

- `lib/api/store-client.ts`: typed client (catalog, guest cart, customer,
  admin, checkout). `lib/useCatalog.ts` uses the real catalog only when
  `NEXT_PUBLIC_STORE_API_ENABLED=1`, with loading/error states and no
  silent fake fallback. `components/layout/StoreApiSync.tsx` mirrors the
  bag into a real guest cart; `components/layout/AuthSync.tsx` merges it
  into the customer cart once per sign-in.
- Phase 4: Auth.js (`auth.ts`) with Credentials + Google (when configured),
  real account dashboard (`components/account/RealAccount.tsx`), real
  admin (`components/admin/RealAdmin.tsx`, server-gated page + API role
  enforcement), real checkout orders with simulated payment — all only in
  API mode.
- The deployed Vercel demo is unchanged (env not set there): mock catalog,
  local bag/checkout, labelled simulated AI/auth/payments.
- Remaining mocks until Phase 5: AI Atelier/stylist/search/recommendations
  remain local simulations; payments simulated; live Google sign-in and
  Resend delivery pending credentials (see `docs/auth.md`).
