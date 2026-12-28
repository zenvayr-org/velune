#!/usr/bin/env bash
# Roll back to the recorded previous image (schema must stay compatible;
# never auto-downgrade a populated database).
set -euo pipefail
cd "$(dirname "$0")/../.."
prev="$(cat deploy/.state/previous-image 2>/dev/null || true)"
[ -n "$prev" ] || { echo "no previous image recorded" >&2; exit 2; }
VELUNE_IMAGE="$prev" deploy/scripts/release.sh
