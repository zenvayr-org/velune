#!/usr/bin/env bash
# Phase 7.6 acceptance runner: isolated disposable DB (never shared Neon),
# FastAPI + Next.js API mode, external providers stubbed by config
# (mail capture, Gemini off, local media, simulated payments).
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN="backend/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin"
SOCK="/tmp/velune-pgdata"
DB="velune_e2e_76"
export DATABASE_URL="postgresql+asyncpg://postgres@/${DB}?host=${SOCK}"
export MIGRATION_DATABASE_URL="$DATABASE_URL"
export TEST_DATABASE_URL="$DATABASE_URL"
export MAIL_BACKEND="capture"
export MAIL_CAPTURE_FILE="/tmp/velune-e2e-mail.jsonl"
export GEMINI_STYLIST_ENABLED="false"
export GEMINI_ADMIN_ENABLED="false"
export MEDIA_BACKEND="local"
export APP_ORIGIN="http://localhost:3100"
export VELUNE_E2E_BASE="http://localhost:3100"
export VELUNE_E2E_CAPTURE="$MAIL_CAPTURE_FILE"
export VELUNE_E2E_HOOK_REQ="/tmp/velune-e2e-hook.req"
export VELUNE_E2E_HOOK_DONE="/tmp/velune-e2e-hook.done"
rm -f "$MAIL_CAPTURE_FILE" "$VELUNE_E2E_HOOK_REQ" "$VELUNE_E2E_HOOK_DONE"

# Truly isolated: drop and recreate the disposable database every run.
"$PGBIN/psql" "postgresql://postgres:@/postgres?host=${SOCK}" -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${DB}'" >/dev/null
"$PGBIN/dropdb" -h "$SOCK" -U postgres --if-exists "$DB"
"$PGBIN/createdb" -h "$SOCK" -U postgres "$DB"
"$PGBIN/psql" "postgresql://postgres:@/${DB}?host=${SOCK}" \
  -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null

(cd backend && .venv/bin/python -m alembic upgrade head >/dev/null)
(cd backend && .venv/bin/python -m app.seed_cli)
# Real embeddings for semantic search (models are local; catalog images
# are fetched from their trusted host by the indexer).
(cd backend && .venv/bin/python -m app.ai.index_catalog) || \
  echo "WARN indexer failed; semantic check will report honestly"

(cd backend && .venv/bin/python -m uvicorn app.main:app --port 8124 \
  > /tmp/velune-e2e-api.log 2>&1) &
API_PID=$!
FASTAPI_INTERNAL_URL="http://localhost:8124" \
NEXT_PUBLIC_STORE_API_ENABLED="1" AUTH_URL="http://localhost:3100" \
  npx next start --port 3100 > /tmp/velune-e2e-next.log 2>&1 &
NEXT_PID=$!
cleanup() { kill "$API_PID" "$NEXT_PID" 2>/dev/null || true; }
trap cleanup EXIT

for i in $(seq 1 60); do
  curl -sf http://localhost:8124/api/v1/health >/dev/null && \
  curl -sf http://localhost:3100/ >/dev/null && break
  sleep 1
done

# SQL hook: promote/revoke admin between journeys (same effect as
# `python -m app.promote_admin <email> [--revoke]`).
(
  while true; do
    if [ -f "$VELUNE_E2E_HOOK_REQ" ]; then
      read -r ACTION EMAIL < "$VELUNE_E2E_HOOK_REQ"
      rm -f "$VELUNE_E2E_HOOK_REQ"
      if [ "$ACTION" = "promote" ]; then
        (cd backend && .venv/bin/python -m app.promote_admin "$EMAIL") || true
      else
        (cd backend && .venv/bin/python -m app.promote_admin "$EMAIL" --revoke) || true
      fi
      touch "$VELUNE_E2E_HOOK_DONE"
    fi
    sleep 0.3
  done
) &
HOOK_PID=$!
trap 'kill "$API_PID" "$NEXT_PID" "$HOOK_PID" 2>/dev/null || true' EXIT

backend/.venv/bin/python scripts/phase7_acceptance.py
