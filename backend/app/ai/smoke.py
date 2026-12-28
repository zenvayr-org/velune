"""Phase 5.1 real-model smoke test (not a stub).

Usage (from backend/):  python -m app.ai.smoke
Encodes two real catalog images (fetched from their catalog Cloudinary URLs
into memory, never saved/committed) and two catalog descriptions, twice
each. Prints signatures, dimensions, latency, process RSS and cosine
similarities (repeat vs different). Exits non-zero if models are missing.
"""
from __future__ import annotations

import json
import os
import resource
import sys
from pathlib import Path

from app.ai.inference import BACKEND_DIR, ModelUnavailableError, get_engine


def rss_mb() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024  # KiB->MiB


def cosine(a, b) -> float:
    return float(sum(x * y for x, y in zip(a, b)))  # both L2-normalized


def main() -> int:
    engine = get_engine()
    for status in engine.statuses():
        print(f"status {status.kind}: available={status.available} "
              f"model={status.model_id}@{status.model_version[:12]} "
              f"dim={status.dimension} license={status.license} ({status.detail})")
    catalog = json.loads((BACKEND_DIR / "seed" / "catalog.json").read_text())
    products = catalog["products"]
    picks = [products[0], next(p for p in products
                                if p["category"] != products[0]["category"])]
    print(f"catalog picks: {[p['slug'] for p in picks]}")
    print(f"rss before load: {rss_mb():.1f} MiB (peak)")
    try:
        for kind in ("image", "text"):
            print(f"{kind} io: {json.dumps(engine.io_signature(kind))}")
        image_vecs, text_vecs = [], []
        for p in picks:
            url = p["images"][0]["src"]
            import httpx  # urllib truncates via some dev proxies; httpx does not

            data = b""
            for attempt in range(3):
                try:
                    with httpx.Client(timeout=60, follow_redirects=True, trust_env=False, proxy=os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")) as client:
                        resp = client.get(url, headers={"User-Agent": "velune-phase5"})
                    resp.raise_for_status()
                    data = resp.content
                    break
                except Exception:
                    if attempt == 2:
                        raise
            r1 = engine.embed_image(data)
            r2 = engine.embed_image(data)
            print(f"image {p['slug']}: bytes={len(data)} dim={r1.dimension} "
                  f"latency_ms={r1.latency_ms:.1f}/{r2.latency_ms:.1f} "
                  f"repeat_cosine={cosine(r1.vector, r2.vector):.6f} "
                  f"norm={sum(x*x for x in r1.vector) ** 0.5:.6f}")
            image_vecs.append(r1.vector)
            desc = f"{p['name']}. {p['description']} {p['fabric']}."
            t1 = engine.embed_text(desc)
            t2 = engine.embed_text(desc)
            print(f"text  {p['slug']}: dim={t1.dimension} "
                  f"latency_ms={t1.latency_ms:.1f}/{t2.latency_ms:.1f} "
                  f"repeat_cosine={cosine(t1.vector, t2.vector):.6f}")
            text_vecs.append(t1.vector)
    except ModelUnavailableError as exc:
        print(f"UNAVAILABLE: {exc}")
        return 2
    print(f"image different-item cosine: {cosine(image_vecs[0], image_vecs[1]):.6f}")
    print(f"text  different-item cosine: {cosine(text_vecs[0], text_vecs[1]):.6f}")
    print(f"rss after inference: {rss_mb():.1f} MiB (peak)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
