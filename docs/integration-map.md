# VÉLUNE integration map (Phase 6.1 audit)

Audited 2026-12-28 against the actual repository (main `517e047`,
Phases 1–5). Two modes exist and must not be confused:

- **Demo mode** (deployed Vercel site): no env vars; mock catalog
  (`lib/catalog.ts`, `lib/mock-data.ts`), labelled simulated
  auth/admin/AI/payments in the browser. Nothing here is a live service.
- **API mode** (local development): `NEXT_PUBLIC_STORE_API_ENABLED=1` +
  `FASTAPI_INTERNAL_URL`; browser → allowlisted Next.js `/api/store/*`
  proxy → FastAPI `/api/v1/*` → Neon (dev) / disposable PostgreSQL.
  `/api/auth/*` is reserved for Auth.js. Approved proxy exceptions:
  Google OAuth redirects and signed browser→Cloudinary product uploads.

Provider states (`backend/app/providers.py`, exposed safely on
`/health`): `disabled` (off, local fallback), `incomplete` (selected but
settings missing — names only), `ready` (configured; not proof of a live
call), `unavailable` (runtime failure). Missing optional keys never stop
shopping; invalid security-critical config fails startup
(`validate_startup`).

## Feature map

| Feature | UI route/component | Next.js handler | FastAPI operation | Data source | Access | Current implementation | Remaining work |
|---|---|---|---|---|---|---|---|
| Catalog browse/detail | `/`, `/collections`, `/men`, `/women`, `/products/[slug]`, quick view | `/api/store/products*` proxy | `GET /products`, `/products/{slug}`, categories/collections/variants/search | Neon products/variants/images/inventory | Public | Real in API mode; mock catalog in demo mode | 7.1 contract check + full mock replacement audit |
| Search (keyword) | `/search`, header overlay | proxy `search` | `GET /search` | Neon | Public | Real (whole-phrase LIKE) | 7.3 ranking/fallback polish |
| Semantic search | `/search` | proxy `ai/semantic-search` | `POST /ai/semantic-search` (MiniLM 384-d) | Neon pgvector | Public | Real local model; labelled keyword fallback on 503 | Live-photo/catalog quality (real photos) |
| Visual search | `/search` upload | proxy `ai/visual-search` (multipart cap) | `POST /ai/visual-search` (SigLIP 2 768-d) | Neon pgvector; upload in memory only | Public, consent UI | Real local model; never sent to Gemini/Cloudinary | Held-out photo evaluation |
| Similar / Complete the Look | product page rails | proxy `ai/similar/*`, `ai/complete-the-look/*` | `GET /ai/similar/{id}`, `/ai/complete-the-look/{id}` | pgvector + colors + stock | Public | Real in API mode | 7.3 size/color choice before add |
| Recommendations / For You | `/for-you`, home feed | proxy `ai/recommendations`, `ai/events` | `GET /ai/recommendations`, `POST /ai/events` | Own history only; guest hashed session | Customer/guest-isolated | Real; tracking preference respected | Weight tuning (hypotheses) |
| AI stylist | `/stylist`, floating assistant | proxy `ai/stylist` | `POST /ai/stylist` | Local catalog planner; optional Gemini | Public | Local planner real; Gemini adapter default **off**, mocked tests | 6.4 live Gemini smoke (key in `backend/.env`) |
| AI Atelier | `/atelier` | none (browser-local) | none | Preset runway artwork, local photo preview | Public | Simulated try-on, labelled; portrait never uploaded | Out of scope (no real try-on) |
| Authentication | `/account`, verify/reset pages | `/api/auth/*` (Auth.js), `/api/account/*` | internal auth routes + assertion-verified `/me/*` | Neon users/sessions (Argon2id in FastAPI) | Customer | Email/password real locally; Google code ready, live pending credentials | 6.3 Google live + callback docs |
| Cart / wishlist / saved looks | bag drawer, `/cart`, `/wishlist`, `/saved-looks` | proxy `carts*`, `me/wishlist`, `me/saved-looks` | cart/checkout/customer routers | Neon; guest token hashed | Guest/customer; merge once on login | Real in API mode; Zustand demo in demo mode | 7.2 refresh/merge acceptance |
| Checkout / orders / tracking | `/checkout`, `/account` orders | proxy `checkout`, `orders/*`, `me/orders*` | checkout + simulated payment state machine | Neon orders/snapshots/reservations | Owner only; idempotency key | Real orders, **simulated payments** (Easypaisa/JazzCash/card demo/COD unpaid) | 7.4 acceptance; no live gateway authorized |
| Admin catalog/orders/customers/coupons | `/admin` (RealAdmin) | proxy `admin/*` | admin router, audit events | Neon | Admin role from DB | Real in API mode; demo admin labelled in demo mode | 7.5 pagination/stale-edit audit |
| Admin AI assistant | `/admin` Assistant tab | proxy `ai/admin/assistant/*` | draft generate/approve/reject/reindex | Neon drafts; K-Means colors; Gemini wording off | Admin | Real drafts; zero-shot labels manual (no paired SigLIP text encoder) | Live Gemini wording optional |
| **Product media (6.2)** | `/admin` Media tab (`MediaUploader`) | proxy `admin/products/*/media*`, `admin/media/local-*` | intent → signed direct upload → finalize; order/primary/patch | Neon `product_images` + `media_upload_intents`; Cloudinary or local adapter | Admin only | Local adapter verified; Cloudinary signing verified offline; **no live upload yet** | Opt-in sandbox upload once keys configured |
| Messaging / email | account verify/reset, order notices | — | mail adapter (`capture` default, `resend` optional) | Local capture file / Resend | Server-only | Capture verified; Resend unexercised | 6.3 outbox + Resend test addresses |
| Gemini | stylist + admin wording | — (never browser) | server-only adapter, structured output, validated IDs | Allowlisted nonpersonal attributes only | Server-only, default off | Mocked tests; live pending key + eligibility check | 6.4 |
| Payments | `/checkout` | proxy `orders/*/payments/simulate` | simulated state machine | Neon simulated payments | Owner | Simulated only; no PAN/CVV/OTP/PIN collected | 6.5 boundary review; live gateway not authorized |
| Shipping | checkout estimates, order timeline | proxy | server totals + admin transitions | Neon | Owner/admin | Simulated rates/statuses; COD ≠ paid | No courier integration authorized |
| Monitoring | — | — | request IDs, structured logs, `/health` provider states | Local logs | Server-only | Request IDs + safe health; Sentry declared, off | 6.5 Sentry wiring + redaction tests |
| Database | — | — | SQLAlchemy async, Alembic `0001`–`0007` | Neon dev (pgvector); disposable PG for tests | FastAPI only | Seeded 36 products/223 variants; embeddings indexed | Direct Neon asyncpg unverified from this VM (5432 blocked; HTTPS SQL used) |

## Duplicates / mocks found (intentional, mode-gated)

- Demo-mode mocks: `lib/catalog.ts`, `lib/mock-data.ts`, `lib/admin.ts`,
  `lib/account.ts`, `lib/ai/*-service.ts`, `lib/recommendations.ts` —
  used only when API mode is off and labelled simulated in UI. Phase 7
  replaces remaining API-mode fallbacks; demo mode stays for the public
  portfolio site.
- No duplicate auth/database/search/cart systems: one canonical user,
  one inventory/pricing source (FastAPI), one embedding space per kind.
- Sample accounts exist only in demo mode (labelled) and test fixtures.

## Environment variables (names only)

Next.js server (`.env.local`, template `.env.example`):
`NEXT_PUBLIC_SITE_URL`, `FASTAPI_INTERNAL_URL`,
`NEXT_PUBLIC_STORE_API_ENABLED`, `AUTH_SECRET`, `AUTH_URL`,
`ASSERTION_PRIVATE_KEY`, `ASSERTION_ISSUER`, `ASSERTION_AUDIENCE`,
`SERVICE_AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`.
No provider secrets belong on the Next.js/browser side.

FastAPI (`backend/.env`, template `backend/.env.example`):
`DATABASE_URL`, `MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`, `APP_ENV`,
`APP_ORIGIN`, `ASSERTION_PUBLIC_KEY`, `ASSERTION_ISSUER`,
`ASSERTION_AUDIENCE`, `SERVICE_AUTH_SECRET`, `MAIL_BACKEND`, `MAIL_FROM`,
`MAIL_CAPTURE_FILE`, `RESEND_API_KEY`, `SESSION_ABSOLUTE_SECONDS`,
`SESSION_IDLE_SECONDS`, `AI_MODEL_DIR`, `AI_INFERENCE_THREADS`,
`AI_IMAGE_HOSTS`, `AI_IMAGE_MAX_BYTES`, `AI_IMAGE_MAX_PIXELS`,
`AI_IMAGE_FETCH_TIMEOUT`, `RANK_WEIGHT_*`, `GEMINI_STYLIST_ENABLED`,
`GEMINI_ADMIN_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL`,
`GEMINI_TIMEOUT_SECONDS`, `GEMINI_MAX_OUTPUT_TOKENS`,
`GEMINI_MAX_RESPONSE_CHARS`, `GEMINI_RATE_LIMIT_PER_MINUTE`,
`MEDIA_BACKEND`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`, `MEDIA_MAX_BYTES`,
`MEDIA_MAX_PIXELS`, `MEDIA_INTENT_TTL_SECONDS`, `MEDIA_LOCAL_DIR`,
`SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `PAYMENT_MODE`, `SHIPPING_MODE`,
`PROVIDER_TIMEOUT_SECONDS`, `PROVIDER_MAX_RETRIES`.
