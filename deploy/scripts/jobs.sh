#!/usr/bin/env bash
# One-off VÉLUNE jobs (same image, flock overlap protection, run once):
#   deploy/scripts/jobs.sh migrate|models|index|expiry|outbox|seed
# migrate needs MIGRATION_DATABASE_URL in deploy/.env.migrate (chmod 600),
# removed after use. Schedule expiry/outbox via host cron/systemd timer
# calling this script; flock prevents overlapping runs across restarts.
set -euo pipefail
cd "$(dirname "$0")/../.."
job="${1:?job name required}"
: "${VELUNE_IMAGE:?set VELUNE_IMAGE}"
exec 9>"deploy/.state/job-${job}.lock"; flock -n 9 || { echo "$job already running" >&2; exit 3; }
run() { VELUNE_IMAGE="$VELUNE_IMAGE" docker compose -p velune -f deploy/compose.yml --env-file deploy/.env run --rm velune-jobs "$1"; }
case "$job" in
  migrate) VELUNE_IMAGE="$VELUNE_IMAGE" docker compose -p velune -f deploy/compose.yml --env-file deploy/.env.migrate run --rm velune-jobs "alembic upgrade head";;
  models)  run "python -m app.ai.download_models";;
  index)   run "python -m app.ai.index_catalog --resume";;
  expiry)  run "python -m app.release_expired";;
  outbox)  run "python -m app.mailer";;
  seed)    run "python -m app.seed_cli";;
  *) echo "unknown job: $job" >&2; exit 2;;
esac
