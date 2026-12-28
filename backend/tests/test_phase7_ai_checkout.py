"""Phase 7.3+7.4 backend tests: atomic bulk look add ($240+$160+$120
fixture), checkout quote/tax/coupon expiry, idempotent repeat, last-unit
contention, payment-failure cart restore, duplicate cancel/expiry
exactly-once stock, COD unpaid, other-user order denial.
Disposable PostgreSQL; principals via dependency_overrides."""
import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import func, select, update

from app import models as m
from app import services as svc
from app.db import make_session_factory
from app.deps import Principal, get_current_principal
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
ADDRESS = {"recipient_name": "Test Buyer", "line1": "1 Demo Street",
           "city": "Mardan", "postal_code": "23200", "country": "Pakistan"}


@pytest.fixture(scope="module")
def factory():
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool
    engine = create_async_engine(get_test_url(), poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    yield make_session_factory(engine)


@pytest.fixture(scope="module", autouse=True)
async def seeded(factory):
    async with factory() as session:
        assert not (await seed_catalog(session)).invalid
        await session.commit()
    yield
    async with factory() as session:
        await session.execute(update(m.Product)
                              .where(m.Product.slug.like("p73-%"))
                              .values(status="archived"))
        await session.commit()


async def make_user(factory, name, role="customer"):
    async with factory() as session:
        user = m.User(email=f"p73-{name}-{RUN}@example.com",
                      display_name=name.title(), status="active")
        session.add(user)
        await session.flush()
        role_row = (await session.execute(
            select(m.Role).where(m.Role.name == role))).scalar_one()
        session.add(m.UserRole(user_id=user.id, role_id=role_row.id))
        await session.commit()
        return Principal(user_id=user.id, roles=frozenset({role}))


def client_for(factory, principal=None):
    app = create_app(session_factory=factory)
    if principal is not None:
        async def override():
            return principal
        app.dependency_overrides[get_current_principal] = override
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


async def make_product(factory, admin, slug, price, sku, stock=5):
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/products", json={
            "slug": slug, "name": slug.replace("-", " ").title(),
            "category_slug": "tailoring", "gender": "women",
            "fabric": "Wool blend", "price_minor": price,
            "status": "published",
            "variants": [{"sku": sku, "size": "M", "color": "Scarlet",
                          "stock_on_hand": stock}]})
        assert resp.status_code == 201, resp.text


async def guest_cart(client):
    resp = await client.post("/api/v1/carts", json={})
    assert resp.status_code == 201, resp.text
    body = resp.json()
    return body["id"], {"x-guest-cart-token": body["guest_token"]}


async def stock_of(factory, sku):
    async with factory() as session:
        row = (await session.execute(
            select(m.Inventory).join(
                m.ProductVariant,
                m.Inventory.variant_id == m.ProductVariant.id)
            .where(m.ProductVariant.sku == sku))).scalar_one()
        return row.stock_on_hand, row.stock_reserved


def checkout_payload(cart_id, method="cod", **kw):
    return {"cart_id": cart_id, "email": "buyer@example.com",
            "address": ADDRESS, "shipping_method": "standard",
            "payment_method": method, "currency": "USD", **kw}


# ------------------------------------------------------------- 7.3 bulk
async def test_bulk_look_520_atomic_and_remove_tote_400(factory):
    admin = await make_user(factory, "bulkadmin", "admin")
    blazer, trousers, tote = (f"p73-blazer-{RUN}", f"p73-trousers-{RUN}",
                              f"p73-tote-{RUN}")
    await make_product(factory, admin, blazer, 24000, f"{blazer}-m")
    await make_product(factory, admin, trousers, 16000, f"{trousers}-m")
    await make_product(factory, admin, tote, 12000, f"{tote}-m", stock=1)
    async with client_for(factory) as client:
        cart_id, headers = await guest_cart(client)
        resp = await client.post(
            f"/api/v1/carts/{cart_id}/items/bulk", headers=headers, json={
                "items": [{"sku": f"{blazer}-m", "quantity": 1},
                          {"sku": f"{trousers}-m", "quantity": 1},
                          {"sku": f"{tote}-m", "quantity": 1}]})
        assert resp.status_code == 201, resp.text
        assert resp.json()["totals"]["subtotal_minor"] == 52000
        assert set(resp.json()["added"]) == {
            f"{blazer}-m", f"{trousers}-m", f"{tote}-m"}
        # Removing the tote leaves exactly $400.
        resp = await client.delete(
            f"/api/v1/carts/{cart_id}/items/{tote}-m", headers=headers)
        assert resp.json()["totals"]["subtotal_minor"] == 40000
        # One bad line (tote stock 1, ask 2 + a valid blazer) rejects all:
        # cart unchanged, no partial commit, per-SKU problem reported.
        resp = await client.post(
            f"/api/v1/carts/{cart_id}/items/bulk", headers=headers, json={
                "items": [{"sku": f"{blazer}-m", "quantity": 1},
                          {"sku": f"{tote}-m", "quantity": 2},
                          {"sku": "no-such-sku", "quantity": 1}]})
        assert resp.status_code == 409, resp.text
        problems = resp.json()["error"]["details"]["problems"]
        assert {p["sku"] for p in problems} == {f"{tote}-m", "no-such-sku"}
        cart = (await client.get(f"/api/v1/carts/{cart_id}",
                                 headers=headers)).json()
        assert cart["totals"]["subtotal_minor"] == 40000
        assert {i["sku"]: i["quantity"] for i in cart["items"]} == {
            f"{blazer}-m": 1, f"{trousers}-m": 1}
        # Duplicate SKUs in one payload merge before the stock check.
        resp = await client.post(
            f"/api/v1/carts/{cart_id}/items/bulk", headers=headers, json={
                "items": [{"sku": f"{tote}-m", "quantity": 1},
                          {"sku": f"{tote}-m", "quantity": 1}]})
        assert resp.status_code == 409


# ---------------------------------------------------------- 7.4 checkout
async def test_quote_tax_and_expired_coupon(factory, monkeypatch):
    from app.config import get_settings
    monkeypatch.setenv("TAX_RATE_BPS", "1000")  # 10% where configured
    get_settings.cache_clear()
    try:
        async with client_for(factory) as client:
            cart_id, headers = await guest_cart(client)
            await client.post(f"/api/v1/carts/{cart_id}/items",
                              headers=headers,
                              json={"sku": "blazer-scarlet-m",
                                    "quantity": 1})
            resp = await client.post("/api/v1/checkout/quote",
                                     headers=headers, json={
                                         "cart_id": cart_id,
                                         "address": ADDRESS})
            assert resp.status_code == 200, resp.text
            totals = resp.json()["totals"]
            assert totals["subtotal_minor"] == 24000
            assert totals["tax_minor"] == 2400
            assert totals["total_minor"] == 24000 + totals["shipping_minor"] + 2400
            # Expired coupon: quote and checkout both refuse, no order.
            async with factory() as session:
                session.add(m.Coupon(
                    code=f"OLD{RUN}".upper(), percent_off=10, is_active=True,
                    ends_at=datetime.now(timezone.utc) - timedelta(days=1)))
                await session.commit()
            cart = (await client.get(f"/api/v1/carts/{cart_id}",
                                     headers=headers)).json()
            async with factory() as session:
                coupon = (await session.execute(select(m.Coupon).where(
                    m.Coupon.code == f"OLD{RUN}".upper()))).scalar_one()
                row = await session.get(m.Cart, uuid.UUID(cart_id))
                row.coupon_id = coupon.id
                await session.commit()
            resp = await client.post("/api/v1/checkout/quote",
                                     headers=headers, json={
                                         "cart_id": cart_id,
                                         "address": ADDRESS})
            assert resp.status_code == 422
            assert resp.json()["error"]["code"] == "coupon_expired"
            resp = await client.post(
                "/api/v1/checkout",
                headers={**headers, "idempotency-key": f"exp-{RUN}"},
                json=checkout_payload(cart_id))
            assert resp.status_code == 422
            assert cart["status"] == "active"
    finally:
        get_settings.cache_clear()


async def test_repeat_checkout_one_order_one_confirmation(factory):
    async with client_for(factory) as client:
        cart_id, headers = await guest_cart(client)
        await client.post(f"/api/v1/carts/{cart_id}/items", headers=headers,
                          json={"sku": "tote-black-os", "quantity": 1})
        key = {**headers, "idempotency-key": f"repeat-{RUN}"}
        first = await client.post("/api/v1/checkout", headers=key,
                                  json=checkout_payload(cart_id))
        assert first.status_code == 201, first.text
        replay = await client.post("/api/v1/checkout", headers=key,
                                   json=checkout_payload(cart_id))
        assert replay.status_code == 200
        assert replay.json()["id"] == first.json()["id"]
        assert replay.json()["idempotent_replay"] is True
        # Same key, changed payload: explicit conflict, still one order.
        changed = await client.post(
            "/api/v1/checkout", headers=key,
            json=checkout_payload(cart_id, method="easypaisa"))
        assert changed.status_code == 409
        assert changed.json()["error"]["code"] == "idempotency_key_reused"
        async with factory() as session:
            events = (await session.execute(
                select(func.count()).select_from(m.EmailOutbox).where(
                    m.EmailOutbox.event_key
                    == f"order-confirmation:{first.json()['id']}"))
            ).scalar_one()
            assert events == 1
        # COD: confirmed fulfilment, payment still pending/unpaid.
        paid = await client.post(
            f"/api/v1/orders/{first.json()['id']}/payments/simulate",
            headers=headers, json={"outcome": "cod"})
        assert paid.json()["status"] == "confirmed"
        assert paid.json()["payment"]["status"] == "pending"
        assert paid.json()["tax_minor"] == 0


async def test_payment_failure_restores_cart_and_stock(factory):
    admin = await make_user(factory, "failadmin", "admin")
    slug = f"p73-fail-{RUN}"
    await make_product(factory, admin, slug, 10000, f"{slug}-m", stock=2)
    async with client_for(factory) as client:
        cart_id, headers = await guest_cart(client)
        await client.post(f"/api/v1/carts/{cart_id}/items", headers=headers,
                          json={"sku": f"{slug}-m", "quantity": 1})
        order = (await client.post(
            "/api/v1/checkout",
            headers={**headers, "idempotency-key": f"fail-{RUN}"},
            json=checkout_payload(cart_id, method="card-demo"))).json()
        assert await stock_of(factory, f"{slug}-m") == (2, 1)
        failed = await client.post(
            f"/api/v1/orders/{order['id']}/payments/simulate",
            headers=headers, json={"outcome": "failure"})
        assert failed.json()["status"] == "cancelled"
        assert failed.json()["payment"]["status"] == "failed"
        assert await stock_of(factory, f"{slug}-m") == (2, 0)
        # Cart restored active with its line: retry without re-adding.
        cart = (await client.get(f"/api/v1/carts/{cart_id}",
                                 headers=headers)).json()
        assert cart["status"] == "active"
        assert [i["sku"] for i in cart["items"]] == [f"{slug}-m"]
        retry = await client.post(
            "/api/v1/checkout",
            headers={**headers, "idempotency-key": f"fail-retry-{RUN}"},
            json=checkout_payload(cart_id, method="card-demo"))
        assert retry.status_code == 201, retry.text
        assert retry.json()["id"] != order["id"]


async def test_duplicate_cancel_and_expiry_release_once(factory):
    admin = await make_user(factory, "canceladmin", "admin")
    slug = f"p73-cancel-{RUN}"
    await make_product(factory, admin, slug, 10000, f"{slug}-m", stock=3)
    async with client_for(factory) as client:
        cart_id, headers = await guest_cart(client)
        await client.post(f"/api/v1/carts/{cart_id}/items", headers=headers,
                          json={"sku": f"{slug}-m", "quantity": 2})
        order = (await client.post(
            "/api/v1/checkout",
            headers={**headers, "idempotency-key": f"cancel-{RUN}"},
            json=checkout_payload(cart_id, method="easypaisa"))).json()
        await client.post(f"/api/v1/orders/{order['id']}/payments/simulate",
                          headers=headers, json={"outcome": "success"})
        assert await stock_of(factory, f"{slug}-m") == (1, 0)
        cancelled = await client.post(
            f"/api/v1/orders/{order['id']}/cancel", headers=headers)
        assert cancelled.json()["status"] == "cancelled"
        assert await stock_of(factory, f"{slug}-m") == (3, 0)  # restocked
        again = await client.post(
            f"/api/v1/orders/{order['id']}/cancel", headers=headers)
        assert again.status_code == 200  # duplicate cancel: no-op replay
        assert await stock_of(factory, f"{slug}-m") == (3, 0)
    # Expiry: reserved order past deadline releases exactly once.
    async with client_for(factory) as client:
        cart_id, headers = await guest_cart(client)
        await client.post(f"/api/v1/carts/{cart_id}/items", headers=headers,
                          json={"sku": f"{slug}-m", "quantity": 1})
        order = (await client.post(
            "/api/v1/checkout",
            headers={**headers, "idempotency-key": f"expire-{RUN}"},
            json=checkout_payload(cart_id))).json()
        assert await stock_of(factory, f"{slug}-m") == (3, 1)
        async with factory() as session:
            row = await session.get(m.Order, uuid.UUID(order["id"]))
            row.reservation_expires_at = (
                datetime.now(timezone.utc) - timedelta(minutes=1))
            await session.commit()
        async with factory() as session:
            assert await svc.release_expired_reservations(session) >= 1
            await session.commit()
        async with factory() as session:
            await svc.release_expired_reservations(session)
            await session.commit()
        assert await stock_of(factory, f"{slug}-m") == (3, 0)


async def test_last_unit_one_winner_and_other_user_denied(factory):
    admin = await make_user(factory, "raceadmin", "admin")
    slug = f"p73-race-{RUN}"
    await make_product(factory, admin, slug, 10000, f"{slug}-m", stock=1)
    alice = await make_user(factory, "alice")
    bob = await make_user(factory, "bob")

    async def buy(principal, key):
        async with client_for(factory, principal) as client:
            cart = (await client.post("/api/v1/carts", json={})).json()
            await client.post(f"/api/v1/carts/{cart['id']}/items",
                              json={"sku": f"{slug}-m", "quantity": 1})
            return await client.post(
                "/api/v1/checkout", headers={"idempotency-key": key},
                json=checkout_payload(cart["id"]))

    first, second = await asyncio.gather(
        buy(alice, f"race-a-{RUN}"), buy(bob, f"race-b-{RUN}"))
    assert sorted([first.status_code, second.status_code]) == [201, 409]
    winner = first if first.status_code == 201 else second
    loser_principal = bob if first.status_code == 201 else alice
    async with client_for(factory, loser_principal) as client:
        resp = await client.get(f"/api/v1/orders/{winner.json()['id']}")
        assert resp.status_code == 404  # other user's order: denied
        resp = await client.post(
            f"/api/v1/orders/{winner.json()['id']}/cancel")
        assert resp.status_code == 404
