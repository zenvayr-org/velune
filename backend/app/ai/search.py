"""Phase 5.3 visual / semantic / similar search over exact pgvector cosine.

Rules (docs/phase-5.md): filters apply to eligible variants BEFORE ranking;
multiple images of one product dedupe to its best eligible match; stable
tie-break (distance, slug, embedding id); raw similarity is never returned
as a probability. Uploads are validated, re-encoded (metadata stripped),
processed in memory only and never sent to Gemini or persisted.
"""
from __future__ import annotations

import io
import os
import uuid

from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app import models as m
from app import services as svc
from app.errors import ApiError

MAX_IMAGE_BYTES = 5 * 1024 * 1024          # 5 MiB at the FastAPI layer
MAX_IMAGE_PIXELS = 16_000_000               # 16 MP decoded (default)


def _max_pixels() -> int:
    # 1-GiB host: deploy sets AI_VISUAL_MAX_PIXELS=4000000; a 16 MP decode
    # spiked API RSS to 515 MiB (measured 2026-12-29). Browser already
    # resizes to <=1024px, so 4 MP loses nothing for real shoppers.
    try:
        return max(1_000_000, int(os.environ.get(
            "AI_VISUAL_MAX_PIXELS", MAX_IMAGE_PIXELS)))
    except ValueError:
        return MAX_IMAGE_PIXELS
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


def validate_and_reencode(data: bytes) -> bytes:
    """Decode-check JPEG/PNG/WebP, enforce byte/pixel limits, re-encode to
    JPEG (strips EXIF/metadata, bounds size). In-memory only."""
    if not data:
        raise ApiError(422, "invalid_image", "The uploaded image is empty.")
    if len(data) > MAX_IMAGE_BYTES:
        raise ApiError(413, "image_too_large",
                       f"Image exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MiB limit. "
                       "Resize it and try again.")
    from PIL import Image, ImageOps

    try:
        with Image.open(io.BytesIO(data)) as img:
            fmt = img.format
            if fmt not in ALLOWED_FORMATS:
                raise ApiError(422, "invalid_image",
                               "Only JPEG, PNG or WebP images are supported.")
            width, height = img.size
            if width * height > _max_pixels():
                raise ApiError(413, "image_too_large",
                               f"Image exceeds the {_max_pixels() // 1_000_000} "
                               "megapixel limit. Resize it and try again.")
            img.draft("RGB", (1024, 1024))  # JPEG: decode scaled, less RAM
            img.load()
            rgb = ImageOps.exif_transpose(img).convert("RGB")
    except ApiError:
        raise
    except Exception:
        raise ApiError(422, "invalid_image",
                       "That file could not be read as an image. "
                       "Upload a JPEG, PNG or WebP photo.")
    rgb.thumbnail((1024, 1024))
    out = io.BytesIO()
    rgb.save(out, format="JPEG", quality=88)  # no EXIF/metadata carried over
    return out.getvalue()


def _eligible_variant_exists(f: dict):
    """EXISTS an active variant satisfying size/color/price/inventory filters."""
    price = func.coalesce(m.ProductVariant.price_minor, m.Product.price_minor)
    conds = [
        m.ProductVariant.product_id == m.Product.id,
        m.ProductVariant.is_active.is_(True),
    ]
    if f.get("size"):
        conds.append(func.lower(m.ProductVariant.size) == f["size"].lower())
    if f.get("color"):
        conds.append(func.lower(m.ProductVariant.color) == f["color"].lower())
    if f.get("min_price_minor") is not None:
        conds.append(price >= f["min_price_minor"])
    if f.get("max_price_minor") is not None:
        conds.append(price <= f["max_price_minor"])
    q = select(m.ProductVariant.id).where(*conds)
    if f.get("in_stock", True):
        q = q.join(m.Inventory,
                   m.Inventory.variant_id == m.ProductVariant.id).where(
            m.Inventory.stock_on_hand - m.Inventory.stock_reserved > 0)
    return exists(q)


async def _matching_variant(session: AsyncSession, product: m.Product,
                            f: dict, preferred_id: uuid.UUID | None):
    price = func.coalesce(m.ProductVariant.price_minor, product.price_minor)
    conds = [m.ProductVariant.product_id == product.id,
             m.ProductVariant.is_active.is_(True)]
    if f.get("size"):
        conds.append(func.lower(m.ProductVariant.size) == f["size"].lower())
    if f.get("color"):
        conds.append(func.lower(m.ProductVariant.color) == f["color"].lower())
    if f.get("min_price_minor") is not None:
        conds.append(price >= f["min_price_minor"])
    if f.get("max_price_minor") is not None:
        conds.append(price <= f["max_price_minor"])
    q = (select(m.ProductVariant)
         .options(selectinload(m.ProductVariant.inventory))
         .where(*conds))
    if f.get("in_stock", True):
        q = q.join(m.Inventory,
                   m.Inventory.variant_id == m.ProductVariant.id).where(
            m.Inventory.stock_on_hand - m.Inventory.stock_reserved > 0)
    variants = (await session.execute(
        q.order_by(m.ProductVariant.color, m.ProductVariant.size,
                   m.ProductVariant.sku))).scalars().all()
    if not variants:
        return None
    for v in variants:
        if preferred_id and v.id == preferred_id:
            return v
    return variants[0]


async def _rank(session: AsyncSession, kind: str, vector, f: dict,
                limit: int, exclude_product_id: uuid.UUID | None = None):
    column = (m.ProductEmbedding.image_embedding if kind == "image"
              else m.ProductEmbedding.text_embedding)
    # Vector bind processor renders the pgvector literal; exact cosine (<=>)
    distance = column.op("<=>")([float(v) for v in vector])
    conds = [
        m.ProductEmbedding.kind == kind,
        m.ProductEmbedding.status == "ready",
        m.ProductEmbedding.is_active.is_(True),
        m.Product.status == "published",
        m.Product.currency == f.get("currency", "USD"),
        _eligible_variant_exists(f),
    ]
    if exclude_product_id is not None:
        conds.append(m.Product.id != exclude_product_id)
    rows = (await session.execute(
        select(m.ProductEmbedding, m.Product, distance.label("distance"))
        .join(m.Product, m.Product.id == m.ProductEmbedding.product_id)
        .options(selectinload(m.Product.images),
                 selectinload(m.Product.variants)
                 .selectinload(m.ProductVariant.inventory))
        .where(*conds)
        .order_by(distance, m.Product.slug, m.ProductEmbedding.id)
    )).all()

    results, seen = [], set()
    for embedding, product, _dist in rows:
        if product.id in seen:      # dedupe: first row = best eligible image
            continue
        seen.add(product.id)
        variant = await _matching_variant(session, product, f,
                                          embedding.variant_id)
        if variant is None:
            continue
        thumb = None
        if embedding.product_image_id:
            thumb = next((i for i in product.images
                          if i.id == embedding.product_image_id), None)
        if thumb is None and product.images:
            thumb = sorted(product.images, key=lambda i: i.position)[0]
        results.append({
            "rank": len(results) + 1,
            "product": await svc.product_out(session, product),
            "link": f"/products/{product.slug}",
            "matching_variant_sku": variant.sku,
            "thumbnail": ({"src": thumb.src, "alt": thumb.alt}
                          if thumb else None),
        })
        if len(results) >= limit:
            break
    return results


async def semantic_search(session, vector, filters: dict, limit: int):
    return await _rank(session, "text", vector, filters, limit)


async def visual_search(session, vector, filters: dict, limit: int):
    return await _rank(session, "image", vector, filters, limit)


async def similar_products(session, product_id_or_slug: str,
                           filters: dict, limit: int):
    cond = m.Product.slug == product_id_or_slug
    try:
        cond = m.Product.id == uuid.UUID(product_id_or_slug)
    except (ValueError, AttributeError):
        pass
    source = (await session.execute(
        select(m.Product).where(cond))).scalar_one_or_none()
    if source is None or source.status != "published":
        raise ApiError(404, "not_found", "Product not found.")
    embedding = (await session.execute(
        select(m.ProductEmbedding).where(
            m.ProductEmbedding.product_id == source.id,
            m.ProductEmbedding.kind == "text",
            m.ProductEmbedding.status == "ready",
            m.ProductEmbedding.is_active.is_(True)))).scalar_one_or_none()
    if embedding is None or embedding.text_embedding is None:
        raise ApiError(503, "ai_index_unavailable",
                       "Similar items are not indexed for this product yet. "
                       "Browse the catalog instead.")
    return await _rank(session, "text", embedding.text_embedding, filters,
                       limit, exclude_product_id=source.id)
