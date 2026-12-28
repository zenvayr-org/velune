"""Admin endpoints — admin role required on every route (401 anonymous,
403 customer). Every mutation writes an admin_audit_events row with actor.
Sensitive auth fields (password_hash, tokens) are never serialized.
"""
import uuid

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import mailer
from app import models as m
from app.ai.indexing import mark_embeddings_pending, stale_embeddings
from app import schemas as s
from app import services as svc
from app.deps import Principal, get_session, require_admin, settings_for
from app.errors import conflict, not_found, unprocessable

router = APIRouter(prefix="/admin", tags=["admin"])


async def _category_by_slug(session, slug) -> m.Category:
    c = (await session.execute(
        select(m.Category).where(m.Category.slug == slug))).scalar_one_or_none()
    if c is None:
        raise unprocessable("category_not_found", f"Category {slug} does not exist.")
    return c


async def _product(session, slug) -> m.Product:
    p = (await session.execute(
        select(m.Product).options(*svc.PRODUCT_LOAD)
        .where(m.Product.slug == slug))).scalar_one_or_none()
    if p is None:
        raise not_found("Product")
    return p


@router.get("/products")
async def admin_list_products(session: AsyncSession = Depends(get_session),
                              _: Principal = Depends(require_admin),
                              q: str | None = None, status: str | None = None,
                              page: int = 1, page_size: int = 24):
    page, page_size = svc.paginate_params(page, page_size)
    query = select(m.Product).options(*svc.PRODUCT_LOAD)
    count_q = select(func.count()).select_from(m.Product)
    if status:
        query, count_q = query.where(m.Product.status == status), count_q.where(m.Product.status == status)
    if q:
        cond = func.lower(m.Product.name).like(f"%{q.lower()}%")
        query, count_q = query.where(cond), count_q.where(cond)
    total = (await session.execute(count_q)).scalar_one()
    products = (await session.execute(
        query.order_by(m.Product.name).offset((page - 1) * page_size).limit(page_size)
    )).scalars().unique().all()
    return svc.page_out([await svc.product_out(session, p, include_inactive_variants=True) for p in products],
                        total, page, page_size)


@router.post("/products", status_code=201)
async def admin_create_product(payload: s.ProductIn,
                               session: AsyncSession = Depends(get_session),
                               admin: Principal = Depends(require_admin)):
    if payload.compare_at_price_minor is not None and \
            payload.compare_at_price_minor < payload.price_minor:
        raise unprocessable("compare_at_below_price", "compare_at must be >= price.")
    category = await _category_by_slug(session, payload.category_slug)
    product = m.Product(
        slug=payload.slug, name=payload.name, description=payload.description,
        category_id=category.id, gender=payload.gender, fabric=payload.fabric,
        price_minor=payload.price_minor,
        compare_at_price_minor=payload.compare_at_price_minor,
        currency=payload.currency, status=payload.status,
        is_new=payload.is_new, is_trending=payload.is_trending)
    session.add(product)
    try:
        await session.flush()
        for v in payload.variants:
            variant = m.ProductVariant(
                product_id=product.id, sku=v.sku, size=v.size, color=v.color,
                color_hex=v.color_hex, price_minor=v.price_minor, is_active=v.is_active)
            session.add(variant)
            await session.flush()
            session.add(m.Inventory(variant_id=variant.id, stock_on_hand=v.stock_on_hand))
        for img in payload.images:
            session.add(m.ProductImage(product_id=product.id, **img.model_dump()))
        await svc.audit(session, admin.user_id, "product.create", "product", product.slug)
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise conflict("product_conflict", "Slug or SKU already exists.")
    return await svc.product_out(session, await _product(session, payload.slug), include_inactive_variants=True)


@router.patch("/products/{slug}")
async def admin_patch_product(slug: str, payload: s.ProductPatch,
                              session: AsyncSession = Depends(get_session),
                              admin: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    data = payload.model_dump(exclude_unset=True)
    if "category_slug" in data and data["category_slug"]:
        product.category_id = (await _category_by_slug(session, data.pop("category_slug"))).id
    for key, value in data.items():
        setattr(product, key, value)
    if product.compare_at_price_minor is not None and \
            product.compare_at_price_minor < product.price_minor:
        raise unprocessable("compare_at_below_price", "compare_at must be >= price.")
    if product.status == "archived" and product.archived_at is None:
        product.archived_at = svc.now()
    # Phase 5.2: searchable-field edits mark embeddings pending for the
    # indexer; archiving stales them. Price/stock edits do not (SQL filters).
    if product.status == "archived":
        await stale_embeddings(session, product.id)
    elif {"name", "description", "fabric", "gender", "category_id"} & set(data):
        await mark_embeddings_pending(session, product.id, kinds=("text",))
    await svc.audit(session, admin.user_id, "product.update", "product", slug,
                    {"fields": sorted(data)})
    await session.flush()
    return await svc.product_out(session, await _product(session, slug), include_inactive_variants=True)


@router.delete("/products/{slug}")
async def admin_archive_product(slug: str,
                                session: AsyncSession = Depends(get_session),
                                admin: Principal = Depends(require_admin)):
    """Archive, never hard-delete: order history must survive catalog changes."""
    product = await _product(session, slug)
    product.status, product.archived_at = "archived", svc.now()
    await stale_embeddings(session, product.id)
    await svc.audit(session, admin.user_id, "product.archive", "product", slug)
    await session.flush()
    return {"slug": slug, "status": "archived"}


@router.post("/products/{slug}/variants", status_code=201)
async def admin_create_variant(slug: str, payload: s.VariantIn,
                               session: AsyncSession = Depends(get_session),
                               admin: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    variant = m.ProductVariant(
        product_id=product.id, sku=payload.sku, size=payload.size, color=payload.color,
        color_hex=payload.color_hex, price_minor=payload.price_minor,
        is_active=payload.is_active)
    session.add(variant)
    try:
        await session.flush()
        session.add(m.Inventory(variant_id=variant.id, stock_on_hand=payload.stock_on_hand))
        await svc.audit(session, admin.user_id, "variant.create", "variant", payload.sku)
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise conflict("variant_conflict", "SKU or size/color already exists for product.")
    await session.refresh(variant, ["inventory"])
    return svc.variant_out(variant, product)


@router.patch("/variants/{sku}")
async def admin_patch_variant(sku: str, payload: s.VariantPatch,
                              session: AsyncSession = Depends(get_session),
                              admin: Principal = Depends(require_admin)):
    variant, product = await svc.get_variant_by_sku(session, sku)
    data = payload.model_dump(exclude_unset=True)
    stock = data.pop("stock_on_hand", None)
    for key, value in data.items():
        setattr(variant, key, value)
    if stock is not None:
        inv = variant.inventory
        if inv is None:
            inv = m.Inventory(variant_id=variant.id)
            session.add(inv)
        if stock < inv.stock_reserved:
            raise unprocessable("stock_below_reserved",
                                "stock_on_hand cannot be below stock_reserved.",
                                stock_reserved=inv.stock_reserved)
        inv.stock_on_hand = stock
    if {"color", "size", "is_active"} & set(data):
        await mark_embeddings_pending(session, product.id, kinds=("text",))
    await svc.audit(session, admin.user_id, "variant.update", "variant", sku,
                    {"fields": sorted(payload.model_dump(exclude_unset=True))})
    await session.flush()
    await session.refresh(variant, ["inventory"])
    return svc.variant_out(variant, product)


@router.post("/products/{slug}/images", status_code=201)
async def admin_add_image(slug: str, payload: s.ImageIn,
                          session: AsyncSession = Depends(get_session),
                          admin: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    image = m.ProductImage(product_id=product.id, **payload.model_dump())
    session.add(image)
    try:
        await svc.audit(session, admin.user_id, "product.image_add", "product", slug)
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise conflict("image_position_conflict", "Image position already used.")
    return {"id": image.id, "src": image.src, "alt": image.alt, "position": image.position}


@router.delete("/products/{slug}/images/{image_id}", status_code=204)
async def admin_delete_image(slug: str, image_id: uuid.UUID,
                             session: AsyncSession = Depends(get_session),
                             admin: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    image = await session.get(m.ProductImage, image_id)
    if image is None or image.product_id != product.id:
        raise not_found("Image")
    await stale_embeddings(session, product.id, image_id=image.id)
    await session.delete(image)
    await svc.audit(session, admin.user_id, "product.image_delete", "product", slug)
    return Response(status_code=204)


@router.get("/categories")
async def admin_list_categories(session: AsyncSession = Depends(get_session),
                                _: Principal = Depends(require_admin)):
    rows = (await session.execute(
        select(m.Category).order_by(m.Category.sort_order, m.Category.name))).scalars().all()
    return [{"id": c.id, "slug": c.slug, "name": c.name, "sort_order": c.sort_order}
            for c in rows]


@router.post("/categories", status_code=201)
async def admin_create_category(payload: s.CategoryIn,
                                session: AsyncSession = Depends(get_session),
                                admin: Principal = Depends(require_admin)):
    category = m.Category(**payload.model_dump())
    session.add(category)
    try:
        await svc.audit(session, admin.user_id, "category.create", "category", payload.slug)
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise conflict("category_conflict", "Category slug already exists.")
    return {"id": category.id, "slug": category.slug, "name": category.name,
            "sort_order": category.sort_order}


@router.patch("/categories/{slug}")
async def admin_patch_category(slug: str, payload: s.CategoryIn,
                               session: AsyncSession = Depends(get_session),
                               admin: Principal = Depends(require_admin)):
    category = await _category_by_slug(session, slug)
    category.name, category.sort_order = payload.name, payload.sort_order
    await svc.audit(session, admin.user_id, "category.update", "category", slug)
    await session.flush()
    return {"id": category.id, "slug": category.slug, "name": category.name,
            "sort_order": category.sort_order}


@router.delete("/categories/{slug}")
async def admin_delete_category(slug: str,
                                session: AsyncSession = Depends(get_session),
                                admin: Principal = Depends(require_admin)):
    category = await _category_by_slug(session, slug)
    in_use = (await session.execute(select(func.count()).select_from(m.Product)
                                    .where(m.Product.category_id == category.id))).scalar_one()
    if in_use:
        raise conflict("category_in_use", f"{in_use} products use this category.")
    await session.delete(category)
    await svc.audit(session, admin.user_id, "category.delete", "category", slug)
    return {"slug": slug, "deleted": True}


@router.get("/collections")
async def admin_list_collections(session: AsyncSession = Depends(get_session),
                                 _: Principal = Depends(require_admin)):
    rows = (await session.execute(
        select(m.Collection).order_by(m.Collection.sort_order, m.Collection.name))).scalars().all()
    return [{"id": c.id, "slug": c.slug, "name": c.name, "tagline": c.tagline,
             "image_src": c.image_src, "image_alt": c.image_alt,
             "sort_order": c.sort_order} for c in rows]


async def _collection(session, slug) -> m.Collection:
    c = (await session.execute(
        select(m.Collection).where(m.Collection.slug == slug))).scalar_one_or_none()
    if c is None:
        raise not_found("Collection")
    return c


@router.post("/collections", status_code=201)
async def admin_create_collection(payload: s.CollectionIn,
                                  session: AsyncSession = Depends(get_session),
                                  admin: Principal = Depends(require_admin)):
    collection = m.Collection(**payload.model_dump())
    session.add(collection)
    try:
        await svc.audit(session, admin.user_id, "collection.create", "collection", payload.slug)
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise conflict("collection_conflict", "Collection slug already exists.")
    return {"id": collection.id, "slug": collection.slug, "name": collection.name}


@router.patch("/collections/{slug}")
async def admin_patch_collection(slug: str, payload: s.CollectionIn,
                                 session: AsyncSession = Depends(get_session),
                                 admin: Principal = Depends(require_admin)):
    collection = await _collection(session, slug)
    for key, value in payload.model_dump(exclude={"slug"}).items():
        setattr(collection, key, value)
    await svc.audit(session, admin.user_id, "collection.update", "collection", slug)
    await session.flush()
    return {"id": collection.id, "slug": collection.slug, "name": collection.name}


@router.delete("/collections/{slug}")
async def admin_delete_collection(slug: str,
                                  session: AsyncSession = Depends(get_session),
                                  admin: Principal = Depends(require_admin)):
    await session.delete(await _collection(session, slug))
    await svc.audit(session, admin.user_id, "collection.delete", "collection", slug)
    return {"slug": slug, "deleted": True}


@router.put("/collections/{slug}/products/{product_slug}")
async def admin_add_collection_product(slug: str, product_slug: str, position: int = 0,
                                       session: AsyncSession = Depends(get_session),
                                       admin: Principal = Depends(require_admin)):
    collection = await _collection(session, slug)
    product = await _product(session, product_slug)
    link = await session.get(m.CollectionProduct, (collection.id, product.id))
    if link is None:
        session.add(m.CollectionProduct(collection_id=collection.id,
                                        product_id=product.id, position=position))
    else:
        link.position = position
    await svc.audit(session, admin.user_id, "collection.product_add", "collection", slug,
                    {"product": product_slug})
    await session.flush()
    return {"collection": slug, "product": product_slug, "position": position}


@router.delete("/collections/{slug}/products/{product_slug}", status_code=204)
async def admin_remove_collection_product(slug: str, product_slug: str,
                                          session: AsyncSession = Depends(get_session),
                                          admin: Principal = Depends(require_admin)):
    collection = await _collection(session, slug)
    product = await _product(session, product_slug)
    link = await session.get(m.CollectionProduct, (collection.id, product.id))
    if link is not None:
        await session.delete(link)
    await svc.audit(session, admin.user_id, "collection.product_remove", "collection", slug,
                    {"product": product_slug})
    return Response(status_code=204)


def _coupon_out(c: m.Coupon) -> dict:
    return {"id": c.id, "code": c.code, "percent_off": c.percent_off,
            "is_active": c.is_active, "min_subtotal_minor": c.min_subtotal_minor,
            "max_redemptions": c.max_redemptions, "starts_at": c.starts_at,
            "ends_at": c.ends_at}


async def _coupon(session, code) -> m.Coupon:
    c = (await session.execute(
        select(m.Coupon).where(m.Coupon.code == code.upper()))).scalar_one_or_none()
    if c is None:
        raise not_found("Coupon")
    return c


@router.get("/coupons")
async def admin_list_coupons(session: AsyncSession = Depends(get_session),
                             _: Principal = Depends(require_admin)):
    rows = (await session.execute(select(m.Coupon).order_by(m.Coupon.code))).scalars().all()
    return [_coupon_out(c) for c in rows]


@router.post("/coupons", status_code=201)
async def admin_create_coupon(payload: s.CouponAdminIn,
                              session: AsyncSession = Depends(get_session),
                              admin: Principal = Depends(require_admin)):
    coupon = m.Coupon(**payload.model_dump())
    session.add(coupon)
    try:
        await svc.audit(session, admin.user_id, "coupon.create", "coupon", payload.code)
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise conflict("coupon_conflict", "Coupon code already exists.")
    return _coupon_out(coupon)


@router.patch("/coupons/{code}")
async def admin_patch_coupon(code: str, payload: s.CouponPatch,
                             session: AsyncSession = Depends(get_session),
                             admin: Principal = Depends(require_admin)):
    coupon = await _coupon(session, code)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(coupon, key, value)
    await svc.audit(session, admin.user_id, "coupon.update", "coupon", coupon.code)
    await session.flush()
    return _coupon_out(coupon)


@router.delete("/coupons/{code}")
async def admin_delete_coupon(code: str,
                              session: AsyncSession = Depends(get_session),
                              admin: Principal = Depends(require_admin)):
    coupon = await _coupon(session, code)
    used = (await session.execute(select(func.count()).select_from(m.CouponRedemption)
                                  .where(m.CouponRedemption.coupon_id == coupon.id))).scalar_one()
    if used:
        coupon.is_active = False  # keep redemption history intact
        await svc.audit(session, admin.user_id, "coupon.deactivate", "coupon", coupon.code)
        await session.flush()
        return {"code": coupon.code, "deleted": False, "is_active": False}
    await session.delete(coupon)
    await svc.audit(session, admin.user_id, "coupon.delete", "coupon", coupon.code)
    return {"code": coupon.code, "deleted": True}


@router.get("/orders")
async def admin_list_orders(session: AsyncSession = Depends(get_session),
                            _: Principal = Depends(require_admin),
                            status: str | None = None, page: int = 1, page_size: int = 24):
    page, page_size = svc.paginate_params(page, page_size)
    base = select(m.Order)
    if status:
        base = base.where(m.Order.status == status)
    total = (await session.execute(
        select(func.count()).select_from(base.subquery()))).scalar_one()
    orders = (await session.execute(
        base.order_by(m.Order.placed_at.desc())
        .offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return svc.page_out([await svc.order_out(session, o) for o in orders],
                        total, page, page_size)


@router.get("/orders/{order_id}")
async def admin_get_order(order_id: uuid.UUID,
                          session: AsyncSession = Depends(get_session),
                          _: Principal = Depends(require_admin)):
    order = await session.get(m.Order, order_id)
    if order is None:
        raise not_found("Order")
    return await svc.order_out(session, order)


@router.post("/orders/{order_id}/transition")
async def admin_transition_order(order_id: uuid.UUID, payload: s.OrderTransitionIn,
                                 request: Request,
                                 session: AsyncSession = Depends(get_session),
                                 admin: Principal = Depends(require_admin)):
    order = await session.get(m.Order, order_id)
    if order is None:
        raise not_found("Order")
    await svc.transition_order(session, order, payload.status,
                               actor_id=admin.user_id, note=payload.note)
    await svc.audit(session, admin.user_id, "order.transition", "order",
                    order.order_number, {"to_status": payload.status})
    await session.flush()
    if payload.status in ("shipped", "delivered"):
        # Simulated shipping-status email; failure stays pending in the
        # outbox and never blocks the transition (Phase 6.3).
        await mailer.dispatch_by_key(
            request.app, session, settings_for(request),
            f"order-shipping:{order.id}:{payload.status}")
    return await svc.order_out(session, order)


@router.get("/customers")
async def admin_list_customers(session: AsyncSession = Depends(get_session),
                               _: Principal = Depends(require_admin),
                               page: int = 1, page_size: int = 24):
    page, page_size = svc.paginate_params(page, page_size)
    total = (await session.execute(
        select(func.count()).select_from(m.User))).scalar_one()
    users = (await session.execute(
        select(m.User).order_by(m.User.created_at.desc())
        .offset((page - 1) * page_size).limit(page_size))).scalars().all()
    items = []
    for u in users:
        roles = (await session.execute(
            select(m.Role.name).join(m.UserRole)
            .where(m.UserRole.user_id == u.id))).scalars().all()
        order_count, spent = (await session.execute(
            select(func.count(m.Order.id), func.coalesce(func.sum(m.Order.total_minor), 0))
            .where(m.Order.user_id == u.id, m.Order.status != "cancelled"))).one()
        items.append({"id": u.id, "email": u.email, "display_name": u.display_name,
                      "status": u.status, "email_verified": u.email_verified_at is not None,
                      "roles": sorted(roles), "order_count": order_count,
                      "spent_minor": int(spent), "created_at": u.created_at})
    return svc.page_out(items, total, page, page_size)


@router.get("/reviews")
async def admin_list_reviews(session: AsyncSession = Depends(get_session),
                             _: Principal = Depends(require_admin),
                             status: str | None = None, page: int = 1, page_size: int = 24):
    page, page_size = svc.paginate_params(page, page_size)
    base = select(m.Review, m.Product.slug).join(m.Product)
    if status:
        base = base.where(m.Review.status == status)
    total = (await session.execute(
        select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (await session.execute(
        base.order_by(m.Review.created_at.desc())
        .offset((page - 1) * page_size).limit(page_size))).all()
    return svc.page_out([{"id": r.id, "product_slug": slug, "author_name": r.author_name,
                          "rating": r.rating, "title": r.title, "body": r.body,
                          "status": r.status, "created_at": r.created_at}
                         for r, slug in rows], total, page, page_size)


@router.patch("/reviews/{review_id}")
async def admin_moderate_review(review_id: uuid.UUID, payload: s.ReviewModerationIn,
                                session: AsyncSession = Depends(get_session),
                                admin: Principal = Depends(require_admin)):
    review = await session.get(m.Review, review_id)
    if review is None:
        raise not_found("Review")
    review.status = payload.status
    await svc.audit(session, admin.user_id, "review.moderate", "review", review_id,
                    {"status": payload.status})
    await session.flush()
    return {"id": review.id, "status": review.status}


@router.get("/analytics/summary")
async def admin_analytics(session: AsyncSession = Depends(get_session),
                          _: Principal = Depends(require_admin)):
    revenue, order_count = (await session.execute(
        select(func.coalesce(func.sum(m.Order.total_minor), 0), func.count(m.Order.id))
        .where(m.Order.status != "cancelled"))).one()
    by_status = (await session.execute(
        select(m.Order.status, func.count(m.Order.id)).group_by(m.Order.status))).all()
    customers = (await session.execute(
        select(func.count()).select_from(m.User))).scalar_one()
    top = (await session.execute(
        select(m.OrderItem.product_slug_snapshot,
               func.sum(m.OrderItem.quantity), func.sum(m.OrderItem.line_total_minor))
        .join(m.Order, m.Order.id == m.OrderItem.order_id)
        .where(m.Order.status != "cancelled")
        .group_by(m.OrderItem.product_slug_snapshot)
        .order_by(func.sum(m.OrderItem.quantity).desc()).limit(10))).all()
    low_stock = (await session.execute(
        select(m.ProductVariant.sku,
               m.Inventory.stock_on_hand - m.Inventory.stock_reserved)
        .join(m.Inventory, m.Inventory.variant_id == m.ProductVariant.id)
        .where(m.Inventory.stock_on_hand - m.Inventory.stock_reserved <= 3)
        .order_by(m.Inventory.stock_on_hand - m.Inventory.stock_reserved)
        .limit(20))).all()
    # Phase 6.5: every payment is simulated, so order totals are demo
    # figures only — never real revenue. COD is unpaid until delivery
    # in a real store and is not counted as received either.
    return {
        "currency": "USD", "revenue_minor": int(revenue),
        "simulated_revenue_minor": int(revenue), "real_revenue_minor": 0,
        "payments_simulated": True, "order_count": order_count,
        "average_order_minor": int(revenue // order_count) if order_count else 0,
        "customer_count": customers,
        "orders_by_status": {status: count for status, count in by_status},
        "top_products": [{"slug": slug, "units": int(units), "revenue_minor": int(rev)}
                         for slug, units, rev in top],
        "low_stock": [{"sku": sku, "stock_available": int(avail)}
                      for sku, avail in low_stock],
        "note": "Demo figures from stored orders; all payments are "
                "simulated and real revenue is zero.",
    }


@router.get("/audit-events")
async def admin_audit_events(session: AsyncSession = Depends(get_session),
                             _: Principal = Depends(require_admin),
                             page: int = 1, page_size: int = 24):
    page, page_size = svc.paginate_params(page, page_size)
    total = (await session.execute(
        select(func.count()).select_from(m.AdminAuditEvent))).scalar_one()
    rows = (await session.execute(
        select(m.AdminAuditEvent).order_by(m.AdminAuditEvent.created_at.desc())
        .offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return svc.page_out([{"id": e.id, "actor_user_id": e.actor_user_id,
                          "action": e.action, "entity_type": e.entity_type,
                          "entity_id": e.entity_id, "metadata": e.metadata_,
                          "created_at": e.created_at} for e in rows],
                        total, page, page_size)


@router.patch("/customers/{user_id}/status")
async def admin_set_customer_status(user_id: uuid.UUID,
                                    payload: s.CustomerStatusIn,
                                    session: AsyncSession = Depends(get_session),
                                    admin: Principal = Depends(require_admin)):
    """Disable/reactivate a customer. Disabling revokes every session, so
    privileged/customer access stops immediately (checked per request)."""
    from app import auth as auth_core

    if user_id == admin.user_id and payload.status == "disabled":
        raise conflict("cannot_disable_self", "You cannot disable your own account.")
    user = await session.get(m.User, user_id)
    if user is None:
        raise not_found("Customer")
    if payload.status == "disabled":
        user.status = "disabled"
        await auth_core.revoke_sessions(session, user.id, "account_disabled")
    else:
        user.status = "active" if user.email_verified_at else "pending_verification"
    await svc.audit(session, admin.user_id, f"customer.{payload.status}",
                    "user", user.id)
    await session.flush()
    return {"id": user.id, "email": user.email, "status": user.status}
