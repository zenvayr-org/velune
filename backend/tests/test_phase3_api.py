"""Phase 3 API tests — pytest + HTTPX against isolated disposable PostgreSQL.
Principals are injected via dependency_overrides only (no demo login exists).
"""
import asyncio
import uuid

import httpx
import pytest
from sqlalchemy import select, update

from app import models as m
from app.db import make_engine, make_session_factory
from app.deps import Principal, get_current_principal
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
ADDRESS = {"recipient_name": "Test Buyer", "line1": "1 Demo Street",
           "city": "Mardan", "postal_code": "23200", "country": "Pakistan",
           "phone": "03001234567"}


@pytest.fixture(scope="module")
def factory():
    # NullPool: pytest-asyncio gives each test a fresh event loop, so pooled
    # asyncpg connections must not be reused across loops.
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(get_test_url(), poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    yield make_session_factory(engine)


@pytest.fixture(scope="module", autouse=True)
async def seeded(factory):
    async with factory() as session:
        result = await seed_catalog(session)
        assert not result.invalid
        await session.commit()


async def make_user(factory, name: str, role: str = "customer") -> Principal:
    async with factory() as session:
        user = m.User(email=f"{name}-{RUN}@example.com", display_name=name.title(),
                      status="active")
        session.add(user)
        await session.flush()
        role_row = (await session.execute(
            select(m.Role).where(m.Role.name == role))).scalar_one()
        session.add(m.UserRole(user_id=user.id, role_id=role_row.id))
        await session.commit()
        return Principal(user_id=user.id, roles=frozenset({role}))


def client_for(factory, principal: Principal | None = None) -> httpx.AsyncClient:
    app = create_app(session_factory=factory)
    if principal is not None:
        async def override():
            return principal
        app.dependency_overrides[get_current_principal] = override
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


async def guest_cart_with(client, sku: str, quantity: int = 1):
    cart = (await client.post("/api/v1/carts")).json()
    headers = {"X-Guest-Cart-Token": cart["guest_token"]}
    resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                             json={"sku": sku, "quantity": quantity}, headers=headers)
    assert resp.status_code == 201, resp.text
    return cart, headers


def checkout_payload(cart_id, **over):
    payload = {"cart_id": cart_id, "email": "buyer@example.com", "address": ADDRESS,
               "shipping_method": "standard", "payment_method": "easypaisa",
               "currency": "USD"}
    payload.update(over)
    return payload


async def set_stock(factory, sku: str, on_hand: int):
    async with factory() as session:
        variant = (await session.execute(
            select(m.ProductVariant).where(m.ProductVariant.sku == sku))).scalar_one()
        await session.execute(update(m.Inventory)
                              .where(m.Inventory.variant_id == variant.id)
                              .values(stock_on_hand=on_hand, stock_reserved=0))
        await session.commit()


async def stock(factory, sku: str) -> tuple[int, int]:
    async with factory() as session:
        row = (await session.execute(
            select(m.Inventory.stock_on_hand, m.Inventory.stock_reserved)
            .join(m.ProductVariant, m.Inventory.variant_id == m.ProductVariant.id)
            .where(m.ProductVariant.sku == sku))).one()
        return row[0], row[1]


# --------------------------------------------------------------- catalog
async def test_health_ready_and_error_shape(factory):
    async with client_for(factory) as client:
        assert (await client.get("/api/v1/health")).status_code == 200
        assert (await client.get("/api/v1/ready")).status_code == 200
        resp = await client.get("/api/v1/products/no-such-slug")
        assert resp.status_code == 404
        err = resp.json()["error"]
        assert err["code"] == "not_found" and err["request_id"]


async def test_catalog_filters_pagination_search(factory):
    async with client_for(factory) as client:
        resp = await client.get("/api/v1/products", params={"page_size": 5, "page": 2})
        body = resp.json()
        assert body["total"] == 36 and len(body["items"]) == 5
        resp = await client.get("/api/v1/products", params={"gender": "men"})
        assert all(p["gender"] in ("men", "unisex") or p["gender"] == "men"
                   for p in resp.json()["items"])
        assert resp.json()["total"] >= 1
        resp = await client.get("/api/v1/products",
                                params={"min_price_minor": 50000, "sort": "price_asc"})
        prices = [p["price_minor"] for p in resp.json()["items"]]
        assert prices == sorted(prices) and all(p >= 50000 for p in prices)
        resp = await client.get("/api/v1/products", params={"color": "Scarlet", "size": "M"})
        assert resp.json()["total"] >= 1
        resp = await client.get("/api/v1/search", params={"q": "blazer"})
        assert any("blazer" in p["slug"] for p in resp.json()["items"])
        resp = await client.get("/api/v1/products", params={"sort": "bogus"})
        assert resp.status_code == 422
        resp = await client.get("/api/v1/products/sculpted-blazer")
        product = resp.json()
        assert product["price_minor"] == 24000 and product["currency"] == "USD"
        assert product["variants"] and product["images"]


async def test_unpublished_excluded_and_admin_change_reflects(factory):
    admin = await make_user(factory, "admin1", "admin")
    slug = f"test-piece-{RUN}"
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/products", json={
            "slug": slug, "name": "Test Piece", "category_slug": "tailoring",
            "gender": "women", "price_minor": 12300, "status": "draft",
            "variants": [{"sku": f"test-sku-{RUN}", "size": "M", "color": "Scarlet",
                          "stock_on_hand": 4}]})
        assert resp.status_code == 201, resp.text
    async with client_for(factory) as client:
        assert (await client.get(f"/api/v1/products/{slug}")).status_code == 404
    async with client_for(factory, admin) as client:
        resp = await client.patch(f"/api/v1/admin/products/{slug}",
                                  json={"status": "published", "price_minor": 15000})
        assert resp.status_code == 200
    async with client_for(factory) as client:
        resp = await client.get(f"/api/v1/products/{slug}")
        assert resp.status_code == 200 and resp.json()["price_minor"] == 15000


async def test_protected_401_and_customer_403_admin(factory):
    async with client_for(factory) as client:
        for path in ("/api/v1/me", "/api/v1/me/orders", "/api/v1/admin/products",
                     "/api/v1/admin/analytics/summary"):
            assert (await client.get(path)).status_code == 401, path
    customer = await make_user(factory, "plain")
    async with client_for(factory, customer) as client:
        assert (await client.get("/api/v1/admin/products")).status_code == 403
        assert (await client.get("/api/v1/me")).status_code == 200


# ------------------------------------------------------------------- cart
async def test_guest_cart_totals_coupon_boundaries(factory):
    sku = f"test-sku-{RUN}"
    await set_stock(factory, sku, 10)
    async with client_for(factory) as client:
        cart, headers = await guest_cart_with(client, sku, 2)
        # duplicate add merges
        resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                                 json={"sku": sku, "quantity": 1}, headers=headers)
        items = resp.json()["items"]
        assert len(items) == 1 and items[0]["quantity"] == 3
        totals = resp.json()["totals"]
        assert totals["subtotal_minor"] == 45000  # 3 x $150 server price
        assert totals["shipping_minor"] == 0  # >= $400 free shipping
        resp = await client.post(f"/api/v1/carts/{cart['id']}/coupon",
                                 json={"code": "velune10"}, headers=headers)
        totals = resp.json()["totals"]
        assert totals["discount_minor"] == 4500 and totals["total_minor"] == 40500
        resp = await client.post(f"/api/v1/carts/{cart['id']}/coupon",
                                 json={"code": "NOPE"}, headers=headers)
        assert resp.status_code == 422
        resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                                 json={"sku": sku, "quantity": 0}, headers=headers)
        assert resp.status_code == 422  # invalid quantity
        # wrong guest token cannot see the cart
        resp = await client.get(f"/api/v1/carts/{cart['id']}",
                                headers={"X-Guest-Cart-Token": "wrong-token-value-123456"})
        assert resp.status_code == 404


async def test_coupon_min_subtotal_and_exhaustion(factory):
    admin = await make_user(factory, "admin2", "admin")
    code = f"MIN{RUN}".upper()
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/coupons", json={
            "code": code, "percent_off": 50, "min_subtotal_minor": 999999})
        assert resp.status_code == 201
    async with client_for(factory) as client:
        cart, headers = await guest_cart_with(client, f"test-sku-{RUN}", 1)
        resp = await client.post(f"/api/v1/carts/{cart['id']}/coupon",
                                 json={"code": code}, headers=headers)
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "coupon_min_subtotal"


# --------------------------------------------------------------- checkout
async def test_checkout_idempotent_snapshots_and_payment_success(factory):
    sku = f"test-sku-{RUN}"
    await set_stock(factory, sku, 5)
    async with client_for(factory) as client:
        cart, headers = await guest_cart_with(client, sku, 2)
        key = {"Idempotency-Key": f"key-{RUN}-1", **headers}
        payload = checkout_payload(cart["id"], expected_total_minor=999)
        resp = await client.post("/api/v1/checkout", json=payload, headers=key)
        assert resp.status_code == 422  # incorrect client total rejected
        assert resp.json()["error"]["code"] == "total_mismatch"

        payload = checkout_payload(cart["id"])
        resp = await client.post("/api/v1/checkout", json=payload, headers=key)
        assert resp.status_code == 201, resp.text
        order = resp.json()
        assert order["total_minor"] == 30000 + 1800  # $300 + $18 shipping
        assert order["items"][0]["sku"] == sku  # immutable snapshot
        assert order["payment"]["is_simulated"] is True
        assert await stock(factory, sku) == (5, 2)  # reserved

        replay = await client.post("/api/v1/checkout", json=payload, headers=key)
        assert replay.status_code == 200
        assert replay.json()["id"] == order["id"]
        assert replay.json()["idempotent_replay"] is True
        assert await stock(factory, sku) == (5, 2)  # no double reservation

        conflict = await client.post(
            "/api/v1/checkout",
            json=checkout_payload(cart["id"], shipping_method="express"), headers=key)
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "idempotency_key_reused"

        resp = await client.post(f"/api/v1/orders/{order['id']}/payments/simulate",
                                 json={"outcome": "success"}, headers=headers)
        assert resp.json()["status"] == "confirmed"
        assert await stock(factory, sku) == (3, 0)  # consumed
        # repeat callback: no double decrement
        resp = await client.post(f"/api/v1/orders/{order['id']}/payments/simulate",
                                 json={"outcome": "success"}, headers=headers)
        assert resp.status_code == 200
        assert await stock(factory, sku) == (3, 0)


async def test_failed_payment_releases_exactly_once(factory):
    sku = f"test-sku-{RUN}"
    await set_stock(factory, sku, 3)
    async with client_for(factory) as client:
        cart, headers = await guest_cart_with(client, sku, 1)
        resp = await client.post("/api/v1/checkout", json=checkout_payload(cart["id"]),
                                 headers={"Idempotency-Key": f"key-{RUN}-2", **headers})
        order = resp.json()
        assert await stock(factory, sku) == (3, 1)
        resp = await client.post(f"/api/v1/orders/{order['id']}/payments/simulate",
                                 json={"outcome": "failure"}, headers=headers)
        assert resp.json()["status"] == "cancelled"
        assert await stock(factory, sku) == (3, 0)  # released
        resp = await client.post(f"/api/v1/orders/{order['id']}/payments/simulate",
                                 json={"outcome": "failure"}, headers=headers)
        assert resp.status_code == 200
        assert await stock(factory, sku) == (3, 0)  # not released twice


async def test_concurrency_last_unit_exactly_one_wins(factory):
    admin = await make_user(factory, "admin3", "admin")
    slug, sku = f"last-unit-{RUN}", f"last-sku-{RUN}"
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/products", json={
            "slug": slug, "name": "Last Unit", "category_slug": "tailoring",
            "gender": "women", "price_minor": 10000,
            "variants": [{"sku": sku, "size": "M", "color": "Black",
                          "stock_on_hand": 1}]})
        assert resp.status_code == 201, resp.text
    async with client_for(factory) as client:
        cart_a, head_a = await guest_cart_with(client, sku, 1)
        cart_b, head_b = await guest_cart_with(client, sku, 1)
        results = await asyncio.gather(
            client.post("/api/v1/checkout", json=checkout_payload(cart_a["id"]),
                        headers={"Idempotency-Key": f"race-{RUN}-a", **head_a}),
            client.post("/api/v1/checkout", json=checkout_payload(cart_b["id"]),
                        headers={"Idempotency-Key": f"race-{RUN}-b", **head_b}))
        codes = sorted(r.status_code for r in results)
        assert codes == [201, 409], [r.text for r in results]
        loser = [r for r in results if r.status_code == 409][0]
        assert loser.json()["error"]["code"] == "insufficient_stock"
        assert await stock(factory, sku) == (1, 1)  # reserved once, never oversold


async def test_cross_customer_order_isolation_and_merge(factory):
    alice = await make_user(factory, "alice")
    bob = await make_user(factory, "bob")
    sku = f"test-sku-{RUN}"
    await set_stock(factory, sku, 10)
    async with client_for(factory, alice) as client:
        cart = (await client.post("/api/v1/carts")).json()
        await client.post(f"/api/v1/carts/{cart['id']}/items",
                          json={"sku": sku, "quantity": 1})
        resp = await client.post("/api/v1/checkout", json=checkout_payload(cart["id"]),
                                 headers={"Idempotency-Key": f"key-{RUN}-alice"})
        assert resp.status_code == 201, resp.text
        order_id = resp.json()["id"]
    async with client_for(factory, bob) as client:
        assert (await client.get(f"/api/v1/me/orders/{order_id}")).status_code == 404
        assert (await client.get(f"/api/v1/orders/{order_id}")).status_code == 404
    # guest cart merges into bob's cart on (simulated Phase 4) login
    async with client_for(factory) as client:
        guest, headers = await guest_cart_with(client, sku, 2)
    async with client_for(factory, bob) as client:
        resp = await client.post("/api/v1/carts/merge", json={
            "guest_cart_id": guest["id"], "guest_token": guest["guest_token"]})
        assert resp.status_code == 200, resp.text
        assert resp.json()["items"][0]["quantity"] == 2


async def test_customer_wishlist_reviews_addresses(factory):
    carol = await make_user(factory, "carol")
    async with client_for(factory, carol) as client:
        resp = await client.post("/api/v1/me/addresses", json={
            "recipient_name": "Carol", "line1": "2 Demo Road", "city": "Mardan",
            "postal_code": "23200", "country": "Pakistan", "is_default": True})
        assert resp.status_code == 201
        resp = await client.post("/api/v1/me/wishlist",
                                 json={"product_slug": "sculpted-blazer"})
        assert resp.status_code == 201
        resp = await client.get("/api/v1/me/wishlist")
        assert [p["slug"] for p in resp.json()] == ["sculpted-blazer"]
        resp = await client.post("/api/v1/me/reviews", json={
            "product_slug": "sculpted-blazer", "rating": 5, "title": "Great",
            "body": "Lovely tailoring."})
        assert resp.status_code == 201 and resp.json()["status"] == "pending"
        resp = await client.post("/api/v1/me/reviews", json={
            "product_slug": "sculpted-blazer", "rating": 4})
        assert resp.status_code == 409  # one review per user/product
    async with client_for(factory) as client:
        resp = await client.get("/api/v1/products/sculpted-blazer/reviews")
        assert all(r["status"] == "approved" for r in resp.json()["items"])


async def test_ai_endpoints_unavailable_not_fabricated(factory):
    # 5.3 made semantic/visual/similar real; 5.5 made the stylist a real
    # catalog planner (Gemini off by default). Without model files
    # semantic search must 503, never fabricate.
    async with client_for(factory) as client:
        resp = await client.post("/api/v1/ai/stylist",
                                 json={"message": "evening look"})
        assert resp.status_code == 200
        body = resp.json()
        assert body["mode"] == "local" and body["provider"]["used"] is False
        resp = await client.post("/api/v1/ai/semantic-search",
                                 json={"query": "red dress"})
        assert resp.status_code in (200, 503)
        if resp.status_code == 503:
            assert resp.json()["error"]["code"] == "ai_unavailable"
        resp = await client.post("/api/v1/ai/visual-search", json={})
        assert resp.status_code == 422  # multipart file required


async def test_admin_analytics_and_audit(factory):
    admin = await make_user(factory, "admin4", "admin")
    async with client_for(factory, admin) as client:
        resp = await client.get("/api/v1/admin/analytics/summary")
        assert resp.status_code == 200
        body = resp.json()
        assert body["order_count"] >= 1 and "orders_by_status" in body
        resp = await client.get("/api/v1/admin/audit-events")
        assert resp.json()["total"] >= 1
        resp = await client.get("/api/v1/admin/customers")
        assert resp.status_code == 200
        assert all("password_hash" not in c for c in resp.json()["items"])
