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
