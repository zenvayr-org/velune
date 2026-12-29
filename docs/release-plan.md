# VÉLUNE release plan — Phase 8.1 audit (2026-12-28)

Local preparation only. **No cloud resources created, nothing purchased,
published or deployed; no DNS changed.** Target (owner authorization
required before 8.3): AWS ap-south-1 (Mumbai), t3a.medium 2 vCPU / 4 GiB,
20 GB encrypted gp3, Ubuntu LTS x86-64, one public IPv4, Neon PostgreSQL,
frontend on Vercel (Phase 9). Additional AI projects (e.g. a portfolio
chatbot) are intended to co-host — **chatbot footprint is unknown and
unverified**; it was not inspected because no shared host exists yet.

## Release inventory (verified in this checkout)

| Item | Value |
|---|---|
| Repository root | repo root = Next.js app; `backend/` = FastAPI (single repo, no nested repos found) |
| Base commit | `14ff66e` (Phase 7 final) + Phase 8.1/8.2 changes in this step |
| Frontend | Next.js 16.5.3 / React 19.3.1, npm + `package-lock.json`, build `npm run build`, start `npm run start` (Vercel in Phase 9, not EC2) |
| Backend | Python 3.12, pip + pinned `backend/requirements.txt`, entrypoint `uvicorn app.main:app` (1 worker) |
| Existing containers | dev-only `backend/docker-compose.yml` (pgvector PG17); production packaging added in 8.2 (`backend/Dockerfile`, `deploy/compose.yml`) |
| Migration head | `0010_order_tax` (10 migrations, downgrade→head checked by test conftest) |
| Seed | `python -m app.seed_cli` (idempotent, 36 products; never destructive) |
| Workers/jobs | `python -m app.mailer` (outbox drain), `python -m app.release_expired` (reservation expiry), `python -m app.ai.index_catalog` (embeddings), `python -m app.ai.download_models` (pinned weights), `python -m app.promote_admin` |
| Health | `GET /health` (liveness + provider states, names only), `GET /ready` (DB readiness); also under `/api/v1/` |
| Models | SigLIP 2 int8 image 768-d (94.7 MB, rev `d1114256…`) + MiniLM quint8 text 384-d (23.0 MB, rev `1110a243…`), Apache-2.0 upstream, checksums pinned in `backend/app/ai/manifest.json`; weights git-ignored, present locally (113 MB total), embedding revisions match the indexed dev catalog (36 text + 64 image ready) |

Phase 7 evidence re-verified this step: backend **120/120** (119 + 1 new
bounded-queue test) on a fresh disposable PG+pgvector DB, frontend
**37/37**, typecheck/lint/contract (36 routes)/production build ✅,
acceptance 68/68 recorded in `docs/phase-7-report.md`. Authorization
(401/403/revoked-admin), checkout idempotency (replay = one order),
secrets (server-only, placeholders in examples, health exposes names
only) are covered by those suites. Fixtures/simulations remaining, all
labelled: payments + shipping simulated, virtual try-on preset only,
Gemini off (local planner), mail capture, local media adapter, demo
mode on the current Vercel site. No authorization bypass or
production-DB-in-tests issue found.

## Host resource estimate (4 GiB / 20 GB)

Measured (Phase 5.7, 2 CPUs pinned on this VM — **not EC2**): FastAPI +
both models warm RSS **352 MiB**, Next.js 150 MiB (moves to Vercel),
PostgreSQL ≈35 MiB (moves to Neon) → EC2-resident app ≈ **0.35 GiB**;
inference smoke this step: peak RSS 308.8 MiB, repeat cosine 1.000000.
Compose caps: api `mem_limit 1536m`, `cpus 1.75`; jobs `1024m` (one-off).

| Disk item | Estimate | Basis |
|---|---|---|
| Ubuntu LTS + Docker/Nginx | ~6–8 GB | typical, **unknown until provisioned** |
| API image (python slim + pinned deps incl. onnxruntime) | ~0.6–1.0 GB | **unverified — Docker unavailable here** |
| Previous release image retained | same again | rollback policy |
| Model cache volume | 113 MB | measured |
| Logs | ≤30 MB/container (10m×3 rotation) | configured |
| Build/pull temp space | ~1–2 GB | build elsewhere preferred |
| Chatbot + other AI projects | **unknown** | must measure before co-hosting |
| Headroom on 20 GB | plausible, not proven | recheck after first pull (8.4/8.6) |

RAM headroom: OS+Docker+Nginx ≈0.5 GiB (assumed) + api ≤1.5 GiB cap
(measured 0.35) leaves >2 GiB for co-hosted projects — **suitability for
shared hosting remains unverified** until the chatbot is measured on the
real instance (8.6).

## Monthly estimate (planning only — confirm in the actual accounts)

From the Phase 8/9 brief (730 h, Dec 2026 prices): t3a.medium $17.96 +
20 GB gp3 $1.82 + one public IPv4 $3.65 = **AWS $23.43/mo**. Vercel
Hobby is personal/non-commercial only — a ZENVAYR commercial deployment
likely needs **Vercel Pro $20/mo** (one deploying seat) → **$43.43/mo**
combined. Excludes taxes, domain, data transfer beyond allowances, CPU
surplus credits (T3a Unlimited), logs/snapshots/registry, Neon/Cloudinary/
Resend/Sentry overages. No credits or free commercial plan assumed.

## Prerequisites / blockers before 8.3

1. **Owner authorization to provision** (chargeable) + AWS account/region
   confirmation (ap-south-1), budget alert recipient, T3a Standard vs
   Unlimited decision.
2. **DNS ownership unknown**: no approved API hostname/domain yet
   (zenvayr.com availability unverified). 8.5 needs a hostname the owner
   controls; until then `api.example.com` placeholder only.
3. Fresh production secrets (names in `deploy/env.example`): Neon prod
   branch/URLs (separate from dev), assertion keypair, service secret;
   optional provider keys (Google/Resend/Gemini/Cloudinary/Sentry) can
   stay disabled.
4. Container build/start **unverified locally** (no Docker on this VM) —
   CI workflow builds the image; first real pull/start happens in 8.4.
5. Test-data plan: isolated Neon branch or disposable DB for rehearsal,
   seeded catalog only, test accounts, mail capture, simulated payments;
   never reset/migrate production data without a tested restore path.
6. Viewport/browser verification still outstanding (Phase 7) before
   production (Phase 10).

## Rollback strategy

Immutable image tag/digest per release; `deploy/scripts/release.sh`
records current/previous image and auto-rolls-back on failed health;
`rollback.sh` redeploys the previous image. Schema changes must be
backward-compatible (expand-and-contract); never auto-downgrade a
populated DB. Frontend rollback (Vercel) does not revert DB/backend.

## Update 2026-12-29 — Free Plan / 2-GiB target
Owner declined Paid Plan upgrade; target t3.small 2 vCPU/2 GiB if
eligible, but the console showed t3.small Free-Plan-ineligible (only
t3.micro-class selectable). 2-GiB feasibility measured locally
(`scripts/measure_2gb.py`, 2 CPUs pinned, no Docker/cgroup cap):
peak API RSS **346 MiB**, aggregate EC2 estimate ~0.70 GiB — **reliable
for VÉLUNE alone** with 1 worker/bounded queue/idle unload/swapfile.
See `docs/deployment-status.md`. No instance launched.

## Update 2026-12-29 — 1-GiB t3.micro test
Free-Plan-eligible class tested (`scripts/measure_1gb.py`): peak API
RSS **366 MiB** after fixing a 16 MP decode spike (515 MiB) with a 4 MP
visual cap + JPEG draft decode. Aggregate ≈716 MiB/1024 with Docker,
≈636 MiB with systemd+venv (preferred). Verdict **marginal-reliable for
VÉLUNE alone** under strict conditions (2 GiB swap, 1 worker, queue 4,
idle unload 300 s, jobs off-peak, no co-hosted projects). See
`docs/deployment-status.md`. No instance launched, plan not upgraded.

## Update 2026-12-29 — 8.3/8.4 done on Free Plan t3.micro
Launched `velune-api` **i-0ccb801e0ac90c122**, t3.micro 2 vCPU/1 GiB,
ap-south-1b, Ubuntu 24.04, public **13.203.232.8** (auto IP, not EIP),
SG 80/443 only, SSM access, IMDSv2, 20 GiB gp3 encrypted, budget
US$30/mo. **Free Plan kept, no upgrade.** Installed via SSM:
2 GiB swap, systemd+venv (MemoryMax=700M, 1 worker), Nginx :80 proxy
120s timeouts, models checksum-verified, secrets via encrypted
transfer. Verified: service active, `/health` 200 (database/auth/ai
ready), products 200, semantic Burgundy results 5.5–11 s, service
memory peak ~193M. DB is Neon **dev trial**, payments simulated.
External POST from Muse VM didn't reach server (client egress;
local Nginx POST 200) — re-verify in 8.6. Remaining: 8.5 domain/HTTPS
(owner decision), 8.6 monitoring, Phase 9 Vercel. See
`docs/deployment-status.md`.
