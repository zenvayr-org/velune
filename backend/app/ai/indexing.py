"""Catalog embedding indexer (Phase 5.2).

Builds one MiniLM text embedding per published product and one SigLIP 2
image embedding per product image, stored in separate dimension-locked
pgvector columns (text_embedding vector(384), image_embedding
vector(768) — never compared across spaces).

Safety properties:
- Fingerprint (sha256 of the exact source text / image bytes) + model
  revision + preprocessing version decide skip vs regenerate; repeat
  runs create no duplicates (unique source+revision index).
- Exactly one model revision per kind is is_active; rows from other
  revisions, removed products/images, or archived products are marked
  stale/inactive, never deleted silently.
- Images are fetched only from explicitly configured trusted hosts
  (AI_IMAGE_HOSTS, default res.cloudinary.com), https only, with byte,
  time and decoded-pixel bounds. Identical image URLs are fetched and
  encoded once per run and reused across rows sharing that URL.
- Runs outside web requests in small batches, committing per batch so
  ordinary catalog reads stay available throughout.
- Live price/stock are NOT embedded; they stay SQL filters (5.3).
"""
from __future__ import annotations

import hashlib
import io
import os
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx
from PIL import Image
from sqlalchemy import select, update
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m
from app.ai.inference import InferenceEngine, get_engine, load_manifest

MAX_IMAGE_BYTES = int(os.environ.get("AI_IMAGE_MAX_BYTES", 5 * 1024 * 1024))
MAX_IMAGE_PIXELS = int(os.environ.get("AI_IMAGE_MAX_PIXELS", 16_000_000))
FETCH_TIMEOUT_S = float(os.environ.get("AI_IMAGE_FETCH_TIMEOUT", "10"))


def _client_kwargs() -> dict:
    # Explicit proxy only (some sandboxes require an egress proxy and ship a
    # NO_PROXY value httpx cannot parse); trust_env=False keeps it explicit.
    proxy = os.environ.get("AI_IMAGE_PROXY") or os.environ.get("HTTPS_PROXY") \
        or os.environ.get("https_proxy")
    return {"timeout": FETCH_TIMEOUT_S, "follow_redirects": False,
            "trust_env": False, **({"proxy": proxy} if proxy else {})}


def trusted_hosts() -> set[str]:
    raw = os.environ.get("AI_IMAGE_HOSTS", "res.cloudinary.com")
    return {h.strip().lower() for h in raw.split(",") if h.strip()}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def searchable_description(product: m.Product, category_name: str,
                           collection_names: list[str], tag_names: list[str],
                           colors: list[str], sizes: list[str]) -> str:
    """Approved fields only: title, category, material, color, fit/style
    tags, occasion, collection, gender, description. No price/stock."""
    parts = [product.name, f"{product.gender} {category_name}".strip()]
    if product.fabric:
        parts.append(product.fabric)
    if colors:
        parts.append("colors: " + ", ".join(colors))
    if sizes:
        parts.append("sizes: " + ", ".join(sizes))
    if collection_names:
        parts.append(", ".join(collection_names))
    if tag_names:
        parts.append(", ".join(tag_names))
    if product.description:
        parts.append(product.description)
    return ". ".join(p.strip().rstrip(".") for p in parts if p and p.strip()) + "."


def fingerprint(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


async def fetch_image(url: str, client: httpx.AsyncClient | None = None) -> bytes:
    """Bounded fetch from a trusted https host; raises ValueError otherwise."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in trusted_hosts():
        raise ValueError(f"untrusted image host: {parsed.hostname!r}")
    own = client is None
    client = client or httpx.AsyncClient(**_client_kwargs())
    try:
        async with client.stream("GET", url) as resp:
            if resp.status_code != 200:
                raise ValueError(f"image fetch HTTP {resp.status_code}")
            ctype = resp.headers.get("content-type", "")
            if not ctype.startswith("image/"):
                raise ValueError(f"unexpected content-type {ctype!r}")
            chunks, total = [], 0
            async for chunk in resp.aiter_bytes(65536):
                total += len(chunk)
                if total > MAX_IMAGE_BYTES:
                    raise ValueError(f"image exceeds {MAX_IMAGE_BYTES} bytes")
                chunks.append(chunk)
        data = b"".join(chunks)
    finally:
        if own:
            await client.aclose()
    with Image.open(io.BytesIO(data)) as img:  # decoded-pixel bound + validity
        if img.width * img.height > MAX_IMAGE_PIXELS:
            raise ValueError(f"image exceeds {MAX_IMAGE_PIXELS} pixels")
        img.verify()
    return data


@dataclass
class IndexReport:
    products: int = 0
    text_ready: int = 0
    image_ready: int = 0
    encoded_text: int = 0
    encoded_images: int = 0  # distinct URLs actually encoded
    skipped_unchanged: int = 0
    failed: int = 0
    missing_images: int = 0
    staled: int = 0
    failures: list[str] = field(default_factory=list)
    elapsed_s: float = 0.0
    dry_run: bool = False

    def summary(self) -> str:
        return (
            f"products={self.products} text_ready={self.text_ready} "
            f"image_ready={self.image_ready} encoded_text={self.encoded_text} "
            f"encoded_distinct_images={self.encoded_images} "
            f"skipped_unchanged={self.skipped_unchanged} failed={self.failed} "
            f"missing_images={self.missing_images} staled={self.staled} "
            f"elapsed_s={self.elapsed_s:.1f} dry_run={self.dry_run}")


async def _catalog(session: AsyncSession, limit: int | None,
                   product_ids: list[uuid.UUID] | None = None):
    stmt = (select(m.Product).where(m.Product.status == "published")
            .options(selectinload(m.Product.variants),
                     selectinload(m.Product.images))
            .order_by(m.Product.slug))
    if product_ids:
        stmt = stmt.where(m.Product.id.in_(product_ids))
    if limit:
        stmt = stmt.limit(limit)
    products = list((await session.execute(stmt)).scalars().all())
    cats = {c.id: c.name for c in (await session.execute(select(m.Category))).scalars()}
    colls: dict[uuid.UUID, list[str]] = {}
    for pid, name in (await session.execute(
            select(m.CollectionProduct.product_id, m.Collection.name)
            .join(m.Collection, m.Collection.id == m.CollectionProduct.collection_id))).all():
        colls.setdefault(pid, []).append(name)
    tags: dict[uuid.UUID, list[str]] = {}
    for pid, name in (await session.execute(
            select(m.ProductTag.product_id, m.Tag.name)
            .join(m.Tag, m.Tag.id == m.ProductTag.tag_id))).all():
        tags.setdefault(pid, []).append(name)
    return products, cats, colls, tags


def _color_variant(product: m.Product, image: m.ProductImage) -> uuid.UUID | None:
    """Link an image to a variant when its colour is determinable from the
    presentation hints or alt text; otherwise leave unlinked (honest)."""
    pres = image.presentation or {}
    hints = [str(pres.get("exactColour") or ""), str(pres.get("colour") or ""),
             str(pres.get("color") or ""), image.alt or ""]
    colors = {v.color.lower(): v for v in product.variants}
    for hint in hints:
        for color, variant in colors.items():
            if color and color in hint.lower():
                return variant.id
    return None


async def mark_embeddings_pending(session: AsyncSession, product_id: uuid.UUID,
                                  kinds: tuple[str, ...] = ("text", "image")) -> None:
    """Product edits: existing rows become pending/inactive (old vector kept
    for audit, excluded from search) until the indexer regenerates them."""
    await session.execute(
        update(m.ProductEmbedding)
        .where(m.ProductEmbedding.product_id == product_id,
               m.ProductEmbedding.kind.in_(kinds),
               m.ProductEmbedding.status != "stale")
        .values(status="pending", is_active=False))


async def stale_embeddings(session: AsyncSession, product_id: uuid.UUID,
                           image_id: uuid.UUID | None = None) -> None:
    stmt = (update(m.ProductEmbedding)
            .where(m.ProductEmbedding.product_id == product_id)
            .values(status="stale", is_active=False))
    if image_id is not None:
        stmt = stmt.where(m.ProductEmbedding.product_image_id == image_id)
    await session.execute(stmt)


async def index_catalog(session: AsyncSession, *, limit: int | None = None,
                        product_ids: list[uuid.UUID] | None = None,
                        dry_run: bool = False, resume: bool = False,
                        retry_failed: bool = False, batch_size: int = 8,
                        kinds: tuple[str, ...] = ("text", "image"),
                        engine: InferenceEngine | None = None,
                        fetch=fetch_image) -> IndexReport:
    """Index published products. resume/retry_failed restrict work to rows
    that are not already ready+active with a matching fingerprint."""
    started = time.monotonic()
    report = IndexReport(dry_run=dry_run)
    manifest = load_manifest()
    preproc = manifest.get("preprocessing_version", "")
    specs = {k: manifest["models"][k] for k in kinds}
    engine = engine or get_engine()
    products, cats, colls, tags = await _catalog(session, limit, product_ids)
    report.products = len(products)
    catalog_ids = {p.id for p in products}

    existing = {}
    if catalog_ids:
        rows = (await session.execute(select(m.ProductEmbedding).where(
            m.ProductEmbedding.product_id.in_(catalog_ids)))).scalars().all()
        for r in rows:
            existing[(r.kind, r.product_id, r.product_image_id,
                      r.model_id, r.model_version)] = r

    # Plan work items: (kind, product, image|None, source_text|None)
    items = []
    for p in products:
        colors = sorted({v.color for v in p.variants if v.is_active})
        sizes = sorted({v.size for v in p.variants if v.is_active})
        if "text" in kinds:
            text = searchable_description(p, cats.get(p.category_id, ""),
                                          colls.get(p.id, []), tags.get(p.id, []),
                                          colors, sizes)
            items.append(("text", p, None, text))
        if "image" in kinds:
            if not p.images:
                report.missing_images += 1
                report.failures.append(f"{p.slug}: no product images")
            for img in p.images:
                items.append(("image", p, img, None))

    url_cache: dict[str, tuple[str, tuple[float, ...]]] = {}  # url -> (fp, vector)
    seen_keys: set = set()
    pending_in_batch = 0

    async with httpx.AsyncClient(**_client_kwargs()) as client:
        for kind, product, image, text in items:
            spec = specs[kind]
            key = (kind, product.id, image.id if image else None,
                   spec["model_id"], spec["revision"])
            seen_keys.add(key)
            row = existing.get(key)
            try:
                if kind == "text":
                    fp = fingerprint(text.encode("utf-8"))
                    if (row and row.status == "ready" and row.is_active
                            and row.source_fingerprint == fp
                            and row.preprocessing_version == preproc):
                        report.skipped_unchanged += 1
                        report.text_ready += 1
                        continue
                    if retry_failed and row and row.status not in ("failed", "pending"):
                        report.skipped_unchanged += 1
                        continue
                    if dry_run:
                        report.encoded_text += 1
                        continue
                    result = engine.embed_text(text)
                    report.encoded_text += 1
                    vector, dim = result.vector, result.dimension
                else:
                    if image.src in url_cache:
                        fp, vector = url_cache[image.src]
                        dim = specs["image"]["dimension"]
                        if (row and row.status == "ready" and row.is_active
                                and row.source_fingerprint == fp
                                and row.preprocessing_version == preproc):
                            report.skipped_unchanged += 1
                            report.image_ready += 1
                            continue
                    else:
                        data = await fetch(image.src, client)
                        fp = fingerprint(data)
                        if (row and row.status == "ready" and row.is_active
                                and row.source_fingerprint == fp
                                and row.preprocessing_version == preproc):
                            url_cache[image.src] = (fp, tuple(row.image_embedding))
                            report.skipped_unchanged += 1
                            report.image_ready += 1
                            continue
                        if dry_run:
                            url_cache[image.src] = (fp, ())
                            report.encoded_images += 1
                            continue
                        result = engine.embed_image(data)
                        vector, dim = result.vector, result.dimension
                        url_cache[image.src] = (fp, vector)
                        report.encoded_images += 1
                    if retry_failed and row and row.status not in ("failed", "pending"):
                        report.skipped_unchanged += 1
                        continue
                    if dry_run:
                        continue
                if row is None:
                    row = m.ProductEmbedding(
                        product_id=product.id,
                        product_image_id=image.id if image else None,
                        kind=kind, model_id=spec["model_id"],
                        model_version=spec["revision"], source_fingerprint=fp)
                    session.add(row)
                    existing[key] = row
                row.variant_id = _color_variant(product, image) if image else None
                row.preprocessing_version = preproc
                row.source_fingerprint = fp
                row.searchable_text = text if kind == "text" else None
                row.dimension = dim
                if kind == "text":
                    row.text_embedding, row.image_embedding = list(vector), None
                    report.text_ready += 1
                else:
                    row.image_embedding, row.text_embedding = list(vector), None
                    report.image_ready += 1
                row.status, row.is_active, row.error = "ready", True, None
                row.indexed_at = _now()
                pending_in_batch += 1
                if pending_in_batch >= batch_size and not dry_run:
                    await session.commit()
                    pending_in_batch = 0
            except Exception as exc:  # per-item failure; keep indexing others
                report.failed += 1
                label = f"{product.slug}/{image.id if image else 'text'}: {exc}"
                report.failures.append(label)
                if "no product images" not in str(exc) and kind == "image":
                    report.missing_images += 1
                if not dry_run:
                    if row is None:
                        row = m.ProductEmbedding(
                            product_id=product.id,
                            product_image_id=image.id if image else None,
                            kind=kind, model_id=spec["model_id"],
                            model_version=spec["revision"],
                            source_fingerprint="failed")
                        session.add(row)
                        existing[key] = row
                    row.status, row.is_active = "failed", False
                    row.error = str(exc)[:500]
                    row.preprocessing_version = preproc
                    pending_in_batch += 1
                    if pending_in_batch >= batch_size:
                        await session.commit()
                        pending_in_batch = 0

    # Stale: other revisions (single active version per space), removed
    # images/products, archived products — only within a full run scope.
    if not dry_run:
        stale_stmt = (update(m.ProductEmbedding)
                      .where(m.ProductEmbedding.status != "stale")
                      .values(status="stale", is_active=False))
        conditions = []
        for kind in kinds:
            spec = specs[kind]
            conditions.append(
                (m.ProductEmbedding.kind == kind)
                & ((m.ProductEmbedding.model_id != spec["model_id"])
                   | (m.ProductEmbedding.model_version != spec["revision"])))
        from sqlalchemy import or_
        result = await session.execute(stale_stmt.where(or_(*conditions)))
        report.staled += result.rowcount or 0
        if limit is None and not product_ids:  # full run only
            live_images = {img.id for p in products for img in p.images}
            rows = (await session.execute(select(m.ProductEmbedding).where(
                m.ProductEmbedding.status != "stale",
                m.ProductEmbedding.kind.in_(kinds)))).scalars().all()
            for r in rows:
                if r.product_id not in catalog_ids or (
                        r.kind == "image" and r.product_image_id not in live_images):
                    r.status, r.is_active = "stale", False
                    report.staled += 1
        await session.commit()
    report.elapsed_s = time.monotonic() - started
    return report
