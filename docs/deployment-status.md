# VÉLUNE deployment status

## Phase 8.1 + 8.2 — readiness + packaging (2026-12-28)

**Local preparation only. No cloud resources, no purchase, no publish/
deploy, no DNS change.** Base commit `14ff66e`; this step's commit is the
snapshot push that includes this file. Recurring charges so far: **$0**.
Estimate: AWS $23.43/mo + Vercel Pro $20/mo if commercial (confirm in
accounts) — see `docs/release-plan.md`.

### Created

- `docs/release-plan.md` — inventory, resource estimate, cost, blockers,
  test-data plan, rollback.
- `backend/Dockerfile` + `backend/.dockerignore` — python:3.12-slim,
  pinned `requirements.txt`, non-root uid 10001, no tests/credentials/
  hot-reload, weights not baked in (shared cache volume), **1 uvicorn
  worker** (models load once), healthcheck on `/health`, port 8100.
- `deploy/compose.yml` — project/service/network/volume all `velune-*`;
  API published **only** `127.0.0.1:8100`; no inference/DB ports;
  `mem_limit 1536m`, `cpus 1.75`, read-only rootfs, cap-drop ALL,
  no-new-privileges, log rotation 10m×3, restart unless-stopped;
  `velune-jobs` profile for one-off commands.
- `deploy/nginx/velune-api.conf.template` — dedicated vhost placeholder
  (`api.example.com`), `/api/v1/` preserved (no double prefix), 6 MB
  upload ceiling, rate limit, safe logs; HTTPS added in 8.5.
- `deploy/env.example` — placeholders only; real `deploy/.env` is
  git-ignored, host-only, chmod 600.
- `deploy/scripts/release.sh` — immutable tag/digest only (refuses
  `:latest`), health-gated, records current/previous, auto-rollback on
  failed health; scoped to the velune compose project, no global cleanup.
- `deploy/scripts/rollback.sh` — redeploys recorded previous image;
  never auto-downgrades the DB.
- `deploy/scripts/jobs.sh` — `migrate|models|index|expiry|outbox|seed`
  as separate one-off commands with `flock` overlap protection; migrate
  uses a separate `.env.migrate` (direct Neon URL) removed after use;
  schedule `expiry`/`outbox` via host cron/systemd timer calling this.
- `.github/workflows/ci.yml` — CI only (frontend checks/build, backend
  tests on pgvector service, linux/amd64 image build + sanitized compose
  validation). **No auto production deploy, no secrets.**
- Bounded AI admission: 1 running + `AI_MAX_QUEUE` (default 8) waiting;
  overflow → `503 ai_busy` ("shopping still works"). Inference stays off
  the event loop (single-worker executor); catalog/cart/checkout remain
  available during AI outage/busy (existing 503 `ai_unavailable`).

### Verified locally (this VM, not EC2)

- Backend **120/120** fresh disposable PG+pgvector (incl. new busy test).
- Frontend **37/37**, typecheck ✅ lint ✅ contract ✅ build ✅.
- Inference smoke: both pinned models, dim 768/384, repeat cosine
  1.000000, peak RSS **308.8 MiB**.
- API started exactly as the container CMD (1 worker, port 8100,
  `APP_ENV=production`): `/health` ok with provider states, `/ready`
  ready, `/docs` 404 in production; killed and restarted → healthy again.
- Scripts `bash -n` ✅; compose + workflow YAML parse ✅.

### Unverified / not run

- **Container build/start: UNVERIFIED** — Docker is not available on
  this VM. Image size, compose runtime behavior, failed-release rollback
  inside Docker, and cgroup memory behavior must be proven by CI build +
  first host rehearsal (8.4/8.6). Do not claim otherwise.
- EC2 performance, shared-chatbot co-hosting, Nginx/HTTPS, Neon prod
  branch: not started (8.3–8.6, owner authorization required).

### Commands (host, after 8.3 authorization)

```bash
# build elsewhere / CI, deliver immutable image, then on host:
VELUNE_IMAGE=velune-api:<tag-or-digest> deploy/scripts/jobs.sh models
VELUNE_IMAGE=velune-api:<tag-or-digest> deploy/scripts/jobs.sh migrate
VELUNE_IMAGE=velune-api:<tag-or-digest> deploy/scripts/release.sh
curl -fsS http://127.0.0.1:8100/health && curl -fsS http://127.0.0.1:8100/ready
deploy/scripts/rollback.sh   # previous image
```

### Next dependency

8.3 provisioning — **stopped before it**. Requires owner authorization
for chargeable AWS resources, account/region confirmation, budget alert,
T3a credit-mode decision, and (for 8.5) an approved API hostname/DNS.
