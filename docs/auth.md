# VÉLUNE Authentication (Phase 4 — Auth.js + FastAPI)

Development only. No public deployment, no real payments, no AI calls.
The deployed Vercel demo is unchanged: without
`NEXT_PUBLIC_STORE_API_ENABLED=1` it keeps the labelled simulated
account/admin and never calls a backend.

## Architecture / trust boundary

```
Browser ── Auth.js encrypted HttpOnly cookie (Secure in prod, SameSite=Lax,
│          Auth.js CSRF token on /api/auth/*)
▼
Next.js server ── /api/store/* allowlisted proxy ──► FastAPI /api/v1/*
│   mints a 60s EdDSA assertion per request            │ verifies alg/sig/
│   (sub = canonical user id, sid = server session)    │ iss/aud/exp/sub/sid,
│                                                      │ session revocation,
├── /api/account/* fixed actions ──► FastAPI          │ idle+absolute expiry,
│   scoped service auth (secret + scope header)        │ user status, DB roles
│   /internal/auth/* (register/verify/credentials/    ▼
│   google/recovery/logout/session)                 Neon PostgreSQL
└── /api/auth/* reserved for Auth.js                 (FastAPI only accessor)
```

- One canonical user ID, one inventory/pricing source. No Auth.js ORM
  adapter, no second users database.
- FastAPI owns password verification (Argon2id), roles and revocation.
  Roles are read from the database on every protected request, so
  disabling a user or revoking a session takes effect immediately.
- The assertion is minted server-side and never sent to the browser; the
  backend session id stays inside the encrypted Auth.js JWT and is not
  exposed in `/api/auth/session`. Browser-supplied `Authorization`,
  identity or role headers are stripped by the proxy and rejected by
  FastAPI. No passwords/tokens/privileged flags in `localStorage`.
- Cookie mutations pass a same-origin (Origin/Sec-Fetch-Site) check in the
  Next.js routes on top of Auth.js CSRF protection. Post-login redirects
  are restricted to trusted same-site paths (`lib/auth-redirect.ts`).
- Sessions: revocable server-side rows, 7-day absolute expiry, 24-hour
  idle expiry (configurable). Revoked on logout, password reset/change,
  account disablement and admin-role revocation.
- Auth endpoints are rate-limited (in-memory sliding window per
  scope+IP+email-hash; move to Redis for multi-instance production).
- Verification (24 h) and reset (1 h) tokens are random, single-use,
  stored only as SHA-256 hashes, consumed atomically, and linked from the
  allowlisted `APP_ORIGIN`. Registration/recovery responses are generic
  (no account discovery). New users are always customers; role injection
  is rejected (`extra="forbid"`).

## Secret rotation

Generate a new Ed25519 keypair (command in `backend/.env.example`), deploy
the new `ASSERTION_PUBLIC_KEY` to FastAPI and `ASSERTION_PRIVATE_KEY` to
the Next.js server together — assertions live 60 s, so no overlap window
is needed beyond one deploy. Rotate `SERVICE_AUTH_SECRET` on both sides
together. Rotating `AUTH_SECRET` signs everyone out. Use TLS for all
deployed Next.js ↔ FastAPI traffic; keep FastAPI off the public internet
where possible (it also rejects unauthenticated protected calls).

## Environment variables

| Location | Variables |
|---|---|
| FastAPI (`backend/.env`) | `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`, `APP_ORIGIN`, `ASSERTION_PUBLIC_KEY`, `ASSERTION_ISSUER`, `ASSERTION_AUDIENCE`, `SERVICE_AUTH_SECRET`, `MAIL_BACKEND`, `MAIL_FROM`, `MAIL_CAPTURE_FILE`, `RESEND_API_KEY` (only for `MAIL_BACKEND=resend`), `SESSION_ABSOLUTE_SECONDS`, `SESSION_IDLE_SECONDS` |
| Next.js server (`.env.local`) | `FASTAPI_INTERNAL_URL`, `NEXT_PUBLIC_STORE_API_ENABLED=1`, `AUTH_SECRET`, `AUTH_URL`, `ASSERTION_PRIVATE_KEY`, `ASSERTION_ISSUER`, `ASSERTION_AUDIENCE`, `SERVICE_AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` |
| Browser | Same-origin `/api/store`, `/api/account`, `/api/auth` only. No secrets. |

## Google sign-in setup

1. Google Cloud Console → APIs & Services → Credentials → OAuth client ID
   (Web application).
2. Authorized redirect URIs (exact Auth.js callbacks):
   - Development: `http://localhost:3000/api/auth/callback/google`
   - Deployment: `https://<your-domain>/api/auth/callback/google`
3. Put the client ID/secret in `.env.local` as `AUTH_GOOGLE_ID` /
   `AUTH_GOOGLE_SECRET` and restart Next.js. The Google button enables
   automatically.
4. Behaviour: provider-validated claims + stable Google subject; verified
   email required; **no auto-linking on email match** — an existing
   password account gets a safe conflict message and can link explicitly
   (backend `POST /internal/auth/google/link` requires the live session +
   current password).

**Status in this environment:** no Google credentials were available, so
the provider code + mocked exchange/link/conflict tests are complete and
the **live Google sign-in check is pending** real OAuth credentials.

## Email setup

- Development default `MAIL_BACKEND=capture`: messages go to the in-memory
  outbox and `MAIL_CAPTURE_FILE` (default `backend/.mail-capture.jsonl`,
  git-ignored — it contains live tokens). Open the link from that file to
  verify/reset locally. Automated tests always use capture; no real email
  is sent.
- Real sending: set `MAIL_BACKEND=resend`, `RESEND_API_KEY`, and a
  verified `MAIL_FROM` domain in Resend. Use test recipients only until
  production launch is approved.

## Admin promotion

```bash
cd backend
python -m app.promote_admin customer@example.com           # grant
python -m app.promote_admin customer@example.com --revoke  # revoke + sign out
```

Existing verified users only; never auto-run; no default password; no
public role-assignment endpoint. Admins can also disable/reactivate
customers (`PATCH /admin/customers/{id}/status`), which revokes sessions.

## Run locally (full stack)

```bash
# Terminal 1 — database (local pgvector) + backend
cd backend && docker compose up -d   # or use Neon dev URLs in backend/.env
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env                 # fill secrets (see table above)
alembic upgrade head && python -m app.seed_cli
uvicorn app.main:app --reload --port 8000

# Terminal 2 — frontend (repo root; .env.local per table above)
npm install && npm run dev           # http://localhost:3000/account
```

PowerShell equivalents: `.\.venv\Scripts\Activate.ps1`,
`Copy-Item .env.example .env`, same `alembic`/`uvicorn`/`npm` commands.

## Verified vs mocked

- Verified locally (disposable PostgreSQL + pgvector, real Next.js +
  FastAPI processes): register → mail-capture verify → credentials
  sign-in → session → guest-cart merge → simulated checkout → order in
  account → customer admin-denied → admin promotion → admin API/page →
  logout revocation → private routes 401. Backend suite covers forged/
  expired assertions, CSRF/redirect helpers, Google conflict/link with
  mocked claims, reset expiry/reuse, idle/absolute expiry, disabled
  admin, rate limits, cross-customer isolation.
- Mocked/pending: live Google OAuth (no credentials), Resend delivery
  (capture only), direct Neon connection from this VM (egress blocks
  Postgres 5432 — Neon was migrated/seeded via HTTPS SQL in Phase 2;
  do not claim direct asyncpg-to-Neon verification), real payments
  (simulated, labelled), AI (Phase 5, not started).
