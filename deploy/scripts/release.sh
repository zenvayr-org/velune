#!/usr/bin/env bash
# VÉLUNE release (host): deploy an immutable image, keep previous for rollback.
# Usage: VELUNE_IMAGE=velune-api:<tag-or-digest> deploy/scripts/release.sh
# Scoped to the velune compose project only; no global docker cleanup.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${VELUNE_IMAGE:?set VELUNE_IMAGE to an immutable tag or digest}"
case "$VELUNE_IMAGE" in *:latest|*latest) echo "refusing mutable :latest" >&2; exit 2;; esac
mkdir -p deploy/.state
prev="$(cat deploy/.state/current-image 2>/dev/null || true)"
docker compose -p velune -f deploy/compose.yml --env-file deploy/.env pull velune-api || true
VELUNE_IMAGE="$VELUNE_IMAGE" docker compose -p velune -f deploy/compose.yml --env-file deploy/.env up -d velune-api
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8100/health >/dev/null 2>&1; then
    [ -n "$prev" ] && [ "$prev" != "$VELUNE_IMAGE" ] && echo "$prev" > deploy/.state/previous-image
    echo "$VELUNE_IMAGE" > deploy/.state/current-image
    echo "released $VELUNE_IMAGE (health ok)"; exit 0
  fi; sleep 2
done
echo "health check failed for $VELUNE_IMAGE; rolling back" >&2
[ -n "$prev" ] && VELUNE_IMAGE="$prev" docker compose -p velune -f deploy/compose.yml --env-file deploy/.env up -d velune-api
exit 1
