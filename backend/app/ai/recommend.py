"""Phase 5.4 colours store, Complete the Look, personalized ranking.

Separate use cases:
- similar (5.3 endpoint): neighbours, may be another blazer.
- complete-the-look: complementary categories only (blazer -> trousers,
  footwear, bag), one best piece per category first, gender-compatible.
- personalized: authenticated principal's own history only (never an
  arbitrary user id), tracking preference respected, guest history keyed
  by hashed guest session and isolated; cold-start = varied curated feed.

Hybrid weights (configurable, initial hypotheses): visual 30, history 30,
semantic 20, colour 10, popularity 10. Each signal is min-max normalized
across the candidate set; missing signals' weight redistributes
proportionally over present signals. Only published products with an
active in-stock variant are eligible, recomputed live on every request
so visibility/stock changes invalidate immediately (saved_recommendations
rows for ineligible products are deleted on refresh).
"""
from __future__ import annotations

import hashlib
import math
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app import models as m
from app import services as svc
from app.ai.colors import EXTRACTION_VERSION, palette_harmony
from app.errors import ApiError

MODEL_ID = "hybrid-v1"
EVENT_WEIGHTS = {"view": 1.0, "wishlist": 3.0, "bag": 4.0,
                 "saved_outfit": 3.0, "purchase": 5.0, "search_click": 1.5}
COMPLEMENTARY = {
    "tailoring": ["trousers", "footwear", "accessories"],
    "suits": ["footwear", "accessories", "tailoring"],
    "outerwear": ["trousers", "footwear", "accessories"],
    "knitwear": ["trousers", "footwear", "accessories"],
    "editorial": ["trousers", "footwear", "accessories"],
    "trousers": ["tailoring", "footwear", "accessories"],
    "footwear": ["tailoring", "trousers", "accessories"],
    "accessories": ["tailoring", "trousers", "footwear"],
}
DEFAULT_COMPLEMENTARY = ["trousers", "footwear", "accessories", "tailoring"]


# ------------------------------------------------------------------ colours
def _color_out(row: m.ProductColor) -> dict:
    return {"hex": row.hex.lower(), "name": row.name,
            "proportion": float(row.proportion), "source": row.source,
            "extraction_version": row.extraction_version}


async def palettes_for(session: AsyncSession,
                       product_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[dict]]:
    """Effective palette per product: override > swatch > extracted.
    Falls back to approved variant swatches when no rows are stored."""
    if not product_ids:
        return {}
    rows = (await session.execute(select(m.ProductColor).where(
        m.ProductColor.product_id.in_(product_ids))
        .order_by(m.ProductColor.rank))).scalars().all()
    by_product: dict[uuid.UUID, dict[str, list[dict]]] = defaultdict(
        lambda: defaultdict(list))
    for r in rows:
        by_product[r.product_id][r.source].append(_color_out(r))
    result = {}
    missing = []
    for pid in product_ids:
        sources = by_product.get(pid, {})
        for source in ("admin_override", "swatch", "extracted"):
            if sources.get(source):
                result[pid] = sources[source][:3]
                break
        else:
            missing.append(pid)
    if missing:  # approved swatches straight from variants
        variants = (await session.execute(select(m.ProductVariant).where(
            m.ProductVariant.product_id.in_(missing),
            m.ProductVariant.is_active.is_(True),
            m.ProductVariant.color_hex.is_not(None)))).scalars().all()
        counts: dict[uuid.UUID, dict[str, list]] = defaultdict(dict)
        for v in variants:
            entry = counts[v.product_id].setdefault(
                v.color_hex.lower(), [0, v.color])
            entry[0] += 1
        for pid, colors in counts.items():
            total = sum(c[0] for c in colors.values())
            ranked = sorted(colors.items(), key=lambda kv: -kv[1][0])[:3]
            result[pid] = [{"hex": hx, "name": name,
                            "proportion": round(n / total, 4),
                            "source": "swatch", "extraction_version": ""}
                           for hx, (n, name) in ranked]
    return result


async def _replace_colors(session, product_id, colors, source, version="",
                          image_id=None):
    await session.execute(delete(m.ProductColor).where(
        m.ProductColor.product_id == product_id,
        m.ProductColor.variant_id.is_(None),
        m.ProductColor.source == source))
    total = sum(c["proportion"] for c in colors) or 1.0
    for rank, c in enumerate(colors[:3]):
        session.add(m.ProductColor(
            product_id=product_id, product_image_id=image_id,
            hex=c["hex"].lower(), name=c.get("name"),
            proportion=round(c["proportion"] / total, 4), rank=rank,
            source=source, extraction_version=version))
    await session.flush()


async def store_extracted(session, product_id, colors, image_id=None):
    await _replace_colors(session, product_id, colors, "extracted",
                          EXTRACTION_VERSION, image_id)


async def set_color_override(session, product_id, colors):
    await _replace_colors(session, product_id, colors, "admin_override",
                          "manual")


async def clear_color_override(session, product_id):
    await session.execute(delete(m.ProductColor).where(
        m.ProductColor.product_id == product_id,
        m.ProductColor.source == "admin_override"))
    await session.flush()


async def sync_swatches(session, product_id) -> list[dict]:
    palette = (await palettes_for(session, [product_id])).get(product_id, [])
    swatches = [c for c in palette if c["source"] == "swatch"]
    if swatches:
        await _replace_colors(session, product_id, swatches, "swatch")
    return swatches


# ------------------------------------------------------------------ catalog
async def _eligible(session, currency="USD", exclude_ids=()):
    """Published + active in-stock variant. Live query = invalidation."""
    rows = (await session.execute(
        select(m.Product, m.Category.slug, m.Category.name)
        .join(m.Category, m.Category.id == m.Product.category_id)
        .options(selectinload(m.Product.images),
                 selectinload(m.Product.variants)
                 .selectinload(m.ProductVariant.inventory))
        .where(m.Product.status == "published",
               m.Product.currency == currency)
        .order_by(m.Product.slug))).all()
    out = []
    for product, cat_slug, cat_name in rows:
        if product.id in exclude_ids:
            continue
        available = [v for v in product.variants if v.is_active and v.inventory
                     and v.inventory.stock_on_hand - v.inventory.stock_reserved > 0]
        if available:
            out.append({"product": product, "category_slug": cat_slug,
                        "category_name": cat_name, "variants": available})
    return out


async def _embeddings(session, product_ids):
    rows = (await session.execute(select(m.ProductEmbedding).where(
        m.ProductEmbedding.product_id.in_(product_ids),
        m.ProductEmbedding.status == "ready",
        m.ProductEmbedding.is_active.is_(True)))).scalars().all()
    text, image = {}, defaultdict(list)
    for r in rows:
        if r.kind == "text" and r.text_embedding is not None:
            text[r.product_id] = [float(x) for x in r.text_embedding]
        elif r.kind == "image" and r.image_embedding is not None:
            image[r.product_id].append([float(x) for x in r.image_embedding])
    return text, image


async def _popularity(session, product_ids):
    counts = dict((await session.execute(
        select(m.OrderItem.variant_id, func.sum(m.OrderItem.quantity))
        .group_by(m.OrderItem.variant_id))).all())
    variant_product = dict((await session.execute(
        select(m.ProductVariant.id, m.ProductVariant.product_id))).all())
    per_product: dict[uuid.UUID, float] = defaultdict(float)
    for variant_id, qty in counts.items():
        pid = variant_product.get(variant_id)
        if pid in product_ids:
            per_product[pid] += float(qty or 0)
    return per_product


def _cosine(a, b):
    if not a or not b:
        return None
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


def _normalize(values: dict) -> dict:
    present = {k: v for k, v in values.items() if v is not None}
    if not present:
        return {}
    lo, hi = min(present.values()), max(present.values())
    if hi - lo < 1e-9:
        return {k: 0.5 for k in present}
    return {k: (v - lo) / (hi - lo) for k, v in present.items()}


def hybrid_rank(candidates: list[dict], weights: dict[str, float]) -> list[dict]:
    """candidates carry raw `signals` dicts; missing signals redistribute."""
    normalized = {}
    for signal in weights:
        normalized[signal] = _normalize(
            {c["product"].id: c["signals"].get(signal) for c in candidates})
    for c in candidates:
        pid = c["product"].id
        present = {s: normalized[s][pid] for s in weights
                   if pid in normalized[s] and weights[s] > 0}
        total_weight = sum(weights[s] for s in present)
        c["score"] = (sum(weights[s] * v for s, v in present.items())
                      / total_weight) if total_weight else 0.0
        c["signals_used"] = sorted(present)
    return sorted(candidates,
                  key=lambda c: (-c["score"], c["product"].slug))


async def _item(session, cand, rank, reason, palette, role=None):
    product = cand["product"]
    variant = sorted(cand["variants"],
                     key=lambda v: (v.color, v.size, v.sku))[0]
    thumb = (sorted(product.images, key=lambda i: i.position)[0]
             if product.images else None)
    return {
        "rank": rank, "product": await svc.product_out(session, product),
        "link": f"/products/{product.slug}",
        "matching_variant_sku": variant.sku,
        "thumbnail": ({"src": thumb.src, "alt": thumb.alt} if thumb else None),
        "reason": reason, "role": role,
        "colors": palette.get(product.id, []),
    }


async def _source_product(session, product_id_or_slug):
    cond = m.Product.slug == product_id_or_slug
    try:
        cond = m.Product.id == uuid.UUID(product_id_or_slug)
    except (ValueError, AttributeError):
        pass
    source = (await session.execute(select(m.Product)
              .join(m.Category, m.Category.id == m.Product.category_id)
              .options(selectinload(m.Product.images),
                       selectinload(m.Product.variants)
                       .selectinload(m.ProductVariant.inventory))
              .where(cond))).scalar_one_or_none()
    if source is None or source.status != "published":
        raise ApiError(404, "not_found", "Product not found.")
    category = await session.get(m.Category, source.category_id)
    return source, category


# ----------------------------------------------------------- complete look
async def complete_the_look(session, product_id_or_slug, weights,
                            limit=6, currency="USD"):
    source, category = await _source_product(session, product_id_or_slug)
    wanted = COMPLEMENTARY.get(category.slug, DEFAULT_COMPLEMENTARY)
    candidates = [c for c in await _eligible(session, currency, {source.id})
                  if c["category_slug"] in wanted
                  and c["category_slug"] != category.slug
                  and c["product"].gender in (source.gender, "unisex")]
    ids = [source.id] + [c["product"].id for c in candidates]
    text_emb, image_emb = await _embeddings(session, ids)
    palettes = await palettes_for(session, ids)
    popularity = await _popularity(session, set(ids))
    for c in candidates:
        pid = c["product"].id
        visual = max((_cosine(a, b) for a in image_emb.get(source.id, [])
                      for b in image_emb.get(pid, [])), default=None)
        c["signals"] = {
            "visual": visual,
            "semantic": _cosine(text_emb.get(source.id), text_emb.get(pid)),
            "color": palette_harmony(palettes.get(source.id, []),
                                     palettes.get(pid, [])),
            "popularity": (math.log1p(popularity.get(pid, 0))
                           + 0.5 * bool(c["product"].is_trending)
                           + min(c["product"].review_count, 200) / 200),
        }
    ranked = hybrid_rank(candidates, weights)
    # One best piece per complementary category first (a real outfit),
    # then fill remaining slots in rank order. Variants deduped by product.
    chosen, seen_categories = [], set()
    for c in ranked:
        if c["category_slug"] not in seen_categories:
            chosen.append(c)
            seen_categories.add(c["category_slug"])
    for c in ranked:
        if c not in chosen:
            chosen.append(c)
    items = []
    for c in chosen[:limit]:
        items.append(await _item(
            session, c, len(items) + 1,
            f"Pairs with {source.name} — colour harmony is a styling suggestion",
            palettes, role=c["category_name"]))
    return {"mode": "complete_the_look", "source_slug": source.slug,
            "total": len(items), "results": items}


# ------------------------------------------------------------- personalized
async def _history(session, user_id=None, guest_hash=None):
    """Own history only: interactions + wishlist + bag + orders + outfits."""
    weights: dict[uuid.UUID, float] = defaultdict(float)
    if user_id is not None:
        events = (await session.execute(select(m.Interaction).where(
            m.Interaction.user_id == user_id))).scalars().all()
    elif guest_hash:
        events = (await session.execute(select(m.Interaction).where(
            m.Interaction.guest_session_hash == guest_hash,
            m.Interaction.user_id.is_(None)))).scalars().all()
    else:
        events = []
    seen_events = set()
    for e in events:
        if e.product_id is None:
            continue
        key = (e.product_id, e.event_type, e.client_event_id or e.id)
        if key in seen_events:      # duplicate events never double-count
            continue
        seen_events.add(key)
        weights[e.product_id] += EVENT_WEIGHTS.get(e.event_type, 1.0)
    purchased = set()
    if user_id is not None:
        for pid in (await session.execute(select(m.WishlistItem.product_id)
                    .where(m.WishlistItem.user_id == user_id))).scalars():
            weights[pid] += EVENT_WEIGHTS["wishlist"]
        cart_rows = (await session.execute(
            select(m.ProductVariant.product_id).join(
                m.CartItem, m.CartItem.variant_id == m.ProductVariant.id)
            .join(m.Cart, m.Cart.id == m.CartItem.cart_id)
            .where(m.Cart.user_id == user_id,
                   m.Cart.status == "active"))).scalars().all()
        for pid in cart_rows:
            weights[pid] += EVENT_WEIGHTS["bag"]
        outfit_rows = (await session.execute(
            select(m.ProductVariant.product_id).join(
                m.SavedOutfitItem,
                m.SavedOutfitItem.variant_id == m.ProductVariant.id)
            .join(m.SavedOutfit,
                  m.SavedOutfit.id == m.SavedOutfitItem.outfit_id)
            .where(m.SavedOutfit.user_id == user_id))).scalars().all()
        for pid in outfit_rows:
            weights[pid] += EVENT_WEIGHTS["saved_outfit"]
        order_rows = (await session.execute(
            select(m.ProductVariant.product_id).join(
                m.OrderItem, m.OrderItem.variant_id == m.ProductVariant.id)
            .join(m.Order, m.Order.id == m.OrderItem.order_id)
            .where(m.Order.user_id == user_id,
                   m.Order.status != "cancelled"))).scalars().all()
        for pid in order_rows:
            if pid:
                weights[pid] += EVENT_WEIGHTS["purchase"]
                purchased.add(pid)
    return dict(weights), purchased


def _cold_start(candidates, limit):
    """Varied curated fallback: trending/new/rated, category round-robin."""
    def quality(c):
        p = c["product"]
        return (2 * bool(p.is_trending) + bool(p.is_new)
                + float(p.rating_avg) / 5
                + min(p.review_count, 200) / 200
                + math.log1p(c["signals"].get("popularity") or 0))
    ranked = sorted(candidates, key=lambda c: (-quality(c), c["product"].slug))
    chosen, seen = [], set()
    for c in ranked:                       # first pass: vary categories
        if c["category_slug"] not in seen:
            chosen.append(c)
            seen.add(c["category_slug"])
    for c in ranked:
        if c not in chosen:
            chosen.append(c)
    return chosen[:limit]


async def personalized(session, weights, limit=12, currency="USD",
                       user_id=None, guest_token=None):
    guest_hash = (hashlib.sha256(guest_token.encode()).hexdigest()
                  if guest_token else None)
    tracking = True
    preferences = None
    if user_id is not None:
        preferences = await session.get(m.UserPreference, user_id)
        tracking = preferences.personalization_enabled if preferences else True
    history, purchased = ({}, set())
    if tracking:
        history, purchased = await _history(session, user_id, guest_hash)
    candidates = await _eligible(session, currency, purchased)
    ids = [c["product"].id for c in candidates] + list(history)
    text_emb, image_emb = await _embeddings(session, ids)
    palettes = await palettes_for(session, ids)
    popularity = await _popularity(session, set(ids))
    history_products = {}
    if history:
        rows = (await session.execute(
            select(m.Product, m.Category.slug)
            .join(m.Category, m.Category.id == m.Product.category_id)
            .where(m.Product.id.in_(list(history))))).all()
        history_products = {p.id: (p, slug) for p, slug in rows}
    total_history = sum(history.values()) or 1.0
    pref_colours = {c.lower() for c in (preferences.colours if preferences else [])}
    for c in candidates:
        pid = c["product"].id
        visual = semantic = color = history_signal = None
        if history:
            visual = semantic = color = history_signal = 0.0
            for hid, hw in history.items():
                share = hw / total_history
                v = max((_cosine(a, b) for a in image_emb.get(hid, [])
                         for b in image_emb.get(pid, [])), default=None)
                if v is not None:
                    visual += share * v
                s = _cosine(text_emb.get(hid), text_emb.get(pid))
                if s is not None:
                    semantic += share * s
                h = palette_harmony(palettes.get(hid, []),
                                    palettes.get(pid, []))
                if h is not None:
                    color += share * h
                hp = history_products.get(hid)
                affinity = 0.0
                if hp:
                    if hp[1] == c["category_slug"]:
                        affinity += 0.5
                    if hp[0].gender == c["product"].gender:
                        affinity += 0.2
                    if hp[0].fabric and hp[0].fabric == c["product"].fabric:
                        affinity += 0.3
                history_signal += share * affinity
            if pref_colours and any(v.color.lower() in pref_colours
                                    for v in c["variants"]):
                history_signal = min(1.0, history_signal + 0.25)
        c["signals"] = {
            "visual": visual, "history": history_signal,
            "semantic": semantic, "color": color,
            "popularity": (math.log1p(popularity.get(pid, 0))
                           + 0.5 * bool(c["product"].is_trending)
                           + min(c["product"].review_count, 200) / 200),
        }
    if history:
        ranked = hybrid_rank(candidates, weights)[:limit]
        mode = "personalized"
        reason = "Based on your own views, wishlist, bag and orders"
    else:
        ranked = _cold_start(candidates, limit)
        mode = "curated"
        reason = ("Curated edit while we learn your taste" if tracking
                  else "Curated edit — personalization is off in your preferences")
    items = [await _item(session, c, i + 1, reason, palettes)
             for i, c in enumerate(ranked)]
    if user_id is not None:
        await _refresh_saved(session, user_id, ranked,
                             {c["product"].id for c in candidates}, reason)
    return {"mode": mode, "personalized": bool(history),
            "tracking_enabled": tracking, "total": len(items),
            "results": items}


async def _refresh_saved(session, user_id, ranked, eligible_ids, reason):
    """Persist current feed; delete rows invalidated by visibility/stock."""
    existing = (await session.execute(select(m.SavedRecommendation).where(
        m.SavedRecommendation.user_id == user_id,
        m.SavedRecommendation.model_id == MODEL_ID))).scalars().all()
    keep = {c["product"].id for c in ranked}
    for row in existing:
        if row.product_id not in eligible_ids or row.product_id not in keep:
            await session.delete(row)
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    for c in ranked:
        stmt = pg_insert(m.SavedRecommendation).values(
            id=uuid.uuid4(), user_id=user_id, product_id=c["product"].id,
            model_id=MODEL_ID, score=round(c.get("score", 0.0), 6),
            reason=reason, expires_at=expires)
        stmt = stmt.on_conflict_do_update(
            constraint="uq_recommendation_user_product_model",
            set_={"score": stmt.excluded.score, "reason": stmt.excluded.reason,
                  "expires_at": stmt.excluded.expires_at})
        await session.execute(stmt)
    await session.flush()
