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

## 1-GiB t3.micro feasibility test (2026-12-29) — before any launch

Owner keeps AWS Free Plan (no upgrade, no launch yet). t3.micro =
2 vCPU / 1 GiB, the Free-Plan-eligible class. Same honest method as the
2-GiB test (`scripts/measure_1gb.py`: 2 CPUs pinned, 1 worker, RSS
sampled 50 ms, no Docker/cgroup cap available; local PG excluded,
prod DB = remote Neon, Next.js on Vercel). Settings: idle unload 300 s,
AI queue 4, `AI_VISUAL_MAX_PIXELS=4000000`, ORT arena off,
`MALLOC_ARENA_MAX=2`.

### Key finding: image-decode spike
With the old 16 MP cap, one valid 4000×4000 visual-search upload spiked
API RSS to **515 MiB** (aggregate ≈865 MiB/1024 — only ~159 MiB spare).
Fixes applied: `AI_VISUAL_MAX_PIXELS` env cap (deploy: 4 MP; browser
already resizes ≤1024px so shoppers lose nothing), JPEG draft scaled
decode in validation + preprocessing. Re-measured with a 4 MP upload:
spike peak **366 MiB**.

### Measured (2 CPUs pinned, shared VM — not EC2)
| Stage | RSS after | Result |
|---|---:|---|
| Cold / catalog | 109 / 113 MiB | 200s, no models loaded |
| Semantic / visual first load | 193 / 333 MiB | 200 |
| Stylist / recommendations / COD checkout | 333–334 MiB | 200/200/201 total 25800 |
| 4 MP visual spike | 336 MiB (peak 366) | 200, 472 ms |
| Browse ×10 during 5 visual | 347 MiB | all 200; browse p50 948 ms |
| 40 repeated AI | 347 MiB | 0 errors, no growth |
| **Peak API RSS** | **366 MiB** | alive, stable |

### 1-GiB budget (measured vs estimated)
API peak 366 (measured) + Ubuntu ~250 (est.) + Docker ~80 (est.) +
Nginx ~20 (est.) ≈ **716 MiB / 1024**, ~308 MiB headroom. Without
Docker (systemd+venv, `deploy/systemd/velune-api.service.example`,
MemoryMax=700M) ≈636 MiB, ~388 MiB headroom — **preferred on 1 GiB**.
Compose retuned: api `mem_limit 700m`, jobs `512m`, logs 5m×2.

### Verdict: MARGINAL-RELIABLE for VÉLUNE alone, strict conditions
Works if ALL hold: 2 GiB swapfile (mandatory OOM insurance, on the
20 GB gp3), 1 worker, queue ≤4, idle unload 300 s, 4 MP visual cap,
700m container/systemd limit, jobs (migrate/index) run with API stopped
or off-peak, log rotation, **no other project co-hosted** (chatbot
impossible on 1 GiB), OS updates scheduled off-peak (apt spikes).
Risks: OOM kill during concurrent large uploads + OS activity (swap
turns crash into slowness), CPU-credit throttling under sustained AI
(browse p50 ~0.95 s during 5 visual already), zero growth room.
Regressions: backend **121/121** fresh DB, frontend **37/37**,
typecheck/lint ✅. No instance launched; Free-Plan eligibility of the
exact t3.micro in ap-south-1 still to confirm in console at launch.

## Phase 8.3 + 8.4 — EC2 launched, API live on instance (2026-12-29)

Owner authorized provisioning, then directed: **keep AWS Free Plan, do
not upgrade**. t3a.medium/t3.small were Free-Plan-ineligible; after the
2-GiB and 1-GiB feasibility tests above, owner approved launching the
Free-Plan-eligible **t3.micro**. Budget `velune-monthly` (US$30/mo,
80%/100% alerts to zenvayr@gmail.com, verification pending) and IAM role
`velune-ec2-ssm` (AmazonSSMManagedInstanceCore) created first.

### Instance
- `velune-api` · **i-0ccb801e0ac90c122** · t3.micro (2 vCPU / 1 GiB) ·
  **ap-south-1b** (Mumbai) · Ubuntu Server 24.04 LTS x86-64 ·
  status checks 3/3 passed at launch.
- Public IPv4 **13.203.232.8** — auto-assigned, **not an Elastic IP**
  (changes on stop/start; no EIP charge on Free Plan).
- Security group `velune-api-sg`: inbound **80 + 443 only**, no SSH;
  access via SSM Session Manager; IMDSv2 required; 20 GiB gp3
  encrypted, delete-on-termination; CPU credits Standard; tags
  Name/Project/Owner set. Wizard: usage covered under Free Plan if
  eligible, list US$0.0112/hr.

### Installed (via SSM, systemd+venv — preferred on 1 GiB)
- **2 GiB swapfile** (swappiness 10), Python 3.12.3, git, Nginx 1.24.
- Repo cloned to `/opt/velune/app`, venv `/opt/velune/venv`, pinned
  requirements (pydantic conflict fixed in repo commit `49a08d2`).
- AI models downloaded, SHA-256 verified (SigLIP2 int8 + MiniLM quint8).
- systemd `velune-api.service`: 1 uvicorn worker on 127.0.0.1:8100,
  **MemoryMax=700M**, EnvironmentFile `/opt/velune/.env` (600).
- Nginx: port **80** proxy to 127.0.0.1:8100, **120s proxy timeouts**
  (semantic search on t3.micro needs them), rate limit, HTTP only —
  no domain/HTTPS yet (8.5).
- Secrets transferred encrypted (RSA-OAEP + AES, ciphertext only via
  paste; plaintext never in chat/logs), decrypted on instance, shred
  after. DB = **Neon dev `velune` project (trial)** — not a prod branch.
  Payments/shipping simulated, Gemini off, mail capture, local media.

### Verified on the real instance
- `velune-api` service **active**; `GET /health` **200** with
  database/auth/ai **ready**; products endpoint **200**.
- Semantic search (local MiniLM planner path) returned Burgundy results
  in **5.5–11 s** on t3.micro (CPU-credit bound; first-load included).
- Service memory peak **~193M** observed — well inside 700M cap and
  the 1-GiB budget with swap as insurance.
- Local Nginx POST **200**. ⚠️ External POST from the Muse VM did not
  reach the server — client egress issue on the VM side, not an
  instance/security-group fault (local path proven); re-verify external
  reachability from another network in 8.6/Phase 9.

### Remaining
- **8.5** domain/HTTPS: owner decision on API hostname/DNS needed;
  until then HTTP on auto IP only, no stable address.
- **8.6** monitoring/capacity/recovery on the real instance
  (CloudWatch minimum, CPU credits, rollback rehearsal, external
  reachability re-check).
- **Phase 9** Vercel frontend connection (server-side upstream,
  Auth.js callbacks, preview first; plan eligibility decision).
- Neon prod branch + fresh prod secrets before any production claim;
  viewport checks still outstanding (Phase 10).

## Phase 9.1 preflight (2026-12-29)
- Vercel team zenvayr-1458 plan: **hobby** (non-commercial only; commercial ZENVAYR use needs Pro $20/mo — no purchase made).
- Project velune (prj_3RefJRpi4ovg2hVmhkHMmntzmOzM), Next.js, node 26.x, not git-linked, production demo velune-ochre.vercel.app READY.
- Env map for preview API mode: NEXT_PUBLIC_STORE_API_ENABLED=1, FASTAPI_INTERNAL_URL=http://13.203.232.8 (no /api/v1 suffix; code appends it), AUTH_SECRET, ASSERTION_PRIVATE_KEY, ASSERTION_ISSUER=velune-next, ASSERTION_AUDIENCE=velune-api, SERVICE_AUTH_SECRET (secrets from git-ignored .env.local, preview target only). AUTH_URL not required (trustHost true); HTTP EC2 upstream is trial only — HTTPS/domain pending 8.5.
- Local typecheck + frontend tests pass.
- Blocked: approval cards for GitHub docs push and Vercel env read expired unanswered; env set + preview deploy still need user approval taps.

## Phase 9 preview (2026-12-29)
- User decision: free Vercel Hobby, no Pro purchase (Hobby non-commercial only; revisit before commercial launch).
- Docs pushed eb0ca66. Preview env vars set on project velune (team zenvayr-1458): NEXT_PUBLIC_STORE_API_ENABLED=1, FASTAPI_INTERNAL_URL=http://13.203.232.8, AUTH_SECRET, ASSERTION_PRIVATE_KEY/ISSUER/AUDIENCE, SERVICE_AUTH_SECRET (values not recorded).
- Preview deployment dpl_7SCCAwcYNGZ1skn3P5Ke97XBJSGg https://velune-g8xfrcvlp-zenvayr-1458.vercel.app READY (current integrated code, iterative inline batches SHA-referencing prior files; git link blocked: needs GitHub Login Connection).
- Verified via temporary protection bypass (revoked after): / 200, /collections 200, /api/store/products?page_size=2 200 real DB (Scarlet runway suit), /api/auth/session 200. Preview SSO-protected for public (302). Production demo unchanged. HTTP EC2 upstream trial; HTTPS/domain pending 8.5.
