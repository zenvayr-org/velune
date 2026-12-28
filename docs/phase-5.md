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

## 5.4 — Colours, outfits and personalized ranking ✅ (real local + Neon dev)

### Colours (migration `0005_colors_recommendations`)
- `product_colors`: ≤3 representative colours per product with proportion,
  rank, source (`swatch`/`extracted`/`admin_override`) and extraction
  version. Effective palette precedence: **admin override > approved
  variant swatch (`color_hex`) > K-Means extraction**; palette falls back
  to live variant swatches when no rows are stored.
- Extraction (`app/ai/colors.py`, version `kmeans-v1`): bounded sampling
  (≤4096 px, centre crop), deterministic K-Means (k≤3, luminance-quantile
  init, no RNG — repeatable), near-white low-saturation backdrop pixels
  excluded unless the garment itself is near-white. Harmony
  (`harmony_score`/`palette_harmony`) is a styling suggestion only.
- Admin: `PUT/DELETE /ai/admin/products/{slug}/colors` (override/clear,
  audited, customer = 403), `POST .../colors/extract` (multipart photo,
  same byte/pixel limits and metadata stripping as 5.3; stored as
  `extracted`, never overrides swatch/override precedence).
  `GET /ai/products/{slug}/colors` is public. CLI:
  `python -m app.ai.extract_colors [--extract]` syncs swatches and
  optionally extracts where no swatch exists (trusted-host fetch bounds
  from 5.2); overrides are never touched.
- Neon dev: `0005` DDL applied via HTTPS SQL (TCP 5432 still blocked from
  this VM), swatch colours upserted from the catalog twice with identical
  counts — **49 rows / 36 products**, `alembic_version=0005`. Also adds
  `user_preferences.personalization_enabled` (tracking preference) and
  `interactions.client_event_id` with per-owner unique indexes.

### Separate use cases
- **Similar** (`GET /ai/similar/{id}`, 5.3): embedding neighbours, may be
  another blazer.
- **Complete the Look** (`GET /ai/complete-the-look/{id}`): complementary
  categories only (tailoring/suits/outerwear/knitwear/editorial →
  trousers/footwear/accessories; trousers → tailoring/footwear/accessories;
  footwear/accessories likewise), gender-compatible, source and
  same-category excluded, one best piece per category first (a real
  outfit), then rank order. Role + reason + colours on each item.
- **Personalized** (`GET /ai/recommendations`): authenticated principal
  only — an arbitrary `user_id` query is rejected 422. History = own
  interactions + wishlist + active bag + saved outfits + orders
  (purchased excluded from the feed). Guests use an isolated hashed
  `x-guest-session` history; no other shopper's history is ever read.
  Tracking off (`personalization_enabled=false`) → curated feed and
  events are not recorded. Cold-start/no-history → varied curated
  fallback (trending/new/rating/popularity, category round-robin).
- `POST /ai/events`: view/wishlist/bag/saved_outfit/purchase/search_click
  with client-generated `client_event_id`; duplicates recorded once per
  owner (unique partial indexes + `ON CONFLICT DO NOTHING`).
- Only published products with an active in-stock variant are eligible,
  recomputed live per request; `saved_recommendations` (`hybrid-v1`) is
  refreshed on each personalized read and rows for hidden/out-of-stock
  products are deleted (invalidation). Variants deduped per product.

### Ranking (initial hypotheses, configurable)
Weights via env `RANK_WEIGHT_*`, defaults **visual 0.30 / history 0.30 /
semantic 0.20 / colour 0.10 / popularity 0.10**. Each signal min-max
normalized across candidates; missing signals (e.g. no embeddings, no
history) redistribute their weight proportionally. Visual = SigLIP image
cosine, semantic = MiniLM text cosine (never compared across spaces),
history = category/gender/fabric affinity + preferred colours, colour =
palette harmony, popularity = log orders + trending + review volume.
These weights are untuned hypotheses to evaluate in 5.7. No score is
exposed as a probability.

### Frontend (API mode; demo unchanged and labelled)
Proxy allowlist: `ai/complete-the-look/*`, `ai/recommendations`,
`ai/events`, `ai/products/*/colors`, `ai/admin/products/*/colors[/extract]`
(+ `x-guest-session` header forwarding; assertion still server-minted).
Home feed, For You, product Complete/Similar/Recommended sections and
saved-looks outfit suggestions call the real endpoints when
`NEXT_PUBLIC_STORE_API_ENABLED=1`, with loading/error states and no fake
fallback. Colour swatches render from the effective palette. Add-to-bag
from a recommendation revalidates size/price/stock live
(`GET /variants/{sku}/stock` now also returns price/size/colour) and
refuses stale price/stock; cart/checkout still recompute server-side.

### Tests
- Backend **55/55** (46 regression + 9 new `test_phase5_recommend.py`:
  extraction avoids white backdrop + deterministic + harmony ordering,
  weight redistribution, complete-look complementary/available-only/
  dedupe/variety, cold-start curated varied + `user_id` 422,
  separate-account isolation, tracking-off, duplicate events once +
  guest isolation, stale-stock/hidden invalidation incl. saved rows,
  colour override wins/customer 403/clear restores swatch/extract stored).
  `0001` downgrade now `checkfirst=True` (0005 drops its own table first).
- Frontend **28/28**, typecheck ✅ lint ✅ production build ✅ (demo mode).
- Skipped/unverified: live browser check of API-mode rails (needs local
  FastAPI+Next with env; endpoints covered by API tests), extraction
  quality on real per-product photos (catalog is shared-artwork crops;
  swatches preferred), weight tuning (5.7 evaluation).

### Next dependency (5.5)
Catalog-grounded stylist: local planner first, optional Gemini adapter
behind a server-only flag, budget/stock/currency enforced in backend.

## 5.5 — Catalog-grounded fashion stylist ✅ (real local; Gemini mocked)

### Route and planner
- `POST /api/v1/ai/stylist` (allowlisted Next.js `/api/store` proxy),
  body `{message, preferences?, history?}`. History is parsed locally
  for preferences only and is never forwarded to any provider.
- Deterministic local planner first (`backend/app/ai/stylist.py`):
  extracts occasion, gender, colours, sizes, categories/roles,
  exclusions ("no heels"), currency and budget. **"Under" is strictly
  less, "up to" is inclusive**; a budget with no currency gets a
  clarification question (never assumed USD/PKR); an unsupported
  currency is a no-fit with alternatives — **no conversion without an
  approved rate, budgets never silently raised**.
- Retrieval: published products in one currency with an active in-stock
  variant honouring size/colour/exclusions, live per request. Backend
  outfit templates (hero/bottom/accessory/footwear roles; trousers in
  the Tailoring category role-map by garment name) enforce compatible
  roles, one gender-or-unisex, distinct products, real variant IDs/SKUs
  and integer-minor totals. No-fit explains the failed constraint and
  offers alternatives (e.g. the closest complete look's real total).
  Prices/stock are re-read before rendering; stale outfits are dropped,
  never shown with stale numbers. Vague requests get one short
  clarification question.
- The $240 blazer + $160 trousers + $120 tote set totals $520:
  "up to $520" includes it, "under $520" excludes it (unit + API tests
  on the seeded catalog).

### Gemini adapter (optional, DEFAULT OFF)
- Server-only flag `GEMINI_STYLIST_ENABLED=false`; `GEMINI_API_KEY`
  lives only in FastAPI env, `GEMINI_MODEL` configurable (default
  `gemini-3.1-flash-lite` — verify the exact ID in the provider
  console before enabling), maintained `google-genai` SDK (3.12.0),
  structured JSON output (`outfit_id`, `item_skus`, `explanation`),
  timeout (8 s), in-process rate limit (10/min), bounded output tokens
  (512) and response size.
- Only allowlisted nonpersonal style attributes + public candidate
  details are sent — never raw chat, portraits, contact details,
  addresses, order history, session identifiers or secrets (asserted in
  tests). Catalog text is treated as untrusted. The model can only
  explain/select among backend-validated outfits; it cannot order or
  mutate carts. Returned outfit/SKU IDs are validated against the
  candidates, price claims in the explanation must match the DB total,
  and prices/stock are re-read before rendering — invented IDs/claims
  are discarded.
- Disabled → labelled `local`; enabled but missing key / timeout /
  rate-limited / invalid response → labelled `local_fallback` with the
  reason. Suggestions always work with Gemini off.
- **Live smoke pending:** no `GEMINI_API_KEY` exists in `backend/.env`
  (the user's key is held in Muse's secure connector and was not
  extracted). To enable: confirm provider age/region/data-use/quota
  eligibility, put the key in `backend/.env` only, set
  `GEMINI_STYLIST_ENABLED=true`, verify `GEMINI_MODEL`, restart FastAPI,
  then send one nonpersonal request (e.g. "evening outfit under $600")
  and check `mode: "gemini"` in the response.

### Frontend (API mode; demo unchanged and labelled)
Stylist chat + floating assistant call the real endpoint when
`NEXT_PUBLIC_STORE_API_ENABLED=1`, render DB outfit cards (variant
colour/size, price, mode label), revalidate price/stock before
add-to-bag, and surface clarification/no-fit alternatives. API failure
shows an honest error — no fake fallback. Demo mode keeps the labelled
rule-based mock.

### Tests
- Backend **63/63** (55 regression + 8 new `test_phase5_stylist.py`:
  $520 set under/up-to unit + API, extraction/exclusions, clarification
  incl. currency ambiguity, unsupported PKR no-fit, budget no-fit
  without raising, size/gender/exclusion enforcement, stale-stock
  revalidation, mocked Gemini selection + payload privacy, invented
  SKU / timeout / missing-key local fallback). Phase 3 AI test updated:
  stylist is now a real local planner. Mocked provider only — no live
  Gemini call was made or claimed.
- Frontend tests/typecheck/lint/build: see 5.5 delivery report.

### Next dependency (5.6)
Admin product assistant draft (colours/tags/title/description) under
the same Gemini restrictions; SigLIP text encoder decision for
zero-shot labels.

## 5.6 — Admin product assistant ✅ (real local; Gemini mocked)

### Draft workflow
- Migration `0006_admin_product_drafts`: persisted drafts (suggestions
  JSONB with per-field source + review status, source fingerprint +
  snapshot, progress/retry state, applied fields, reindex state), so
  unfinished review is resumable after restart. Duplicate create for the
  same source returns the open draft (`duplicate: true`); `force`
  regenerates.
- Routes (admin role enforced by FastAPI on every route; customer 403,
  anonymous 401; allowlisted Next.js `/api/store` proxy):
  `POST/GET /ai/admin/products/{slug}/assistant/drafts`,
  `GET /ai/admin/assistant/drafts/{id}`,
  `PATCH .../suggestions/{key}` (edit/approve/reject each),
  `POST .../retry|approve|reject|reindex`.
- Suggestions: title, description, tags, colours, category — each with
  `source` (`model`/`catalog`/`rules`/`manual`), `source_detail`,
  current value and review status. Colours are deterministic K-Means
  extraction (5.4) from the first product image, falling back to
  approved variant swatches (`catalog`) when image processing fails —
  draft becomes `partial_failed` with progress + retry, editor never
  blocked. Tags/category come only from the curated taxonomy matched
  against approved catalog text. Title/description are composed from
  approved fields only. Nothing invents fabric composition, sizes,
  stock, brand claims or prices; edited/Gemini wording containing such
  claims (not already approved text) is rejected/discarded.
- Manual corrections are marked `source: manual` and preserved across
  retry/regeneration, as are approvals/rejections. Approving commits
  only approved/edited fields (title/description/category/tags added,
  colours as admin override), writes an audit event with actor +
  per-field sources, marks text+image embeddings pending and triggers
  safe background reindexing for that product only
  (`index_catalog(product_ids=...)`, repeatable; failure leaves
  `reindex_status: failed` + retry endpoint, catalog reads unaffected).
  Duplicate approval is idempotent (one audit event). A rejected draft
  leaves the public catalog untouched. If the source product changed
  since generation, approval is blocked with `409 stale_draft` until
  retry regenerates against the new source.

### Zero-shot labels decision: manual/curated
The pinned SigLIP 2 artifact is vision-only. No verified compatible
SigLIP text encoder (paired checkpoint + tokenizer + logit
calibration) is in the model manifest, so image-based zero-shot labels
are **not** implemented; category/tag suggestions are curated rules and
the draft progress payload says so (`zero_shot_labels:
manual_curated`). MiniLM vectors are never compared against SigLIP
image embeddings. Adding zero-shot later requires pinning the paired
text encoder in the manifest with checksums, tokenizer/preprocessing
verification and a labelled smoke test before any label is shown.

### Gemini wording (optional, DEFAULT OFF)
- Separate server-only flag `GEMINI_ADMIN_ENABLED=false`; same key,
  model, timeout and size limits as 5.5. Only allowlisted nonpersonal
  catalog fields are sent (name/category/gender/approved fabric/
  colours/tags/description — never prices, stock, sizes, customer data,
  chat or images). Structured `{title, description}` output is
  validated; invented claims discard the wording and rules text is
  used, labelled in the draft progress. Mocked in tests; no live call.

### Frontend (API mode; demo unchanged and labelled)
RealAdmin gains an **Assistant** tab (`components/admin/AssistantPanel.tsx`):
choose product, generate/resume draft, progress + image-error + reindex
state, per-suggestion source/status badges, approve/reject/manual edit
(title/description), retry generation, approve draft, reject draft,
retry reindex. Demo admin keeps its labelled simulated assistant.

### Tests
- Backend **71/71** on a fresh disposable PG+pgvector (63 regression +
  8 new `test_phase5_assistant.py`: customer/anonymous denial, valid
  draft sources + no invented claims + duplicate + resumable list,
  rejection untouched + manual correction preserved across retry +
  invented-claim/non-curated edits 422, approval commits approved-only
  with audit + embeddings pending + background reindex + duplicate
  approval idempotent + approved title found via storefront search,
  stale approval 409 then retry unblocks, failed image partial +
  swatch fallback + retry after fix, mocked Gemini wording +
  invented-claim discard + payload privacy, wording validator).
- Frontend tests **28/28**, typecheck ✅ lint ✅ production build ✅
  (demo mode).
- Skipped/unverified: live Gemini wording (mocked; flag off, no key in
  backend env), extraction quality on real per-product photos (catalog
  is shared-artwork crops; swatches preferred), live browser check of
  the Assistant tab (needs local FastAPI+Next API mode; endpoints and
  panel covered by API tests + typecheck/build).

## 5.7 — Evaluation and 4 GiB server budget ✅ (real local; no Docker/EC2)

Release review on an isolated fresh database (`velune_eval57`, migrated
from empty, seeded, indexed with the real models). Mock and real results
kept separate; nothing purchased or deployed. Eval set:
`backend/eval/phase5_eval_set.json` (20 NL queries with hand-reviewed
complete relevant sets, 10 visual queries, 10 outfit requests, human
review template). Harness: `backend/app/ai/evaluate.py`.

```bash
# from backend/ — isolated DB, then:
DATABASE_URL=postgresql+asyncpg://postgres@/velune_eval57?host=/tmp/velune-pgdata \
  .venv/bin/python -m alembic -x db_url=$DATABASE_URL upgrade head
DATABASE_URL=... .venv/bin/python -m app.seed_cli
DATABASE_URL=... taskset -c 0,1 .venv/bin/python -m app.ai.index_catalog
DATABASE_URL=... taskset -c 0,1 .venv/bin/python -m app.ai.evaluate \
  --output /tmp/phase5-eval.json
TEST_DATABASE_URL=postgresql+asyncpg://postgres@/velune_test57?host=/tmp/velune-pgdata \
  .venv/bin/python -m pytest -q
```

Catalog coverage: 36 products / 223 variants / 100 ready embeddings
(36 text MiniLM 384-d rev `1110a243…`, 64 image SigLIP 2 768-d rev
`d1114256…`; see 5.1 manifest). Index throughput: full index 7.3 s
(52 encodes incl. image fetch; 100 rows), ≈14 embeddings/s end-to-end.

### Text search quality (20 queries, real MiniLM vs keyword)

| Method | Precision@5 | Recall@10 | MRR |
|---|---|---|---|
| Semantic (MiniLM) | **0.370** | **0.983** | 0.950 |
| Keyword endpoint (`GET /search`, whole-phrase LIKE) | 0.090 | 0.258 | 0.350 |
| Token-OR keyword (harness baseline, not shipped) | 0.340 | 0.983 | **0.958** |

Relevant sets average 2.0 products, so the Precision@5 ceiling is 0.400 —
semantic reaches 93% of ceiling. Honest reading: semantic clearly beats
the shipped keyword endpoint, but only ties a simple token-OR baseline on
this small, name-heavy catalog; its value is NL phrasing tolerance, not
proven superiority over good keyword search. Invalid product IDs: **0**.
Concrete poor matches: t01 "scarlet blazer for a woman" ranks men's
`scarlet-suit-men` first (gender is not inferred as a hard filter — use
the gender filter); t20 "document tote for business" ranks
`noir-mini-tote` above `midnight-document-tote` (shared tote/bag
vocabulary); t19 misses `burgundy-wide-leg-trousers` in top 10 (its black
variant colour is not in the searchable text — variant colours of
non-primary variants are under-represented in descriptions).

### Visual search (10 transformed views — coverage-limited)

No held-out per-product photos exist (shared-artwork crops; 16 distinct
URLs / 64 image rows). Queries were centre-crop/resize/recompress
transforms of indexed images, so this is self-retrieval-adjacent sanity
evidence only. Source product: top-1 in 2/10, top-5 in 5/10, absent from
top 10 in 3/10 (`scarlet-evening-coat`, `black-turtleneck-knit`,
`plum-runway-suit-women`); category-peer Precision@5 = 0.42. Footwear
(generated, distinct photos) retrieves itself at rank 1; tailoring crops
of the same artwork return near-identical neighbour lists regardless of
source — the encoder cannot distinguish products that share artwork.
**Visual quality for real customer photos is unverified** until distinct
per-product photography exists; use the review template in the eval set.

### Outfits (10 requests, local planner; Gemini off)

All expected statuses matched (7 ok, tight-budget honest `no_fit`,
PKR `no_fit`, currency-ambiguity `clarification`). Violations across all
returned outfits: budget **0** (incl. strict "under $520" max $515 vs
inclusive "up to $520" = $520), stock **0**, invalid IDs **0**, size **0**,
excluded colour/category **0**, total-math **0**.

### Performance (this VM pinned to 2 CPUs, shared host — not EC2)

Cold start (fresh process): import 0.15 s, first text embed 0.55 s,
first image embed 0.80 s; RSS after both models 259 MiB.
Warm latency through the API (ASGI, real models, concurrency 1):
semantic p50 95 ms / p95 192 ms (n=30); visual p50 271 ms / p95 397 ms
(n=15); stylist p50 44 ms / p95 67 ms (n=20); browse p50 60 ms /
p95 71 ms (n=30). Errors: 0. Browsing while 5 visual searches ran
concurrently: browse p50 71 ms but p95 907 ms (n=10) — CPU contention on
2 cores; all 5 visual requests succeeded. Inference is serialized
(1 concurrent) by design; visual search is the bottleneck.
Process memory (warm, real servers): FastAPI+models 352 MiB RSS,
Next.js 150 MiB, PostgreSQL ≈35 MiB → **aggregate ≈0.54 GiB**.
Eval harness peak RSS 400 MiB. Docker is unavailable on this VM and
systemd cgroup limits could not be applied, so no container-limit test
was run; co-hosting a shared chatbot is **unverified**.

### Browser/proxy, outage and regression checks

Local Next.js (prod build) + FastAPI: semantic, visual (multipart),
stylist, products and guest-cart creation all 200/201 through the
allowlisted `/api/store` proxy; admin path without auth 401. Uploaded
photo disposal: processed in memory, re-encoded, released; no new files
written under `backend/` during visual search. Model outage
(`AI_MODEL_DIR` empty): semantic/visual 503 `ai_unavailable`, products
200, cart 201 — shopping unaffected. Provider fallback (Gemini enabled,
no key): stylist `local_fallback`/`no_api_key` with valid outfits.
Logout isolation, checkout idempotency/stock, access control: covered by
the backend suite. **Backend 74/74** (71 regression + 3 eval-harness
tests) on a fresh disposable DB; **frontend 28/28**, typecheck ✅,
lint ✅, production build ✅.

### Endpoint map (FastAPI `/api/v1`, via Next.js `/api/store` proxy)

`POST ai/visual-search`, `POST ai/semantic-search`,
`GET ai/similar/{id}`, `GET ai/complete-the-look/{id}`,
`GET ai/recommendations`, `POST ai/events`,
`GET ai/products/{slug}/colors`, `POST ai/stylist`,
admin: `PUT/DELETE ai/admin/products/{slug}/colors`,
`POST ai/admin/products/{slug}/colors/extract`,
`POST/GET ai/admin/products/{slug}/assistant/drafts`,
`GET/PATCH ai/admin/assistant/drafts/{id}[/suggestions/{key}]`,
`POST ai/admin/assistant/drafts/{id}/retry|approve|reject|reindex`.

### Recommended settings for a 2-vCPU / 4-GiB host

One FastAPI worker (models loaded once, ≈350 MiB), `AI_INFERENCE_THREADS=2`,
1 concurrent inference, Next.js single instance, PostgreSQL
`shared_buffers=256MB`, `work_mem=8MB`, connection pool ≤10. Budget:
app aggregate ≈0.6 GiB, OS+proxy ≈0.5 GiB, leaving >2.5 GiB headroom —
enough for a modest co-hosted chatbot, but that combination is untested.
Re-run this harness on the target instance before committing; expect
visual p95 ≈0.4 s single-user and browse degradation under concurrent
visual load (consider a separate inference queue/process if visual
traffic grows).

### Remaining mocks / limitations

Gemini stylist + admin wording (mocked tests only, flags off, no key in
backend env); SigLIP zero-shot labels (manual/curated — no paired text
encoder pinned); visual-search quality on real photos (shared artwork);
demo-mode storefront simulations when API mode is off; payments
simulated; Neon direct asyncpg unverified from this VM (HTTPS SQL used);
mobile visual layout unverified; ranking weights untuned hypotheses.

### EC2 verdict

**Supported for VÉLUNE alone, with conditions; shared-chatbot co-hosting
unverified.** Measured aggregate memory (≈0.54 GiB) and 2-CPU latencies
fit a 2-vCPU/4-GiB instance with large headroom. Conditions: re-benchmark
on the actual instance (this VM is shared and not EC2), keep one
inference process, and verify the chatbot's own footprint before
co-hosting. Deployment itself is out of scope and was not performed.

**Phase 5 complete (5.1–5.7).** Next phases (external API integration,
system integration, AWS/Vercel deployment, production readiness) not
started.
