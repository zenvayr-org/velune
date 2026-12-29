"""Public catalog endpoints. Archived/unpublished products are excluded."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m
from app import schemas as s
from app import catalog_cache
from app import services as svc
from app.deps import get_session
from app.errors import not_found, unprocessable

router = APIRouter(tags=["catalog"])

SORTS = {"featured", "price_asc", "price_desc", "rating", "newest", "name"}


def _multi(value: str | None) -> list[str]:
    """Comma-separated facet values -> lowercased, de-duplicated list."""
    if not value:
        return []
    seen: list[str] = []
    for part in value.split(","):
        part = part.strip().lower()
        if part and part not in seen:
            seen.append(part)
    return seen


async def _list_products(session, *, q=None, category=None, collection=None,
                         gender=None, fabric=None, occasion=None,
                         min_price_minor=None, max_price_minor=None, size=None,
                         color=None, in_stock=None, is_new=None, is_trending=None,
                         sort="featured", page=1, page_size=24):
    """Multi-value facets: comma-separated values are OR-ed within a facet
    (IN semantics) and AND-ed across facets. Category/collection match
    case-insensitively by slug OR name (frontend sends names like
    "Tailoring" / "The Tailoring Edit"). Size/color/in_stock must all
    hold on the SAME active variant row."""
    if sort not in SORTS:
        raise unprocessable("invalid_sort", f"sort must be one of {sorted(SORTS)}.")
    if (min_price_minor is not None and max_price_minor is not None
            and min_price_minor > max_price_minor):
        raise unprocessable("invalid_price_range",
                            "min_price_minor must be <= max_price_minor.",
                            min_price_minor=min_price_minor,
                            max_price_minor=max_price_minor)
    page, page_size = svc.paginate_params(page, page_size)
    query = select(m.Product).options(*svc.PRODUCT_LOAD).where(m.Product.status == "published")
    count_q = select(func.count()).select_from(m.Product).where(m.Product.status == "published")

    def both(cond):
        nonlocal query, count_q
        query, count_q = query.where(cond), count_q.where(cond)

    categories = _multi(category)
    if categories:
        sub = select(m.Category.id).where(or_(
            func.lower(m.Category.slug).in_(categories),
            func.lower(m.Category.name).in_(categories)))
        both(m.Product.category_id.in_(sub))
    collections = _multi(collection)
    if collections:
        sub = (select(m.CollectionProduct.product_id).join(m.Collection)
               .where(or_(func.lower(m.Collection.slug).in_(collections),
                          func.lower(m.Collection.name).in_(collections))))
        both(m.Product.id.in_(sub))
    genders = _multi(gender)
    if genders:
        both(func.lower(m.Product.gender).in_(genders))
    fabrics = _multi(fabric)
    if fabrics:
        both(func.lower(m.Product.fabric).in_(fabrics))
    if min_price_minor is not None:
        both(m.Product.price_minor >= min_price_minor)
    if max_price_minor is not None:
        both(m.Product.price_minor <= max_price_minor)
    if is_new is not None:
        both(m.Product.is_new == is_new)
    if is_trending is not None:
        both(m.Product.is_trending == is_trending)
    occasions = _multi(occasion)
    if occasions:
        sub = (select(m.ProductTag.product_id).join(m.Tag)
               .where(m.Tag.kind == "occasion",
                      or_(func.lower(m.Tag.name).in_(occasions),
                          func.lower(m.Tag.slug).in_(occasions))))
        both(m.Product.id.in_(sub))
    sizes, colors = _multi(size), _multi(color)
    if sizes or colors or in_stock:
        # One subquery over variant rows: size AND color AND stock must
        # hold on the same row (IN within each facet).
        sub = select(m.ProductVariant.product_id).where(m.ProductVariant.is_active)
        if sizes:
            sub = sub.where(func.lower(m.ProductVariant.size).in_(sizes))
        if colors:
            sub = sub.where(func.lower(m.ProductVariant.color).in_(colors))
        if in_stock:
            sub = sub.join(m.Inventory, m.Inventory.variant_id == m.ProductVariant.id).where(
                m.Inventory.stock_on_hand - m.Inventory.stock_reserved > 0)
        both(m.Product.id.in_(sub))
    if q:
        like = f"%{q.lower()}%"
        tag_sub = (select(m.ProductTag.product_id).join(m.Tag)
                   .where(func.lower(m.Tag.name).like(like)))
        cat_sub = select(m.Category.id).where(func.lower(m.Category.name).like(like))
        both(or_(func.lower(m.Product.name).like(like),
                 func.lower(m.Product.description).like(like),
                 func.lower(m.Product.slug).like(like),
                 m.Product.id.in_(tag_sub), m.Product.category_id.in_(cat_sub)))

    order = {
        "featured": (m.Product.is_trending.desc(), m.Product.rating_avg.desc()),
        "price_asc": (m.Product.price_minor.asc(),),
        "price_desc": (m.Product.price_minor.desc(),),
        "rating": (m.Product.rating_avg.desc(),),
        "newest": (m.Product.source_created_at.desc().nullslast(), m.Product.created_at.desc()),
        "name": (m.Product.name.asc(),),
    }[sort]
    total = (await session.execute(count_q)).scalar_one()
    products = (await session.execute(
        query.order_by(*order, m.Product.slug)
        .offset((page - 1) * page_size).limit(page_size))).scalars().unique().all()
    items = await svc.products_out(session, products)
    return svc.page_out(items, total, page, page_size)


@router.get("/products", response_model=s.ProductPage)
async def list_products(
    session: AsyncSession = Depends(get_session),
    q: str | None = None, category: str | None = None, collection: str | None = None,
    gender: str | None = None, fabric: str | None = None, occasion: str | None = None,
    min_price_minor: int | None = Query(default=None, ge=0),
    max_price_minor: int | None = Query(default=None, ge=0),
    size: str | None = None, color: str | None = None,
    in_stock: bool | None = None, is_new: bool | None = None,
    is_trending: bool | None = None, sort: str = "featured",
    page: int = 1, page_size: int = 24):
    key = ("products", q, category, collection, gender, fabric, occasion,
           min_price_minor, max_price_minor, size, color, in_stock, is_new,
           is_trending, sort, page, page_size)
    return await catalog_cache.cached(key, lambda: _list_products(
        session, q=q, category=category, collection=collection, gender=gender,
        fabric=fabric, occasion=occasion, min_price_minor=min_price_minor,
        max_price_minor=max_price_minor, size=size, color=color, in_stock=in_stock,
        is_new=is_new, is_trending=is_trending, sort=sort, page=page, page_size=page_size))


@router.get("/search", response_model=s.ProductPage)
async def text_search(session: AsyncSession = Depends(get_session),
                      q: str = Query(min_length=1), page: int = 1, page_size: int = 24,
                      sort: str = "featured"):
    """Plain text search. Semantic/visual AI search arrives in Phase 5."""
    return await catalog_cache.cached(
        ("search", q, sort, page, page_size),
        lambda: _list_products(session, q=q, sort=sort, page=page, page_size=page_size))


@router.get("/products/{slug}", response_model=s.ProductOut)
async def get_product(slug: str, session: AsyncSession = Depends(get_session)):
    async def load():
        return await svc.product_out(session, await svc.get_published_product(session, slug))
    return await catalog_cache.cached(("product", slug), load)


@router.get("/products/{slug}/reviews", response_model=s.ReviewPage)
async def product_reviews(slug: str, session: AsyncSession = Depends(get_session),
                          page: int = 1, page_size: int = 24):
    product = await svc.get_published_product(session, slug)
    page, page_size = svc.paginate_params(page, page_size)
    base = select(m.Review).where(m.Review.product_id == product.id,
                                  m.Review.status == "approved")
    total = (await session.execute(
        select(func.count()).select_from(base.subquery()))).scalar_one()
    reviews = (await session.execute(
        base.order_by(m.Review.created_at.desc())
        .offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return svc.page_out([{
        "id": r.id, "product_slug": slug, "author_name": r.author_name,
        "rating": r.rating, "title": r.title, "body": r.body, "status": r.status,
        "created_at": r.created_at} for r in reviews], total, page, page_size)


@router.get("/categories", response_model=list[s.CategoryOut])
async def list_categories(session: AsyncSession = Depends(get_session)):
    hit = catalog_cache.get(("categories",))
    if hit is not None:
        return hit
    rows = (await session.execute(
        select(m.Category).order_by(m.Category.sort_order, m.Category.name))).scalars().all()
    out = [{"id": c.id, "slug": c.slug, "name": c.name, "sort_order": c.sort_order}
           for c in rows]
    catalog_cache.put(("categories",), out)
    return out


@router.get("/collections", response_model=list[s.CollectionOut])
async def list_collections(session: AsyncSession = Depends(get_session)):
    hit = catalog_cache.get(("collections",))
    if hit is not None:
        return hit
    rows = (await session.execute(
        select(m.Collection, func.count(m.CollectionProduct.product_id))
        .outerjoin(m.CollectionProduct,
                   m.CollectionProduct.collection_id == m.Collection.id)
        .group_by(m.Collection.id)
        .order_by(m.Collection.sort_order, m.Collection.name))).all()
    out = [{"id": c.id, "slug": c.slug, "name": c.name, "tagline": c.tagline,
            "image_src": c.image_src, "image_alt": c.image_alt,
            "sort_order": c.sort_order, "product_count": count} for c, count in rows]
    catalog_cache.put(("collections",), out)
    return out


@router.get("/collections/{slug}", response_model=s.CollectionOut)
async def get_collection(slug: str, session: AsyncSession = Depends(get_session)):
    c = (await session.execute(
        select(m.Collection).where(m.Collection.slug == slug))).scalar_one_or_none()
    if c is None:
        raise not_found("Collection")
    return {"id": c.id, "slug": c.slug, "name": c.name, "tagline": c.tagline,
            "image_src": c.image_src, "image_alt": c.image_alt, "sort_order": c.sort_order}


@router.get("/variants", response_model=s.VariantPage)
async def list_variants(session: AsyncSession = Depends(get_session),
                        product_slug: str | None = None, size: str | None = None,
                        color: str | None = None, page: int = 1, page_size: int = 50):
    page, page_size = svc.paginate_params(page, page_size)
    query = (select(m.ProductVariant, m.Product)
             .join(m.Product, m.ProductVariant.product_id == m.Product.id)
             .where(m.Product.status == "published", m.ProductVariant.is_active))
    if product_slug:
        query = query.where(m.Product.slug == product_slug)
    if _multi(size):
        query = query.where(func.lower(m.ProductVariant.size).in_(_multi(size)))
    if _multi(color):
        query = query.where(func.lower(m.ProductVariant.color).in_(_multi(color)))
    total = (await session.execute(
        select(func.count()).select_from(query.subquery()))).scalar_one()
    rows = (await session.execute(
        query.order_by(m.ProductVariant.sku)
        .offset((page - 1) * page_size).limit(page_size))).all()
    # inventory is lazy; load explicitly
    items = []
    for variant, product in rows:
        await session.refresh(variant, ["inventory"])
        items.append(svc.variant_out(variant, product))
    return svc.page_out(items, total, page, page_size)


@router.get("/variants/{sku}/stock", response_model=s.VariantStockOut)
async def variant_stock(sku: str, session: AsyncSession = Depends(get_session)):
    variant, product = await svc.get_variant_by_sku(session, sku)
    if product.status != "published" or not variant.is_active:
        raise not_found("Variant")
    out = svc.variant_out(variant, product)
    # Price/size included so the cart can revalidate a recommendation
    # against live catalog data before adding (Phase 5.4).
    return {"sku": sku, "stock_available": out["stock_available"],
            "in_stock": out["stock_available"] > 0 and variant.is_active,
            "price_minor": out["price_minor"], "currency": out["currency"],
            "size": out["size"], "color": out["color"]}
