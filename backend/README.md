# VÉLUNE backend — Phase 4 (FastAPI commerce + auth API)

Python 3.12, SQLAlchemy 2 async + asyncpg, Alembic, Pydantic settings,
PostgreSQL + pgvector, FastAPI `/api/v1` (see [`../docs/api.md`](../docs/api.md)).
Payments simulated; Auth.js/FastAPI auth in Phase 4 (see ../docs/auth.md); AI endpoints return 503 until Phase 5.
Schema/field map: [`../docs/data-model.md`](../docs/data-model.md).

## Setup (Bash)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # fill in Neon dev URLs (pooled + direct) — never commit .env
alembic upgrade head   # uses MIGRATION_DATABASE_URL (direct)
python -m app.seed_cli # idempotent; safe to run twice
```

## Setup (PowerShell)

```powershell
cd backend
py -3.12 -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
Copy-Item .env.example .env   # fill in Neon dev URLs — never commit .env
alembic upgrade head
python -m app.seed_cli
```

## Local PostgreSQL + pgvector (instead of Neon)

```bash
cd backend && docker compose up -d
# .env: DATABASE_URL / MIGRATION_DATABASE_URL =
#   postgresql+asyncpg://velune:velune_dev_only@localhost:5433/velune
# TEST_DATABASE_URL = .../velune_test
```

## Tests (disposable database only)

```bash
# TEST_DATABASE_URL must point at a throwaway DB/branch — tests migrate,
# seed twice, check constraints, then downgrade + reapply.
python -m pytest -q
```

## Regenerate the seed catalog from the frontend

```bash
node --experimental-strip-types scripts/export-catalog.mjs   # from repo root
```

## Notes

- App requests use pooled `DATABASE_URL`; Alembic uses direct
  `MIGRATION_DATABASE_URL`. TLS verification stays on (`ssl=require`).
- Development infrastructure only: no production migrations, no public
  deployment, no real payments or AI calls in this phase.
- Embeddings are pending (`NULL` vector) until SigLIP 2 / MiniLM checkpoint
  dimensions are confirmed.

## Run the API (development)

```bash
uvicorn app.main:app --reload --port 8000   # OpenAPI at /docs
python -m app.release_expired               # release expired stock reservations
```

## Auth (Phase 4)

Argon2id password verification, revocable server sessions, EdDSA assertion
verification, scoped service auth for internal sign-in operations, mail
capture/Resend adapter, admin promotion CLI
(`python -m app.promote_admin <email> [--revoke]`). Full architecture,
env vars, Google/email setup and rotation: [`../docs/auth.md`](../docs/auth.md).
