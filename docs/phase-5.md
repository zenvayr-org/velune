# VÉLUNE Phase 5 — AI search, recommendations and styling

Local/development only. No AWS, deployment, paid credits, production data,
virtual try-on, image synthesis or training. Mock, real-local and external
results are labelled separately; a stub is never described as a model.

## Inspection before 5.1 (2026-12-28)

Verified in the repo at `9610003`:

- Frontend search/stylist are **local simulations** (`lib/ai/search-service.ts`,
  `lib/ai/stylist-service.ts`, labelled in UI). Cart, saved looks, account and
  admin have real-API modes from Phases 3–4 plus labelled demo modes.
- FastAPI AI contracts exist but return `503 ai_unavailable`
  (`backend/app/routers/ai.py`: visual-search, semantic-search, stylist,
  similar/{slug}). No fabricated results.
- Next.js `/api/store/*` proxy allowlist has **no `ai/*` routes yet**
  (needed in 5.3, incl. multipart handling for visual search).
- Catalog: 36 products in `backend/seed/catalog.json`; product images are
  Cloudinary URLs (crops of shared runway/reference artwork, plus generated
  footwear). No per-product local photo files — 5.2 must fetch from the
  configured Cloudinary host with size/time/pixel bounds, or use local
  `design/velune/assets/{runway,reference}.png`.
- DB: `product_embeddings` exists (kind text/image, model_id/version,
  source_fingerprint, dimension, status pending/ready/failed/stale,
  ready-requires-vector check) with an **un-dimensioned** pgvector column.
  Alembic head `0003_order_reservations`. 5.2 needs an incremental migration
  locking `vector(768)` image / `vector(384)` text (separate spaces — a
  single column cannot hold both dimensions; plan: split columns or tables
  per kind, preserving existing rows).
- Access checks: FastAPI principal/RBAC from Phase 4 is the boundary for
  5.4–5.6 personal/admin AI. Gemini key (5.5/5.6) is server-env only,
  default off; no key was used in 5.1.
- Baseline tests before 5.1: backend **30/30**, frontend **28/28**
  (disposable local PostgreSQL 16 + pgvector 0.8.0; this VM cannot reach
  Neon on TCP 5432, unchanged from Phases 2–4).

Blockers for later steps: proxy `ai/*` allowlist + multipart limits (5.3);
embedding table dimension split migration (5.2); catalog images are shared
artwork crops, so visual-search quality evidence will be weak until real
per-product photos exist (5.3/5.7); SigLIP **text** encoder not downloaded —
zero-shot admin labels (5.6) need the paired text export or stay manual;
Gemini live use needs credentials/eligibility confirmation (5.5).

## 5.1 — Verify the project and load both models ✅ (real local)

### Models (pinned in `backend/app/ai/manifest.json`)

| | Image | Text |
|---|---|---|
| Checkpoint | `google/siglip2-base-patch16-256` | `sentence-transformers/all-MiniLM-L6-v2` |
| Artifact repo | `onnx-community/siglip2-base-patch16-256-ONNX` | same repo (official ONNX) |
| Revision | `d1114256522a37ffa257a0a58017348ab0058db2` | `1110a243fdf4706b3f48f1d95db1a4f5529b4d41` |
| File | `onnx/vision_model_int8.onnx` (94,737,653 B) | `onnx/model_quint8_avx2.onnx` (23,046,789 B) |
| SHA-256 | `8243a496…f954977` | `b941bf19…8a0fd21` |
| License | Apache-2.0 (upstream; export repo declares none) | Apache-2.0 |
| Dimension | **768** (from export) | **384** |
| IO | in `pixel_values` float `[batch,3,256,256]`; out `last_hidden_state [batch,256,768]`, `pooler_output [batch,768]` (used) | in `input_ids/attention_mask/token_type_ids` int64; out `last_hidden_state [batch,seq,384]` → attention-mask mean pooling |

Tokenizer (`tokenizer.json`, WordPiece, padding disabled, truncation 256)
and SigLIP `preprocessor_config.json` (256×256 bilinear, rescale 1/255,
mean=std=0.5) are pinned with SHA-256 in the manifest too. Total weights
on disk ≈ 118 MB. Weights are git-ignored (`backend/models/`, `*.onnx`)
and fetched only by the separate download command — never at startup.

Note: `tokenizers==1.0.1` broke the classic API (`encode`/
`enable_truncation` removed); pinned `tokenizers==0.22.2`.

### Implementation

- `backend/app/ai/inference.py` — typed `embed_image`/`embed_text`
  (+ async wrappers off the event loop), `ModelStatus`, one shared
  `InferenceEngine` per process, lazy session load, 1 concurrent inference
  (lock + single-worker executor), ORT CPU with bounded threads
  (`AI_INFERENCE_THREADS`, default 2 intra / 1 inter, sequential mode),
  L2-normalize, reject zero/non-finite/wrong-dimension vectors, explicit
  `ModelUnavailableError` when files are missing (store works without
  models; nothing is fabricated).
- `backend/app/ai/download_models.py` — `python -m app.ai.download_models`
  downloads exactly the pinned revisions, verifies size + SHA-256.
- `backend/app/ai/smoke.py` — `python -m app.ai.smoke` real-model check.
- `backend/app/ai/manifest.json`, `backend/tests/test_phase5_inference.py`,
  `AI_MODEL_DIR`/`AI_INFERENCE_THREADS` in config + `.env.example`,
  deps pinned in `backend/requirements.txt`
  (onnxruntime 1.32.0, numpy 2.5.5, Pillow 13.0.0, tokenizers 0.22.2).

### Measured smoke (real local, 2026-12-28)

Machine: this VM, 4 cores / ~8 GiB but heavily shared (≈0.5 GiB free at
start); run pinned to **2 CPUs** (`taskset -c 0,1`, threads=2) to
approximate the 2-vCPU target. Not an EC2 result.

```
image sculpted-blazer: dim=768 latency_ms=328.0/216.3 repeat_cosine=1.000000
text  sculpted-blazer: dim=384 latency_ms=89.3/8.5    repeat_cosine=1.000000
image mini-tote:       dim=768 latency_ms=166.8/166.5 repeat_cosine=1.000000
text  mini-tote:       dim=384 latency_ms=44.2/7.9    repeat_cosine=1.000000
image different-item cosine: 0.873733
text  different-item cosine: 0.261129
rss: 21.6 MiB before load -> 307.3 MiB peak after both models + inference
```

First call per model includes session load. Warm: image ≈165–220 ms,
text ≈8 ms. Peak process RSS ≈ **307 MiB** with both models resident —
well inside a 4 GiB budget alongside FastAPI/Next.js, to be re-measured
under Docker in 5.7. The high different-item image cosine (0.87) is
expected: both catalog images are crops of the same runway artwork, not
distinct product photos — a catalog limitation, not an encoder fault.

### Tests

- Backend **36/36** (30 regression + 6 new: manifest pinning, normalize/
  rejection, mean pooling, preprocessing, missing-model unavailable,
  real encoders repeatable/finite/dimensions — real test skips cleanly
  when weights are absent).
- Frontend **28/28**, typecheck ✅. No frontend changes in 5.1; AI UI
  remains labelled simulation until 5.3–5.5.
- Skipped: Docker 2-vCPU/4-GiB aggregate test (5.7), Neon writes (5.2),
  Gemini (5.5), SigLIP text encoder (5.6 decision).

### Next dependency (5.2)

Embedding dimension-split migration (`vector(768)` image / `vector(384)`
text), catalog description builder, image fetch bounds for Cloudinary
URLs, indexing CLI (dry-run/limit/resume/retry-failed) and a 10-product
pilot run twice against the development database.

## 5.2 — Build the catalog index in Neon ✅ (real local + Neon dev)

### Schema (migration `0004_embedding_dimensions`)
- Split the un-dimensioned `embedding` column into `image_embedding
  vector(768)` (SigLIP 2) and `text_embedding vector(384)` (MiniLM) —
  separate spaces, check constraints forbid a vector in the wrong
  column and require ready rows to carry the verified dimension.
- Added `product_image_id` (FK, SET NULL), `variant_id` (colour-variant
  link when determinable from presentation/alt), `preprocessing_version`,
  `searchable_text`, `is_active`, `error`, `indexed_at`. Searchable =
  `status='ready' AND is_active`; the indexer stales other model
  revisions so exactly one revision per kind is active. Unique index on
  (kind, product, image-or-zero-uuid, model, revision) prevents dupes.
- Migration is incremental/idempotent (fresh metadata DB no-ops; legacy
  rows copied to their space, dimension-mismatched or unlinked legacy
  image rows marked stale with reason — verified on a disposable
  legacy-shape DB: text ready row preserved at 384, image pending row
  staled). Downgrade restores the legacy column.
- Neon dev was at `0002`; `0003`+`0004` DDL was applied via the Neon
  HTTPS SQL batch endpoint (VM still blocks TCP 5432) and
  `alembic_version` is now `0004_embedding_dimensions`.

### Indexer (`backend/app/ai/indexing.py`, CLI `app.ai.index_catalog`)
- One text embedding per published product from approved fields only
  (name, gender+category, fabric, colours, sizes, collections, tags/
  occasions, description — no price/stock; those stay SQL filters).
  One image embedding per product image (64 rows); identical image
  URLs are fetched/encoded once and reused (16 distinct URLs).
- Fingerprint = sha256 of exact source text/image bytes; skip when
  ready+active with matching fingerprint/revision/preprocessing,
  regenerate in place on change, stale removed/archived/other-revision
  rows. CLI: `--dry-run --limit --resume --retry-failed --batch-size
  --kinds`. Small batches commit incrementally; catalog reads stay up.
- Image fetch: https + trusted hosts only (`AI_IMAGE_HOSTS`, default
  `res.cloudinary.com`), 5 MiB / 16 MP / 10 s bounds, content-type and
  decode verification. Explicit egress proxy honoured when configured.
- Admin edits mark embeddings pending (searchable-field/variant-colour
  changes) or stale (archive/image delete); price/stock edits do not.

### Measured runs (real models, local disposable PG16+pgvector, seeded catalog)
```
dry-run --limit 10 : encoded_text=10 planned, image fetch failures reported
                     (direct egress blocked; fixed via explicit proxy)
pilot --limit 10   : text_ready=10 image_ready=19 encoded_distinct_images=14
                     failed=0 elapsed_s=13.6
pilot again        : skipped_unchanged=29 encoded=0 elapsed_s=3.3
fixture desc change: encoded_text=1 skipped=28 (only affected row)
fixture restored   : encoded_text=1 skipped=28
full catalog       : products=36 text_ready=36 image_ready=64
                     encoded_text=26 encoded_distinct_images=2 elapsed_s=6.2
full again         : skipped_unchanged=100 encoded=0 failed=0 elapsed_s=4.0
```
DB verification: 36 text + 64 image ready/active rows, one active
revision per kind, all dims 384/768, 61/64 image rows variant-linked
(3 alt/presentation hints carry no colour — left honestly unlinked),
0 missing images, 0 failures. Text cosine sanity: sculpted-blazer
neighbours are its navy/plum/black variants (0.87/0.86/0.84).
The same 100 embeddings were upserted to Neon dev (matched by product
slug + image position/src + variant SKU) twice via HTTPS SQL; Neon
counts identical after rerun (36 text / 64 image ready+active).

### Tests
- Backend **40/40** (36 regression + 4 new in
  `tests/test_phase5_indexing.py`: approved-fields description,
  untrusted-host rejection, pilot-twice/no-dupes/fixture-change with a
  deterministic fake encoder, single-active-revision + pending/stale).
  Phase 2 pending-embedding test updated for split columns.
- No frontend changes in 5.2; search UI remains labelled simulation
  until 5.3 wires the real endpoints.

### Next dependency (5.3)
Visual/semantic/similar endpoints over these exact pgvector indexes
(exact cosine first), Next.js proxy `ai/*` allowlist + multipart
limits, browser resize + consent copy, keyword fallback labelling.

## 5.3 — Visual and semantic search ✅ (real local)

### Routes (FastAPI `/api/v1`, allowlisted Next.js `/api/store` proxy)
- `POST /ai/visual-search` — multipart clothing image + form filters.
  Browser resizes to ≤1024px JPEG before proxying; proxy caps 6 MiB and
  requires multipart; FastAPI caps 5 MiB / 16 MP, decode-validates
  JPEG/PNG/WebP, re-encodes to JPEG (EXIF/metadata stripped), processes
  in memory only, releases after inference, never sends to Gemini.
  UI informs the user and requires consent before sending; the Atelier
  portrait preview remains entirely browser-local.
- `POST /ai/semantic-search` — MiniLM query embedding + filters.
- `GET /ai/similar/{product_id}` — UUID or slug, text-embedding neighbours,
  source excluded, 404 unknown/archived, 503 if unindexed.
- Exact pgvector cosine (`<=>`), no ANN index yet. Publication, currency,
  price (variant-coalesced), size, colour and inventory filters apply to
  eligible variants BEFORE ranking; image results dedupe per product by
  best eligible image; stable tie-break (distance, slug, embedding id).
  Results carry real product, `/products/{slug}` link, matching variant
  SKU and thumbnail. No similarity score/probability is exposed.
- Missing model → `503 ai_unavailable` (shopping unaffected); malformed
  image → `422 invalid_image`; oversize → `413 image_too_large`.
  `python-multipart==0.0.37` added.

### Frontend (API mode; demo unchanged and labelled)
Search UI calls the real endpoints with cancellation (AbortController +
Cancel button), loading/empty/validation/failure states. Semantic 503 →
clearly labelled keyword fallback (`/search`); visual outage → actionable
error, no fabricated matches. Parsed price/colour refinements pass as
server filters.

### Tests / measured (local disposable PG16+pgvector, seeded+indexed)
- Backend **46/46** (40 regression + 6 new `test_phase5_search.py` with
  crafted vectors/fake encoder: red blazer image top + dedupe + archived
  exact-neighbour excluded, different view same garment, summer query,
  unavailable size XXL empty, price ceiling, malformed image 422,
  missing model 503 with catalog still 200, similar excludes source).
  Phase 3 AI-unavailable test updated: stylist still 503 until 5.5.
- Frontend tests ✅, lint ✅, typecheck ✅, production build ✅ (demo mode).
- Real-model smoke (seeded catalog indexed locally, real ONNX):
  semantic "elegant burgundy outfit for evening" →
  burgundy-evening-heels, burgundy-suit-men, burgundy-overcoat-women,
  scarlet-evening-coat, burgundy-clutch; visual runway-blazer photo →
  black-runway-suit-men, burgundy-suit-men, midnight-blazer,
  midnight-tailored-suit-men, navy-sculpted-blazer (shared-artwork crops,
  so tailoring neighbours are expected, not per-product photo evidence);
  similar/sculpted-blazer → navy/plum/black sculpted blazers,
  navy-evening-blazer, plum-blazer-men.

### Next dependency (5.4)
Colour extraction (K-Means), Complete the Look vs similar separation,
personalized hybrid ranking with principal-scoped history.
