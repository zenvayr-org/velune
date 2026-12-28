# VÉLUNE Phase 7 report — frontend/backend integration (2026-12-28)

Environment for every result below: **local only**. Disposable
PostgreSQL 16 + pgvector (socket, dropped/recreated per run), FastAPI
uvicorn, Next.js production build (`next start`) in API mode, real
ONNX models (SigLIP 2 int8 / MiniLM) from local weights. External
providers stubbed at adapter boundaries by configuration: mail
capture, Gemini disabled, local media adapter, simulated payments.
**No live provider check was performed**; no AWS/Vercel deployment,
no purchase, provisioning or publishing. Shared Neon was not reset
or written by Phase 7.5/7.6. Performance figures are from this VM,
not EC2.

## Verdict

**Ready for an infrastructure trial** (Phase 8), with the explicit
conditions under "Phase 8 decision". The complete store — catalog,
accounts, cart/wishlist/saved looks, AI search/stylist/
recommendations, checkout/orders/tracking, admin — runs against one
development database through the allowlisted proxy, with simulated
payments and virtual try-on still labelled simulations. It is **not**
production-ready: live Google/Resend/Gemini/Cloudinary/Sentry are
unverified (credentials absent), viewport rendering is unverified
(no browser tooling in this environment), and the backend has never
run on the target EC2 instance.

## What Phase 7 delivered

| Step | Result | Evidence |
|---|---|---|
| 7.1 Catalog | Typed client from OpenAPI, runtime DTO validation, proxy allowlist, server filters/sort/pagination, no silent mock fallback | contract check 36 routes; price-change-through-proxy verified |
| 7.2 Accounts/cart | Auth.js + FastAPI sessions, server cart/wishlist/outfits, merge-once, logout isolation | merge ×3 = exactly 2 items; B-isolation tests |
| 7.3 AI shopping | Real visual/semantic/similar/personalized/stylist, atomic bulk add, Atelier portrait local | $240+$160+$120 = 52000 minor; tote removed = 40000 |
| 7.4 Checkout/orders | Server quote/tax, changed-total review, one idempotency key, COD unpaid, exactly-once stock | replay = same order; last-unit one winner |
| 7.5 Admin | See below | backend admin tests + acceptance J3/J4 |
| 7.6 Acceptance | See below | 68/68 checks through the real proxy |

### 7.5 Admin dashboard (this step)

- Every admin operation is permission-checked in FastAPI from DB
  roles per request (401 anonymous, 403 customer, revoked admin
  denied immediately — revocation also kills sessions, so 401).
- Tabs now cover: overview (explicit date range + currency, real
  orders-per-day chart from stored records, simulated vs real
  revenue separated — real always 0), products (create draft,
  publish, archive-with-confirm, price/stock/variant edits, search,
  pagination, embedding status + reindex), catalog (categories and
  collections CRUD + collection membership), media (6.2 uploader,
  ordering/primary/replace), assistant (5.6 drafts, approve/reject
  with visible result), orders (pagination, detail, transitions,
  cancel-with-confirm), customers (masked emails, disable/reactivate
  with confirm), coupons (create/activate/deactivate/delete),
  reviews (moderation). Empty states and recoverable validation
  errors throughout; destructive actions confirm; products archive
  instead of hard-deleting so historical orders survive.
- **Stale-edit protection**: product/variant/category/collection/
  coupon patches accept `expected_updated_at`; a stale copy gets
  `409 stale_edit` and the UI reloads instead of overwriting.
  `updated_at` is force-bumped on every patch (including
  inventory-only stock edits).
- **Analytics**: `date_from`/`date_to`/`currency` parameters;
  invalid range/currency → 422; empty range → zeros, never
  fabricated sales; top products and daily series scoped to the
  range; low stock current.
- **Masking**: customer summaries return `email_masked` only
  (`a***@example.com`); full addresses are not serialized.
- **Pagination**: categories/collections/coupons now paginate like
  products/orders/customers/reviews (`page`/`page_size`/`total`).
- **Embeddings**: `GET /admin/products/{slug}/embeddings` shows
  pending/ready/failed/stale counts per kind;
  `POST .../embeddings/reindex` marks pending via the existing
  indexer mechanism. Publish/edit already marks changed embeddings
  pending and public views refresh after admin saves.
- Order transitions propagate to customer tracking and enqueue
  exactly one shipping notification (unique outbox event key;
  duplicate transition is a no-op replay).

### 7.6 Acceptance suite (this step)

`scripts/run-phase7-acceptance.sh` provisions an isolated database
(drop/recreate), migrates to head (`0010_order_tax`), seeds 36
products, indexes real embeddings (36 text + 64 image, 0 failed),
starts FastAPI + Next API mode, and runs
`scripts/phase7_acceptance.py` — **68/68 checks passed** through the
real `/api/store` proxy with no internal API mocking. Fixtures:
customers A/B, admin (promoted/revoked via the real
`app.promote_admin` CLI), guest, discounted product, sold-out
variant, last-unit variant.

1. Guest keyword + semantic search (real MiniLM/pgvector, burgundy
   heels top), add, register, verify via captured mail, sign in,
   merge ×3 → exactly one item, `already_merged` on repeats. ✅
2. Saved outfit + revalidate, sold-out rejected 409, coupon −10%
   exact minor units, simulated COD checkout (unpaid, labelled),
   order reload, stock reserved; last-unit race → one 201, one
   409. ✅
3. Admin stock edit visible on storefront; admin advances order
   confirmed → processing → shipped; customer tracking shows
   shipped exactly once. ✅
4. Customer B reading A's order → 404; customer admin → 403;
   signed-out admin → 401; revoked admin → 401/403 immediately. ✅
5. Gemini off → labelled `mode:"local"` stylist ($520 look within
   budget); forged media finalize rejected, original images
   preserved; lost checkout response replay → same order; duplicate
   transition → no duplicate history; exactly one confirmation
   email captured despite replay (outbox dedupe). Email *retry*
   after provider failure is covered by Phase 6.3 backend tests
   (outbox backoff, order intact), not re-injected here. ✅
6. Pages `/`, `/search`, product, `/checkout`, `/admin`,
   `/atelier`, `/stylist`, `/cart` render 200. **Viewport checks at
   1440×900 / 1024×768 / 390×844 / 360×800 are UNVERIFIED** — no
   browser/viewport-emulation tooling exists in this environment.
   CSS audit only: `overflow-x: clip` on body, `:focus-visible`
   styles, responsive `sm:/md:/lg:` layouts in header/search/
   product/checkout/admin, mobile menu drawer with
   `aria-expanded`/labelled nav. Keyboard traversal and visual
   overflow must be checked on a real browser before production.

## Final route map (browser → proxy → FastAPI)

Browser store traffic is same-origin `/api/store/*`, allowlisted by
route+method in `app/api/store/[...path]/route.ts`, forwarded to
FastAPI `/api/v1/*` with a 60s EdDSA assertion when signed in.
`/api/auth/*` is Auth.js only; `/api/account/*` handles
register/verify/recovery against FastAPI internal auth.

- Public: `products`, `products/{slug}` (+reviews), `categories`,
  `collections`, `variants/{sku}/stock`, `search`, `health`, `ready`
- Cart/checkout: `carts`, `carts/{id}` (+items, items/bulk,
  items/{sku}, coupon), `carts/merge`, `checkout`, `checkout/quote`,
  `orders/{id}` (+cancel, payments/simulate)
- Customer: `me` (+logout, password, addresses, preferences,
  wishlist, saved-looks +revalidate/add-to-cart, reviews, orders)
- AI: `ai/visual-search`, `ai/semantic-search`, `ai/similar/{id}`,
  `ai/complete-the-look/{id}`, `ai/recommendations`, `ai/stylist`,
  `ai/admin/...` (colors, assistant drafts)
- Admin: `admin/products` (+variants, images, media intents/
  finalize/order, embeddings +reindex), `admin/variants/{sku}`,
  `admin/categories`, `admin/collections` (+products/{slug}),
  `admin/coupons`, `admin/orders` (+transition), `admin/customers`
  (+status), `admin/reviews`, `admin/analytics/summary`,
  `admin/audit-events`
- Webhook (not proxied): `POST /api/v1/webhooks/resend`

## Local launch commands

```bash
# Database (disposable or Neon dev), then:
cd backend && pip install -r requirements-dev.txt
alembic upgrade head && python -m app.seed_cli
python -m app.ai.download_models && python -m app.ai.index_catalog
uvicorn app.main:app --port 8000
# Frontend (repo root, .env.local with NEXT_PUBLIC_STORE_API_ENABLED=1,
# FASTAPI_INTERNAL_URL=http://localhost:8000, auth/assertion secrets):
npm run dev
# Acceptance suite (isolated DB + both servers, self-contained):
bash scripts/run-phase7-acceptance.sh
```

Full environment/key guide: `docs/local-startup.md`.

## Test counts (final, this step)

- Backend: **119/119** on a fresh disposable DB (113 before + 6 new
  Phase 7.5 admin tests). Migration check: conftest downgrades to
  base and upgrades to head (`0010_order_tax`) every run.
- Frontend: **37/37**; typecheck ✅; lint ✅; OpenAPI contract check
  ✅ (36 routes, snapshot regenerated: 100 paths); production
  build ✅.
- Acceptance: **68/68** through the real proxy (above).
- Regressions fixed in 7.5/7.6: expired `updated_at` serialization
  after flush (refresh before return); stock-only edits not bumping
  variant `updated_at`, which would have defeated stale detection;
  acceptance runner now drops/recreates its DB (a prior run reused
  fixture rows); revoked-admin expectation corrected to 401/403
  (revocation kills sessions).

## Remaining mocks / simulations (labelled)

- Payments (Easypaisa/JazzCash/card-demo/COD) and shipping:
  simulated by policy; COD unpaid; real revenue always 0.
- Virtual try-on: preset runway picture + local portrait preview;
  no generated try-on exists or is implied.
- Demo mode (API flag off, the deployed Vercel site): mock catalog/
  auth/admin, labelled; unchanged by Phase 7.
- Gemini stylist/admin wording: local planner default; Gemini
  adapter mocked in tests, live unverified.
- Zero-shot admin labels: manual/curated (no paired SigLIP text
  encoder verified).
- Catalog imagery: shared-artwork crops + disclosed AI footwear;
  visual-search quality on real per-product photos unverified.

## Missing credentials (names only) / external checks pending

`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (live Google sign-in);
`RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, verified `MAIL_FROM`
(live email + webhook); `GEMINI_API_KEY` + enable flags +
eligibility/model check (live Gemini); `CLOUDINARY_CLOUD_NAME`,
`CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` + explicit
`MEDIA_BACKEND=cloudinary` (live signed upload sandbox);
`SENTRY_DSN` (live error reporting). Each needs its explicit enable
setting; credentials alone never authorize a live write/send.

## Phase 8 decision

Proceed to an **infrastructure trial** only when Muhammad Humayun
explicitly approves provisioning/spending. Conditions: re-benchmark
on the actual 2 vCPU / 4 GiB instance (Phase 5.7 verdict: supported
for VÉLUNE alone, ~0.54 GiB aggregate locally; shared-chatbot
co-hosting unverified), one inference process, production secrets
generated fresh (never reuse dev), Neon production branch separate
from dev, and the pending live-provider checks above done in a
dedicated test environment first. Viewport/keyboard verification on
a real browser is required before any public launch (Phase 10).
Nothing was purchased, provisioned or published in Phase 7.
