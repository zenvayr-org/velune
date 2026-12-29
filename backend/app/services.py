"""Business service layer. Routers stay thin; rules live here.

Stock policy (documented): reserve on order creation, consume on simulated
payment success / COD confirmation, release exactly once on expiry, failed
payment or eligible cancellation; paid cancellation restocks exactly once.
All reservation transitions are conditional UPDATEs guarded by
orders.reservation_status, and inventory rows are locked in variant_id
order to avoid deadlocks. Totals are always recomputed from server data.
"""
import hashlib
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app import mailer
from app import models as m
from app.errors import ApiError, conflict, not_found, unprocessable

# Mirrors lib/cart.ts (SHIPPING_RATES / FREE_SHIPPING_THRESHOLD, USD dollars).
SHIPPING_MINOR = {"standard": 1800, "express": 4200}
FREE_SHIPPING_THRESHOLD_MINOR = 40000
RESERVATION_MINUTES = 30


def now() -> datetime:
    return datetime.now(timezone.utc)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def paginate_params(page: int, page_size: int) -> tuple[int, int]:
    return max(1, page), min(100, max(1, page_size))


def page_out(items: list, total: int, page: int, page_size: int) -> dict:
    return {"items": items, "total": total, "page": page, "page_size": page_size}


async def audit(session: AsyncSession, actor_id, action: str,
                entity_type: str, entity_id, metadata: dict | None = None) -> None:
    session.add(m.AdminAuditEvent(
        actor_user_id=actor_id, action=action, entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        metadata_=metadata or {}))


# ------------------------------------------------------------- serialization
def variant_out(v: m.ProductVariant, product: m.Product) -> dict:
    inv = v.inventory
    on_hand = inv.stock_on_hand if inv else 0
    reserved = inv.stock_reserved if inv else 0
    return {
        "id": v.id, "sku": v.sku, "product_slug": product.slug, "size": v.size,
        "color": v.color, "color_hex": v.color_hex,
        "price_minor": v.price_minor if v.price_minor is not None else product.price_minor,
        "currency": product.currency, "is_active": v.is_active,
        "stock_on_hand": on_hand, "stock_reserved": reserved,
        "stock_available": on_hand - reserved, "updated_at": v.updated_at,
    }


async def products_out(session: AsyncSession, products: list[m.Product],
                       include_inactive_variants: bool = False) -> list[dict]:
    """Batch serialization: 3 queries total, not 3 per product.

    The per-product version made a 12-item catalog page take >10s from the
    Mumbai EC2 host to Neon (3 sequential round-trips x 12 products),
    tripping the frontend proxy timeout and emptying /collections.
    """
    if not products:
        return []
    product_ids = [p.id for p in products]
    category_ids = {p.category_id for p in products if p.category_id}
    categories = {}
    if category_ids:
        rows = (await session.execute(
            select(m.Category).where(m.Category.id.in_(category_ids)))).scalars().all()
        categories = {c.id: c for c in rows}
    collections_by_product: dict = {pid: [] for pid in product_ids}
    rows = (await session.execute(
        select(m.CollectionProduct.product_id, m.Collection)
        .join(m.Collection, m.Collection.id == m.CollectionProduct.collection_id)
        .where(m.CollectionProduct.product_id.in_(product_ids))
        .order_by(m.CollectionProduct.position))).all()
    for product_id, collection in rows:
        collections_by_product[product_id].append(collection)
    occasions_by_product: dict = {pid: [] for pid in product_ids}
    rows = (await session.execute(
        select(m.ProductTag.product_id, m.Tag.name)
        .join(m.Tag, m.Tag.id == m.ProductTag.tag_id)
        .where(m.ProductTag.product_id.in_(product_ids),
               m.Tag.kind == "occasion"))).all()
    for product_id, name in rows:
        occasions_by_product[product_id].append(name)
    out = []
    for p in products:
        category = categories.get(p.category_id)
        out.append({
            "id": p.id, "slug": p.slug, "name": p.name, "description": p.description,
            "category": ({"slug": category.slug, "name": category.name} if category
                         else {"slug": "", "name": ""}),
            "collections": [{"slug": c.slug, "name": c.name}
                            for c in collections_by_product[p.id]],
            "gender": p.gender, "fabric": p.fabric,
            "occasion": occasions_by_product[p.id],
            "price_minor": p.price_minor, "compare_at_price_minor": p.compare_at_price_minor,
            "currency": p.currency, "status": p.status, "is_new": p.is_new,
            "is_trending": p.is_trending, "rating_avg": float(p.rating_avg),
            "review_count": p.review_count,
            "images": [{"id": i.id, "src": i.src, "alt": i.alt, "position": i.position,
                        "presentation": i.presentation, "provider": i.provider,
                        "public_id": i.public_id, "version": i.version,
                        "width": i.width, "height": i.height, "format": i.format}
                       for i in p.images],
            "variants": [variant_out(v, p) for v in p.variants
                         if include_inactive_variants or v.is_active],
            "created_at": p.source_created_at or p.created_at,
            "updated_at": p.updated_at,
        })
    return out


async def product_out(session: AsyncSession, p: m.Product,
                      include_inactive_variants: bool = False) -> dict:
    """Public/customer/AI serialization hides disabled variants; admin
    passes include_inactive_variants=True so it can see/reactivate them."""
    return (await products_out(
        session, [p], include_inactive_variants=include_inactive_variants))[0]


PRODUCT_LOAD = (selectinload(m.Product.images),
                selectinload(m.Product.variants).selectinload(m.ProductVariant.inventory))


async def get_published_product(session: AsyncSession, slug: str) -> m.Product:
    p = (await session.execute(
        select(m.Product).options(*PRODUCT_LOAD)
        .where(m.Product.slug == slug, m.Product.status == "published"))).scalar_one_or_none()
    if p is None:
        raise not_found("Product")
    return p


# --------------------------------------------------------------------- cart
async def cart_lines(session: AsyncSession, cart: m.Cart) -> list[dict]:
    rows = (await session.execute(
        select(m.CartItem, m.ProductVariant, m.Product, m.Inventory)
        .join(m.ProductVariant, m.CartItem.variant_id == m.ProductVariant.id)
        .join(m.Product, m.ProductVariant.product_id == m.Product.id)
        .outerjoin(m.Inventory, m.Inventory.variant_id == m.ProductVariant.id)
        .where(m.CartItem.cart_id == cart.id)
        .order_by(m.ProductVariant.sku))).all()
    lines = []
    for item, variant, product, inv in rows:
        unit = variant.price_minor if variant.price_minor is not None else product.price_minor
        available = (inv.stock_on_hand - inv.stock_reserved) if inv else 0
        lines.append({
            "sku": variant.sku, "product_slug": product.slug, "product_name": product.name,
            "size": variant.size, "color": variant.color, "quantity": item.quantity,
            "unit_price_minor": unit, "line_total_minor": unit * item.quantity,
            "currency": product.currency, "is_active": variant.is_active,
            "product_status": product.status, "stock_available": available,
            "_variant_id": variant.id,
        })
    return lines


async def validate_coupon(session: AsyncSession, coupon: m.Coupon,
                          subtotal_minor: int) -> None:
    t = now()
    if not coupon.is_active:
        raise unprocessable("coupon_inactive", f"Coupon {coupon.code} is not active.")
    if coupon.starts_at and t < coupon.starts_at:
        raise unprocessable("coupon_not_started", f"Coupon {coupon.code} has not started.")
    if coupon.ends_at and t > coupon.ends_at:
        raise unprocessable("coupon_expired", f"Coupon {coupon.code} has expired.")
    if subtotal_minor < coupon.min_subtotal_minor:
        raise unprocessable("coupon_min_subtotal",
                            f"Coupon {coupon.code} needs a subtotal of at least "
                            f"{coupon.min_subtotal_minor} minor units.",
                            min_subtotal_minor=coupon.min_subtotal_minor)
    if coupon.max_redemptions is not None:
        used = (await session.execute(
            select(func.count()).select_from(m.CouponRedemption)
            .where(m.CouponRedemption.coupon_id == coupon.id))).scalar_one()
        if used >= coupon.max_redemptions:
            raise unprocessable("coupon_exhausted", f"Coupon {coupon.code} is fully redeemed.")


async def compute_totals(session: AsyncSession, cart: m.Cart,
                         shipping_method: str = "standard") -> dict:
    lines = await cart_lines(session, cart)
    subtotal = sum(l["line_total_minor"] for l in lines)
    discount, coupon_code = 0, None
    if cart.coupon_id:
        coupon = await session.get(m.Coupon, cart.coupon_id)
        if coupon:
            await validate_coupon(session, coupon, subtotal)
            discount = round(subtotal * coupon.percent_off / 100)
            coupon_code = coupon.code
    free = subtotal == 0 or (subtotal - discount) >= FREE_SHIPPING_THRESHOLD_MINOR
    shipping = 0 if free else SHIPPING_MINOR[shipping_method]
    # Phase 7.4: tax only where configured (TAX_RATE_BPS, default 0),
    # on the discounted subtotal, rounded half-up to minor units.
    from app.config import get_settings
    tax_rate_bps = get_settings().tax_rate_bps
    taxable = max(0, subtotal - discount)
    tax = (taxable * tax_rate_bps + 5000) // 10000 if tax_rate_bps else 0
    return {
        "currency": cart.currency, "subtotal_minor": subtotal,
        "discount_minor": discount, "shipping_minor": shipping,
        "tax_minor": tax, "tax_rate_bps": tax_rate_bps,
        "total_minor": subtotal - discount + shipping + tax,
        "coupon_code": coupon_code, "free_shipping": free,
        "free_shipping_threshold_minor": FREE_SHIPPING_THRESHOLD_MINOR,
        "shipping_method": shipping_method,
    }


async def cart_out(session: AsyncSession, cart: m.Cart,
                   shipping_method: str = "standard",
                   guest_token: str | None = None) -> dict:
    lines = await cart_lines(session, cart)
    for l in lines:
        l.pop("_variant_id", None)
    out = {
        "id": cart.id, "status": cart.status, "currency": cart.currency,
        "owner": "customer" if cart.user_id else "guest",
        "items": lines, "totals": await compute_totals(session, cart, shipping_method),
        "expires_at": cart.expires_at,
    }
    if guest_token:
        out["guest_token"] = guest_token  # returned once, at creation
    return out


async def resolve_cart(session: AsyncSession, cart_id: uuid.UUID,
                       principal, guest_token: str | None,
                       require_active: bool = False) -> m.Cart:
    cart = await session.get(m.Cart, cart_id)
    if cart is None:
        raise not_found("Cart")
    owned = (principal is not None and cart.user_id == principal.user_id) or (
        cart.guest_token_hash is not None and guest_token
        and secrets.compare_digest(cart.guest_token_hash, hash_token(guest_token)))
    if not owned:
        raise not_found("Cart")  # privacy-preserving
    if require_active and cart.status != "active":
        raise conflict("cart_not_active", f"Cart is {cart.status}.")
    return cart


async def get_variant_by_sku(session: AsyncSession, sku: str) -> tuple[m.ProductVariant, m.Product]:
    row = (await session.execute(
        select(m.ProductVariant, m.Product)
        .join(m.Product, m.ProductVariant.product_id == m.Product.id)
        .options(selectinload(m.ProductVariant.inventory))
        .where(m.ProductVariant.sku == sku))).one_or_none()
    if row is None:
        raise not_found("Variant")
    return row[0], row[1]


def assert_variant_sellable(variant: m.ProductVariant, product: m.Product,
                            currency: str) -> None:
    if product.status != "published":
        raise unprocessable("product_unpublished", f"{product.slug} is not published.")
    if not variant.is_active:
        raise unprocessable("variant_inactive", f"Variant {variant.sku} is inactive.")
    if product.currency != currency:
        raise unprocessable("currency_mismatch",
                            f"Cart currency {currency} != product currency {product.currency}.")


async def bulk_add_to_cart(session: AsyncSession, cart: m.Cart,
                           items: list) -> list[str]:
    """Phase 7.3 atomic look add. Validates EVERY line (sellable, stock
    including what is already in the cart, duplicate SKUs merged) before
    writing anything: one bad line rejects the whole look with per-SKU
    details and the cart is untouched — never a partial commit."""
    wanted: dict[str, int] = {}
    for item in items:
        wanted[item.sku] = wanted.get(item.sku, 0) + item.quantity
    problems: list[dict] = []
    resolved: list[tuple] = []
    for sku in sorted(wanted):
        try:
            variant, product = await get_variant_by_sku(session, sku)
            assert_variant_sellable(variant, product, cart.currency)
        except ApiError as err:
            problems.append({"sku": sku, "code": err.code,
                             "message": err.message})
            continue
        existing = (await session.execute(select(m.CartItem).where(
            m.CartItem.cart_id == cart.id,
            m.CartItem.variant_id == variant.id))).scalar_one_or_none()
        requested = wanted[sku] + (existing.quantity if existing else 0)
        await session.refresh(variant, ["inventory"])
        inv = variant.inventory
        available = (inv.stock_on_hand - inv.stock_reserved) if inv else 0
        if requested > available or requested > 99:
            problems.append({
                "sku": sku, "code": "insufficient_stock",
                "message": f"Only {available} of {sku} available.",
                "stock_available": available, "requested": requested})
            continue
        resolved.append((variant, existing, requested))
    if problems:
        raise conflict(
            "bulk_add_rejected",
            "The look was not added: " + "; ".join(
                p["message"] for p in problems),
            problems=problems)
    for variant, existing, requested in resolved:
        if existing is None:
            session.add(m.CartItem(cart_id=cart.id, variant_id=variant.id,
                                   quantity=requested))
        else:
            existing.quantity = requested
    await session.flush()
    return sorted(wanted)


# ------------------------------------------------------------------- orders
async def order_out(session: AsyncSession, order: m.Order) -> dict:
    items = (await session.execute(
        select(m.OrderItem).where(m.OrderItem.order_id == order.id)
        .order_by(m.OrderItem.sku_snapshot))).scalars().all()
    payment = (await session.execute(
        select(m.Payment).where(m.Payment.order_id == order.id)
        .order_by(m.Payment.created_at.desc()))).scalars().first()
    history = (await session.execute(
        select(m.OrderStatusHistory).where(m.OrderStatusHistory.order_id == order.id)
        .order_by(m.OrderStatusHistory.created_at))).scalars().all()
    address = await session.get(m.OrderAddressSnapshot, order.id)
    shipment = (await session.execute(
        select(m.Shipment).where(m.Shipment.order_id == order.id)
        .order_by(m.Shipment.created_at.desc()))).scalars().first()
    return {
        "id": order.id, "order_number": order.order_number, "status": order.status,
        "email": order.email, "currency": order.currency,
        "subtotal_minor": order.subtotal_minor, "discount_minor": order.discount_minor,
        "shipping_minor": order.shipping_minor, "tax_minor": order.tax_minor,
        "total_minor": order.total_minor,
        "shipping_method": order.shipping_method,
        "reservation_status": order.reservation_status,
        "reservation_expires_at": order.reservation_expires_at,
        "placed_at": order.placed_at,
        "items": [{
            "product_slug": i.product_slug_snapshot, "product_name": i.product_name_snapshot,
            "sku": i.sku_snapshot, "size": i.size_snapshot, "color": i.color_snapshot,
            "unit_price_minor": i.unit_price_minor, "quantity": i.quantity,
            "line_total_minor": i.line_total_minor} for i in items],
        "payment": ({
            "method": payment.method, "status": payment.status,
            "amount_minor": payment.amount_minor, "currency": payment.currency,
            "is_simulated": True,
            "label": "Simulated payment — no real money moves."} if payment else None),
        "address": ({
            "recipient_name": address.recipient_name, "line1": address.line1,
            "line2": address.line2, "city": address.city,
            "postal_code": address.postal_code, "country": address.country,
            "phone": address.phone} if address else None),
        "tracking": [{"from_status": h.from_status, "to_status": h.to_status,
                      "note": h.note, "at": h.created_at} for h in history],
        "shipment": ({
            "status": shipment.status, "carrier": shipment.carrier,
            "tracking_number": shipment.tracking_number,
            "shipped_at": shipment.shipped_at,
            "delivered_at": shipment.delivered_at} if shipment else None),
    }


async def resolve_order(session: AsyncSession, order_id: uuid.UUID,
                        principal, guest_token: str | None) -> m.Order:
    order = await session.get(m.Order, order_id)
    if order is None:
        raise not_found("Order")
    owned = (principal is not None and (principal.is_admin or order.user_id == principal.user_id)) or (
        order.guest_token_hash is not None and guest_token
        and secrets.compare_digest(order.guest_token_hash, hash_token(guest_token)))
    if not owned:
        raise not_found("Order")
    return order


async def _order_lines(session: AsyncSession, order: m.Order) -> list[m.OrderItem]:
    return list((await session.execute(
        select(m.OrderItem).where(m.OrderItem.order_id == order.id)
        .order_by(m.OrderItem.variant_id))).scalars().all())


async def _transition_reservation(session: AsyncSession, order: m.Order,
                                  from_status: str, to_status: str) -> bool:
    """Conditional update = exactly-once guard. True if this call won."""
    result = await session.execute(
        update(m.Order)
        .where(m.Order.id == order.id, m.Order.reservation_status == from_status)
        .values(reservation_status=to_status))
    if result.rowcount:
        order.reservation_status = to_status
        return True
    return False


async def release_reservation(session: AsyncSession, order: m.Order) -> bool:
    if not await _transition_reservation(session, order, "reserved", "released"):
        return False
    for item in await _order_lines(session, order):
        if item.variant_id:
            await session.execute(
                update(m.Inventory).where(m.Inventory.variant_id == item.variant_id)
                .values(stock_reserved=m.Inventory.stock_reserved - item.quantity))
    return True


async def consume_reservation(session: AsyncSession, order: m.Order) -> bool:
    if not await _transition_reservation(session, order, "reserved", "consumed"):
        return False
    for item in await _order_lines(session, order):
        if item.variant_id:
            await session.execute(
                update(m.Inventory).where(m.Inventory.variant_id == item.variant_id)
                .values(stock_on_hand=m.Inventory.stock_on_hand - item.quantity,
                        stock_reserved=m.Inventory.stock_reserved - item.quantity))
    return True


async def restock_consumed(session: AsyncSession, order: m.Order) -> bool:
    if not await _transition_reservation(session, order, "consumed", "restocked"):
        return False
    for item in await _order_lines(session, order):
        if item.variant_id:
            await session.execute(
                update(m.Inventory).where(m.Inventory.variant_id == item.variant_id)
                .values(stock_on_hand=m.Inventory.stock_on_hand + item.quantity))
    return True


ALLOWED_TRANSITIONS = {
    "placed": {"confirmed", "cancelled"},
    "confirmed": {"processing", "cancelled"},
    "processing": {"shipped", "cancelled"},
    "shipped": {"delivered"},
    "delivered": set(),
    "cancelled": set(),
}


async def transition_order(session: AsyncSession, order: m.Order, to_status: str,
                           actor_id=None, note: str | None = None) -> m.Order:
    if to_status == order.status:
        return order
    if to_status not in ALLOWED_TRANSITIONS.get(order.status, set()):
        raise conflict("invalid_order_transition",
                       f"Cannot move order from {order.status} to {to_status}.",
                       from_status=order.status, to_status=to_status)
    if to_status == "cancelled":
        await release_reservation(session, order)
        if await restock_consumed(session, order):
            payment = (await session.execute(
                select(m.Payment).where(m.Payment.order_id == order.id,
                                        m.Payment.status == "succeeded"))).scalars().first()
            if payment:
                payment.status = "refunded"  # simulated refund, exactly once
    if to_status == "shipped":
        session.add(m.Shipment(order_id=order.id, status="shipped", shipped_at=now(),
                               carrier="VÉLUNE Demo Logistics",
                               tracking_number=f"VL-{secrets.token_hex(4).upper()}"))
    if to_status == "delivered":
        shipment = (await session.execute(
            select(m.Shipment).where(m.Shipment.order_id == order.id)
            .order_by(m.Shipment.created_at.desc()))).scalars().first()
        if shipment:
            shipment.status, shipment.delivered_at = "delivered", now()
    session.add(m.OrderStatusHistory(
        order_id=order.id, from_status=order.status, to_status=to_status,
        changed_by=actor_id, note=note))
    order.status = to_status
    if to_status in ("shipped", "delivered"):
        # Same transaction as the transition; unique key dedupes repeats.
        # Wording is explicitly simulated (no parcel dispatched).
        await mailer.enqueue(
            session,
            event_key=f"order-shipping:{order.id}:{to_status}",
            kind="shipping_status", recipient=order.email,
            payload={"order_id": str(order.id), "status": to_status})
    return order


async def checkout(session: AsyncSession, payload, principal,
                   guest_token: str | None, idempotency_key: str) -> tuple[m.Order, bool]:
    """Returns (order, replayed). Reserve stock; server-recompute everything."""
    cart = await resolve_cart(session, payload.cart_id, principal, guest_token)
    owner_scope = f"user:{principal.user_id}" if principal else f"guest:{cart.id}"
    request_hash = hashlib.sha256(json.dumps(
        payload.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()

    existing = (await session.execute(
        select(m.CheckoutIdempotencyKey).where(
            m.CheckoutIdempotencyKey.owner_scope == owner_scope,
            m.CheckoutIdempotencyKey.idempotency_key == idempotency_key))).scalar_one_or_none()
    if existing:
        if existing.request_hash != request_hash:
            raise conflict("idempotency_key_reused",
                           "Idempotency-Key already used with a different payload.")
        if existing.order_id:
            order = await session.get(m.Order, existing.order_id)
            if order:
                return order, True
        raise conflict("checkout_in_progress", "Checkout with this key is in progress.")

    if cart.status != "active":
        raise conflict("cart_not_active", f"Cart is {cart.status}.")
    if payload.currency != cart.currency:
        raise unprocessable("currency_mismatch",
                            f"Checkout currency {payload.currency} != cart {cart.currency}.")
    lines = await cart_lines(session, cart)
    if not lines:
        raise unprocessable("cart_empty", "Cannot check out an empty cart.")
    for line in lines:
        if line["product_status"] != "published":
            raise unprocessable("product_unpublished", f"{line['product_slug']} is not published.")
        if not line["is_active"]:
            raise unprocessable("variant_inactive", f"Variant {line['sku']} is inactive.")
        if line["currency"] != cart.currency:
            raise unprocessable("currency_mismatch", "Mixed currencies in cart.")

    totals = await compute_totals(session, cart, payload.shipping_method)
    if payload.expected_total_minor is not None and \
            payload.expected_total_minor != totals["total_minor"]:
        raise unprocessable("total_mismatch",
                            "Client total does not match server-computed total.",
                            server_total_minor=totals["total_minor"])

    # Reserve stock: conditional updates in variant_id order (deadlock-safe).
    for line in sorted(lines, key=lambda l: str(l["_variant_id"])):
        result = await session.execute(
            update(m.Inventory)
            .where(m.Inventory.variant_id == line["_variant_id"],
                   m.Inventory.stock_on_hand - m.Inventory.stock_reserved >= line["quantity"])
            .values(stock_reserved=m.Inventory.stock_reserved + line["quantity"]))
        if result.rowcount == 0:
            raise conflict("insufficient_stock",
                           f"Not enough stock for {line['sku']}.", sku=line["sku"])

    order = m.Order(
        order_number=f"VL-{secrets.token_hex(3).upper()}",
        user_id=principal.user_id if principal else None,
        email=payload.email, status="placed", currency=cart.currency,
        subtotal_minor=totals["subtotal_minor"], discount_minor=totals["discount_minor"],
        shipping_minor=totals["shipping_minor"], tax_minor=totals["tax_minor"],
        total_minor=totals["total_minor"],
        shipping_method=payload.shipping_method, coupon_id=cart.coupon_id,
        reservation_status="reserved",
        reservation_expires_at=now() + timedelta(minutes=RESERVATION_MINUTES),
        cart_id=cart.id,
        guest_token_hash=cart.guest_token_hash)
    session.add(order)
    await session.flush()
    for line in lines:
        session.add(m.OrderItem(
            order_id=order.id, variant_id=line["_variant_id"],
            product_slug_snapshot=line["product_slug"],
            product_name_snapshot=line["product_name"], sku_snapshot=line["sku"],
            size_snapshot=line["size"], color_snapshot=line["color"],
            unit_price_minor=line["unit_price_minor"], quantity=line["quantity"],
            line_total_minor=line["line_total_minor"]))
    a = payload.address
    session.add(m.OrderAddressSnapshot(
        order_id=order.id, recipient_name=a.recipient_name, line1=a.line1,
        line2=a.line2, city=a.city, postal_code=a.postal_code,
        country=a.country, phone=a.phone))
    session.add(m.Payment(
        order_id=order.id, method=payload.payment_method, status="pending",
        amount_minor=order.total_minor, currency=order.currency, is_simulated=True,
        provider_reference=f"sim-{secrets.token_hex(8)}"))
    session.add(m.OrderStatusHistory(order_id=order.id, from_status=None, to_status="placed"))
    if cart.coupon_id and totals["discount_minor"] > 0:
        session.add(m.CouponRedemption(
            coupon_id=cart.coupon_id, order_id=order.id,
            user_id=principal.user_id if principal else None,
            discount_minor=totals["discount_minor"]))
    session.add(m.CheckoutIdempotencyKey(
        owner_scope=owner_scope, idempotency_key=idempotency_key,
        request_hash=request_hash, order_id=order.id,
        expires_at=now() + timedelta(days=7)))
    cart.status = "converted"
    await session.flush()
    # Confirmation event commits with the order; a replayed checkout
    # returns above and never enqueues a second one (Phase 6.3).
    await mailer.enqueue(
        session, event_key=f"order-confirmation:{order.id}",
        kind="order_confirmation", recipient=order.email,
        payload={"order_id": str(order.id)})
    return order, False


async def simulate_payment(session: AsyncSession, order: m.Order, outcome: str) -> m.Order:
    payment = (await session.execute(
        select(m.Payment).where(m.Payment.order_id == order.id)
        .order_by(m.Payment.created_at.desc()))).scalars().first()
    if payment is None:
        raise not_found("Payment")
    if payment.status in ("succeeded", "failed", "refunded"):
        return order  # repeat callback: idempotent, no double decrement/refund
    if order.status == "cancelled":
        raise conflict("order_cancelled", "Order is cancelled.")
    if outcome == "failure":
        payment.status = "failed"
        await release_reservation(session, order)
        await transition_order(session, order, "cancelled",
                               note="Simulated payment failed; reservation released.")
        # Phase 7.4: restore the shopper's cart so retry is one click,
        # unless they already started a different active cart. The coupon
        # redemption for the failed order is removed so it can re-apply.
        if order.cart_id:
            cart = await session.get(m.Cart, order.cart_id)
            if cart is not None and cart.status == "converted":
                other_active = None
                if cart.user_id is not None:
                    other_active = (await session.execute(select(m.Cart).where(
                        m.Cart.user_id == cart.user_id,
                        m.Cart.status == "active",
                        m.Cart.id != cart.id))).scalars().first()
                if other_active is None:
                    cart.status = "active"
                    for redemption in (await session.execute(
                            select(m.CouponRedemption).where(
                                m.CouponRedemption.order_id == order.id)
                    )).scalars().all():
                        await session.delete(redemption)
    elif outcome == "cod":
        if payment.method != "cod":
            raise unprocessable("payment_method_mismatch", "Order payment method is not COD.")
        await consume_reservation(session, order)
        await transition_order(session, order, "confirmed",
                               note="Cash on delivery (simulated); stock committed.")
    else:  # success
        payment.status = "succeeded"
        await consume_reservation(session, order)
        await transition_order(session, order, "confirmed",
                               note="Simulated payment succeeded.")
    return order


async def release_expired_reservations(session: AsyncSession) -> int:
    orders = (await session.execute(
        select(m.Order).where(
            m.Order.reservation_status == "reserved",
            m.Order.reservation_expires_at < now(),
            m.Order.status == "placed")
        .with_for_update(skip_locked=True))).scalars().all()
    released = 0
    for order in orders:
        if await release_reservation(session, order):
            payment = (await session.execute(
                select(m.Payment).where(m.Payment.order_id == order.id,
                                        m.Payment.status == "pending"))).scalars().first()
            if payment:
                payment.status = "failed"
            await transition_order(session, order, "cancelled",
                                   note="Reservation expired; stock released.")
            released += 1
    return released
