# VÉLUNE integration status

Legend: **verified local** (real code + tests on disposable/dev data),
**verified provider** (live external call), **simulated** (labelled demo),
**blocked** (missing credential/decision), **untested**.

## Phase 6.1 — audit + provider configuration (2026-12-28)

- `docs/integration-map.md`: feature/UI/handler/FastAPI/data/access/
  status/remaining for auth, media, messaging, Gemini, search, payments,
  shipping, monitoring; duplicate/mock inventory; env-var names.
- `backend/app/providers.py`: typed states
  disabled/incomplete/ready/unavailable for database, auth, media, mail,
  Gemini, AI models, monitoring, payments, shipping. `/health` exposes
  states + missing variable **names** only. `validate_startup` fails
  clearly on security-critical misconfiguration (production secrets,
  malformed assertion key, unknown backends, non-simulated
  payment/shipping modes); missing optional keys never stop shopping.
- Bounded provider behaviour: `PROVIDER_TIMEOUT_SECONDS` +
  `PROVIDER_MAX_RETRIES` via `bounded_retry` (retries only for safe
  idempotent reads/verification). Request IDs already on every response.
- Env templates consolidated: `backend/.env.example`, `.env.example`
  (placeholders only). Local startup + key guide: `docs/local-startup.md`.
- Baseline before edits: backend 74/74, frontend 28/28 (Phase 5.7).
  After 6.1+6.2: backend **84/84**, frontend **28/28**, typecheck ✅,
  lint ✅ (ESLint now ignores `backend/**` venv JS assets), build ✅.

## Phase 6.2 — Cloudinary product media (2026-12-28)

- Migration `0007_media_uploads`: provider metadata on `product_images`
  (provider/public_id/version/width/height/format/bytes) +
  `media_upload_intents`. Applied to Neon dev via HTTPS SQL
  (`alembic_version=0007_media_uploads`, 64 images intact; the missing
  `0006` drafts table was also applied). Verified local on disposable PG.
- Flow: admin intent (server-chosen public_id, format/size/pixel policy,
  expiry) → scoped signed direct upload (official `cloudinary` SDK
  1.49.0, `overwrite=false`, metadata-stripping transform, secret
  FastAPI-only, no arbitrary signing params) → finalize verifies
  response signature + authoritative Admin-API metadata against
  intent/admin/product/asset/version/type/limits. Forged/expired/
  mismatched/reused rejected; duplicate finalize idempotent; previous
  image preserved until replacement succeeds; changed image embeddings
  marked stale + product reindex triggered.
- Local test adapter (`MEDIA_BACKEND=local`, default): same contract,
  files in git-ignored `backend/.local-media/`, HMAC-signed responses.
- Admin UI: `/admin` Media tab — multiple ordered uploads, progress,
  cancel, retry, primary, reorder, replace. Proxy allowlist updated;
  Next.js images restricted to `res.cloudinary.com/*/image/upload/**`;
  responsive delivery transform (`w_*,c_limit,f_auto,q_auto`).
- Customer portraits and visual-search submissions are excluded.
- Tests (10 new): provider states, startup validation, health without
  secrets, offline Cloudinary signing/signature, unauthorized (401/403),
  valid upload+finalize+duplicate, invalid type + retry, oversize,
  forged/mismatched/other-admin/expired finalize, replacement failure
  keeps original then succeeds, order/primary/storefront visibility.

### Status by provider

| Provider | State | Evidence |
|---|---|---|
| Neon database | verified local + dev writes via HTTPS SQL | migrations to 0007, seeded catalog/embeddings |
| Cloudinary media | **verified local** (adapter + offline signing); live upload **blocked** | needs keys below + explicit `MEDIA_BACKEND=cloudinary` + opt-in sandbox test |
| Google OAuth | code ready, live **blocked** | needs `AUTH_GOOGLE_ID/SECRET` (6.3) |
| Resend email | capture verified local; Resend **untested** | needs `RESEND_API_KEY` + verified sender (6.3) |
| Gemini | adapter mocked; live **blocked** | needs `GEMINI_API_KEY` in `backend/.env` + enable flag (6.4) |
| Sentry | declared, off | wiring in 6.5 |
| Payments/shipping | **simulated** by policy | no live gateway/courier authorized |

### Keys needed (names only; see docs/local-startup.md)

`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
(cloudinary.com free → Settings → API Keys → `backend/.env`, then set
`MEDIA_BACKEND=cloudinary`); `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`
(Google Cloud Console OAuth client → `.env.local`); `RESEND_API_KEY`
(resend.com → `backend/.env` + `MAIL_BACKEND=resend`); `GEMINI_API_KEY`
(Google AI Studio → `backend/.env` + enable flags); `SENTRY_DSN`
(sentry.io → `backend/.env`).

### Next dependency

6.3 Google sign-in + transactional email (outbox, Resend test mode).
Abandoned local test assets: none in repo (git-ignored adapter dir);
no Cloudinary assets were created — nothing to clean up provider-side.

## Phase 6.3 — Google sign-in + transactional email (2026-12-28)

- Google (Auth.js, existing Phase 4 flow completed): provider registered
  only when `AUTH_GOOGLE_ID/SECRET` are set; exact callbacks
  `http://localhost:3000/api/auth/callback/google` (dev) and
  `https://<domain>/api/auth/callback/google` (prod placeholder).
  Provider-validated subject/email only; **no auto-link on email match**
  (409 `google_link_required`), unverified Google email refused,
  explicit link endpoint retained, sign-out revokes the server session,
  cancellation (`AccessDenied`) and missing-configuration states show
  plain copy with email login always visible. One canonical user.
  Live Google sign-in **blocked** on credentials.
- Email: persistent transactional outbox (`email_outbox`, migration
  `0008_email_outbox`, applied to Neon dev via HTTPS SQL) committed in
  the same transaction as registration/order/status change. Unique
  `event_key` dedupes across restarts (repeated checkout = 1 order +
  1 confirmation); payloads hold identifiers only — security tokens are
  issued fresh at dispatch from the hashed-token store, never persisted
  or logged. Delivery failure leaves the order intact, event pending
  with exponential backoff (`python -m app.mailer` drains due events,
  `MAIL_MAX_ATTEMPTS` parks as failed); checkout is never retried for
  email. Stable provider `Idempotency-Key` = event_key.
- Templates (`app/mailer.py`): verification, password reset, simulated
  order confirmation, shipping-status — HTML-escaped + plain text,
  links only on allowlisted `APP_ORIGIN`, demo wording never claims
  payment collected or parcel dispatched; COD shown unpaid.
- Backends: local capture default; Resend explicit opt-in
  (`MAIL_BACKEND=resend` + `RESEND_API_KEY` + verified `MAIL_FROM`
  domain). Webhook `POST /api/v1/webhooks/resend`: raw-body Svix
  signature verification, event-id dedupe (`email_webhook_events`),
  provider-message ownership check, delivery status kept separate from
  payment/shipment status; 503 until `RESEND_WEBHOOK_SECRET` set.
  No live email sent; Resend live check **blocked** on key + verified
  sender + opt-in test address (see docs/local-startup.md).

## Phase 6.4 — Gemini hardening + search privacy (2026-12-28)

- Gemini remains **disabled by default**, model via `GEMINI_MODEL`,
  server-only, timeout + bounded output, local catalog planner default.
  Payload allowlist enforced at send time (`sanitize_gemini_payload`:
  non-allowlisted keys dropped, strings capped, email/URL-like text
  stripped); fake-transport test inspects exactly what would be sent —
  no raw chat, photos, account/address/order/session data.
- Structured output validated against retrieved candidates; prices and
  stock reloaded after selection (`populate_existing` — an expired-price
  test caught stale identity-map reads; fixed). Unknown SKU/outfit,
  budget/currency violations and invented price claims discard the
  provider answer. Refusal (safety block), quota (429), timeout,
  malformed and missing-key all fall back to the **labelled** local
  planner; totals are always server-computed; cart changes only via
  explicit user actions. Catalog + checkout verified working with
  Gemini misbehaving/disabled and model files absent (AI 503s only).
- Visual search consent + in-memory disposal and Atelier portrait
  browser-local disclosure unchanged from Phase 5.3. Live Gemini
  **blocked**: confirm model availability/quota/age/region/data-use,
  place key in `backend/.env`, enable flag (docs/local-startup.md).

## Phase 6.5 — Monitoring + demo payment boundary (2026-12-28)

- Optional Sentry for FastAPI and Next.js server, **off by default**
  (`SENTRY_DSN` server-side only, never `NEXT_PUBLIC_`). Minimal
  first-party envelope reporters (no SDK weight, no session replay, no
  tracing); every event redacted (no bodies, auth/cookie headers, form
  inputs, query strings, addresses, image bytes, chat, emails) and
  correlated by request ID. Captured-event redaction tests both sides.
- Structured logs: `LOG_FORMAT=json` = one scrubbed JSON object per
  line on stdout (ts/level/logger/msg/request_id/method/path/status/
  duration_ms), CloudWatch-ready; nothing provisioned.
- Demo payment boundary reviewed: Easypaisa/JazzCash/card-demo/COD all
  simulated and labelled; checkout schema forbids extra fields so
  PAN/CVV/OTP/PIN can never be submitted; COD stays `pending`/unpaid
  after confirmation; analytics separates `simulated_revenue_minor`
  from `real_revenue_minor` (0). No gateway/courier authorized.

### Provider matrix (end of Phase 6)

| Provider | Local tests | Live check | Expected failure → fallback | External calls now |
|---|---|---|---|---|
| Neon | verified local + dev HTTPS SQL | dev project in use | DB down → 503, no fake data | dev writes only |
| Cloudinary | verified local adapter + offline signing | blocked: keys + opt-in | upload fail → previous image kept | disabled (`MEDIA_BACKEND=local`) |
| Google OAuth | conflict/unverified/revocation verified local | blocked: `AUTH_GOOGLE_ID/SECRET` | cancel/conflict → email login | disabled (no credentials) |
| Resend email | capture/outbox/webhook verified local | blocked: key + verified sender + test address | send fail → outbox retry, order intact | disabled (`MAIL_BACKEND=capture`) |
| Gemini | mocked refusal/quota/timeout/malformed verified | blocked: key + eligibility + flag | any failure → labelled local planner | disabled (flags off) |
| Sentry | captured-event redaction verified | blocked: `SENTRY_DSN` | report fail → suppressed | disabled (no DSN) |
| Payments/shipping | simulated boundary verified | never authorized | n/a | simulated only |

### Keys needed (names only; see docs/local-startup.md)

`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (`.env.local`);
`RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, verified `MAIL_FROM`
(`backend/.env` + `MAIL_BACKEND=resend`); `GEMINI_API_KEY`
(`backend/.env` + enable flags); `SENTRY_DSN`, `SENTRY_ENVIRONMENT`
(`backend/.env` and/or `.env.local` server side);
`CLOUDINARY_*` (from 6.2). No keys were present or used in 6.3–6.5;
no live send/upload/billable call was made.

### Next dependency

Phase 7.1 typed API client + catalog integration. Not started.

## Phase 7.1 — Typed API client + catalog (2026-12-28)

- DTOs generated from FastAPI's actual OpenAPI: `scripts/export_openapi.py`
  writes the trimmed snapshot `lib/api/openapi-contract.json`;
  `npm run contract:check` (`scripts/check-openapi-contract.mjs`) fails on
  missing routes/methods, schema fields, or catalog query parameters
  (30 routes / 10 schemas verified). Backend catalog/customer/cart routes
  now declare typed `response_model`s (ProductPage, CartOut, SavedLookOut,
  …) so the schema is real, not inferred.
- Runtime validation in `lib/api/contracts.ts`: IDs/UUIDs, slugs, variant
  SKUs (unique, disabled excluded), nullable fields, integer minor-unit
  money + ISO currency, timestamps, pagination bounds, cart line/totals
  arithmetic. Drift raises a contract error shown to the user — the UI
  never silently falls back to the mock catalog in API mode.
- Client (`lib/api/store-client.ts`): server-filtered
  `listProductsPage` (multi-value facets, sort mapping, page/page_size),
  `getProduct` by slug, `searchProducts`, `collections`, `reviews`;
  one bounded retry for safe GETs only (429/502/503/network, Retry-After
  honoured, capped); mutations never auto-retry. Errors carry status,
  code, request ID, retry-after and details.
- Proxy (`/api/store/[...path]`): explicit route+method allowlist
  (incl. saved-look revalidate/add-to-cart), traversal/empty/backslash
  segments rejected, segments re-encoded, browser Authorization/identity/
  role headers never forwarded, unrelated cookies never forwarded,
  JSON + multipart handled, upstream status/request-ID/retry-after
  propagated. Cache policy: private/no-store for me/cart/admin/AI;
  public catalog `max-age=0, must-revalidate` so admin edits show on
  refresh (`refreshCatalog(true)` also runs after RealAdmin saves).
- Storefront in API mode: homepage collections/new/trending, catalog
  pages (server filters/sort/pagination, load-more appends pages, URL
  `page` restored, out-of-range page resets to 1, obsolete responses
  aborted), header search + bag subtotal, quick view (fresh fetch by
  slug), product detail (fresh fetch by slug, real reviews, archived/
  unknown = 404 state, variant prices, quantity capped at stock),
  related/similar via existing AI rails. Skeletons, empty states,
  accessible `role=alert` errors with Retry, missing-image placeholder
  (no substitute stock photo). Backend: comma-separated multi-facets
  (IN within facet, AND across; category/collection by slug or name),
  size/color/in-stock must hold on the same active variant,
  `min>max` → 422, archived excluded, disabled variants hidden publicly
  (admin still sees them), inactive variant stock → 404.
- Verified local: price change in the dev DB reflected in listing +
  detail through the Next proxy ($240 → $259 → restored); broken slug
  404; identity-header spoof → 401; arbitrary proxy route → 404.

## Phase 7.2 — Accounts, carts, saved looks (2026-12-28)

- Auth: register/verify/resend/forgot/reset/login/logout/profile/
  addresses/preferences all on the Phase 4 Auth.js + FastAPI flow;
  no mock bypass in integrated mode (demo dashboard only when the API
  flag is off). Safe post-login return (`callbackUrl`/`next` validated
  by `safeCallbackUrl`, Google included).
- Server-state engine (`lib/api/server-state.ts`): FastAPI owns cart
  lines/quantities/prices/totals, wishlist and saved outfits; Zustand
  is a transient mirror and private slices are **not persisted** to
  localStorage in API mode (stale demo/other-customer state is ignored
  on rehydrate). Optimistic edits reconcile through one serialized
  queue; failures refetch and roll back with a notice. Guest state is
  scoped to the server guest-cart token; guest wishlist/outfits push to
  the account on sign-in.
- Merge: guest cart merges once on login with stock adjustments shown;
  backend merge is idempotent (migration `0009_cart_merged_into`):
  repeat merge by the same user returns `already_merged: true` with
  quantities unchanged; merged into a different user → 404. Cart
  add/patch enforce stock caps (409 `insufficient_stock` with
  `{sku, stock_available, requested}`). Checkout no longer re-adds bag
  lines to the account cart (that would have doubled quantities);
  coupon apply/remove and order-summary totals are server-side.
- Saved outfits: stable variant SKUs saved from Atelier/stylist;
  `POST /me/saved-looks/{id}/revalidate` reports per-item availability/
  current price/reason + partial flag; add-to-cart requires explicit
  confirmation for a partial outfit (409
  `partial_outfit_confirmation_required`, cart unchanged), then adds
  available pieces only with stock caps/adjustments reported. Wired in
  account outfits tab and Saved Looks page.
- Logout/account switch: generation counter discards in-flight personal
  responses, private caches/state cleared (incl. guest credential,
  recently viewed, search history); customer B isolation verified in
  backend tests (addresses/wishlist/saved looks/orders) and direct-API
  401/404 checks. Back-button safety follows from no persisted private
  state + server revalidation on load.
- Verified local (real stack: disposable PG + FastAPI + Next API mode):
  guest added 2 products → register → email verify (capture) → sign in
  → merge ×3 → exactly 2 items, quantity 1 each, `already_merged` on
  repeats; wishlist + saved-look create/revalidate; pages 200.
- Tests: backend **107/107** (8 new Phase 7 tests), frontend **34/34**
  (4 new), typecheck ✅, lint ✅, contract check ✅, production build ✅.
  Payments and virtual try-on remain simulated; demo mode unchanged.
  No AWS/Vercel deployment, no paid/live provider calls.

### Next dependency

Phase 7.3 AI shopping + Atelier integration. Not started.

## Phase 7.3 — AI shopping + Atelier (2026-12-28)

- Real Phase 5 endpoints in API mode (visual/semantic/similar,
  complete-the-look, personalized, stylist) with typed failure states
  (`lib/api/ai-failure.ts`): loading / success / empty / canceled /
  rate-limited (429 + Retry-After) / unavailable (503, labelled keyword
  fallback for semantic only) / invalid (413/422). No invented matches.
- Variant choice before add: recommendation rails and stylist outfit
  pieces expose colour·size selectors over orderable variants; pieces
  can be removed/restored in a stylist outfit with the total recomputed
  from server variant prices. Double-submit guards on every add.
- Atomic bulk add: `POST /carts/{id}/items/bulk` validates every line
  (sellable, stock incl. existing cart quantity, duplicate SKUs merged)
  before writing — one bad line rejects the whole look with per-SKU
  `problems`, cart untouched. Stylist outfit, Atelier look and rail
  adds all use it via `addLookAtomic`. Proxy allowlist updated.
- Atelier: preset runway picture explicitly distinguished from catalog
  recommendations ("not a generated try-on"); API mode Shop-the-Look
  pieces/prices/variants come from the real catalog with a size choice;
  portrait stays browser-local, never uploaded. Visual-search photo
  cancellation is explicit ("nothing was uploaded"); consent + in-memory
  disposal unchanged. Missing thumbnails labelled, not substituted.
- Fixture verified: $240+$160+$120 bulk subtotal exactly 52000 minor,
  removing the tote leaves 40000; under/up-to $520 stylist behaviour
  covered in Phase 5.5 tests. Amounts are server data, not hardcoded.

## Phase 7.4 — Checkout, orders, tracking (2026-12-28)

- `POST /checkout/quote`: server-validated address shape, ownership,
  currency, line sellability/stock and coupon (incl. expiry) with exact
  minor-unit totals; reserves nothing. Tax where configured:
  `TAX_RATE_BPS` (default 0) on discounted subtotal, migration
  `0010_order_tax` adds `orders.tax_minor` + total-math check; quote,
  cart totals, order snapshot and UI all carry tax separately.
- Changed totals require review: checkout quotes first, and if the
  server total differs from the displayed bag total the shopper must
  re-submit to accept; `expected_total_minor` is sent and enforced.
- One idempotency key per intended order (`lib/api/checkout-attempt.ts`,
  sessionStorage): retry after a lost response replays the same request
  (server returns the existing order, `idempotent_replay`); changed
  payload while uncertain blocks with a reconcile-first message;
  double-click guard. Bag clears only after server confirmation.
- Simulated payment/COD state machine unchanged in policy: confirmation
  shows real order number, immutable line snapshots, separate payment
  vs fulfilment status, sequenced timeline, simulated shipment label;
  COD stays pending/unpaid. Payment failure now restores the cart
  (active again, coupon redemption removed) and releases stock, so
  retry needs no re-adding. Duplicate cancel is a no-op replay;
  cancel/expiry release/restock exactly once (conditional transitions).
- Account orders: refresh, cancel, timeline, payment/fulfilment split;
  guest confirmation refresh/cancel via guest token. Saved addresses
  selectable at checkout; profile name/email prefilled.
- Verified local (fresh disposable PG + FastAPI + Next API mode via
  proxy): bulk $520 look → quote 52000 → checkout VL order → replay
  same order → COD confirmed/pending → timeline; pages 200.
- Tests: backend **113/113** fresh DB (6 new), frontend **37/37**
  (3 new), typecheck ✅, lint ✅, contract check ✅ (36 routes),
  production build ✅. Payments/try-on simulated; demo labelled.
  No AWS/Vercel deployment, no paid/live provider calls.

### Next dependency

Phase 7.5 administrator dashboard integration. Not started.

## Phase 7.5 — Administrator dashboard (2026-12-28)

- RealAdmin tabs completed against FastAPI: overview (explicit
  date range + currency, orders-per-day chart from stored records,
  simulated vs real revenue separated), products (create draft/
  publish/archive-with-confirm, price + per-variant stock edits,
  search, pagination, embedding status + reindex), catalog
  (categories/collections CRUD + membership), media, assistant,
  orders (detail/transitions/cancel-confirm), customers (masked
  emails), coupons (activate/deactivate/delete), reviews
  (moderation). Empty states, confirm-before-destructive, archive
  preferred over delete; historical orders preserved.
- Backend: stale-edit protection (`expected_updated_at` →
  409 `stale_edit`, force-bumped `updated_at`), analytics
  `date_from`/`date_to`/`currency` with 422 validation and zeroed
  empty ranges, customer `email_masked` only, pagination for
  categories/collections/coupons, embedding status/reindex
  endpoints. Guest 401 / customer 403 on every admin area; revoked
  admin denied immediately (sessions revoked too).
- Check verified: admin stock + order change → customer tracking
  updates, exactly one shipping notification, other customer 404.

## Phase 7.6 — End-to-end acceptance (2026-12-28)

- `scripts/run-phase7-acceptance.sh` + `scripts/phase7_acceptance.py`:
  isolated disposable DB (drop/recreate, never shared Neon),
  migrate/seed/index real embeddings, FastAPI + Next API mode,
  external providers stubbed by config (capture mail, Gemini off,
  local media, simulated payments). **68/68 checks passed** through
  the real `/api/store` proxy: guest search/merge-once, saved
  outfit/coupon/COD checkout/reload/stock, last-unit race,
  admin edit/advance → customer tracking, B-isolation, signed-out
  and revoked-admin denial, Gemini-off local stylist, forged upload
  rejected with originals preserved, lost-response replay,
  duplicate transition/event dedupe, one confirmation email, key
  pages 200.
- Viewport rendering (1440×900/1024×768/390×844/360×800)
  **unverified** — no browser tooling here; CSS audit only
  (overflow-x clip, focus-visible, responsive layouts, mobile menu
  aria). Must be checked on a real browser before production.
- Final counts: backend **119/119** fresh DB, frontend **37/37**,
  typecheck ✅ lint ✅ contract ✅ production build ✅.
  Full report + Phase 8 decision: `docs/phase-7-report.md`
  (verdict: ready for an infrastructure trial with conditions;
  not production-ready). Nothing purchased/provisioned/published.
