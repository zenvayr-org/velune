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

> Note: `.github/workflows/ci.yml` exists locally but its push was
> rejected (GitHub 403, app lacks workflows permission); commit
> `f16a332` contains the other 14 files. Grant the Muse GitHub App
> workflows permission, then push the workflow file.

## 2-GiB feasibility test (2026-12-29) — before any launch

Owner decision: **keep AWS Free Plan, do not upgrade**. Target changed to
t3.small (2 vCPU / 2 GiB, Mumbai) **if eligible** — ⚠️ the console launch
wizard showed t3.small (and t3a.medium) **disabled as not eligible under
the Free Plan**; only free-tier types such as t3.micro (1 GiB) were
selectable. Nothing was launched. Eligibility must be re-verified in the
console before any launch attempt; the memory verdict below does not
override the plan restriction.

### Method (honest label)
Docker still unavailable on this VM and `systemd-run --user` has no bus,
so no hard cgroup cap was enforced. Equivalent used: API pinned to
**2 CPUs** (`taskset -c 0,1`), 1 uvicorn worker, production env, RSS
sampled from `/proc` every 50 ms (`scripts/measure_2gb.py`), disposable
pgserver DB seeded + real embeddings indexed. Local PG RSS excluded from
the EC2 aggregate (production DB is remote Neon; Next.js runs on Vercel).

### Optimizations applied
- Models already INT8: SigLIP2 int8 94.7 MB, MiniLM quint8 23 MB.
- ORT CPU arena + mem-pattern **off by default** (`AI_ORT_CPU_ARENA=1`
  restores): measured peak 281→254 MiB in-process, latency unchanged.
- Lazy loading verified: cold RSS **109 MiB**, catalog browse 113 MiB
  with no model loaded; text loads on first semantic search (193 MiB),
  image on first visual search (336 MiB).
- Idle unload: `AI_IDLE_UNLOAD_SECONDS` (compose: 900) releases sessions;
  next AI request reloads lazily. Single worker + single inference +
  bounded queue (8) unchanged. Compose: api `mem_limit 1400m`,
  `cpus 1.75`, jobs `768m`, `MALLOC_ARENA_MAX=2`.

### Measured (2 CPUs pinned, shared VM — not EC2)
| Stage | RSS after | Result |
|---|---:|---|
| Cold start / health | 109 MiB | 200 |
| Catalog browse ×4 | 113 MiB | all 200 |
| Semantic (loads MiniLM) | 193 MiB | 200 |
| Visual (loads SigLIP2) | 336 MiB | 200 |
| Stylist / recommendations | 336 MiB | 200 / 200 |
| Guest cart→quote→COD checkout | 336 MiB | 201/200/201, total 25800 |
| Browse ×10 during 5 visual | 345 MiB | all 200; browse p50 845 ms, max 1218 ms |
| 40 repeated AI requests | 345 MiB | 0 errors, no growth |
| **Peak API RSS** | **346 MiB** | alive, stable |

### EC2 2-GiB budget (estimates labelled)
API peak 346 MiB (measured) + Ubuntu OS ~250 MiB (est.) + Docker daemon
~80 MiB (est.) + Nginx ~20 MiB (est.) ≈ **0.70 GiB of 2 GiB**, leaving
~1.3 GiB headroom. Even co-hosting Next.js locally (+~150 MiB, Phase 5.7)
stays under 0.9 GiB. Jobs (migrate/index) run one-off within 768m and
must not run beside a second API. Recommend a 1–2 GiB swapfile as OOM
insurance and keeping the 1400m container limit so a leak kills the
container, not the host.

### Verdict
**Reliable within 2 GiB for VÉLUNE alone**, with conditions: 1 worker,
bounded AI queue, idle unload on, swapfile, no second heavy AI project
until re-measured on the real instance. CPU is the tighter limit:
browsing slows to ~0.85 s p50 during 5 concurrent visual searches
(queue bound protects checkout). **Launch remains blocked** by Free-Plan
instance eligibility (t3.small shown ineligible) — owner decision needed:
paid plan, an eligible free type (t3.micro 1 GiB would be marginal:
~0.70 GiB aggregate leaves little headroom, untested), or another host.
Regressions: backend **121/121** fresh DB, frontend **37/37**,
typecheck/lint/build ✅.
