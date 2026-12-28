"""Idempotent catalog seed/import from the frontend catalog export.

Stable keys: category/collection/product slug, variant SKU (= frontend variant
id), tag (kind, slug), coupon code, role name. Running twice creates no
duplicates. Inventory is INSERT-ONLY: existing stock is never overwritten.
Product descriptive fields are updated to match the frontend source of truth.
"""
import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m

SEED_FILE = Path(__file__).resolve().parent.parent / "seed" / "catalog.json"
COUPONS = [("VELUNE10", 10), ("ATELIER15", 15)]  # lib/cart.ts DISCOUNT_CODES
ROLES = ["customer", "admin"]


def slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def to_minor(amount: float) -> int:
    return int(round(amount * 100))


@dataclass
class SeedReport:
    imported: dict = field(default_factory=dict)
    skipped: int = 0
    invalid: list = field(default_factory=list)

    def bump(self, key: str, n: int = 1) -> None:
        self.imported[key] = self.imported.get(key, 0) + n


async def _get_or_create(session: AsyncSession, model, defaults: dict, **keys):
    row = (await session.execute(select(model).filter_by(**keys))).scalar_one_or_none()
    if row is None:
        row = model(**keys, **defaults)
        session.add(row)
        await session.flush()
        return row, True
    return row, False


async def seed_catalog(session: AsyncSession, data: dict | None = None) -> SeedReport:
    if data is None:
        data = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    report = SeedReport()
    currency = data.get("currency", "USD")

    for role in ROLES:
        _, created = await _get_or_create(session, m.Role, {}, name=role)
        report.bump("roles_created" if created else "roles_existing")
    for code, percent in COUPONS:
        _, created = await _get_or_create(session, m.Coupon, {"percent_off": percent}, code=code)
        report.bump("coupons_created" if created else "coupons_existing")

    collections: dict[str, m.Collection] = {}
    for i, c in enumerate(data.get("collections", [])):
        image = c.get("image") or {}
        presentation = {k: image[k] for k in ("crop", "filter", "exactColour", "position") if k in image}
        row, created = await _get_or_create(
            session, m.Collection,
            {"name": c["name"], "tagline": c.get("tagline"), "image_src": image.get("src"),
             "image_alt": image.get("alt"), "image_presentation": presentation or None, "sort_order": i},
            slug=c["slug"],
        )
        collections[c["name"]] = row
        report.bump("collections_created" if created else "collections_existing")

    categories: dict[str, m.Category] = {}
    tags: dict[str, m.Tag] = {}

    for p in data.get("products", []):
        try:
            slug = p["slug"]
            if p["category"] not in categories:
                row, created = await _get_or_create(
                    session, m.Category, {"name": p["category"]}, slug=slugify(p["category"]))
                categories[p["category"]] = row
                report.bump("categories_created" if created else "categories_existing")

            created_at = None
            if p.get("createdAt"):
                created_at = datetime.fromisoformat(p["createdAt"].replace("Z", "+00:00"))
                if created_at.tzinfo is None:
                    created_at = created_at.replace(tzinfo=timezone.utc)

            values = dict(
                name=p["name"], description=p.get("description", ""),
                category_id=categories[p["category"]].id, gender=p["gender"],
                fabric=p.get("fabric"), price_minor=to_minor(p["price"]),
                compare_at_price_minor=to_minor(p["compareAtPrice"]) if p.get("compareAtPrice") else None,
                currency=currency, status="published",
                is_new=bool(p.get("isNew")), is_trending=bool(p.get("isTrending")),
                rating_avg=p.get("rating", 0), review_count=p.get("reviewCount", 0),
                source_created_at=created_at,
            )
            product, created = await _get_or_create(session, m.Product, values, slug=slug)
            if not created:  # descriptive fields follow the frontend source
                for key, value in values.items():
                    setattr(product, key, value)
            report.bump("products_created" if created else "products_updated")

            collection = collections.get(p.get("collection", ""))
            if collection is not None:
                await session.execute(
                    pg_insert(m.CollectionProduct)
                    .values(collection_id=collection.id, product_id=product.id, position=0)
                    .on_conflict_do_nothing()
                )

            for occasion in p.get("occasion", []):
                if occasion not in tags:
                    row, _ = await _get_or_create(
                        session, m.Tag, {"name": occasion}, kind="occasion", slug=slugify(occasion))
                    tags[occasion] = row
                await session.execute(
                    pg_insert(m.ProductTag)
                    .values(product_id=product.id, tag_id=tags[occasion].id)
                    .on_conflict_do_nothing()
                )

            for position, image in enumerate(p.get("images", [])):
                presentation = {k: image[k] for k in ("crop", "filter", "exactColour", "position") if k in image}
                existing = (await session.execute(
                    select(m.ProductImage).filter_by(product_id=product.id, position=position)
                )).scalar_one_or_none()
                if existing is None:
                    session.add(m.ProductImage(
                        product_id=product.id, src=image["src"], alt=image.get("alt", ""),
                        position=position, presentation=presentation or None))
                    report.bump("images_created")
                else:
                    existing.src, existing.alt = image["src"], image.get("alt", "")
                    existing.presentation = presentation or None
                    report.bump("images_existing")

            for v in p.get("variants", []):
                variant, v_created = await _get_or_create(
                    session, m.ProductVariant,
                    {"product_id": product.id, "size": v["size"], "color": v["color"],
                     "color_hex": v.get("colorHex")},
                    sku=v["id"],
                )
                report.bump("variants_created" if v_created else "variants_existing")
                # Inventory insert-only: never overwrite stock changes.
                result = await session.execute(
                    pg_insert(m.Inventory)
                    .values(variant_id=variant.id, stock_on_hand=int(v.get("stock", 0)), stock_reserved=0)
                    .on_conflict_do_nothing(index_elements=["variant_id"])
                )
                report.bump("inventory_created" if result.rowcount else "inventory_preserved")
            await session.flush()
        except Exception as exc:  # report invalid record, keep importing the rest
            await session.rollback()
            report.invalid.append({"slug": p.get("slug"), "error": str(exc)[:300]})
            report.skipped += 1
    await session.commit()
    return report
