"""Customer endpoints — all require a principal (401 anonymous until Phase 4).
Ownership is enforced on every record; other customers' records 404.
"""
import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m
from app import schemas as s
from app import services as svc
from app.deps import Principal, get_current_principal, get_session
from app.errors import conflict, not_found

router = APIRouter(tags=["customer"])


async def _user(session, principal: Principal) -> m.User:
    user = await session.get(m.User, principal.user_id)
    if user is None:
        raise not_found("User")
    return user


@router.get("/me")
async def profile(session: AsyncSession = Depends(get_session),
                  principal: Principal = Depends(get_current_principal)):
    user = await _user(session, principal)
    roles = (await session.execute(
        select(m.Role.name).join(m.UserRole)
        .where(m.UserRole.user_id == user.id))).scalars().all()
    return {"id": user.id, "email": user.email, "display_name": user.display_name,
            "status": user.status, "email_verified": user.email_verified_at is not None,
            "roles": sorted(roles) or sorted(principal.roles)}


@router.patch("/me")
async def update_profile(payload: s.ProfilePatch,
                         session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal)):
    user = await _user(session, principal)
    user.display_name = payload.display_name
    await session.flush()
    return await profile(session, principal)


def _address_out(a: m.Address) -> dict:
    return {"id": a.id, "label": a.label, "recipient_name": a.recipient_name,
            "line1": a.line1, "line2": a.line2, "city": a.city,
            "postal_code": a.postal_code, "country": a.country, "phone": a.phone,
            "is_default": a.is_default}


async def _own_address(session, principal, address_id) -> m.Address:
    a = await session.get(m.Address, address_id)
    if a is None or a.user_id != principal.user_id:
        raise not_found("Address")
    return a


@router.get("/me/addresses")
async def list_addresses(session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal)):
    rows = (await session.execute(
        select(m.Address).where(m.Address.user_id == principal.user_id)
        .order_by(m.Address.is_default.desc(), m.Address.created_at))).scalars().all()
    return [_address_out(a) for a in rows]


@router.post("/me/addresses", status_code=201)
async def create_address(payload: s.AddressIn,
                         session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal)):
    await _user(session, principal)
    if payload.is_default:
        for a in (await session.execute(select(m.Address).where(
                m.Address.user_id == principal.user_id))).scalars():
            a.is_default = False
    address = m.Address(user_id=principal.user_id, **payload.model_dump())
    session.add(address)
    await session.flush()
    return _address_out(address)


@router.patch("/me/addresses/{address_id}")
async def update_address(address_id: uuid.UUID, payload: s.AddressIn,
                         session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal)):
    address = await _own_address(session, principal, address_id)
    if payload.is_default:
        for a in (await session.execute(select(m.Address).where(
                m.Address.user_id == principal.user_id,
                m.Address.id != address_id))).scalars():
            a.is_default = False
    for key, value in payload.model_dump().items():
        setattr(address, key, value)
    await session.flush()
    return _address_out(address)


@router.delete("/me/addresses/{address_id}", status_code=204)
async def delete_address(address_id: uuid.UUID,
                         session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal)):
    await session.delete(await _own_address(session, principal, address_id))
    return Response(status_code=204)


@router.get("/me/preferences")
async def get_preferences(session: AsyncSession = Depends(get_session),
                          principal: Principal = Depends(get_current_principal)):
    pref = await session.get(m.UserPreference, principal.user_id)
    if pref is None:
        return s.PreferencesIn().model_dump()
    return {"sizes": pref.sizes, "colours": pref.colours, "occasions": pref.occasions,
            "newsletter": pref.newsletter, "order_updates": pref.order_updates,
            "personalization_enabled": pref.personalization_enabled}


@router.put("/me/preferences")
async def put_preferences(payload: s.PreferencesIn,
                          session: AsyncSession = Depends(get_session),
                          principal: Principal = Depends(get_current_principal)):
    await _user(session, principal)
    pref = await session.get(m.UserPreference, principal.user_id)
    if pref is None:
        pref = m.UserPreference(user_id=principal.user_id)
        session.add(pref)
    for key, value in payload.model_dump().items():
        setattr(pref, key, value)
    await session.flush()
    return await get_preferences(session, principal)


@router.get("/me/wishlist")
async def list_wishlist(session: AsyncSession = Depends(get_session),
                        principal: Principal = Depends(get_current_principal)):
    products = (await session.execute(
        select(m.Product).options(*svc.PRODUCT_LOAD)
        .join(m.WishlistItem, m.WishlistItem.product_id == m.Product.id)
        .where(m.WishlistItem.user_id == principal.user_id,
               m.Product.status == "published")
        .order_by(m.WishlistItem.created_at.desc()))).scalars().unique().all()
    return [await svc.product_out(session, p) for p in products]


@router.post("/me/wishlist", status_code=201)
async def add_wishlist(payload: s.WishlistIn,
                       session: AsyncSession = Depends(get_session),
                       principal: Principal = Depends(get_current_principal)):
    await _user(session, principal)
    product = await svc.get_published_product(session, payload.product_slug)
    existing = (await session.execute(select(m.WishlistItem).where(
        m.WishlistItem.user_id == principal.user_id,
        m.WishlistItem.product_id == product.id))).scalar_one_or_none()
    if existing is None:
        session.add(m.WishlistItem(user_id=principal.user_id, product_id=product.id))
        await session.flush()
    return {"product_slug": product.slug, "wishlisted": True}


@router.delete("/me/wishlist/{product_slug}", status_code=204)
async def remove_wishlist(product_slug: str,
                          session: AsyncSession = Depends(get_session),
                          principal: Principal = Depends(get_current_principal)):
    product = (await session.execute(
        select(m.Product).where(m.Product.slug == product_slug))).scalar_one_or_none()
    if product is not None:
        item = (await session.execute(select(m.WishlistItem).where(
            m.WishlistItem.user_id == principal.user_id,
            m.WishlistItem.product_id == product.id))).scalar_one_or_none()
        if item is not None:
            await session.delete(item)
    return Response(status_code=204)


def _look_out(outfit: m.SavedOutfit, items: list) -> dict:
    return {"id": outfit.id, "title": outfit.title, "source": outfit.source,
            "currency": outfit.currency,
            "total_minor_snapshot": outfit.total_minor_snapshot,
            "items": items, "created_at": outfit.created_at}


async def _look_items(session, outfit) -> list:
    rows = (await session.execute(
        select(m.SavedOutfitItem, m.ProductVariant, m.Product)
        .join(m.ProductVariant, m.SavedOutfitItem.variant_id == m.ProductVariant.id)
        .join(m.Product, m.ProductVariant.product_id == m.Product.id)
        .where(m.SavedOutfitItem.outfit_id == outfit.id)
        .order_by(m.SavedOutfitItem.position))).all()
    return [{"sku": v.sku, "product_slug": p.slug, "size": v.size, "color": v.color,
             "quantity": i.quantity} for i, v, p in rows]


@router.get("/me/saved-looks")
async def list_saved_looks(session: AsyncSession = Depends(get_session),
                           principal: Principal = Depends(get_current_principal)):
    outfits = (await session.execute(
        select(m.SavedOutfit).where(m.SavedOutfit.user_id == principal.user_id)
        .order_by(m.SavedOutfit.created_at.desc()))).scalars().all()
    return [_look_out(o, await _look_items(session, o)) for o in outfits]


@router.post("/me/saved-looks", status_code=201)
async def create_saved_look(payload: s.SavedLookIn,
                            session: AsyncSession = Depends(get_session),
                            principal: Principal = Depends(get_current_principal)):
    await _user(session, principal)
    outfit = m.SavedOutfit(user_id=principal.user_id, title=payload.title,
                           source=payload.source)
    session.add(outfit)
    await session.flush()
    total = 0
    for position, item in enumerate(payload.items):
        variant, product = await svc.get_variant_by_sku(session, item.sku)
        svc.assert_variant_sellable(variant, product, outfit.currency)
        unit = variant.price_minor if variant.price_minor is not None else product.price_minor
        total += unit * item.quantity
        session.add(m.SavedOutfitItem(outfit_id=outfit.id, variant_id=variant.id,
                                      quantity=item.quantity, position=position))
    outfit.total_minor_snapshot = total
    await session.flush()
    return _look_out(outfit, await _look_items(session, outfit))


@router.delete("/me/saved-looks/{outfit_id}", status_code=204)
async def delete_saved_look(outfit_id: uuid.UUID,
                            session: AsyncSession = Depends(get_session),
                            principal: Principal = Depends(get_current_principal)):
    outfit = await session.get(m.SavedOutfit, outfit_id)
    if outfit is None or outfit.user_id != principal.user_id:
        raise not_found("Saved look")
    await session.delete(outfit)
    return Response(status_code=204)


@router.post("/me/reviews", status_code=201)
async def create_review(payload: s.ReviewIn,
                        session: AsyncSession = Depends(get_session),
                        principal: Principal = Depends(get_current_principal)):
    user = await _user(session, principal)
    product = await svc.get_published_product(session, payload.product_slug)
    existing = (await session.execute(select(m.Review).where(
        m.Review.user_id == user.id, m.Review.product_id == product.id))).scalar_one_or_none()
    if existing is not None:
        raise conflict("review_exists", "You have already reviewed this product.")
    review = m.Review(product_id=product.id, user_id=user.id,
                      author_name=user.display_name, rating=payload.rating,
                      title=payload.title, body=payload.body, status="pending")
    session.add(review)
    await session.flush()
    return {"id": review.id, "product_slug": product.slug, "status": review.status,
            "rating": review.rating, "title": review.title, "body": review.body,
            "author_name": review.author_name, "created_at": review.created_at}


@router.get("/me/reviews")
async def list_my_reviews(session: AsyncSession = Depends(get_session),
                          principal: Principal = Depends(get_current_principal)):
    rows = (await session.execute(
        select(m.Review, m.Product.slug).join(m.Product)
        .where(m.Review.user_id == principal.user_id)
        .order_by(m.Review.created_at.desc()))).all()
    return [{"id": r.id, "product_slug": slug, "author_name": r.author_name,
             "rating": r.rating, "title": r.title, "body": r.body,
             "status": r.status, "created_at": r.created_at} for r, slug in rows]


@router.get("/me/orders")
async def list_my_orders(session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal),
                         page: int = 1, page_size: int = 24):
    page, page_size = svc.paginate_params(page, page_size)
    base = select(m.Order).where(m.Order.user_id == principal.user_id)
    total = (await session.execute(
        select(func.count()).select_from(base.subquery()))).scalar_one()
    orders = (await session.execute(
        base.order_by(m.Order.placed_at.desc())
        .offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return svc.page_out([await svc.order_out(session, o) for o in orders],
                        total, page, page_size)


@router.get("/me/orders/{order_id}")
async def get_my_order(order_id: uuid.UUID,
                       session: AsyncSession = Depends(get_session),
                       principal: Principal = Depends(get_current_principal)):
    order = await svc.resolve_order(session, order_id, principal, None)
    return await svc.order_out(session, order)


@router.get("/me/orders/{order_id}/tracking")
async def order_tracking(order_id: uuid.UUID,
                         session: AsyncSession = Depends(get_session),
                         principal: Principal = Depends(get_current_principal)):
    order = await svc.resolve_order(session, order_id, principal, None)
    out = await svc.order_out(session, order)
    return {"order_number": out["order_number"], "status": out["status"],
            "tracking": out["tracking"], "shipment": out["shipment"]}
