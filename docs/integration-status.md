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
