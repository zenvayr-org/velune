"""Guest/customer cart + checkout. Guest carts are scoped to an unguessable
server-issued token (only its SHA-256 hash is stored), sent by the client in
the X-Guest-Cart-Token header. Payments are simulated and labelled as such.
"""
import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import mailer
from app import models as m
from app import schemas as s
from app import services as svc
from app.deps import (Principal, get_current_principal,
                      get_optional_principal, get_session, settings_for)
from app.errors import ApiError, conflict, not_found, unprocessable

router = APIRouter(tags=["cart", "checkout"])


@router.post("/carts", status_code=201)
async def create_cart(session: AsyncSession = Depends(get_session),
                      principal: Principal | None = Depends(get_optional_principal)):
    if principal is not None:
        cart = (await session.execute(select(m.Cart).where(
            m.Cart.user_id == principal.user_id, m.Cart.status == "active")
            .order_by(m.Cart.created_at.desc()))).scalars().first()
        if cart is None:
            cart = m.Cart(user_id=principal.user_id)
            session.add(cart)
            await session.flush()
        return await svc.cart_out(session, cart)
    token = secrets.token_urlsafe(32)
    cart = m.Cart(guest_token_hash=svc.hash_token(token),
                  expires_at=svc.now() + timedelta(days=30))
    session.add(cart)
    await session.flush()
    return await svc.cart_out(session, cart, guest_token=token)


@router.get("/carts/{cart_id}")
async def get_cart(cart_id: uuid.UUID, shipping_method: str = "standard",
                   session: AsyncSession = Depends(get_session),
                   principal: Principal | None = Depends(get_optional_principal),
                   x_guest_cart_token: str | None = Header(default=None)):
    if shipping_method not in svc.SHIPPING_MINOR:
        raise unprocessable("invalid_shipping_method", "shipping_method must be standard or express.")
    cart = await svc.resolve_cart(session, cart_id, principal, x_guest_cart_token)
    return await svc.cart_out(session, cart, shipping_method)


@router.post("/carts/{cart_id}/items", status_code=201)
async def add_cart_item(cart_id: uuid.UUID, payload: s.CartItemIn,
                        session: AsyncSession = Depends(get_session),
                        principal: Principal | None = Depends(get_optional_principal),
                        x_guest_cart_token: str | None = Header(default=None)):
    cart = await svc.resolve_cart(session, cart_id, principal, x_guest_cart_token,
                                  require_active=True)
    variant, product = await svc.get_variant_by_sku(session, payload.sku)
    svc.assert_variant_sellable(variant, product, cart.currency)
    item = (await session.execute(select(m.CartItem).where(
        m.CartItem.cart_id == cart.id,
        m.CartItem.variant_id == variant.id))).scalar_one_or_none()
    if item is None:
        session.add(m.CartItem(cart_id=cart.id, variant_id=variant.id,
                               quantity=payload.quantity))
    else:  # duplicate add merges into the single row per variant
        item.quantity = min(99, item.quantity + payload.quantity)
    await session.flush()
    return await svc.cart_out(session, cart)


@router.patch("/carts/{cart_id}/items/{sku}")
async def update_cart_item(cart_id: uuid.UUID, sku: str, payload: s.CartItemPatch,
                           session: AsyncSession = Depends(get_session),
                           principal: Principal | None = Depends(get_optional_principal),
                           x_guest_cart_token: str | None = Header(default=None)):
    cart = await svc.resolve_cart(session, cart_id, principal, x_guest_cart_token,
                                  require_active=True)
    variant, _ = await svc.get_variant_by_sku(session, sku)
    item = (await session.execute(select(m.CartItem).where(
        m.CartItem.cart_id == cart.id,
        m.CartItem.variant_id == variant.id))).scalar_one_or_none()
    if item is None:
        raise not_found("Cart item")
    item.quantity = payload.quantity
    await session.flush()
    return await svc.cart_out(session, cart)


@router.delete("/carts/{cart_id}/items/{sku}")
async def remove_cart_item(cart_id: uuid.UUID, sku: str,
                           session: AsyncSession = Depends(get_session),
                           principal: Principal | None = Depends(get_optional_principal),
                           x_guest_cart_token: str | None = Header(default=None)):
    cart = await svc.resolve_cart(session, cart_id, principal, x_guest_cart_token,
                                  require_active=True)
    variant, _ = await svc.get_variant_by_sku(session, sku)
    item = (await session.execute(select(m.CartItem).where(
        m.CartItem.cart_id == cart.id,
        m.CartItem.variant_id == variant.id))).scalar_one_or_none()
    if item is not None:
        await session.delete(item)
        await session.flush()
    return await svc.cart_out(session, cart)


@router.post("/carts/{cart_id}/coupon")
async def apply_coupon(cart_id: uuid.UUID, payload: s.CouponIn,
                       session: AsyncSession = Depends(get_session),
                       principal: Principal | None = Depends(get_optional_principal),
                       x_guest_cart_token: str | None = Header(default=None)):
    cart = await svc.resolve_cart(session, cart_id, principal, x_guest_cart_token,
                                  require_active=True)
    coupon = (await session.execute(
        select(m.Coupon).where(m.Coupon.code == payload.code))).scalar_one_or_none()
    if coupon is None:
        raise unprocessable("coupon_not_found", f"Coupon {payload.code} does not exist.")
    lines = await svc.cart_lines(session, cart)
    subtotal = sum(l["line_total_minor"] for l in lines)
    await svc.validate_coupon(session, coupon, subtotal)
    cart.coupon_id = coupon.id
    await session.flush()
    return await svc.cart_out(session, cart)


@router.delete("/carts/{cart_id}/coupon")
async def remove_coupon(cart_id: uuid.UUID,
                        session: AsyncSession = Depends(get_session),
                        principal: Principal | None = Depends(get_optional_principal),
                        x_guest_cart_token: str | None = Header(default=None)):
    cart = await svc.resolve_cart(session, cart_id, principal, x_guest_cart_token,
                                  require_active=True)
    cart.coupon_id = None
    await session.flush()
    return await svc.cart_out(session, cart)


@router.post("/carts/merge")
async def merge_guest_cart(payload: s.CartMergeIn,
                           session: AsyncSession = Depends(get_session),
                           principal: Principal = Depends(get_current_principal)):
    """Guest→user merge (used by Phase 4 login). Transactional; quantities are
    capped at available stock and every adjustment is reported."""
    guest = await svc.resolve_cart(session, payload.guest_cart_id, None,
                                   payload.guest_token, require_active=True)
    user_cart = (await session.execute(select(m.Cart).where(
        m.Cart.user_id == principal.user_id, m.Cart.status == "active")
        .order_by(m.Cart.created_at.desc()))).scalars().first()
    if user_cart is None:
        user_cart = m.Cart(user_id=principal.user_id, currency=guest.currency)
        session.add(user_cart)
        await session.flush()
    if user_cart.currency != guest.currency:
        raise unprocessable("currency_mismatch", "Guest and user carts differ in currency.")
    adjustments = []
    for line in await svc.cart_lines(session, guest):
        variant_id = line["_variant_id"]
        existing = (await session.execute(select(m.CartItem).where(
            m.CartItem.cart_id == user_cart.id,
            m.CartItem.variant_id == variant_id))).scalar_one_or_none()
        wanted = line["quantity"] + (existing.quantity if existing else 0)
        capped = min(wanted, max(0, line["stock_available"]), 99)
        if capped != wanted:
            adjustments.append({"sku": line["sku"], "wanted": wanted, "kept": capped})
        if capped == 0:
            if existing:
                await session.delete(existing)
        elif existing:
            existing.quantity = capped
        else:
            session.add(m.CartItem(cart_id=user_cart.id, variant_id=variant_id,
                                   quantity=capped))
    if guest.coupon_id and not user_cart.coupon_id:
        user_cart.coupon_id = guest.coupon_id
    guest.status = "merged"
    await session.flush()
    out = await svc.cart_out(session, user_cart)
    out["adjustments"] = adjustments
    return out


@router.post("/checkout", status_code=201)
async def create_checkout(payload: s.CheckoutIn, request: Request,
                          response: Response,
                          session: AsyncSession = Depends(get_session),
                          principal: Principal | None = Depends(get_optional_principal),
                          x_guest_cart_token: str | None = Header(default=None),
                          idempotency_key: str | None = Header(default=None)):
    if not idempotency_key or len(idempotency_key) > 200:
        raise ApiError(400, "idempotency_key_required",
                       "An Idempotency-Key header (max 200 chars) is required.")
    order, replayed = await svc.checkout(
        session, payload, principal, x_guest_cart_token, idempotency_key)
    if replayed:
        response.status_code = 200
    # Attempt confirmation delivery; failure leaves the event pending
    # for the outbox worker and never fails/retries checkout (6.3).
    # On replay this is a no-op once the event is sent.
    await mailer.dispatch_by_key(
        request.app, session, settings_for(request),
        f"order-confirmation:{order.id}")
    out = await svc.order_out(session, order)
    out["idempotent_replay"] = replayed
    return out


@router.get("/orders/{order_id}")
async def get_order(order_id: uuid.UUID,
                    session: AsyncSession = Depends(get_session),
                    principal: Principal | None = Depends(get_optional_principal),
                    x_guest_cart_token: str | None = Header(default=None)):
    order = await svc.resolve_order(session, order_id, principal, x_guest_cart_token)
    return await svc.order_out(session, order)


@router.post("/orders/{order_id}/payments/simulate")
async def simulate_payment(order_id: uuid.UUID, payload: s.SimulatePaymentIn,
                           session: AsyncSession = Depends(get_session),
                           principal: Principal | None = Depends(get_optional_principal),
                           x_guest_cart_token: str | None = Header(default=None)):
    order = await svc.resolve_order(session, order_id, principal, x_guest_cart_token)
    await svc.simulate_payment(session, order, payload.outcome)
    await session.flush()
    return await svc.order_out(session, order)


@router.post("/orders/{order_id}/cancel")
async def cancel_order(order_id: uuid.UUID,
                       session: AsyncSession = Depends(get_session),
                       principal: Principal | None = Depends(get_optional_principal),
                       x_guest_cart_token: str | None = Header(default=None)):
    order = await svc.resolve_order(session, order_id, principal, x_guest_cart_token)
    if order.status not in ("placed", "confirmed", "processing"):
        raise conflict("order_not_cancellable",
                       f"A {order.status} order cannot be cancelled.")
    await svc.transition_order(
        session, order, "cancelled",
        actor_id=principal.user_id if principal else None,
        note="Cancelled by customer; stock released/restocked once.")
    await session.flush()
    return await svc.order_out(session, order)
