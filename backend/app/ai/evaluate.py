"""Phase 5.7 evaluation harness (development only).

Runs the labelled eval set (backend/eval/phase5_eval_set.json) against an
isolated, migrated+seeded+indexed database through the real FastAPI app
(ASGI transport, real ONNX models). Semantic search is compared with the
shipped keyword endpoint AND a token-OR keyword baseline computed here
(labelled harness baseline, not shipped code). Visual queries are
transformed views of indexed catalog images — self-retrieval-adjacent
sanity signal only, never independent quality evidence.

Usage (from backend/):
  DATABASE_URL=postgresql+asyncpg://... python -m app.ai.evaluate \
      --output /tmp/phase5-eval.json
"""
import argparse
import asyncio
import io
import json
import math
import os
import re
import resource
import statistics
import time
from pathlib import Path

import httpx
from PIL import Image
from sqlalchemy import select

from app import models as m
from app.ai.indexing import fetch_image
from app.config import Settings
from app.db import make_engine, make_session_factory
from app.main import create_app

EVAL_SET = Path(__file__).resolve().parents[2] / "eval" / "phase5_eval_set.json"
STOP = {"a", "an", "the", "for", "of", "to", "at", "in", "on", "with"}


def pct(values, q):
    if not values:
        return None
    s = sorted(values)
    return round(s[min(len(s) - 1, math.ceil(q / 100 * len(s)) - 1)], 1)


def metrics(ranked, relevant):
    rel = set(relevant)
    p5 = sum(1 for s in ranked[:5] if s in rel) / 5
    r10 = sum(1 for s in ranked[:10] if s in rel) / len(rel) if rel else None
    mrr = next((1 / (i + 1) for i, s in enumerate(ranked) if s in rel), 0.0)
    return {"p_at_5": round(p5, 3), "recall_at_10": round(r10, 3),
            "mrr": round(mrr, 3), "top5": ranked[:5]}


def mean(rows, key):
    vals = [r[key] for r in rows if r.get(key) is not None]
    return round(statistics.mean(vals), 3) if vals else None


async def token_keyword_ranking(session, query, limit=10):
    """Harness baseline: OR token match over name/description/category/tags,
    ranked by distinct matched tokens then slug. In-stock published only."""
    tokens = [t for t in re.findall(r"[a-z]+", query.lower()) if t not in STOP]
    products = (await session.execute(
        select(m.Product).where(m.Product.status == "published"))).scalars().all()
    cats = {c.id: c.name for c in (await session.execute(
        select(m.Category))).scalars().all()}
    tags = {}
    for pt, tag in (await session.execute(
            select(m.ProductTag, m.Tag).join(
                m.Tag, m.Tag.id == m.ProductTag.tag_id))).all():
        tags.setdefault(pt.product_id, []).append(tag.name)
    in_stock = set((await session.execute(
        select(m.ProductVariant.product_id).join(
            m.Inventory, m.Inventory.variant_id == m.ProductVariant.id)
        .where(m.ProductVariant.is_active,
               m.Inventory.stock_on_hand - m.Inventory.stock_reserved > 0)
    )).scalars().all())
    scored = []
    for p in products:
        if p.id not in in_stock:
            continue
        hay = f"{p.name} {p.description} {cats.get(p.category_id,'')} " \
              f"{' '.join(tags.get(p.id, []))} {p.gender} {p.fabric or ''}".lower()
        score = sum(1 for t in set(tokens) if t in hay)
        if score:
            scored.append((-score, p.slug))
    return [slug for _, slug in sorted(scored)[:limit]]


def transform(data: bytes) -> bytes:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    w, h = img.size
    img = img.crop((w // 8, h // 8, w - w // 8, h - h // 8))
    img.thumbnail((512, 512))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=80)
    return out.getvalue()


async def run(database_url: str) -> dict:
    eval_set = json.loads(EVAL_SET.read_text())
    settings = Settings(DATABASE_URL=database_url)
    engine = make_engine(database_url)
    factory = make_session_factory(engine)
    app = create_app(session_factory=factory, settings=settings)
    report = {"eval_set": eval_set["version"]}
    async with factory() as session:
        counts = {}
        for name, model in [("products", m.Product), ("variants", m.ProductVariant)]:
            counts[name] = len((await session.execute(select(model))).scalars().all())
        emb = (await session.execute(select(m.ProductEmbedding).where(
            m.ProductEmbedding.status == "ready",
            m.ProductEmbedding.is_active.is_(True)))).scalars().all()
        counts["embeddings_ready"] = len(emb)
        counts["text_embeddings"] = sum(1 for e in emb if e.kind == "text")
        counts["image_embeddings"] = sum(1 for e in emb if e.kind == "image")
        slug_by_id = {str(p.id): p.slug for p in (await session.execute(
            select(m.Product))).scalars().all()}
        cat_by_slug = {}
        cats = {c.id: c.name for c in (await session.execute(
            select(m.Category))).scalars().all()}
        for p in (await session.execute(select(m.Product))).scalars().all():
            cat_by_slug[p.slug] = cats.get(p.category_id)
        variant_stock = {}
        for v, inv in (await session.execute(
                select(m.ProductVariant, m.Inventory).join(
                    m.Inventory, m.Inventory.variant_id == m.ProductVariant.id))).all():
            variant_stock[v.sku] = inv.stock_on_hand - inv.stock_reserved
    report["catalog_counts"] = counts

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport,
                                 base_url="http://eval") as client:
        # ---- text: semantic vs shipped keyword vs token baseline
        text_rows, errors = [], 0
        for q in eval_set["text_queries"]:
            r = await client.post("/api/v1/ai/semantic-search",
                                  json={"query": q["query"], "limit": 10})
            if r.status_code != 200:
                errors += 1
                sem = []
            else:
                sem = [i["product"]["slug"] for i in r.json()["results"]]
            r = await client.get("/api/v1/search",
                                 params={"q": q["query"], "page_size": 10})
            kw = [i["slug"] for i in r.json()["items"]] if r.status_code == 200 else []
            async with factory() as session:
                tok = await token_keyword_ranking(session, q["query"])
            text_rows.append({
                "id": q["id"], "query": q["query"], "relevant": q["relevant"],
                "semantic": metrics(sem, q["relevant"]),
                "keyword_endpoint": metrics(kw, q["relevant"]),
                "keyword_token_baseline": metrics(tok, q["relevant"]),
                "invalid_ids": [s for s in sem if s not in slug_by_id.values()],
            })
        report["text"] = {
            "queries": len(text_rows), "errors": errors,
            "semantic": {k: mean([r["semantic"] for r in text_rows], k)
                         for k in ("p_at_5", "recall_at_10", "mrr")},
            "keyword_endpoint": {k: mean([r["keyword_endpoint"] for r in text_rows], k)
                                 for k in ("p_at_5", "recall_at_10", "mrr")},
            "keyword_token_baseline": {
                k: mean([r["keyword_token_baseline"] for r in text_rows], k)
                for k in ("p_at_5", "recall_at_10", "mrr")},
            "invalid_ids_total": sum(len(r["invalid_ids"]) for r in text_rows),
            "rows": text_rows,
        }

        # ---- visual: transformed views (self-retrieval caveat)
        visual_rows = []
        catalog = json.loads((Path(__file__).resolve().parents[2] /
                              "seed" / "catalog.json").read_text())
        by_slug = {p["slug"]: p for p in catalog["products"]}
        for q in eval_set["visual_queries"]["queries"]:
            src = by_slug[q["source_slug"]]["images"][q["image_index"]]["src"]
            data = transform(await fetch_image(src))
            r = await client.post(
                "/api/v1/ai/visual-search",
                files={"file": ("query.jpg", data, "image/jpeg")},
                data={"limit": "10"})
            ranked = ([i["product"]["slug"] for i in r.json()["results"]]
                      if r.status_code == 200 else [])
            peers = [s for s, c in cat_by_slug.items()
                     if c == cat_by_slug[q["source_slug"]]]
            visual_rows.append({
                "id": q["id"], "source": q["source_slug"],
                "source_rank": (ranked.index(q["source_slug"]) + 1
                                if q["source_slug"] in ranked else None),
                "category_peer_p_at_5": round(
                    sum(1 for s in ranked[:5] if s in peers) / 5, 3),
                "top5": ranked[:5], "status": r.status_code})
        report["visual"] = {
            "queries": len(visual_rows),
            "coverage": eval_set["visual_queries"]["coverage_note"],
            "source_in_top1": sum(1 for r in visual_rows if r["source_rank"] == 1),
            "source_in_top5": sum(1 for r in visual_rows
                                  if r["source_rank"] and r["source_rank"] <= 5),
            "mean_category_peer_p_at_5": mean(visual_rows, "category_peer_p_at_5"),
            "rows": visual_rows}

        # ---- outfits: constraint validation
        outfit_rows, violations = [], {"budget": 0, "stock": 0, "invalid_id": 0,
                                       "size": 0, "excluded": 0, "total_math": 0}
        for q in eval_set["outfit_requests"]:
            r = await client.post("/api/v1/ai/stylist",
                                  json={"message": q["message"]})
            body = r.json() if r.status_code == 200 else {}
            row = {"id": q["id"], "message": q["message"],
                   "status": body.get("status"), "mode": body.get("mode"),
                   "outfits": len(body.get("outfits", [])), "totals": []}
            for outfit in body.get("outfits", []):
                row["totals"].append(outfit["total_minor"])
                if sum(i["price_minor"] for i in outfit["items"]) != outfit["total_minor"]:
                    violations["total_math"] += 1
                if "budget_minor" in q:
                    over = (outfit["total_minor"] >= q["budget_minor"] if q["strict"]
                            else outfit["total_minor"] > q["budget_minor"])
                    violations["budget"] += int(over)
                for item in outfit["items"]:
                    if item["product"]["slug"] not in slug_by_id.values():
                        violations["invalid_id"] += 1
                    if variant_stock.get(item["matching_variant_sku"], 0) <= 0 \
                            or item["stock_available"] <= 0:
                        violations["stock"] += 1
                    if q.get("size") and item["size"] not in (q["size"], "One size"):
                        violations["size"] += 1
                    if q.get("excluded_color") and item["color"] == q["excluded_color"]:
                        violations["excluded"] += 1
                    if q.get("excluded_category") and \
                            cat_by_slug.get(item["product"]["slug"]) == q["excluded_category"]:
                        violations["excluded"] += 1
            row["expect_status"] = q.get("expect_status")
            row["status_matches"] = (q.get("expect_status") is None
                                     or body.get("status") == q["expect_status"])
            outfit_rows.append(row)
        report["outfits"] = {"requests": len(outfit_rows),
                             "violations": violations, "rows": outfit_rows}

        # ---- warm latency + concurrency (real models, ASGI in-process)
        async def timed(coro):
            t0 = time.perf_counter()
            r = await coro
            return (time.perf_counter() - t0) * 1000, r.status_code

        perf = {}
        samples = {"semantic": [], "visual": [], "stylist": [], "browse": []}
        visual_payload = transform(await fetch_image(
            by_slug["sculpted-blazer"]["images"][0]["src"]))
        for _ in range(3):  # warm-up, not counted
            await client.post("/api/v1/ai/semantic-search",
                              json={"query": "evening blazer", "limit": 10})
            await client.post("/api/v1/ai/visual-search",
                              files={"file": ("q.jpg", visual_payload, "image/jpeg")},
                              data={"limit": "10"})
        err = 0
        for i in range(30):
            ms, code = await timed(client.post(
                "/api/v1/ai/semantic-search",
                json={"query": eval_set["text_queries"][i % 20]["query"], "limit": 10}))
            samples["semantic"].append(ms); err += code != 200
        for _ in range(15):
            ms, code = await timed(client.post(
                "/api/v1/ai/visual-search",
                files={"file": ("q.jpg", visual_payload, "image/jpeg")},
                data={"limit": "10"}))
            samples["visual"].append(ms); err += code != 200
        for i in range(20):
            ms, code = await timed(client.post(
                "/api/v1/ai/stylist",
                json={"message": eval_set["outfit_requests"][i % 10]["message"]}))
            samples["stylist"].append(ms); err += code != 200
        for _ in range(30):
            ms, code = await timed(client.get("/api/v1/products",
                                              params={"page_size": 24}))
            samples["browse"].append(ms); err += code != 200
        for name, vals in samples.items():
            perf[name] = {"n": len(vals), "p50_ms": pct(vals, 50),
                          "p95_ms": pct(vals, 95), "max_ms": round(max(vals), 1)}
        # browsing while visual search is busy (5 concurrent visual)
        async def browse_batch():
            out = []
            for _ in range(10):
                ms, code = await timed(client.get("/api/v1/products",
                                                  params={"page_size": 24}))
                out.append(ms)
            return out
        visual_tasks = [asyncio.create_task(client.post(
            "/api/v1/ai/visual-search",
            files={"file": ("q.jpg", visual_payload, "image/jpeg")},
            data={"limit": "10"})) for _ in range(5)]
        busy = await browse_batch()
        codes = [(await t).status_code for t in visual_tasks]
        perf["browse_while_visual_busy"] = {
            "n": len(busy), "p50_ms": pct(busy, 50), "p95_ms": pct(busy, 95),
            "visual_concurrent": 5, "visual_statuses": codes}
        perf["errors"] = err
        report["performance"] = perf
    report["process_peak_rss_mib"] = round(
        resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)
    await engine.dispose()
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.environ.get("DATABASE_URL"))
    parser.add_argument("--output", default=None)
    args = parser.parse_args()
    if not args.database_url:
        parser.error("DATABASE_URL required (isolated eval database)")
    report = asyncio.run(run(args.database_url))
    text = json.dumps(report, indent=2)
    if args.output:
        Path(args.output).write_text(text)
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
