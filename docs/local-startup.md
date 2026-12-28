# VÉLUNE local startup (no paid API access required)

Demo mode needs nothing: `npm run dev` serves the labelled simulated
storefront. API mode (real catalog/auth/AI/media-local) needs a
development database and the two servers below. Optional providers
(Cloudinary, Gemini, Resend, Sentry, Google) stay off/incomplete without
keys and never block shopping — check states at
`http://127.0.0.1:8000/health` (names/states only, no secrets).

## 1. Database (choose one)

Docker (PostgreSQL + pgvector):

```bash
cd backend && docker compose up -d
```

Or use the existing Neon development project via `backend/.env`
(`DATABASE_URL` pooled, `MIGRATION_DATABASE_URL` direct). Never point
tests at a populated database; tests require a disposable
`TEST_DATABASE_URL`.

## 2. Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env        # fill DATABASE_URL etc.; placeholders only in git
alembic upgrade head
python -m app.seed_cli      # idempotent 36-product catalog
python -m app.ai.download_models   # optional; AI degrades honestly without
python -m app.ai.index_catalog     # optional; embeddings for search
uvicorn app.main:app --reload --port 8000
```

PowerShell: `py -3.12 -m venv .venv; .\.venv\Scripts\Activate.ps1;`
then the same commands with `Copy-Item .env.example .env`.

## 3. Frontend (Next.js, API mode)

```bash
cp .env.example .env.local
# set FASTAPI_INTERNAL_URL=http://127.0.0.1:8000
# set NEXT_PUBLIC_STORE_API_ENABLED=1
# set AUTH_SECRET, ASSERTION_PRIVATE_KEY, SERVICE_AUTH_SECRET
# (matching ASSERTION_PUBLIC_KEY / SERVICE_AUTH_SECRET in backend/.env)
npm install
npm run dev   # http://localhost:3000
```

## 4. Tests

```bash
cd backend && TEST_DATABASE_URL=<disposable> .venv/bin/python -m pytest -q
npm test && npm run typecheck && npm run lint && npm run build
```

## Provider keys: what, where, where to configure

| Key (name only) | Needed for | Obtain from | Configure in |
|---|---|---|---|
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Live product-photo uploads (6.2) | cloudinary.com free account → Console → Settings → API Keys | `backend/.env` only, plus `MEDIA_BACKEND=cloudinary` to explicitly enable |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google sign-in (6.3) | Google Cloud Console → APIs & Services → Credentials → OAuth client (Web) | `.env.local` (Next.js server) |
| `RESEND_API_KEY` (+ verified `MAIL_FROM` domain) | Real transactional email (6.3) | resend.com free account → API Keys; verify sending domain | `backend/.env`, plus `MAIL_BACKEND=resend` |
| `GEMINI_API_KEY` | Optional stylist/admin wording (6.4) | Google AI Studio → API keys (check age/region/quota/data-use first) | `backend/.env` only, plus `GEMINI_STYLIST_ENABLED=true` / `GEMINI_ADMIN_ENABLED=true` |
| `SENTRY_DSN` | Error monitoring (6.5) | sentry.io free project → Client Keys (DSN) | `backend/.env` (+ Next.js server env in 6.5) |
| `AUTH_SECRET`, assertion key pair, `SERVICE_AUTH_SECRET` | Local auth plumbing (not a provider) | Generate locally (commands in `.env.example`) | `.env.local` + `backend/.env` as documented |
| Neon `DATABASE_URL` etc. | Development database | neon.tech free project → Connection string | `backend/.env` only |

Credentials alone do not authorize a live send/upload/billable request:
each provider also needs its explicit enable flag/backend setting in a
dedicated environment.

## Phase 6.3–6.5 provider setup notes

### Google sign-in (6.3)
Google Cloud Console → APIs & Services → OAuth consent screen (External,
app name VÉLUNE, support email) → Credentials → Create OAuth client ID
(Web application). Authorized redirect URIs — exactly:
`http://localhost:3000/api/auth/callback/google` for development and
`https://<domain>/api/auth/callback/google` for production (replace
`<domain>` once chosen). Put `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` in
`.env.local`, restart `npm run dev`. Until then the button shows
"pending configuration" and email sign-in works. Google accounts are
never auto-linked by email match; a conflict asks the user to sign in
with their password first.

### Resend email (6.3)
Default is local capture — nothing is sent. To enable in a dedicated
environment: create a free resend.com account, add and **verify your
sending domain** (SPF/DKIM DNS records Resend shows you), set
`MAIL_FROM` to an address on that verified domain, create an API key,
then set `RESEND_API_KEY` + `MAIL_BACKEND=resend` in `backend/.env`.
For delivery webhooks, add a Resend webhook pointing at
`https://<api-domain>/api/v1/webhooks/resend` and set its signing
secret as `RESEND_WEBHOOK_SECRET`. **Opt-in test:** only ever test
against Resend's test addresses (e.g. `delivered@resend.dev`,
`bounced@resend.dev`) or your own inbox, in a dedicated environment,
with explicit approval — never a real customer. Retry worker:
`cd backend && python -m app.mailer` (cron-safe; drains due outbox
events with backoff).

### Gemini stylist/admin (6.4)
Disabled by default; the local catalog planner always works. Before
enabling: confirm in Google AI Studio that your account/region/age is
eligible, check the model's current availability, free-tier quota and
data-use terms, and verify the exact model ID for `GEMINI_MODEL`.
Then place `GEMINI_API_KEY` in `backend/.env` only and set
`GEMINI_STYLIST_ENABLED=true` and/or `GEMINI_ADMIN_ENABLED=true`.
Only allowlisted nonpersonal style attributes + public product facts
are sent; refusal/quota/timeout/malformed responses fall back to the
labelled local planner.

### Sentry (6.5)
Off by default. Create a free sentry.io project, copy its DSN into
`SENTRY_DSN` in `backend/.env` (FastAPI) and/or `.env.local` (Next.js
server only — never `NEXT_PUBLIC_`), set `SENTRY_ENVIRONMENT`, restart.
Events are redacted (no bodies/headers/cookies/query strings/chat);
session replay is not used. `LOG_FORMAT=json` in `backend/.env` gives
structured stdout logs ready for later CloudWatch collection.
